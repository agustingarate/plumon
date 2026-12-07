import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
export const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
export function openChrome(profile, extra = []) {
  const binary = process.env.FEEDBACK_TEST_CHROME || (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : 'google-chrome');
  const chrome = spawn(binary, [
    '--user-data-dir=' + profile, '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
    '--no-first-run', '--disable-background-networking', '--no-default-browser-check',
    '--disable-features=ChromeWhatsNewUI', '--window-size=1250,900', ...extra, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  const diagnostics = createWriteStream(profile + '.log', { flags: 'a' });
  chrome.stderr.pipe(diagnostics);
  chrome.stdio[3].on('error', () => {});
  let sequence = 0;
  let buffer = '';
  const pending = new Map();
  const commandTimeout = Number(process.env.FEEDBACK_TEST_CDP_TIMEOUT_MS || 20000);
  let stopped;
  const listeners = new Set();
  chrome.stdio[4].setEncoding('utf8').on('data', chunk => {
    buffer += chunk;
    const parts = buffer.split('\0');
    buffer = parts.pop();
    for (const part of parts) {
      let message;
      try { message = JSON.parse(part); }
      catch (error) { cancelPending(new Error('Respuesta CDP inválida: ' + error.message)); continue; }
      if (!message.id) {
        for (const listener of listeners) listener(message);
        continue;
      }
      const callback = pending.get(message.id);
      if (!callback) continue;
      pending.delete(message.id);
      clearTimeout(callback.timer);
      if (message.error) callback.reject(new Error(JSON.stringify(message.error)));
      else callback.resolve(message.result);
    }
  });
  function cancelPending(error) {
    stopped = error;
    for (const callback of pending.values()) { clearTimeout(callback.timer); callback.reject(error); }
    pending.clear();
  }
  chrome.on('error', error => cancelPending(new Error('No se pudo iniciar Chrome: ' + error.message + ' · ' + profile + '.log')));
  chrome.on('exit', () => cancelPending(new Error('Chrome terminó · ' + profile + '.log')));
  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      if (stopped || chrome.exitCode !== null || chrome.signalCode !== null) return reject(stopped || new Error('Chrome cerrado'));
      const id = ++sequence;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('CDP ' + method + ' superó ' + commandTimeout + ' ms · sesión ' + (sessionId || 'browser') + ' · ' + profile + '.log'));
      }, commandTimeout);
      pending.set(id, { resolve, reject, timer });
      chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }
  return {
    chrome, send, listeners,
    async close() {
      if (chrome.exitCode !== null || !chrome.pid) return;
      const done = once(chrome, 'exit');
      const kill = setTimeout(() => chrome.kill('SIGKILL'), 5000);
      try { try { await send('Browser.close'); } catch {} await done; } finally { clearTimeout(kill); }
    },
    async attach(targetId) {
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      return (method, params) => send(method, params, sessionId);
    },
    async page(url) {
      const { targetId } = await send('Target.createTarget', { url });
      return { targetId, call: await this.attach(targetId) };
    },
  };
}
export async function evaluate(call, expression, options = {}) {
  const response = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, ...options });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
  return response.result.value;
}
