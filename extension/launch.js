import { notice } from './feedback.js';
import { codexQueueInstructions, codexQueueStyles, renderCodexQueue } from './codex-queue.js';

// Only consume links created by this extension. Never launch a URL supplied
// directly by another page.
const key = 'export-link:' + location.hash.slice(1);
const stored = await chrome.storage.session.get(key);
const cached = sessionStorage.getItem(key);
const payload = stored[key] ?? (cached?.startsWith('[') ? JSON.parse(cached) : cached);
if (stored[key]) {
  sessionStorage.setItem(key, typeof payload === 'string' ? payload : JSON.stringify(payload));
  await chrome.storage.session.remove(key);
}
const names = { 'codex:': 'ChatGPT', 'claude:': 'Claude Code', 'cursor:': 'Cursor' };
if (Array.isArray(payload) && payload.length && payload.every(entry =>
  typeof entry.label === 'string' && URL.canParse(entry.link) && new URL(entry.link).protocol === 'codex:')) {
  const style = document.createElement('style');
  style.textContent = codexQueueStyles;
  document.head.append(style);
  document.querySelector('#title').textContent = payload.length + ' chats en ChatGPT';
  document.querySelector('#info').textContent = codexQueueInstructions;
  const first = renderCodexQueue(document.querySelector('#launch-queue'), payload);
  if (!cached) first.click();
} else if (typeof payload === 'string' && URL.canParse(payload) && Object.hasOwn(names, new URL(payload).protocol)) {
  const url = new URL(payload);
  const name = url.protocol === 'claude:' && url.hostname === 'cowork' ? 'Claude Cowork' : names[url.protocol];
  document.querySelector('#title').textContent = 'Abrir chat en ' + name;
  document.querySelector('#info').textContent = 'Si Chrome pide confirmación, elegí abrir ' + name + '.';
  const launch = document.querySelector('#launch');
  launch.href = payload;
  launch.hidden = false;
  launch.click();
} else {
  notice(document.querySelector('#info'), 'Enlace no disponible', {
    kind: 'error', description: 'Volvé a Exportaciones y seleccioná el reporte.',
  });
}
