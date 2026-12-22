import {
  getDraft, putDraft, removeDraft, withDraftLock, withFolderLock,
  REPORT_ID, WRITE_PERMISSION,
} from './db.js';
import { assertIndexTarget, COMMENT_LIMIT, exportReportData, locateReport, pageCapture, pageReports, pngDimensions, publicUrl, publishReport, zonedDate } from './report.js';
import { isNative, queryFolderPermission, withDestination } from './destination.js';
import { closeSession, forWeb, listProjects, publicProject, sessionForSave, startSession, webOrigin } from './projects.js';
import { reportFields } from './classification.js';
import { reportFolderName } from './names.js';
import { imageWithComment, previewDataUrl } from './image-note.js';
import { getProjectSource, readProjectSource } from './agent-projects.js';
import { destinationPath, openExportChat, writeManifest } from './export-destination.js';

const channel = 'feedback-visual';
const protocol = 9;
const optionsUrl = chrome.runtime.getURL('options.html');
const captures = new Map();
let nextCaptureAt = 0;

function invalidate(predicate) {
  for (const job of captures.values()) {
    if (predicate(job)) job.invalid = true;
  }
}

chrome.tabs.onActivated.addListener(({ windowId }) => invalidate(job => job.windowId === windowId));
chrome.tabs.onZoomChange.addListener(({ tabId }) => invalidate(job => job.tabId === tabId));
const pausedKey = tabId => 'paused-panel-' + tabId;
chrome.tabs.onRemoved.addListener(tabId => {
  invalidate(job => job.tabId === tabId);
  void chrome.storage.session.remove(pausedKey(tabId));
});
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url || info.status === 'loading') invalidate(job => job.tabId === tabId);
  if (info.status === 'complete') void restorePaused(tab).catch(() => {});
});
chrome.windows.onFocusChanged.addListener(windowId => invalidate(job => job.windowId !== windowId));

async function openPanel(tabId, type, paused) {
  const response = await fetch(chrome.runtime.getURL('shadcn.css'));
  if (!response.ok) throw new Error('No se pudieron leer los estilos del panel.');
  const uiCss = await response.text();
  const [frame] = await chrome.scripting.executeScript({ target: { tabId }, files: ['picker.js'] });
  if (paused && !(await chrome.storage.session.get(pausedKey(tabId)))[pausedKey(tabId)]) return;
  await chrome.tabs.sendMessage(tabId, { channel, type, protocol, uiCss, paused }, { documentId: frame.documentId });
}

async function restorePaused(tab) {
  const key = pausedKey(tab.id);
  const state = (await chrome.storage.session.get(key))[key];
  if (!state) return;
  if (!tab.url || new URL(tab.url).origin !== state.origin) {
    await chrome.storage.session.remove(key);
    return;
  }
  await openPanel(tab.id, 'restore-paused', state);
}

chrome.action.onClicked.addListener(async tab => {
  if (!tab.id) return;
  try {
    publicUrl(tab.url);
    await chrome.storage.session.remove(pausedKey(tab.id));
    await openPanel(tab.id, 'activate');
  } catch {
    await Promise.allSettled([
      chrome.action.setBadgeText({ tabId: tab.id, text: '!' }),
      chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: '#9b352a' }),
      chrome.action.setTitle({ tabId: tab.id, title: 'Abrí una página HTTP o HTTPS y volvé a activar Plumon.' }),
    ]);
  }
});

function fail(message, code = 'error') {
  throw Object.assign(new Error(message), { code });
}

async function visibleJob(job) {
  if (job.invalid) fail('La pestaña o el zoom cambió durante la captura. Volvé a marcar.', 'capture-changed');
  const [{ active, url, windowId }, window, zoom] = await Promise.all([
    chrome.tabs.get(job.tabId), chrome.windows.get(job.windowId), chrome.tabs.getZoom(job.tabId),
  ]);
  if (job.invalid || !active || !window.focused || windowId !== job.windowId || zoom !== job.zoom || url !== job.url) {
    fail('La pestaña o el zoom cambió durante la captura. Volvé a marcar.', 'capture-changed');
  }
}

async function browserDetails() {
  const userAgent = navigator.userAgent;
  const hints = navigator.userAgentData;
  let entropy;
  try { entropy = await hints?.getHighEntropyValues(['fullVersionList', 'platformVersion']); } catch {}
  const chromeBrand = entropy?.fullVersionList?.find(item => item.brand === 'Google Chrome') ||
    entropy?.fullVersionList?.find(item => item.brand === 'Chromium');
  const lowEntropyBrand = hints?.brands?.find(item => item.brand === 'Google Chrome') ||
    hints?.brands?.find(item => item.brand === 'Chromium');
  const version = chromeBrand?.version || lowEntropyBrand?.version || userAgent.match(/Chrome\/([\d.]+)/)?.[1];
  const name = chromeBrand?.brand || lowEntropyBrand?.brand || 'Chrome';
  const platform = hints?.platform || (/(?:Windows|Mac OS X|Chrome OS|CrOS|Linux|Android)/.exec(userAgent)?.[0] ?? 'Desconocido');
  const os = { name: platform };
  if (entropy?.platformVersion) os.version = entropy.platformVersion;
  return { browser: { name, ...(version && { version }), source: version && chromeBrand ? 'UA Client Hints (fullVersionList)' :
    lowEntropyBrand ? 'UA Client Hints (brands)' : 'User-Agent' }, os };
}

async function verifyPage(job) {
  try {
    return await chrome.tabs.sendMessage(job.tabId, {
      channel, type: 'verify', token: job.token,
    }, { documentId: job.documentId });
  } catch {
    fail('La página cambió durante la captura. Volvé a marcar.', 'capture-changed');
  }
}

async function capture(message, sender) {
  const tab = sender.tab;
  if (!sender.documentId || !message.snapshot || !tab.url || !REPORT_ID.test(message.token)) {
    fail('La página ya no está disponible. Volvé a marcar.');
  }
  if (captures.has(tab.windowId)) fail('Hay otra captura en curso en esta ventana. Volvé a marcar.');
  const { snapshot, token } = message;
  const location = publicUrl(tab.url);
  const startedAt = zonedDate();
  const job = { token, tabId: tab.id, windowId: tab.windowId, url: tab.url, documentId: sender.documentId };
  captures.set(job.windowId, job);
  try {
    job.zoom = await chrome.tabs.getZoom(tab.id);
    await visibleJob(job);
    const delay = nextCaptureAt - Date.now();
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
    await visibleJob(job);
    if (!(await verifyPage(job))) fail('La marca cambió de lugar. Volvé a marcar.', 'capture-changed');
    await visibleJob(job);
    nextCaptureAt = Date.now() + 550;
    const dataUrl = await chrome.tabs.captureVisibleTab(job.windowId, { format: 'png' });
    await visibleJob(job);
    if (!(await verifyPage(job))) fail('La marca cambió de lugar. Volvé a marcar.', 'capture-changed');
    await visibleJob(job);
    const png = await (await fetch(dataUrl)).blob();
    const dimensions = await pngDimensions(png);
    const environment = await browserDetails();
    const visible = snapshot.viewport;
    const visualScale = snapshot.scale.visualViewport;
    const id = crypto.randomUUID();
    const details = {
      ...location, date: startedAt, ...environment,
      selection: snapshot.selection, screen: snapshot.screen, viewport: snapshot.viewport,
      scale: {
        ...snapshot.scale,
        browserZoom: job.zoom,
        pngPerCssPixelX: dimensions.width / Math.max(visible.width, visible.layoutWidth / visualScale),
        pngPerCssPixelY: dimensions.height / Math.max(visible.height, visible.layoutHeight / visualScale),
      },
      png: dimensions,
      privacy: { maskedFormAreas: snapshot.maskedFormAreas },
      ...(snapshot.build && snapshot.selection.kind !== 'area' && { build: snapshot.build }),
    };
    await putDraft({ id, ownerDocument: job.documentId, details, png, comment: '' });
    return { id, dataUrl };
  } finally {
    captures.delete(job.windowId);
  }
}

function validComment(comment) {
  if (typeof comment !== 'string' || comment.length > COMMENT_LIMIT) fail('El comentario admite hasta 4.000 caracteres.');
  return comment;
}

async function getOwnedDraft(id, sender, fromOptions) {
  if (!REPORT_ID.test(String(id))) fail('El borrador no está disponible.');
  const draft = await getDraft(id);
  if (!draft || (!fromOptions && draft.ownerDocument !== sender.documentId)) fail('El borrador ya no está disponible.');
  return draft;
}

async function writeDraft(draft) {
  const origin = webOrigin(draft.details.url);
  let project = forWeb(await listProjects(), origin);
  const folder = draft.destination || project?.destination;
  if (!folder) fail('Elegí una carpeta para esta web desde Configuración. El borrador sigue disponible.', 'destination-missing');
  if (!isNative(folder)) {
    const permission = await queryFolderPermission(folder, WRITE_PERMISSION);
    if (permission !== 'granted') {
      const recovery = draft.destination ? 'desde Borradores' : 'en Configuración';
      fail('Revisá el permiso de la carpeta ' + recovery + '. El borrador sigue disponible.', 'destination-permission');
    }
  }

  try {
    const image = await imageWithComment(draft.png, draft.comment);
    await withDestination(folder, async directory => {
      await assertIndexTarget(directory);
      if (!draft.destination) {
        project = await sessionForSave(origin);
        // Keep the exact destination, session and name if a filesystem step fails.
        draft.destination = folder;
        draft.placement = {
          project: { id: project.id, name: project.name },
          session: project.session,
          reportDirectory: reportFolderName(draft.comment, draft.id),
        };
        await putDraft(draft);
      }
      const details = { ...draft.details, png: image.png, viewportPng: image.viewportPng, commentArea: image.commentArea };
      if (draft.placement) {
        details.project = draft.placement.project;
        details.session = draft.placement.session;
      }
      const paletteProject = details.project?.id && details.project.id !== project?.id
        ? (await listProjects()).find(item => item.id === details.project.id) : project;
      await publishReport(directory, { ...draft, details, png: image.blob }, paletteProject, async report => {
        draft.confirmed = { comment: report.comment, classification: report.classification || {} };
        draft.comment = report.comment;
        draft.details.classification = report.classification || {};
        await putDraft(draft);
      });
      await removeDraft(draft.id);
    });
  } catch (error) {
    const messages = {
      QuotaExceededError: 'No hay espacio disponible o el PNG supera el límite de escritura.',
      NotAllowedError: 'Chrome bloqueó la escritura.',
      IndexConflictError: 'La carpeta ya tiene otro index.html. Elegí una carpeta dedicada.',
      NativeHostError: 'No se pudo acceder al destino guardado por una versión anterior.',
      NotFoundError: 'Chrome no encuentra la carpeta o uno de sus archivos.',
      ImageTooLargeError: error.message,
    };
    const reason = messages[error.name] ?? 'No se pudo completar la escritura o actualizar el índice.';
    throw Object.assign(new Error(draft.confirmed
      ? 'El reporte está confirmado. Reintentá para actualizar el índice; el comentario y la clasificación ya están guardados.'
      : reason + ' El borrador sigue disponible para reintentar.'), { code: 'write-error', confirmed: draft.confirmed });
  }
  const relativePath = draft.placement ? draft.placement.session.directory + '/' + draft.placement.reportDirectory : draft.id;
  return { folder: folder.name, relativePath, project: publicProject(project) };
}

async function draftAction(message, sender, fromOptions) {
  if (!REPORT_ID.test(String(message.id))) fail('El borrador no está disponible.');
  return withDraftLock(message.id, async () => {
    if (message.type === 'discard' && fromOptions) {
      await removeDraft(message.id);
      return {};
    }
    const draft = await getOwnedDraft(message.id, sender, fromOptions);
    if (message.type === 'discard') {
      if (draft.destination) fail('Este borrador tiene un guardado iniciado. Podés reintentar desde Borradores.');
      await removeDraft(draft.id);
      return {};
    }
    if (!draft.confirmed && message.classification !== undefined) {
      const classification = {};
      for (const { key } of reportFields) {
        const value = message.classification?.[key];
        if (value == null || value === '') continue;
        if (typeof value !== 'string' || value.length > 80 || /[\r\n]/.test(value)) fail('Opción de clasificación inválida.');
        classification[key] = value;
      }
      draft.details.classification = classification;
    }
    if (!draft.confirmed) draft.comment = validComment(message.comment);
    await putDraft(draft);
    if (message.type === 'edit') return { confirmed: draft.confirmed };
    if (!draft.comment.trim()) fail('Escribí un comentario para guardar.');
    return withFolderLock(() => writeDraft(draft));
  });
}

async function reportExport(message, sender) {
  const { url } = publicUrl(sender.tab.url);
  const project = forWeb(await listProjects(), webOrigin(url));
  const dest = project?.destination;
  if (!dest) fail('El reporte ya no está disponible en esta página.', 'report-missing');
  let report;
  try {
    ({ report } = await withDestination(dest, folder => locateReport(folder, project.id, url, message.id, message.path)));
  } catch { fail('No se pudo leer el reporte. Revisá el acceso a la carpeta en Configuración.', 'history-read'); }

  if (message.type === 'export-project-import') {
    const params = new URLSearchParams({ project: project.id, ids: report.id, agent: message.agent, import: '1' });
    await chrome.tabs.create({ url: chrome.runtime.getURL('exports.html') + '#' + params });
    return {};
  }
  const root = await destinationPath(project);
  if (message.type === 'export-manifest') {
    if (typeof message.prompt !== 'string' || message.prompt.length > 64 * 1024) fail('La selección supera el tamaño permitido.', 'export-size');
    if (!isNative(dest) && await queryFolderPermission(dest, WRITE_PERMISSION) !== 'granted') {
      fail('Autorizá la escritura en Configuración para guardar la selección.', 'destination-permission');
    }
    return { path: await writeManifest(dest, root || dest.name, message.prompt) };
  }
  return { report: exportReportData(report), projectId: project.id, root, folderName: dest.name };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message?.channel !== channel) return false;
  const fromOptions = [optionsUrl, chrome.runtime.getURL('drafts.html')].includes(sender.url?.split(/[?#]/, 1)[0]);
  if (!fromOptions && sender.frameId !== 0) return false;

  const handle = async () => {
    if (message.type === 'health' && fromOptions) return { protocol };
    if (message.type === 'capture' && !fromOptions) return capture(message, sender);
    if (message.type === 'paused-panel' && !fromOptions) {
      const key = pausedKey(sender.tab.id);
      if (message.state) {
        await chrome.storage.session.set({ [key]: { ...message.state, origin: webOrigin(sender.url) } });
      } else await chrome.storage.session.remove(key);
      return {};
    }
    if (!fromOptions && ['share-report', 'export-manifest', 'export-project-import'].includes(message.type)) {
      return reportExport(message, sender);
    }
    if (!fromOptions && message.type === 'export-projects') {
      if (!['codex', 'cursor', 'claude', 'cowork'].includes(message.agent)) return { paths: [] };
      const source = await getProjectSource(message.agent);
      if (!source || await queryFolderPermission(source, { mode: 'read' }) !== 'granted') return { paths: [] };
      return { paths: await readProjectSource(source) };
    }
    if (!fromOptions && message.type === 'open-export-chat') {
      const link = typeof message.link === 'string' && message.link.length <= 10000 && URL.canParse(message.link) && new URL(message.link);
      if (!link || !['codex://new', 'claude://cowork/new', 'claude://code/new', 'cursor://anysphere.cursor-deeplink/prompt']
          .includes(link.protocol + '//' + link.host + link.pathname)) fail('El enlace del agente no está disponible.', 'export-link');
      await openExportChat(message.link);
      return {};
    }
    if (!fromOptions && ['page-reports', 'report-image'].includes(message.type)) {
      const { url } = publicUrl(sender.tab.url);
      const project = forWeb(await listProjects(), webOrigin(url));
      if (!project?.destination) return { url, reports: [] };
      try {
        return await withDestination(project.destination, async folder => {
          if (message.type === 'page-reports') return { url, reports: await pageReports(folder, project.id, url, project) };
          const png = await pageCapture(folder, project.id, url, message.id, message.path);
          const preview = await imageWithComment(png, '', 1100);
          return { url, dataUrl: await previewDataUrl(preview.blob) };
        });
      } catch {
        fail('No se pudieron leer los reportes. Revisá el acceso a la carpeta en Configuración.', 'history-read');
      }
    }
    if (!fromOptions && ['options', 'project-state', 'start-session', 'close-session'].includes(message.type)) {
      const origin = webOrigin(sender.tab?.url || sender.url);
      if (message.type === 'options') {
        await chrome.tabs.create({ url: optionsUrl + '?web=' + encodeURIComponent(origin) });
        return {};
      }
      if (message.type === 'start-session') return { project: await startSession(origin) };
      if (message.type === 'close-session') return { project: await closeSession(origin, message.sessionId) };
      return { project: publicProject(forWeb(await listProjects(), origin)) };
    }
    if (message.type === 'preview') {
      const draft = await getOwnedDraft(message.id, sender, fromOptions);
      const image = await imageWithComment(draft.png, draft.confirmed?.comment ?? validComment(message.comment), message.full === true ? undefined : 520);
      return { dataUrl: await previewDataUrl(image.blob) };
    }
    if (['edit', 'save', 'discard'].includes(message.type)) return draftAction(message, sender, fromOptions);
    fail('Acción no disponible.');
  };

  handle().then(value => respond({ ok: true, ...value }), error => respond({
    ok: false, error: error.code ? error.message : (message.type === 'capture'
      ? 'Chrome no pudo confirmar la captura. Volvé a marcar con esta pestaña activa.'
      : 'La operación quedó pendiente. Probá de nuevo desde Opciones.'),
    code: error.code || 'error', confirmed: error.confirmed,
  }));
  return true;
});
