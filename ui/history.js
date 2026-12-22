import { mountHistory } from './history-view';
import { overlap, restoreReport } from './report-anchors';
import { markColor } from './mark-colors';

export function reportHistory({ container, layer, listen, signal, send, share, phase, viewport, rectsFor,
  clipToScrollContainers, textTarget, excludedText, draw, pin, placePanel, onError }) {
  const view = mountHistory(container);
  const buttons = new Map();
  let reports = [];
  let resolved = [];
  let missing = [];
  let groups = [];
  let shown = true;
  let active = [];
  let locked = false;
  let duplicate;
  let problem = '';
  let revision = 0;
  let page;
  let pending;
  let dirty = true;
  let frame;
  const pageKey = () => location.origin + location.pathname;

  function clearDetail() {
    active = [];
    locked = false;
    duplicate = null;
    if (phase() === 'pick') draw([]);
  }

  const actions = {
    toggle() {
      shown = !shown;
      if (!duplicate) clearDetail();
      layout();
    },
    close() {
      const id = active[0]?.id;
      clearDetail();
      layout();
      const button = buttons.get(id);
      if (button && !layer.hidden) button.focus({ preventScroll: true });
    },
    continue() {
      const selected = duplicate;
      if (!selected || page !== pageKey() || selected.href !== location.href || !selected.target.dom?.isConnected ||
          JSON.stringify(rectsFor(selected.target.rects(), viewport())) !== selected.geometry) {
        clearDetail();
        layout();
        onError(new Error('La selección cambió. Volvé a marcarla.'));
        return;
      }
      clearDetail();
      void pin(selected.target);
    },
    async getImage(report) {
      const result = await send('report-image', { id: report.id, path: report.relativePath });
      if (result.url !== pageKey() || !result.dataUrl) throw new Error('Cambió la página.');
      return result.dataUrl;
    },
    share,
  };

  function render() {
    view.render({ count: reports.length, shown, active, missing, duplicate: !!duplicate, error: problem, actions });
  }

  const sizes = new Map();
  const sizeObserver = new ResizeObserver(entries => {
    for (const { target, contentRect } of entries) {
      const size = contentRect.width + '/' + contentRect.height;
      if (sizes.has(target) && sizes.get(target) !== size) schedule(true);
      sizes.set(target, size);
    }
  });

  function resolveAll() {
    dirty = false;
    resolved = [];
    missing = [];
    for (const report of reports) {
      let target;
      try { target = restoreReport(report, { textTarget, excludedText, clipToScrollContainers }); } catch {}
      if (target) resolved.push({ report, target });
      else missing.push(report);
    }
    const targets = new Set(resolved.map(entry => entry.target.dom));
    for (const element of sizes.keys()) {
      if (!targets.has(element)) { sizeObserver.unobserve(element); sizes.delete(element); }
    }
    for (const element of targets) if (!sizes.has(element)) sizeObserver.observe(element);
  }

  function paintDetail() {
    if (!active.length) return;
    if (duplicate) draw(rectsFor(duplicate.target.rects(), viewport()), {
      text: duplicate.target.selection.kind === 'text', color: duplicate.target.selection.color,
    });
    else {
      const group = groups.find(group => group.reports.some(report => report.id === active[0].id));
      if (!group) clearDetail();
      else draw(group.rects, { text: group.kind === 'text', color: markColor(group.reports[0].selection.color) });
    }
  }

  function inspect(id, persist) {
    if (duplicate || (locked && !persist)) return;
    const group = groups.find(group => group.reports[0].id === id);
    if (!group) return;
    locked = persist;
    active = group.reports;
    paintDetail();
    render();
  }

  function createPin(id) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'report-pin';
    button.onpointerenter = () => inspect(id, false);
    button.onpointerleave = () => {
      if (!locked && !duplicate) { clearDetail(); render(); }
    };
    button.onclick = () => inspect(id, true);
    layer.append(button);
    buttons.set(id, button);
    return button;
  }

  function layout() {
    if (signal.aborted) return;
    if (page !== pageKey()) { void refresh(); return; }
    const picking = phase() === 'pick';
    container.hidden = !picking || (!reports.length && !problem);
    layer.hidden = !picking || !shown || !!duplicate;
    if (!picking) return;
    if (dirty) resolveAll();
    groups = [];
    const v = viewport();
    const kept = new Set();
    const spots = [];
    for (const { report, target } of resolved) {
      if (!target.dom.isConnected || !target.dom.checkVisibility({ visibilityProperty: true })) continue;
      const rects = rectsFor(target.rects(), v);
      if (!rects.length) continue;
      const kind = report.selection.kind;
      const group = groups.find(group => group.dom === target.dom && group.kind === kind &&
        (kind === 'dom' || (group.rects.length === rects.length && rects.every((r, i) => overlap(group.rects[i], r) >= 0.95))));
      if (group) group.reports.push(report);
      else groups.push({ dom: target.dom, kind, rects, reports: [report] });
    }
    if (shown && !duplicate) for (const group of groups) {
      const id = group.reports[0].id;
      kept.add(id);
      const button = buttons.get(id) || createPin(id);
      button.style.setProperty('--mark', markColor(group.reports[0].selection.color));
      const count = group.reports.length;
      const label = count === 1 ? 'Ver reporte anterior' : 'Ver ' + count + ' reportes anteriores';
      button.setAttribute('aria-label', label);
      button.textContent = String(count);
      const rect = group.rects[0];
      const x = Math.min(v.offsetX + v.width - 25, Math.max(v.offsetX + 1, rect.x + rect.width - 12));
      let y = Math.min(v.offsetY + v.height - 25, Math.max(v.offsetY + 1, rect.y - 12));
      for (const spot of spots) {
        if (Math.abs(spot.x - x) < 24 && Math.abs(spot.y - y) < 24) y = spot.y + 25;
      }
      spots.push({ x, y });
      Object.assign(button.style, { left: x + 'px', top: y + 'px' });
    }
    for (const [id, button] of buttons) {
      if (!kept.has(id)) { button.remove(); buttons.delete(id); }
    }
    paintDetail();
    render();
  }

  function schedule(reanchor = false) {
    dirty ||= reanchor;
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; layout(); });
  }

  function refresh() {
    const key = pageKey();
    const serial = ++revision;
    if (page !== key) {
      page = key;
      reports = [];
      problem = '';
      clearDetail();
      dirty = true;
      layout();
    }
    const current = () => !signal.aborted && serial === revision && key === pageKey();
    pending = send('page-reports').then(result => {
      if (!current() || result.url !== key) return;
      reports = result.reports;
      problem = '';
    }).catch(reason => {
      if (!current()) return;
      reports = [];
      problem = reason.message;
    }).finally(() => {
      if (current()) { clearDetail(); dirty = true; layout(); }
    });
    return pending;
  }

  async function select(target) {
    const href = location.href;
    const task = page === pageKey() ? pending : refresh();
    await task;
    if (signal.aborted || phase() !== 'pick' || location.href !== href || !target.dom?.isConnected) return;
    clearDetail();
    layout();
    const rects = rectsFor(target.rects(), viewport());
    const kind = target.selection.kind;
    const matches = groups.filter(group =>
      (kind === 'dom' && group.kind === 'dom' && group.dom === target.dom) ||
      group.rects.some(a => rects.some(b => overlap(a, b) >= 0.65)));
    if (!matches.length) return pin(target);
    duplicate = { target, href, geometry: JSON.stringify(rects) };
    active = matches.flatMap(group => group.reports);
    layout();
    placePanel(rects);
  }

  listen(document, 'load', () => schedule(true), { capture: true });
  listen(document, 'transitionend', () => schedule(true));
  const observer = new MutationObserver(() => schedule(true));
  observer.observe(document.documentElement, { attributes: true, childList: true, characterData: true, subtree: true });
  listen(window.navigation, 'currententrychange', () => {
    clearDetail();
    if (page !== pageKey()) void refresh();
    else schedule(true);
  });
  signal.addEventListener('abort', () => {
    observer.disconnect();
    sizeObserver.disconnect();
    cancelAnimationFrame(frame);
    view.unmount();
  }, { once: true });
  return { refresh, layout, schedule, select, clearDetail, inspecting: () => active.length > 0,
    dismiss() { if (!active.length) return false; actions.close(); return true; } };
}
