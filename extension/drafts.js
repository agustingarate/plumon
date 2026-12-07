import { notice } from './feedback.js';
import { mountDraftControls } from './options-view.js';
import { getDraft, WRITE_PERMISSION } from './db.js';
import { COMMENT_LIMIT } from './report.js';
import { isNative, queryFolderPermission, requestFolderPermission } from './destination.js';

export function draftEditor({ row, send, isDeleting, setCleanup, updateDraftCount, updateDraftActions, draftNotice, refreshProjects }) {
  const { item, draft } = row;
  function populate() {
    const controls = item.querySelector('[data-draft-editor]');
    const preview = URL.createObjectURL(draft.png);
    const unmount = mountDraftControls(controls, draft, COMMENT_LIMIT, preview);
    const image = controls.querySelector('img');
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
    save.disabled = !textarea.value.trim();
    grant.hidden = !draft.destination || isNative(draft.destination);
    grant.disabled = true;
    if (draft.destination && !isNative(draft.destination)) {
      void queryFolderPermission(draft.destination, WRITE_PERMISSION).then(permission => {
        grant.hidden = permission === 'granted';
        grant.disabled = false;
      }).catch(() => { grant.disabled = false; });
    }
    let previewTimer;
    let previewRevision = 0;
    setCleanup(() => {
      clearTimeout(previewTimer);
      URL.revokeObjectURL(preview);
      unmount();
    });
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
    textarea.addEventListener('input', () => {
      save.disabled = !textarea.value.trim();
      void send('edit', { id: draft.id, comment: textarea.value }).catch(error => notice(status, 'No se pudo guardar el cambio', { kind: 'error', description: error.message }));
      updatePreview();
    });
    save.addEventListener('click', async () => {
      if (row.saving || isDeleting()) return;
      clearTimeout(previewTimer);
      row.saving = true;
      updateDraftActions();
      textarea.disabled = save.disabled = true;
      save.textContent = 'Guardando…';
      try {
        const { folder, relativePath } = await send('save', { id: draft.id, comment: textarea.value });
        row.remove();
        notice(draftNotice, 'Reporte guardado', { description: folder + '/' + relativePath, kind: 'success' });
        await refreshProjects();
      } catch (error) {
        notice(status, 'No se pudo guardar el reporte', { kind: 'error', description: error.message });
        const current = await getDraft(draft.id).catch(() => null);
        if (current?.destination) {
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
  return populate;
}
