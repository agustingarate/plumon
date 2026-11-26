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
  const listeners = new Set();
  chrome.stdio[4].setEncoding('utf8').on('data', chunk => {
    buffer += chunk;
    const parts = buffer.split('\0');
    buffer = parts.pop();
    for (const part of parts) {
      const message = JSON.parse(part);
      if (!message.id) {
        for (const listener of listeners) listener(message);
        continue;
      }
      const callback = pending.get(message.id);
      if (!callback) continue;
      pending.delete(message.id);
      if (message.error) callback.reject(new Error(JSON.stringify(message.error)));
      else callback.resolve(message.result);
    }
  });
  function cancelPending(error) {
    for (const callback of pending.values()) callback.reject(error);
    pending.clear();
  }
  chrome.on('error', cancelPending);
  chrome.on('exit', () => cancelPending(new Error('Chrome terminó')));
  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      if (chrome.exitCode !== null) return reject(new Error('Chrome cerrado'));
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }
  return {
    chrome, send, listeners,
    async close() {
      if (chrome.exitCode !== null || !chrome.pid) return;
      const done = once(chrome, 'exit');
      try { await send('Browser.close'); } catch {}
      await done;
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
