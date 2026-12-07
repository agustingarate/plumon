import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chooseNativeFolder, withDestination } from '../extension/destination.js';

// Exercise the real Python framing, host file allowlist and JS adapter together.
export async function nativeFixture() {
  const temp = await mkdtemp(join(tmpdir(), 'feedback-contract-'));
  const original = globalThis.chrome;
  const children = new Set();
  const origin = 'chrome-extension://contract/';
  globalThis.chrome = { runtime: { connectNative() {
    const child = spawn('python3', [fileURLToPath(new URL('../native/host.py', import.meta.url)), origin], {
      env: { ...process.env, FEEDBACK_VISUAL_NATIVE_STATE: join(temp, 'state'), FEEDBACK_VISUAL_NATIVE_ORIGIN: origin },
    });
    children.add(child);
    let buffer = Buffer.alloc(0);
    let expectedClose = false;
    const messages = [], disconnects = [];
    child.stdout.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4 && buffer.length >= 4 + buffer.readUInt32LE()) {
        const length = buffer.readUInt32LE();
        const reply = JSON.parse(buffer.subarray(4, 4 + length));
        buffer = buffer.subarray(4 + length);
        for (const callback of messages) callback(reply);
      }
    });
    child.on('exit', () => { children.delete(child); if (!expectedClose) for (const callback of disconnects) callback(); });
    return {
      onMessage: { addListener: callback => messages.push(callback) },
      onDisconnect: { addListener: callback => disconnects.push(callback) },
      postMessage(message) {
        const data = Buffer.from(JSON.stringify(message)), header = Buffer.alloc(4);
        header.writeUInt32LE(data.length);
        child.stdin.write(Buffer.concat([header, data]));
      },
      disconnect() { expectedClose = true; child.stdin.end(); },
    };
  } } };
  let sequence = 0;
  return {
    async folder() {
      const path = join(temp, 'reports-' + ++sequence);
      await mkdir(path);
      const token = await chooseNativeFolder(path);
      const run = operation => withDestination(token, operation);
      run.readIndex = () => readFile(join(path, 'index.html'), 'utf8');
      return run;
    },
    async close() {
      for (const child of children) child.kill();
      globalThis.chrome = original;
      await rm(temp, { recursive: true, force: true });
    },
  };
}

export function interruptWrites(folder, after) {
  let writes = 0;
  const wrap = directory => ({
    ...directory,
    name: directory.name, kind: 'directory',
    entries: () => directory.entries(),
    async getDirectoryHandle(...args) { return wrap(await directory.getDirectoryHandle(...args)); },
    async getFileHandle(...args) {
      const handle = await directory.getFileHandle(...args);
      return { getFile: () => handle.getFile(), async createWritable() {
        const stream = await handle.createWritable();
        return {
          write: value => stream.write(value), abort: () => stream.abort(),
          async close() { await stream.close(); if (++writes === after) throw new Error('Interrupción posterior a escritura ' + writes); },
        };
      } };
    },
  });
  return wrap(folder);
}
