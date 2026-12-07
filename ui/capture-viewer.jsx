import { createRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Button } from './components/button';

// Native dialog shares the top layer with the picker's popover and contains focus.
export function mountCaptureViewer(container) {
  const host = document.createElement('div');
  container.append(host);
  const root = createRoot(host);
  const dialog = createRef();
  let render;
  let revision = 0;
  let trigger;
  function View() {
    const [state, setState] = useState({});
    render = setState;
    return <>
      <style>{`
        .capture-viewer{margin:auto;padding:1rem;width:calc(100vw - 2rem);height:calc(100dvh - 2rem);max-width:none;max-height:none;border:1px solid var(--border);border-radius:.75rem;background:var(--background);color:var(--foreground);font:400 14px/1.5 Geist,system-ui,sans-serif;box-sizing:border-box}
        .capture-viewer::backdrop{background:rgb(0 0 0 / .65)}
        .capture-viewer[open]{display:flex;flex-direction:column;gap:.75rem}
        .capture-viewer header{display:flex;align-items:center;justify-content:space-between;gap:.5rem;flex-wrap:wrap;flex:none}
        .capture-viewer h2{font-size:1rem;font-weight:600;margin:0}
        .capture-viewer nav{display:flex;gap:.5rem;flex-wrap:wrap}
        .capture-viewer-stage{overflow:auto;min-height:0;flex:1;background:var(--muted);overscroll-behavior:contain}
        .capture-viewer-stage img{display:block;max-width:none;margin:auto}
        .capture-viewer-stage[data-fit=true] img{width:100%;height:100%;object-fit:contain}
        .capture-viewer p{overflow-wrap:anywhere}
      `}</style>
      <dialog ref={dialog} className="capture-viewer" aria-label="Captura con el comentario actual"
        onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } }}
        onCancel={event => { event.preventDefault(); close(); }} onClose={() => { revision++; trigger?.focus({ preventScroll: true }); }}>
        <header><h2>Captura con comentario</h2><nav aria-label="Vista de la captura">
          <Button type="button" size="sm" variant="outline" disabled={!state.src} aria-pressed={!state.actual}
            onClick={() => setState({ ...state, actual: false })}>Ajustar</Button>
          <Button type="button" size="sm" variant="outline" disabled={!state.src} aria-pressed={!!state.actual}
            onClick={() => setState({ ...state, actual: true })}>100 %</Button>
          <Button type="button" size="sm" variant="outline" onClick={close}>Cerrar captura</Button>
        </nav></header>
        {state.src ? <div className="capture-viewer-stage" data-fit={!state.actual}><img src={state.src} alt="PNG completo con la marca y el comentario actual" /></div>
          : <p role="status">{state.error || 'Preparando captura…'}</p>}
      </dialog>
    </>;
  }
  flushSync(() => root.render(<View />));
  function close() { revision++; dialog.current?.close(); trigger?.focus({ preventScroll: true }); }
  return {
    get isOpen() { return !!dialog.current?.open; },
    async open(load, source) {
      trigger = source;
      const current = ++revision;
      flushSync(() => render({}));
      dialog.current.showModal();
      try {
        const src = await load();
        if (current === revision && dialog.current?.open) render({ src });
      } catch (error) {
        if (current === revision && dialog.current?.open) render({ error: 'No se pudo ampliar la captura. ' + error.message });
      }
    },
    close,
    destroy() { close(); root.unmount(); host.remove(); },
  };
}
