export const codexQueueInstructions = 'Enviá cada prompt en ChatGPT antes de abrir el siguiente chat. Podés volver a esta lista en cualquier momento.';

export function renderCodexQueue(container, entries) {
  const list = document.createElement('ol');
  list.className = 'codex-queue';
  for (const [index, entry] of entries.entries()) {
    const item = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = entry.label;
    const link = document.createElement('a');
    link.href = entry.link;
    link.textContent = 'Abrir chat ' + (index + 1);
    item.append(label, link);
    list.append(item);
  }
  container.replaceChildren(list);
  return list.querySelector('a');
}

export const codexQueueStyles = `
.codex-queue{display:grid;width:100%;gap:.5rem;padding:0;margin:0;list-style:none}
.codex-queue li{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:.75rem;padding:.65rem .75rem;border:1px solid var(--border);border-radius:.5rem}
.codex-queue span{overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.codex-queue a{font-weight:500;text-decoration:underline;text-underline-offset:.18em}
`;
