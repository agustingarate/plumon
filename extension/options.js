import { notice } from './feedback.js';
import { mountOptions } from './options-view.js';
import { configureDraftList, deleteSelectedDrafts, loadDraftList, setDraftProject } from './drafts.js';
import { getLegacyDestination, withFolderLock, WRITE_PERMISSION } from './db.js';
import { assertIndexTarget, rebuildIndex } from './report.js';
import { isNative, openNativeFolder, queryFolderPermission, requestFolderPermission, withDestination } from './destination.js';
import { closeSession, forWeb, listProjects, projectFields, startSession, updateProject, webOrigin } from './projects.js';

configureDraftList(mountOptions(deleteSelectedDrafts), refreshProjects);

const select = document.querySelector('#project-select');
const projectForm = document.querySelector('#project-form');
const title = document.querySelector('#project-name');
const webs = document.querySelector('#project-webs');
const projectNotice = document.querySelector('#project-notice');
const choose = document.querySelector('#choose');
const legacy = document.querySelector('#legacy');
const authorize = document.querySelector('#authorize');
const openFolder = document.querySelector('#open-folder');
const rebuild = document.querySelector('#rebuild');
const folderName = document.querySelector('#folder-name');
const folderState = document.querySelector('#folder-state');
const folderNotice = document.querySelector('#folder-notice');
const sessionInfo = document.querySelector('#session-info');
const sessionState = document.querySelector('#session-state');
const sessionButton = document.querySelector('#toggle-session');
const version = chrome.runtime.getManifest().version;
const protocol = 8;
document.querySelector('#version').textContent = 'Versión ' + version;
const draftCount = document.querySelector('#draft-count');
const draftNotice = document.querySelector('#draft-notice');
let projects = [];
let selectedId = '';
let legacyFolder;
let pending = false;
let revision = 0;
let navigationOrigin = '';
try { navigationOrigin = webOrigin(new URLSearchParams(location.search).get('web') ?? ''); } catch {}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function send(type, fields) {
  const result = await chrome.runtime.sendMessage({ channel: 'feedback-visual', type, ...fields });
  if (!result?.ok) throw new Error(result?.error || 'La operación quedó pendiente. Probá de nuevo.');
  return result;
}

const currentProject = () => projects.find(project => project.id === selectedId);
const formFields = () => projectFields(title.value, webs.value);

function showFields(origin = '') {
  const project = currentProject();
  title.value = project?.name ?? '';
  webs.value = project?.origins.join('\n') ?? origin;
}

async function refreshProject() {
  const token = ++revision;
  setDraftProject(projects, selectedId);
  const project = currentProject();
  for (const link of document.querySelectorAll('a[data-page]')) link.href = link.dataset.page + '?project=' + encodeURIComponent(project?.id || '');
  const destination = project?.destination;
  const native = isNative(destination);
  folderName.textContent = destination?.name || 'Sin configurar';
  if (!destination) folderState.textContent = 'Elegí dónde guardar los reportes de estas webs.';
  else if (native) folderState.textContent = 'Carpeta guardada en una versión anterior.';
  else folderState.textContent = 'Comprobando el permiso de escritura…';
  choose.textContent = destination ? 'Cambiar carpeta' : 'Elegir carpeta';
  choose.disabled = pending;
  legacy.hidden = !legacyFolder || Boolean(destination);
  authorize.hidden = true;
  authorize.disabled = pending;
  openFolder.disabled = pending || !destination;
  rebuild.disabled = pending || !native;
  sessionInfo.hidden = !project;
  sessionButton.textContent = project?.session ? 'Finalizar sesión' : 'Activar sesión';
  const state = project?.session ? 'active' : project?.sessionEndedAt ? 'finished' : 'idle';
  sessionState.dataset.sessionState = state;
  sessionState.textContent = { active: 'Sesión activa', finished: 'Sesión finalizada', idle: 'Sin sesión activa' }[state];
  sessionState.title = project?.session ? 'Desde ' + formatDate(project.session.startedAt.iso) :
    project?.sessionEndedAt ? 'Desde ' + formatDate(project.sessionEndedAt.iso) : '';
  if (!destination || native) return;

  const permission = await queryFolderPermission(destination, WRITE_PERMISSION);
  if (token !== revision || pending) return;
  if (permission === 'granted') folderState.textContent = 'Escritura autorizada.';
  else if (permission) folderState.textContent = 'Chrome pide autorizar la escritura.';
  else folderState.textContent = 'No se pudo comprobar el permiso. Autorizá la escritura o volvé a elegir la carpeta.';
  authorize.hidden = permission === 'granted';
  rebuild.disabled = permission !== 'granted';
}

function formatDate(iso) {
  return iso.slice(0, 16).replace('T', ' ');
}

async function refreshProjects() {
  projects = await listProjects();
  const options = projects.toSorted((a, b) => a.name.localeCompare(b.name)).map(project => {
    const option = element('option', project.name);
    option.value = project.id;
    return option;
  });
  select.replaceChildren(element('option', '＋ Agregar proyecto'), ...options);
  select.options[0].value = '';
  select.value = selectedId;
  await refreshProject();
}

select.addEventListener('change', () => {
  selectedId = select.value;
  history.replaceState(null, '', selectedId ? 'options.html?project=' + encodeURIComponent(selectedId) : 'options.html?new=1');
  showFields();
  if (!selectedId) title.focus();
  notice(projectNotice, '');
  notice(folderNotice);
  notice(draftNotice);
  void refreshProject();
});

async function action(target, operation) {
  if (pending) return;
  pending = true;
  const controls = [select, title, webs, document.querySelector('#save-project'),
    choose, legacy, authorize, openFolder, rebuild, sessionButton];
  for (const control of controls) control.disabled = true;
  notice(target, '');
  try {
    await operation();
  } catch (error) {
    if (error.name !== 'AbortError') {
      const message = error.name === 'NativeHostError' ? 'No se pudo acceder al destino anterior. Usá Cambiar carpeta para seleccionarlo en Chrome.' :
        error.message || 'Chrome no pudo completar la operación en esa carpeta.';
      notice(target, 'No se pudo completar la operación', { kind: 'error', description: message });
    }
  } finally {
    pending = false;
    for (const control of controls) control.disabled = false;
    try { await refreshProjects(); } catch {
      notice(target, 'Configuración no disponible', { kind: 'error', description: 'Volvé a abrir esta página.' });
    }
  }
}

async function setProject(fields, destination) {
  const project = await updateProject(selectedId, fields, destination);
  selectedId = project.id;
  history.replaceState(null, '', 'options.html?project=' + encodeURIComponent(selectedId));
  projects = await listProjects();
  showFields();
}

projectForm.addEventListener('submit', event => {
  event.preventDefault();
  void action(projectNotice, async () => {
    await setProject(formFields());
    notice(projectNotice, 'Proyecto guardado', { kind: 'success', description: currentProject().name });
  });
});
projectForm.addEventListener('input', () => notice(projectNotice));

choose.addEventListener('click', () => {
  void action(folderNotice, async () => {
    const fields = formFields();
    const selected = await showDirectoryPicker({ mode: 'readwrite', id: 'feedback-visual' });
    if (await queryFolderPermission(selected, WRITE_PERMISSION) !== 'granted') {
      await setProject(fields, selected);
      notice(folderNotice, 'Falta autorizar la escritura', { description: 'Autorizá la carpeta elegida para guardar reportes.' });
      return;
    }
    await withFolderLock(() => assertIndexTarget(selected));
    await setProject(fields, selected);
    const total = await withFolderLock(() => rebuildIndex(selected));
    notice(folderNotice, 'Carpeta lista', { kind: 'success', description: indexMessage(total) });
  });
});

legacy.addEventListener('click', () => {
  void action(folderNotice, async () => {
    await setProject(formFields(), legacyFolder);
    notice(folderNotice, 'Carpeta anterior asignada', { kind: 'success', description: legacyFolder.name });
  });
});

authorize.addEventListener('click', () => {
  void action(folderNotice, async () => {
    const permission = await requestFolderPermission(currentProject().destination, WRITE_PERMISSION);
    if (!permission) throw new Error('Chrome no respondió. Volvé a elegir la carpeta desde Cambiar carpeta.');
    if (permission === 'granted') notice(folderNotice, 'Escritura autorizada', { kind: 'success', description: 'Ya podés guardar reportes en esta carpeta.' });
    else notice(folderNotice, 'Escritura pendiente', { kind: 'error', description: 'Chrome todavía no autorizó la escritura.' });
  });
});

openFolder.addEventListener('click', () => {
  const destination = currentProject()?.destination;
  if (!destination || pending) return;
  void action(folderNotice, async () => {
    if (isNative(destination)) {
      await openNativeFolder(destination);
      return;
    }
    await showDirectoryPicker({ startIn: destination, mode: 'read', id: 'feedback-open-folder' });
  });
});

function indexMessage(total) {
  return 'Índices actualizados con ' + total + (total === 1 ? ' reporte.' : ' reportes.');
}

rebuild.addEventListener('click', () => {
  void action(folderNotice, async () => {
    const total = await withFolderLock(() => withDestination(currentProject().destination, rebuildIndex));
    notice(folderNotice, 'Lista de reportes actualizada', { kind: 'success', description: indexMessage(total) });
  });
});

sessionButton.addEventListener('click', () => {
  void action(folderNotice, async () => {
    const project = currentProject();
    if (!project) return;
    if (project.session) {
      await closeSession(project.origins[0], project.session.id);
      notice(folderNotice, 'Sesión finalizada', { kind: 'success' });
    } else {
      await startSession(project.origins[0]);
      notice(folderNotice, 'Sesión activada', { kind: 'success' });
    }
  });
});

async function checkRuntime() {
  try {
    const worker = await send('health');
    if (worker.protocol === protocol) return true;
  } catch {}
  notice(document.querySelector('#reload-notice'), 'Recargá la extensión', {
    kind: 'error',
    description: 'Chrome tiene cargada la versión ' + version +
      '. Recargá Feedback visual en chrome://extensions y después actualizá la web.',
  });
  return false;
}

if (await checkRuntime()) {
  for (const section of document.querySelectorAll('[data-ready]')) section.hidden = false;
  await loadOptions();
}

async function loadOptions() {
  try {
    [projects, legacyFolder] = await Promise.all([listProjects(), getLegacyDestination()]);
    const query = new URLSearchParams(location.search);
    selectedId = query.has('new') ? '' : (navigationOrigin ? forWeb(projects, navigationOrigin) :
      query.has('project') ? projects.find(project => project.id === query.get('project')) : projects[0])?.id ?? '';
    showFields(navigationOrigin);
    await refreshProjects();
    if (query.has('new')) title.focus();
    await loadDraftList();
  } catch {
    notice(folderNotice, 'Almacenamiento no disponible', { kind: 'error', description: 'No se pudo leer el almacenamiento local de Feedback visual.' });
    draftCount.textContent = 'No se pudo cargar la lista de borradores.';
  }
}
