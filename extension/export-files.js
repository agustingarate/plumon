// FileSystemDirectoryHandle intentionally hides absolute paths. When opening a
// desktop agent, provide selected PNGs through Chrome's own downloads API.
import { getSetting, putSetting } from './db.js';

export async function allowExportFiles() {
  if (await chrome.permissions.contains({ permissions: ['downloads'] })) return;
  if (!await chrome.permissions.request({ permissions: ['downloads'] })) {
    throw new Error('Autorizá las descargas para que el agente pueda leer las capturas desde tu equipo.');
  }
}

async function downloadReady(id) {
  return new Promise((resolve, reject) => {
    let finished = false;
    const finish = error => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      chrome.downloads.onChanged.removeListener(changed);
      error ? reject(error) : resolve();
    };
    function changed(delta) {
      if (delta.id !== id) return;
      if (delta.state?.current === 'complete') finish();
      if (delta.state?.current === 'interrupted') finish(new Error('Chrome interrumpió el guardado de la exportación.'));
    }
    const timer = setTimeout(() => finish(new Error('La descarga sigue pendiente. Revisá las descargas de Chrome.')), 90000);
    chrome.downloads.onChanged.addListener(changed);
    chrome.downloads.search({ id }).then(([item]) => {
      if (!item || item.state === 'interrupted') finish(new Error('No se pudo guardar el archivo de exportación.'));
      else if (item.state === 'complete') finish();
    }, finish);
  });
}

export async function downloadExport(filename, blob, cacheKey) {
  if (cacheKey) {
    const previous = await getSetting(cacheKey);
    if (Number.isInteger(previous)) {
      const [item] = await chrome.downloads.search({ id: previous });
      if (item?.exists && item.state === 'complete') return item.filename;
    }
  }
  const url = URL.createObjectURL(await blob());
  try {
    const id = await chrome.downloads.download({ url, filename: 'Feedback visual/' + filename, saveAs: false, conflictAction: 'uniquify' });
    await downloadReady(id);
    const [item] = await chrome.downloads.search({ id });
    if (!item?.filename) throw new Error('Chrome no devolvió la ubicación del archivo exportado.');
    if (cacheKey) await putSetting(cacheKey, id);
    return item.filename;
  } finally { URL.revokeObjectURL(url); }
}
