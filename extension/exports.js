import { allowExportFiles, downloadExport } from './export-files.js';
import { notice } from './feedback.js';
import { mountExports } from './options-view.js';
import { fillClassification, projectChoices, readClassification } from './classification.js';
import { withFolderLock, WRITE_PERMISSION } from './db.js';
import { listProjects } from './projects.js';
import { agentOperation, isNative, queryFolderPermission, requestFolderPermission, withDestination } from './destination.js';
import { historyParts, pageCapture, projectReports, updateClassification } from './report.js';
import { setupExport } from './export-controls.js';

mountExports();
const source = document.querySelector('#project-select');
const state = document.querySelector('#state');
const grant = document.querySelector('#grant');

const params = new URLSearchParams(location.hash.slice(1));
const projectId = params.get('project') || new URLSearchParams(location.search).get('project');
const request = params.has('ids') ? { ...Object.fromEntries(params), ids: params.get('ids').split(',') } : null;

async function load(project) {
  const dest = project.destination;
  if (!isNative(dest) && await queryFolderPermission(dest, { mode: 'read' }) !== 'granted') {
    notice(state, 'Autorizá la lectura de la carpeta', { description: 'Chrome necesita permiso para mostrar los reportes.' });
    grant.hidden = false;
    grant.onclick = async () => {
      try {
        if (await requestFolderPermission(dest, { mode: 'read' }) === 'granted') location.reload();
        else notice(state, 'Lectura pendiente', { kind: 'error', description: 'Autorizá la carpeta para ver los reportes.' });
      }
      catch (error) { notice(state, 'No se pudieron cargar los reportes', { kind: 'error', description: error.message }); }
    };
    return;
  }
  const token = isNative(dest) ? dest : project.folderLink;
  const records = await withDestination(dest, folder => projectReports(folder, project.id));
  const { body, styles } = historyParts(records, { projectId: project.id, paletteProject: project, settings: true });
  const style = document.createElement('style');
  style.textContent = styles;
  document.head.append(style);
  const history = document.querySelector('#history');
  history.innerHTML = body;

  const recordsById = new Map(records.map(record => [record.id, record]));
  const dialog = document.querySelector('#classification-dialog');
  const form = document.querySelector('#classification-form');
  const feedback = document.querySelector('#classification-notice');
  let editing;
  history.addEventListener('click', event => {
    const button = event.target.closest('[data-classify]');
    if (!button) return;
    editing = recordsById.get(button.closest('.report').dataset.id);
    fillClassification(form, projectChoices(project), editing.classification);
    document.querySelector('#classification-comment').textContent = editing.comment;
    notice(feedback);
    dialog.showModal();
  });
  document.querySelector('#classification-cancel').onclick = () => dialog.close();
  dialog.addEventListener('cancel', event => { if (form.inert) event.preventDefault(); });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (form.inert) return;
    form.inert = true;
    try {
      if (!isNative(dest) && await requestFolderPermission(dest, WRITE_PERMISSION) !== 'granted') {
        throw new Error('Autorizá la escritura en la carpeta del proyecto para guardar la clasificación.');
      }
      const values = readClassification(form);
      await withFolderLock(() => withDestination(dest, folder => updateClassification(folder, project.id, editing, values, project)));
      location.replace('exports.html?project=' + encodeURIComponent(project.id));
    } catch (error) {
      if (error.record) editing = error.record;
      notice(feedback, 'No se pudo completar el guardado', { kind: 'error', description: error.message });
    } finally { form.inert = false; }
  });
  const capture = record => withDestination(dest, folder =>
    pageCapture(folder, project.id, record.url, record.id, record.relativePath));
  const imageURLs = new Map();
  function imageURL(record) {
    if (!imageURLs.has(record.id)) {
      imageURLs.set(record.id, capture(record).then(blob => URL.createObjectURL(blob)).catch(error => {
        imageURLs.delete(record.id);
        throw error;
      }));
    }
    return imageURLs.get(record.id);
  }
  history.addEventListener('click', async event => {
    const control = event.target.closest('button[data-capture]');
    if (!control) return;
    const record = recordsById.get(control.closest('.report').dataset.id);
    try { await chrome.tabs.create({ url: await imageURL(record) }); }
    catch (error) { notice(state, 'No se pudo abrir la captura', { kind: 'error', description: error.message }); }
  });
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      const record = recordsById.get(target.dataset.preview);
      if (!record) continue;
      imageURL(record).then(url => { target.src = url; }).catch(() => { target.alt = 'Captura no disponible'; });
    }
  });
  let root = request?.root || '';
  // A previously configured helper is optional for a Chrome-selected folder.
  if (!root && token && await chrome.permissions.contains({ permissions: ['nativeMessaging'] })) {
    try { root = await agentOperation('destination-path', { destination: token.id }); } catch {}
  }
  const exported = new Map();
  setupExport({
    selection: request,
    choices: projectChoices(project),
    observePreview: image => { if (image) observer.observe(image); },
    usesDownloads: !root,
    async prepare(items) {
      if (root) return;
      await allowExportFiles();
      for (const item of items) {
        const record = recordsById.get(item.id);
        const path = await downloadExport(record.id + '/captura.png', () => capture(record),
          'export-png:' + project.id + ':' + record.id + ':' + record.date.iso);
        exported.set(item.id, path);
      }
    },
    context(item) {
      const record = recordsById.get(item.id);
      const prefix = (root || dest.name).replace(/[/\\]$/, '') + '/' + record.relativePath + '/';
      return { ...item, url: record.url, png: exported.get(item.id) || prefix + 'captura.png', markdown: root ? prefix + 'reporte.md' : '' };
    },
    async openChat(link) {
      const key = crypto.randomUUID();
      await chrome.storage.session.set({ ['export-link:' + key]: link });
      try { await chrome.tabs.create({ url: chrome.runtime.getURL('launch.html#' + key) }); }
      catch (error) { await chrome.storage.session.remove('export-link:' + key); throw error; }
    },
    async saveManifest(prompt) {
      await allowExportFiles();
      return downloadExport('seleccion-' + crypto.randomUUID() + '.md', () => new Blob([prompt], { type: 'text/markdown' }));
    },
  });
  for (const image of history.querySelectorAll('img[data-preview]')) observer.observe(image);
}

async function init() {
  const projects = await listProjects();
  source.replaceChildren(new Option('＋ Agregar proyecto', ''), ...projects.map(project => new Option(project.name, project.id)));
  source.onchange = () => location.assign(source.value ? 'exports.html?project=' + encodeURIComponent(source.value) : 'options.html?new=1');
  if (!projects.length) {
    source.prepend(new Option('Elegir proyecto', '__empty', true, true));
    source.options[0].disabled = true;
    state.textContent = 'Agregá un proyecto desde el selector para empezar a guardar reportes.';
    return;
  }
  const project = projects.find(item => item.id === projectId) || projects[0];
  source.value = project.id;
  for (const link of document.querySelectorAll('a[data-page]')) link.href = link.dataset.page + '?project=' + encodeURIComponent(project.id);
  if (request && projectId && project.id !== projectId) throw new Error('Este índice pertenece a otro proyecto. Elegí su carpeta en Configuración.');
  if (!project.destination) { state.textContent = 'Elegí una carpeta en Configuración para ver los reportes de este proyecto.'; return; }
  await load(project);
}
init().catch(error => notice(state, 'No se pudieron cargar los reportes', { kind: 'error', description: error.message }));
