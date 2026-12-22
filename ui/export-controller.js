import { mountProjectControls, mountSelection } from './export-fields.jsx';
import { classificationInputs, reportFields } from '../extension/classification.js';
import { notice } from '../extension/feedback.js';
import { agents, agentLink, exportPrompt, localPath, manifestPrompt } from './export-agents.js';
import { absolutePath, getProjectSource, readProjectSource } from '../extension/agent-projects.js';

export function setupExportDialog(host, scope, mountAgentMenu) {
  const rows = [...scope.querySelectorAll('.report')];
  const fold = text => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const search = scope.querySelector('#search');
  const sessions = [...scope.querySelectorAll('.session')];
  const rowText = rows.map(row => {
    const session = row.closest('.session');
    return fold([row.querySelector('.detail').textContent, session.dataset.title, row.dataset.id,
      row.querySelector('time').dateTime.replace('T', ' '), session.dataset.startedAt?.replace('T', ' ')].join(' '));
  });
  const bulk = scope.querySelector('[data-export=many]');
  const bulkTitle = bulk?.title;
  function setupFilters(container) {
    const inputs = classificationInputs(container);
    for (const input of inputs) {
      const key = input.dataset.classification;
      const values = new Set(host.choices?.[key] || []);
      for (const row of rows) {
        const value = row.dataset[key.toLowerCase()];
        if (value) values.add(value);
      }
      input.replaceChildren(new Option('Cualquier valor', ''), new Option('Sin asignar', '='),
        ...Array.from(values, value => new Option(value, '=' + value)));
    }
    return {
      inputs,
      matches: row => inputs.every(input => !input.value ||
        input.value === '=' + (row.dataset[input.dataset.classification.toLowerCase()] || '')),
    };
  }
  const listFilters = search ? setupFilters(scope.querySelector('#report-filters')) : null;
  const exportFilters = setupFilters(scope.querySelector('#export-filters'));
  let searchMatches = new Set();
  function filter() {
    const terms = fold(search.value.trim()).split(/\s+/).filter(Boolean);
    searchMatches = new Set(rows.filter((row, index) => terms.every(term => rowText[index].includes(term))));
    let count = 0;
    for (const row of rows) {
      row.hidden = !searchMatches.has(row) || !listFilters.matches(row);
      if (!row.hidden) count++;
    }
    for (const session of sessions) session.hidden = !session.querySelector('.report:not([hidden])');
    if (bulk) {
      const label = count === rows.length ? 'Exportar todos' : 'Exportar resultados';
      bulk.setAttribute('aria-label', label);
      bulk.title = bulkTitle.replace('Exportar todos', label);
      bulk.disabled = count === 0;
    }
    scope.querySelector('#count').textContent = count ? count + (count === 1 ? ' reporte' : ' reportes') :
      rows.length ? 'No hay coincidencias.' : 'Todavía no hay reportes.';
  }
  if (search) {
    for (const input of listFilters.inputs) input.addEventListener('change', filter);
    search.addEventListener('input', filter);
    filter();
  }

  const byId = id => scope.querySelector('#export-' + id);
  const dialog = byId('dialog');
  const list = byId('list');
  const agent = byId('agent');
  const mode = byId('mode');
  const task = byId('task');
  let repository = '';
  let preferredRepository = '';
  let handoffRepository = '';
  const figma = byId('figma');
  const open = byId('open');
  const copy = byId('copy');
  const message = byId('message');
  const reopen = byId('reopen');
  const options = [agent, mode, task, figma];
  const records = [];
  const groups = [];
  let selected = [];
  const history = scope.querySelector('[data-history]');
  const copyTarget = byId('copy-target');

  let projectRequest = 0;
  let sourceHandle;
  let temporarySource = false;
  let importedPaths = null;
  let dispatched = false;
  let preparedLink;
  let directory;
  let awaitingFolder = false;
  let busy = false;

  for (const [index, section] of sessions.entries()) {
    const group = { key: index, title: section.dataset.title, records: [] };
    for (const row of section.querySelectorAll('.report')) {
      const classification = Object.fromEntries(reportFields.map(({ key }) => [key, row.dataset[key.toLowerCase()]]));
      const item = { row, classification, comment: row.querySelector('.comment').textContent, id: row.dataset.id, session: group.title,
        image: row.querySelector('.thumb img').getAttribute('src'), target: row.dataset.target, viewport: row.dataset.viewport };
      group.records.push(item);
      records.push(item);
    }
    groups.push(group);
  }
  let chosen = new Set();
  const selectReports = host.report ? () => { selected = [host.report]; resetProgress(); } : mountSelection(list, groups, scope.querySelector('#session-meta') ? 'Toda la sesión' : 'Todo el proyecto',
    (items, ids) => { selected = items; chosen = ids; resetProgress(); }, host.observePreview);
  let inScope = () => true;
  const included = item => inScope(item) && exportFilters.matches(item.row);
  for (const input of exportFilters.inputs) input.addEventListener('change', () => selectReports(chosen, included));
  const showProjectControls = mountProjectControls(byId('project-menu'), byId('project-import'), path => {
    preferredRepository = path;
    projectChoices();
    remember();
    resetProgress();
  }, (source, handle, paths, remembered = true) => {
    if (source !== agent.value) return;
    projectRequest++;
    sourceHandle = handle;
    temporarySource = !remembered;
    importedPaths = handle ? paths : null;
    if (!handle) {
      preferredRepository = handoffRepository = '';
      remember();
    }
    projectChoices();
    resetProgress();
  }, host.manageProjects);

  function separate() {
    return selected.length > 1 && mode.value === 'separate';
  }

  function refresh() {
    byId('mode-field').hidden = selected.length < 2;
    byId('figma-field').hidden = task.value !== 'figma';
    byId('count').textContent = selected.length + (selected.length === 1 ? ' reporte seleccionado' : ' reportes seleccionados');
    byId('figma-alert').hidden = task.value !== 'figma';
    open.textContent = 'Abrir chat en ' + agents[agent.value];
    if (awaitingFolder) open.textContent = 'Elegir carpeta y guardar selección';
    open.disabled = busy || !selected.length || dispatched;
    copy.disabled = copyTarget.disabled = busy || !selected.length;
    copyTarget.parentElement.hidden = !separate();
  }

  function copyChoices() {
    const previous = copyTarget.value;
    const choices = [new Option('Todos', 'all'), ...selected.map((item, i) => new Option('Prompt ' + (i + 1), item.id))];
    copyTarget.replaceChildren(...choices);
    copyTarget.value = choices.some(item => item.value === previous) ? previous : 'all';
  }

  function projectChoices() {
    const paths = importedPaths ?? [];
    const choices = handoffRepository && !paths.includes(handoffRepository) ? [...paths, handoffRepository] : paths;
    repository = choices.includes(preferredRepository) ? preferredRepository : '';
    showProjectControls(agent.value, choices, repository, sourceHandle, importedPaths?.length ?? null);
  }

  async function loadProjects() {
    const token = ++projectRequest;
    if (host.loadProjects) {
      const paths = await host.loadProjects(agent.value).catch(() => []);
      if (token !== projectRequest) return;
      const before = repository;
      importedPaths = paths;
      projectChoices();
      if (repository !== before) resetProgress();
      return;
    }
    const handle = temporarySource ? sourceHandle : await getProjectSource(agent.value).catch(() => undefined);
    if (token !== projectRequest) return;
    let paths = null;
    try {
      if (handle && await handle.queryPermission({ mode: 'read' }) === 'granted') paths = await readProjectSource(handle);
    } catch {
      // The import panel offers a retry or lets the user choose a new source.
    }
    if (token !== projectRequest) return;
    const before = repository;
    sourceHandle = handle;
    importedPaths = paths;
    projectChoices();
    if (repository !== before) resetProgress();
  }

  function resetProgress() {
    dispatched = false;
    preparedLink = undefined;
    awaitingFolder = false;
    reopen.replaceChildren();
    notice(message);
    notice(byId('figma-notice'));
    refresh();
    copyChoices();
  }

  const settingsKey = 'feedback-visual:export:' + (history?.dataset.project || location.pathname);
  try {
    const settings = host.settings ?? JSON.parse(localStorage.getItem(settingsKey) || '{}');
    if (Object.hasOwn(agents, settings.agent)) agent.value = settings.agent;
    if (absolutePath(settings.repository)) preferredRepository = settings.repository;
    figma.value = settings.figma || '';
  } catch { /* Browser storage can be disabled for local files. */ }

  function remember() {
    try {
      const settings = { agent: agent.value, repository: preferredRepository, figma: figma.value.trim() };
      if (host.remember) void host.remember(settings).catch(() => {});
      else localStorage.setItem(settingsKey, JSON.stringify(settings));
    } catch { /* Export also works without preferences. */ }
  }

  projectChoices();
  selectReports(new Set());
  agent.addEventListener('change', () => {
    preferredRepository = handoffRepository = '';
    sourceHandle = undefined;
    temporarySource = false;
    importedPaths = null;
    projectChoices();
    void loadProjects();
    resetProgress();
  });
  for (const field of options) field.addEventListener('input', resetProgress);
  byId('close').onclick = () => dialog.close();
  function show(trigger, ids) {
    const row = trigger?.closest('.report') || (ids?.size === 1 ? records.find(item => ids.has(item.id))?.row : null);
    const single = host.report || (row && records.find(item => item.row === row));
    for (const [i, input] of exportFilters.inputs.entries()) {
      input.value = single || ids ? '' : listFilters.inputs[i].value;
    }
    inScope = single ? item => item === single : ids ? () => true : item => searchMatches.has(item.row);
    selectReports(ids || new Set(records.map(item => item.id)), included);
    byId('filters').hidden = Boolean(single);
    list.hidden = Boolean(single);
    byId('summary').hidden = !single;
    byId('summary').querySelector('blockquote').textContent = single?.comment || '';
    byId('title').textContent = single ? 'Exportar reporte' : 'Exportar reportes';
    resetProgress();
    if (!dialog.open) dialog.showModal();
    void loadProjects();
  }
  if (history) scope.addEventListener('click', event => {
    const trigger = event.target.closest('[data-export]');
    if (trigger) show(trigger);
  });


  function preferences() {
    let target = '';
    if (task.value === 'figma') {
      try {
        const url = new URL(figma.value);
        if (url.protocol !== 'https:' || !['www.figma.com', 'figma.com'].includes(url.hostname) ||
            !/^\/(design|file)\/[^/]+/.test(url.pathname) || !url.searchParams.get('node-id')) throw new Error();
        target = url.href;
      } catch { throw Object.assign(new Error('Pegá el enlace de la página de Figma que incluye node-id.'), { field: 'figma' }); }
    }
    return { repository, figma: target, separate: separate(), reportFolder: host.reportFolder };
  }

  function context(record) {
    if (host.context) return host.context(record);
    const png = new URL(record.row.querySelector('.thumb').href);
    return { ...record, url: record.row.querySelector('.url').textContent,
      png: localPath(png), markdown: localPath(new URL('reporte.md', png)) };
  }

  // A long selection travels as a file beside this index. Check its generation ID
  // before writing, so a similarly named directory cannot receive the manifest.
  async function localDirectory(mode) {
    if (!window.showDirectoryPicker) throw new Error('Para guardar una selección extensa, abrí este índice en Chrome o usá Copiar prompt.');
    const folder = directory || await window.showDirectoryPicker({ mode, id: 'feedback-export' });
    const expected = scope.querySelector('meta[name="feedback-index-id"]').content;
    let matches = false;
    try {
      const index = await (await folder.getFileHandle('index.html')).getFile();
      matches = (await index.slice(0, 8192).text()).includes('name="feedback-index-id" content="' + expected + '"');
    } catch { /* Explain an unmatched or moved index below. */ }
    if (!matches) {
      directory = undefined;
      throw new Error('Elegí la carpeta que contiene este index.html. Si el índice cambió, recargá la página.');
    }
    if (mode === 'readwrite' && folder.requestPermission &&
        await folder.requestPermission({ mode }) !== 'granted') throw new Error('Autorizá la escritura para guardar el Markdown.');
    directory = folder;
    return folder;
  }

  async function saveManifest(prompt) {
    if (host.saveManifest) return host.saveManifest(prompt);
    const folder = await localDirectory('readwrite');
    const name = 'seleccion-' + crypto.randomUUID() + '.md';
    const handle = await folder.getFileHandle(name, { create: true });
    const stream = await handle.createWritable();
    try {
      await stream.write(prompt);
      await stream.close();
    } catch (error) {
      await stream.abort().catch(() => {});
      throw error;
    }
    return localPath(new URL(name, location.href));
  }

  async function copySelection() {
    if (busy || !selected.length) return;
    try {
      const report = separate() && selected.find(item => item.id === copyTarget.value);
      const items = report ? [report] : selected;
      const prefs = preferences();
      busy = true;
      refresh();
      const prompt = exportPrompt(items.map(context), prefs);
      if (host.copy) await host.copy(prompt);
      else await navigator.clipboard.writeText(prompt);
      notice(message, 'Prompt copiado', { kind: 'success', description: 'Pegalo en el chat de ' + agents[agent.value] + '.' });
      remember();
    } catch (error) { showError(error); }
    finally { busy = false; refresh(); }
  }

  function handoff(prefs) {
    const target = history.dataset.exports;
    if (!target) return false;
    const url = new URL(target);
    url.hash = new URLSearchParams({ project: history.dataset.project,
      ids: selected.map(item => item.id).join(','), agent: agent.value, mode: mode.value,
      root: localPath(new URL(scope.querySelector('#session-meta') ? '../' : './', location.href)),
      repo: prefs.repository, figma: prefs.figma }).toString();
    location.assign(url.href);
    return true;
  }

  function showError(error) {
    const target = error.field === 'figma' ? byId('figma-notice') : message;
    if (error.name === 'AbortError') notice(target, 'Exportación cancelada');
    else notice(target, error.field === 'figma' ? 'Enlace de Figma incompleto' : 'No se pudo exportar', {
      kind: 'error', description: error.message,
    });
    if (error.field === 'figma') figma.focus();
  }

  async function launch() {
    if (busy || !selected.length) return;
    try {
      const prefs = preferences();
      remember();
      busy = true;
      dialog.setAttribute('aria-busy', 'true');
      refresh();
      let link = preparedLink;
      if (!link) {
        const reports = selected.map(context);
        const prompt = exportPrompt(reports, prefs);
        const files = reports.map(record => record.png).filter(absolutePath);
        link = agentLink(agent.value, prompt, prefs.repository, files);
        if (link.length > 10000) {
          if (!host.saveManifest && !awaitingFolder && !directory) {
            awaitingFolder = true;
            notice(message, 'La selección se guardará en Markdown', { description: 'Elegí la carpeta del índice para guardar el archivo.' });
            return;
          }
          dialog.inert = true;
          const path = await saveManifest(prompt);
          const reference = manifestPrompt(path, prefs.separate, prefs.reportFolder);
          link = agentLink(agent.value, reference, prefs.repository, files);
          if (link.length > 10000) link = agentLink(agent.value, reference, prefs.repository);
          if (link.length > 10000) throw new Error('La ruta de la selección es demasiado larga para el enlace. Usá Copiar para llevar toda la selección al chat.');
          preparedLink = link;
          awaitingFolder = false;
          notice(message, 'Selección guardada', { kind: 'success', description: 'Elegí Abrir para continuar.' });
          return;
        }
      }
      if (host.openChat && !navigator.userActivation.isActive) {
        await host.openChat(link);
      } else {
        const retry = document.createElement('a');
        retry.href = link;
        retry.textContent = 'Volver a abrir el chat';
        reopen.replaceChildren(retry);
        dialog.inert = false;
        retry.click();
      }
      dispatched = true;
      notice(message, 'Apertura solicitada', {
        kind: 'success', description: 'Chrome recibió la solicitud para abrir el chat.',
      });
    } catch (error) {
      showError(error);
    } finally {
      busy = false;
      dialog.inert = false;
      dialog.removeAttribute('aria-busy');
      refresh();
    }
  }
  open.onclick = launch;
  copy.onclick = copySelection;
  byId('advanced')?.addEventListener('click', () => {
    try { handoff(preferences()); } catch (error) { showError(error); }
  });
  byId('advanced').hidden = !history?.dataset.exports;
  if (host.selection) {
    const request = host.selection;
    if (Object.hasOwn(agents, request.agent)) agent.value = request.agent;
    mode.value = request.mode === 'separate' ? 'separate' : 'together';
    if (request.figma) { task.value = 'figma'; figma.value = request.figma; }
    preferredRepository = handoffRepository = absolutePath(request.repo) ? request.repo : '';
    projectChoices();
    const trigger = scope.querySelector('[data-export=many]');
    if (trigger) {
      show(trigger, new Set(request.ids));
      const missing = new Set(request.ids).size - selected.length;
      if (missing) notice(message, 'Faltan reportes en la selección', {
        kind: 'error', description: 'Ya no se encontraron ' + missing + ' de los reportes solicitados. Revisá la selección.',
      });
    }
  }
  if (host.report) show();
  const unmountAgent = mountAgentMenu(byId('agent-menu'), agent);
  return {
    reloadProjects: loadProjects,
    destroy() {
      projectRequest++;
      selectReports.unmount?.();
      showProjectControls.unmount();
      unmountAgent();
    },
  };
}
