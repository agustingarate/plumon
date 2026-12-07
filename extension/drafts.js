import { notice } from './feedback.js';
import { mountCaptureViewer, mountDrafts, mountDraftControls, mountDraftRow } from './options-view.js';
import { getDraft, listDrafts, WRITE_PERMISSION } from './db.js';
import { COMMENT_LIMIT } from './report.js';
import { isNative, queryFolderPermission, requestFolderPermission } from './destination.js';
import { forWeb, listProjects } from './projects.js';
import { classificationInputs, fillClassification, projectChoices, readClassification } from './classification.js';

const showDeleteDialog = mountDrafts(deleteSelectedDrafts);
const select = document.querySelector('#project-select');
const draftCount = document.querySelector('#draft-count');
const draftList = document.querySelector('#drafts');
const draftNotice = document.querySelector('#draft-notice');
const deleteDrafts = document.querySelector('#delete-drafts');
let projects = [];
let selectedId = '';
let deletingDrafts = false;
const draftRows = new Map();

async function send(type, fields) {
  const result = await chrome.runtime.sendMessage({ channel: 'feedback-visual', type, ...fields });
  if (!result?.ok) throw new Error(result?.error || 'La operación quedó pendiente. Probá de nuevo.');
  return result;
}

function visibleDrafts() {
  return [...draftRows.values()].filter(row => !row.item.hidden);
}

function updateDraftCount() {
  for (const row of draftRows.values()) showDraftProject(row);
  const total = visibleDrafts().length;
  draftCount.textContent = total ? total + (total === 1 ? ' borrador pendiente.' : ' borradores pendientes.') :
    selectedId ? 'Este proyecto no tiene borradores pendientes.' : 'No hay borradores pendientes.';
  updateDraftActions();
}

function updateDraftActions() {
  const rows = visibleDrafts();
  deleteDrafts.disabled = deletingDrafts || !rows.length || rows.some(row => row.saving);
  for (const row of draftRows.values()) row.discard.disabled = deletingDrafts || row.saving;
}

function showDraftProject(row) {
  const project = row.draft.placement?.project ?? forWeb(projects, new URL(row.draft.details.url).origin);
  row.item.hidden = Boolean(selectedId && project?.id !== selectedId);
  row.project.textContent = project ? 'Proyecto · ' + project.name : 'Sin proyecto asignado';
}

function requestDraftDeletion(rows, trigger) {
  if (!rows.length || trigger.disabled) return;
  showDeleteDialog({
    ids: rows.map(row => row.draft.id),
    hasPending: rows.some(row => row.draft.destination),
    trigger,
  });
}

deleteDrafts.addEventListener('click', () => requestDraftDeletion(visibleDrafts(), deleteDrafts));

async function deleteSelectedDrafts(ids) {
  if (deletingDrafts) return;
  deletingDrafts = true;
  updateDraftActions();
  notice(draftNotice, '');
  try {
    let deleted = 0;
    let failure;
    for (const id of ids) {
      try {
        await send('discard', { id });
        draftRows.get(id)?.remove();
        deleted++;
      } catch (error) {
        failure ??= error;
      }
    }
    const confirmation = deleted ? (deleted === 1 ? 'Se eliminó 1 borrador.' : 'Se eliminaron ' + deleted + ' borradores.') : '';
    if (failure) {
      notice(draftNotice, 'No se pudieron eliminar todos los borradores', {
        kind: 'error', description: [confirmation, failure.message].filter(Boolean).join(' '),
      });
    } else if (deleted) {
      notice(draftNotice, confirmation, { kind: 'success' });
    }
  } finally {
    deletingDrafts = false;
    updateDraftCount();
  }
}

function renderDraft(draft) {
  const item = document.createElement('li');
  item.className = 'draft';
  const unmountRow = mountDraftRow(item, draft);
  const details = item.querySelector('details');
  let cleanupEditor = () => {};
  const row = {
    item,
    draft,
    discard: item.querySelector('[data-action="discard"]'),
    project: item.querySelector('[data-draft-project]'),
    saving: false,
    remove() {
      cleanupEditor();
      unmountRow();
      item.remove();
      draftRows.delete(draft.id);
      updateDraftCount();
    },
  };
  draftRows.set(draft.id, row);
  showDraftProject(row);
  row.discard.addEventListener('click', () => requestDraftDeletion([row], row.discard));
  details.addEventListener('toggle', populate, { once: true });

  function populate() {
    const controls = item.querySelector('[data-draft-editor]');
    const preview = URL.createObjectURL(draft.png);
    const unmount = mountDraftControls(controls, draft, COMMENT_LIMIT, preview);
    const project = draft.placement?.project ? projects.find(item => item.id === draft.placement.project.id) :
      forWeb(projects, new URL(draft.details.url).origin);
    fillClassification(controls, projectChoices(project), draft.details.classification);
    const draftFields = () => ({ id: draft.id, comment: textarea.value, classification: readClassification(controls) });
    const image = controls.querySelector('img');
    const viewer = mountCaptureViewer(controls);
    const expand = controls.querySelector('[data-action=expand]');
    expand.addEventListener('click', () => {
      const comment = textarea.value;
      void viewer.open(async () => (await send('preview', { id: draft.id, comment, full: true })).dataUrl, expand);
    });
    const releasePreview = () => URL.revokeObjectURL(preview);
    if (image.complete) releasePreview();
    else {
      image.addEventListener('load', releasePreview, { once: true });
      image.addEventListener('error', releasePreview, { once: true });
    }
    const textarea = controls.querySelector('textarea');
    const save = controls.querySelector('[data-action="save"]');
    const grant = controls.querySelector('[data-action="grant"]');
    const status = controls.querySelector('[data-draft-notice]');
    function applyConfirmed() {
      if (!draft.confirmed) return;
      textarea.value = draft.confirmed.comment;
      textarea.readOnly = true;
      fillClassification(controls, projectChoices(project), draft.confirmed.classification);
      for (const input of classificationInputs(controls)) input.disabled = true;
    }
    applyConfirmed();
    save.disabled = !textarea.value.trim();
    grant.hidden = !draft.destination || isNative(draft.destination);
    grant.disabled = true;
    if (draft.destination && !isNative(draft.destination)) {
      void queryFolderPermission(draft.destination, WRITE_PERMISSION).then(permission => {
        grant.hidden = permission === 'granted';
        grant.disabled = false;
      });
    }
    let previewTimer;
    let previewRevision = 0;
    cleanupEditor = () => {
      clearTimeout(previewTimer);
      URL.revokeObjectURL(preview);
      viewer.destroy();
      unmount();
    };
    function updatePreview() {
      const revision = ++previewRevision;
      clearTimeout(previewTimer);
      previewTimer = setTimeout(async () => {
        try {
          const { dataUrl } = await send('preview', { id: draft.id, comment: textarea.value });
          if (revision === previewRevision && item.isConnected) image.src = dataUrl;
        } catch {}
      }, 250);
    }
    if (textarea.value.trim()) updatePreview();
    function persistEdit() {
      void send('edit', draftFields()).catch(error => notice(status, 'No se pudo guardar el cambio', { kind: 'error', description: error.message }));
    }
    for (const input of classificationInputs(controls)) input.addEventListener('change', persistEdit);
    textarea.addEventListener('input', () => {
      save.disabled = !textarea.value.trim();
      persistEdit();
      updatePreview();
    });
    save.addEventListener('click', async () => {
      if (row.saving || deletingDrafts) return;
      clearTimeout(previewTimer);
      row.saving = true;
      updateDraftActions();
      controls.inert = true;
      textarea.disabled = save.disabled = true;
      save.textContent = 'Guardando…';
      try {
        const { folder, relativePath } = await send('save', draftFields());
        row.remove();
        notice(draftNotice, 'Reporte guardado', { description: folder + '/' + relativePath, kind: 'success' });
        projects = await listProjects();
        updateDraftCount();
      } catch (error) {
        notice(status, 'No se pudo guardar el reporte', { kind: 'error', description: error.message });
        const current = await getDraft(draft.id).catch(() => null);
        if (current?.destination) {
          draft.confirmed = current.confirmed;
          applyConfirmed();
          draft.destination = current.destination;
          draft.placement = current.placement;
          updateDraftCount();
          const destination = controls.querySelector('[data-draft-destination]');
          destination.textContent = 'Destino del guardado pendiente · ' + draft.destination.name;
          destination.hidden = false;
          grant.hidden = isNative(draft.destination) || await queryFolderPermission(draft.destination, WRITE_PERMISSION) === 'granted';
          grant.disabled = false;
        }
      } finally {
        row.saving = false;
        updateDraftActions();
        controls.inert = false;
        textarea.disabled = false;
        save.disabled = !textarea.value.trim();
        save.textContent = 'Guardar reporte';
      }
    });
    grant.addEventListener('click', async () => {
      grant.disabled = true;
      try {
        const permission = await requestFolderPermission(draft.destination, WRITE_PERMISSION);
        grant.hidden = permission === 'granted';
        if (grant.hidden) notice(status, 'Escritura autorizada', { kind: 'success', description: 'Ya podés guardar el reporte.' });
        else notice(status, 'Escritura pendiente', { kind: 'error', description: 'Chrome todavía no autorizó la escritura.' });
      } catch {
        notice(status, 'No se pudo autorizar la carpeta del borrador', { kind: 'error' });
      } finally {
        grant.disabled = false;
      }
    });
  }
  return item;
}


function selectProject() {
  selectedId = select.value;
  history.replaceState(null, '', 'drafts.html?project=' + encodeURIComponent(selectedId));
  for (const link of document.querySelectorAll('a[data-page]')) link.href = link.dataset.page + '?project=' + encodeURIComponent(selectedId);
  notice(draftNotice);
  updateDraftCount();
}

try {
  projects = await listProjects();
  select.replaceChildren(new Option('Todos los proyectos', ''), ...projects.map(project => new Option(project.name, project.id)));
  const requested = new URLSearchParams(location.search).get('project');
  select.value = requested === null ? projects[0]?.id || '' : requested;
  select.addEventListener('change', selectProject);
  const drafts = await listDrafts();
  drafts.sort((a, b) => Date.parse(b.details.date.iso) - Date.parse(a.details.date.iso));
  draftList.replaceChildren(...drafts.map(renderDraft));
  selectProject();
} catch {
  draftCount.textContent = 'No se pudo cargar la lista de borradores.';
}
