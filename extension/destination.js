const HOST = 'local.feedback_visual';
const MAX_BYTES = 46 * 1024 * 1024;
const QUERY_TIMEOUT_MS = 2500;
const REQUEST_TIMEOUT_MS = 30000;

export function isNative(folder) {
  return folder?.kind === 'native';
}

async function folderPermission(check, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      check(),
      new Promise(resolve => { timer = setTimeout(resolve, timeoutMs); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function queryFolderPermission(folder, options) {
  return folderPermission(() => folder.queryPermission(options), QUERY_TIMEOUT_MS).catch(() => undefined);
}

export function requestFolderPermission(folder, options) {
  return folderPermission(() => folder.requestPermission(options), REQUEST_TIMEOUT_MS);
}

async function nativeSession(operation) {
  const port = chrome.runtime.connectNative(HOST);
  let next = 0;
  let disconnected;
  const pending = new Map();
  port.onMessage.addListener(reply => {
    const callback = pending.get(reply.id);
    if (!callback) return;
    pending.delete(reply.id);
    if (reply.ok) callback.resolve(reply.value);
    else callback.reject(Object.assign(new Error(reply.error), { name: reply.name }));
  });
  port.onDisconnect.addListener(() => {
    disconnected = new Error(chrome.runtime.lastError?.message || 'Se desconectó el proceso local.');
    disconnected.name = 'NativeHostError';
    for (const callback of pending.values()) callback.reject(disconnected);
    pending.clear();
  });
  const send = (op, args) => new Promise((resolve, reject) => {
    if (disconnected) return reject(disconnected);
    const id = ++next;
    pending.set(id, { resolve, reject });
    try { port.postMessage({ id, op, ...args }); } catch (error) {
      pending.delete(id);
      reject(error);
    }
  });
  try { return await operation(send); } finally { port.disconnect(); }
}

export function agentOperation(op, args) {
  return nativeSession(send => send(op, args));
}

export function chooseNativeFolder(path) {
  return nativeSession(send => send('register', { path }));
}

export function openNativeFolder(folder) {
  return nativeSession(send => send('reveal', { destination: folder.id }));
}

function fromBase64(data) {
  return Uint8Array.from(atob(data), character => character.charCodeAt(0));
}

async function toBase64(content) {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : new Uint8Array(await content.arrayBuffer());
  if (bytes.length > MAX_BYTES) {
    throw new DOMException('El archivo supera el tamaño permitido por Native Messaging.', 'QuotaExceededError');
  }
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 32768) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  }
  return btoa(binary);
}

function nativeDirectory(send, name, path = []) {
  return {
    name, kind: 'directory',
    async getDirectoryHandle(name, { create = false } = {}) {
      const child = [...path, name];
      await send('directory', { path: child, create });
      return nativeDirectory(send, name, child);
    },
    async *entries() {
      let after = '';
      for (;;) {
        const ids = await send('list', { path, after });
        if (!ids.length) return;
        for (const id of ids) yield [id, nativeDirectory(send, id, [...path, id])];
        after = ids.at(-1);
      }
    },
    async getFileHandle(file) {
      return {
        async getFile() {
          const { size, data } = await send('read', { path, file });
          const bytes = fromBase64(data);
          return {
            size,
            slice: (start, end) => new Blob([bytes.slice(start, end)]),
            async readImage() {
              if (file !== 'captura.png' || size > MAX_BYTES) throw new Error('Captura inválida.');
              const chunks = [];
              for (let offset = 0; offset < size;) {
                const reply = await send('image-chunk', { path, file, offset });
                const chunk = fromBase64(reply.data);
                if (reply.size !== size || !chunk.length) throw new Error('La captura cambió.');
                chunks.push(chunk);
                offset += chunk.length;
              }
              return new Blob(chunks, { type: 'image/png' });
            },
            async text() {
              if (bytes.length !== size) throw new Error(file + ': el host entregó ' + bytes.length + ' de ' + size + ' bytes. Actualizá el host o revisá el límite de lectura.');
              return new TextDecoder().decode(bytes);
            },
          };
        },
        async createWritable() {
          let content;
          return {
            async write(value) { content = await toBase64(value); },
            async close() { await send('write', { path, file, data: content }); },
            async abort() { content = undefined; },
          };
        },
      };
    },
  };
}

export function withDestination(folder, operation) {
  if (!isNative(folder)) return operation(folder);
  return nativeSession(async send => {
    const bound = (op, args) => send(op, { destination: folder.id, ...args });
    await bound('access');
    return operation(nativeDirectory(bound, folder.name));
  });
}
