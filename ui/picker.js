import { mountPageExport } from './page-export';
import exportStyles from './export.css';
import { mountCaptureViewer } from './capture-viewer';
import { fillClassification, projectChoices, readClassification, classificationInputs } from '../extension/classification';
import { notice } from '../extension/feedback.js';
import geist from '../extension/assets/geist.woff2';
import sonnerStyles from 'sonner/dist/styles.css';
import { areaAnchor, elementAnchor, selectorFor, textEndpoint } from './report-anchors';
import { reportHistory } from './history';
import { mountPickerView } from './picker-view';
import { markColor } from './mark-colors';

(() => {
  const singleton = Symbol.for('feedback-visual:picker');
  const hostMarker = 'data-feedback-visual-panel';
  const retireEvent = 'feedback-visual:retire-panel';
  const channel = 'feedback-visual';
  const protocol = 9;
  const excludedText = 'input, textarea, select, option, [contenteditable]:not([contenteditable="false"]), script, style, noscript, template';
  let dispose = null;
  let verify = () => false;

  function contextIsValid() {
    try {
      return Boolean(chrome.runtime?.id && chrome.runtime.getManifest());
    } catch {
      return false;
    }
  }

  if (globalThis[singleton] || !contextIsValid()) return;

  try {
    chrome.runtime.onMessage.addListener((message, sender, respond) => {
      if (message?.channel !== channel) return false;
      if (message.type === 'activate' || message.type === 'restore-paused') {
        if (message.type === 'restore-paused' && (dispose || message.paused?.origin !== location.origin)) return false;
        if (dispose) dispose();
        else {
          // A previous isolated world can still have a panel in this document.
          for (const oldHost of document.documentElement.querySelectorAll(':scope > div[popover=manual][' + hostMarker + ']')) {
            oldHost.dispatchEvent(new Event(retireEvent));
            oldHost.remove();
          }
          dispose = mount(message.protocol === protocol && message.uiCss ? message.uiCss : '', message.paused);
        }
      } else if (message.type === 'verify') {
        respond(verify(message.token));
      }
      return false;
    });
  } catch (reason) {
    if (contextIsValid()) throw reason;
    return;
  }
  globalThis[singleton] = true;

  try {
    document.fonts.add(new FontFace('Feedback Geist', geist, { weight: '100 900' }));
  } catch {}

  async function send(type, values = {}) {
    try {
      const response = await chrome.runtime.sendMessage({ channel, type, ...values });
      if (!response?.ok) throw Object.assign(new Error(response?.error || 'La extensión no está disponible.'), { code: response?.code, confirmed: response?.confirmed });
      return response;
    } catch (reason) {
      if (!contextIsValid()) dispose?.();
      throw reason;
    }
  }

  function node(tag, attributes = {}, text = '') {
    const element = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    if (text) element.textContent = text;
    return element;
  }

  function setBox(element, { x, y, width, height }) {
    Object.assign(element.style, { left: x + 'px', top: y + 'px', width: width + 'px', height: height + 'px' });
  }

  function viewport() {
    const v = window.visualViewport;
    return {
      width: v?.width || window.innerWidth, height: v?.height || window.innerHeight,
      layoutWidth: window.innerWidth, layoutHeight: window.innerHeight,
      offsetX: v?.offsetLeft || 0, offsetY: v?.offsetTop || 0,
      scrollX: window.scrollX, scrollY: window.scrollY,
    };
  }

  function screenInfo() {
    return { width: screen.width, height: screen.height, colorDepth: screen.colorDepth };
  }

  function pixelScale() {
    return { devicePixelRatio: window.devicePixelRatio, visualViewport: window.visualViewport?.scale || 1 };
  }

  function rectsFor(clientRects, visible) {
    const endX = visible.offsetX + visible.width;
    const endY = visible.offsetY + visible.height;
    return Array.from(clientRects, rect => {
      const x = Math.max(visible.offsetX, rect.left);
      const y = Math.max(visible.offsetY, rect.top);
      return { x, y, width: Math.min(endX, rect.right) - x, height: Math.min(endY, rect.bottom) - y };
    }).filter(rect => rect.width > 0.5 && rect.height > 0.5);
  }

  function clipToScrollContainers(clientRects, ancestor) {
    let rects = Array.from(clientRects, rect => ({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }));
    while (ancestor && ancestor !== document.documentElement) {
      const style = getComputedStyle(ancestor);
      const clipsX = /^(auto|scroll|hidden|clip)$/.test(style.overflowX);
      const clipsY = /^(auto|scroll|hidden|clip)$/.test(style.overflowY);
      if ((clipsX || clipsY) && ancestor.clientWidth && ancestor.clientHeight) {
        const box = ancestor.getBoundingClientRect();
        const sx = ancestor.offsetWidth ? box.width / ancestor.offsetWidth : 1;
        const sy = ancestor.offsetHeight ? box.height / ancestor.offsetHeight : 1;
        const left = box.left + ancestor.clientLeft * sx;
        const top = box.top + ancestor.clientTop * sy;
        rects = rects.map(rect => ({
          left: clipsX ? Math.max(rect.left, left) : rect.left,
          right: clipsX ? Math.min(rect.right, left + ancestor.clientWidth * sx) : rect.right,
          top: clipsY ? Math.max(rect.top, top) : rect.top,
          bottom: clipsY ? Math.min(rect.bottom, top + ancestor.clientHeight * sy) : rect.bottom,
        }));
      }
      ancestor = ancestor.parentElement;
    }
    return rects;
  }

  function formMasks(visible) {
    const selector = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
    const rects = [];
    for (const field of document.querySelectorAll(selector)) {
      if (field instanceof HTMLInputElement) {
        if (['button', 'submit', 'reset', 'image', 'hidden'].includes(field.type)) continue;
        if (!['checkbox', 'radio'].includes(field.type) && !field.value) continue;
      } else if ((field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) && !field.value) {
        continue;
      }
      const style = getComputedStyle(field);
      if (style.visibility !== 'visible') continue;
      rects.push(...clipToScrollContainers(field.getClientRects(), field.parentElement));
    }
    return rectsFor(rects, visible);
  }

  function buildEvidence() {
    for (const name of ['build-id', 'git-commit']) {
      const selector = 'meta[name="' + name + '"]';
      const values = document.querySelectorAll(selector);
      const value = values.length === 1 && values[0].content.trim();
      const isCommit = /^[0-9a-f]{7,64}$/i.test(value);
      if (value && /^[\w.-]{1,100}$/.test(value) && (name !== 'git-commit' || isCommit)) {
        return { value, source: 'HTML ' + selector + ' @content' };
      }
    }
    return undefined;
  }

  function textNear(value) {
    return value.replace(/\s+/gu, ' ').trim();
  }

  function textTarget(range) {
    if (range.collapsed) return null;
    const ancestor = range.commonAncestorContainer;
    const parent = ancestor.nodeType === Node.TEXT_NODE ? ancestor.parentElement : ancestor;
    if (!(parent instanceof Element) || parent.closest(excludedText)) return null;
    const walker = document.createTreeWalker(ancestor, NodeFilter.SHOW_TEXT);
    const fragments = [];
    const groups = [];
    for (let text = walker.currentNode.nodeType === Node.TEXT_NODE ? walker.currentNode : walker.nextNode();
      text; text = walker.nextNode()) {
      if (!range.intersectsNode(text) || text.parentElement.closest(excludedText)) continue;
      const fragment = document.createRange();
      const start = text === range.startContainer ? range.startOffset : 0;
      const end = text === range.endContainer ? range.endOffset : text.length;
      if (start >= end) continue;
      fragment.setStart(text, start);
      fragment.setEnd(text, end);
      if (!fragment.getClientRects().length) continue;
      fragments.push(fragment);
      const block = text.parentElement.closest('p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,dt,dd,td,div');
      const group = groups.at(-1);
      if (group?.block === block) group.text += fragment.toString();
      else groups.push({ block, text: fragment.toString() });
    }
    const quote = groups.map(group => textNear(group.text)).filter(Boolean).join('\n');
    if (!quote) return null;
    const first = fragments[0];
    const last = fragments.at(-1);
    const start = first.startContainer;
    const end = last.endContainer;
    const nearby = (text, block, offset, before) => {
      const snippet = before ? text.data.slice(Math.max(0, offset - 100), offset) : text.data.slice(offset, offset + 100);
      if (snippet.trim() || !block || block.matches(excludedText)) return textNear(snippet);
      const neighbor = document.createRange();
      neighbor.selectNodeContents(block);
      if (before) neighbor.setEnd(text, offset);
      else neighbor.setStart(text, offset);
      // Only use the block as context when it contains no excluded fields.
      if (block.querySelector(excludedText)) return '';
      const context = textNear(neighbor.toString());
      return before ? context.slice(-100) : context.slice(0, 100);
    };
    return {
      dom: parent,
      selection: {
        kind: 'text',
        selector: selectorFor(parent),
        start: textEndpoint(parent, start, first.startOffset),
        end: textEndpoint(parent, end, last.endOffset),
        quote: quote.slice(0, 4000),
        ...(quote.length > 4000 && { truncated: true }),
        before: nearby(start, start.parentElement.closest('p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,dt,dd,td,div'), first.startOffset, true),
        after: nearby(end, end.parentElement.closest('p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,dt,dd,td,div'), last.endOffset, false),
      },
      rects: () => fragments.flatMap(fragment => clipToScrollContainers(fragment.getClientRects(), fragment.startContainer.parentElement)),
    };
  }

  function styleShadow(shadow, uiCss) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(uiCss + '\n' + sonnerStyles + '\n' + exportStyles + `
      :host{--popover:var(--card);--popover-foreground:var(--card-foreground)}
      *,*::before,*::after{box-sizing:border-box} [hidden]{display:none!important}
      #export-dialog{pointer-events:auto;font:14px/1.5 var(--feedback-font-sans)}
      .shield{position:fixed;inset:0;pointer-events:auto;cursor:crosshair;touch-action:none}
      .report-pin{pointer-events:auto;position:fixed;display:grid;place-items:center;min-width:24px;height:24px;
        border-radius:999px;border:2px solid white;background:color-mix(in srgb,var(--mark),black 28%);color:white;cursor:pointer;
        font:600 12px/1 "Feedback Geist",system-ui,sans-serif;box-shadow:0 2px 5px #0004}
      .report-pin:hover,.report-pin:focus-visible{background:color-mix(in srgb,var(--mark),black 42%);outline:2px solid white;outline-offset:1px}
      .history-comments{list-style:none;margin:0;padding:0;width:100%;max-height:34vh;overflow:auto;overscroll-behavior:contain}
      .history-comments li{padding:6px 0}
      .history-comments li+li{border-top:1px solid var(--border)}
      .history-comments p{white-space:pre-wrap;overflow-wrap:anywhere;color:var(--foreground)}
      .history-comments canvas{width:100%;height:auto}
      .history-missing{font-size:13px}
      .history-missing summary{cursor:pointer}
      .shield.text{cursor:text}
      .marks,.masks{position:fixed;inset:0;pointer-events:none}
      .mask{position:absolute;background:#e6ebe8;border:1px solid #c4d0ca}
      .mark{position:absolute;border:2px solid var(--mark);box-shadow:inset 0 0 0 1px #fff;background:color-mix(in srgb,var(--mark) 8%,transparent)}
      .mark.hover{border-style:dashed;box-shadow:none}
      .mark.text{background:color-mix(in srgb,var(--mark) 19%,transparent)}
      .panel{position:fixed;pointer-events:auto;width:min(22rem,calc(100vw - 24px));color:var(--card-foreground,#171717);
        font:14px/1.45 "Feedback Geist",system-ui,sans-serif;overflow:auto;overscroll-behavior:contain}
      [data-sonner-toaster]{font-family:"Feedback Geist",system-ui,sans-serif}
      .panel[data-stale]{background:#fff;border:1px solid #e5e5e5;border-radius:12px;padding:12px}
      .panel-head{cursor:grab;touch-action:none;user-select:none}
      .panel-head.dragging{cursor:grabbing}
      .grip{display:grid;place-items:center;flex:none;width:24px;min-height:32px;border-radius:6px}
      .grip svg{width:16px;height:16px}
      [data-session-state]::before{content:"";width:6px;height:6px;flex:none;border-radius:50%;background:#737373}
      [data-session-state="active"]::before{background:#15803d}
      [data-session-state="finished"]::before{background:#be123c}
      .hint{overflow-wrap:anywhere} #panel-error:empty,#panel-hint:empty,.history-error:empty{display:none}
      .grip:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
      #feedback-comment{max-height:25vh;resize:vertical}
      #feedback-comment,.history-comments .report-comment{font:15px/1.5 "Courier New",Courier,monospace}
      #report-mode{appearance:none;cursor:pointer;display:flex;align-items:center;padding:2px;width:36px;height:22px;
        border:1px solid var(--muted-foreground);border-radius:99px;background:var(--muted);flex:none}
      #report-mode::before{content:"";width:16px;height:16px;border-radius:50%;background:var(--muted-foreground)}
      #report-mode:checked{background:var(--primary);border-color:var(--primary)}
      #report-mode:checked::before{transform:translateX(14px);background:var(--primary-foreground)}
      #report-mode:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
      .swatch{width:28px;height:30px;min-width:0;padding:0;cursor:pointer}
      .swatch span{display:grid;place-items:center;width:18px;height:18px;border-radius:50%;background:var(--swatch);color:white}
      .swatch[data-state="on"]{background:transparent}
      .swatch[data-state="on"] span{outline:1px solid var(--foreground);outline-offset:2px}
      .swatch span svg{width:12px;height:12px}
      .classification-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(8rem,100%),1fr));gap:8px}
      .classification-fields [data-slot=native-select-wrapper]{width:100%}
      #panel-preview{display:block;width:100%;height:clamp(52px,18vh,150px);object-fit:contain}
    `);
    shadow.adoptedStyleSheets = [sheet];
  }

  function mount(uiCss, paused) {
    const compatible = Boolean(uiCss);
    const aborter = new AbortController();
    const listen = (target, type, callback, options = {}) =>
      target?.addEventListener(type, callback, { ...options, signal: aborter.signal });
    const host = node('div', { popover: 'manual', [hostMarker]: '' });
    const styles = { all: 'initial', position: 'fixed', inset: '0', width: '100%', height: '100%', 'max-width': 'none',
      'max-height': 'none', margin: '0', padding: '0', border: '0', overflow: 'visible', background: 'transparent',
      'pointer-events': 'none', 'z-index': '2147483647', 'color-scheme': 'light' };
    for (const [name, value] of Object.entries(styles)) host.style.setProperty(name, value, 'important');
    const shadow = host.attachShadow({ mode: 'closed' });
    styleShadow(shadow, uiCss);

    const shield = node('div', { class: 'shield', 'aria-hidden': 'true' });
    const marks = node('div', { class: 'marks', 'aria-hidden': 'true' });
    const masks = node('div', { class: 'masks', 'aria-hidden': 'true' });
    const view = node('div');
    const historyLayer = node('div', { class: 'marks', hidden: '' });
    const exportContainer = node('div');
    shadow.append(shield, masks, marks, historyLayer, view, exportContainer);
    const pageExport = mountPageExport(exportContainer, send, showError);
    let mode = paused?.mode ?? 'dom';
    let color = markColor(paused?.color);
    const { notifySaved, unmount } = mountPickerView(view, {
      initialMode: mode, initialColor: color, paused: !!paused, onModeChange: changeMode,
      onColorChange(next) { color = next; updateHover(); },
    });
    const byId = id => view.querySelector('#' + id);
    const panel = view.querySelector('[data-slot="card"]');
    const heading = byId('panel-heading');
    const close = byId('panel-close');
    const head = byId('panel-head');
    const grip = view.querySelector('.grip');
    const options = byId('panel-options');
    const tools = byId('selection-tools');
    const reportMode = byId('report-mode');
    const hint = byId('panel-hint');
    const editor = byId('panel-editor');
    fillClassification(editor, projectChoices());
    const preview = byId('panel-preview');
    const captureViewer = mountCaptureViewer(view);
    const expand = byId('panel-expand');
    expand.addEventListener('click', () => {
      if (!draftId || pendingDraftAction) return;
      const id = draftId;
      const comment = textarea.value;
      void captureViewer.open(async () => (await send('preview', { id, comment, full: true })).dataUrl, expand);
    });
    const textarea = byId('feedback-comment');
    const save = byId('panel-save');
    const share = byId('panel-share');
    const discard = byId('panel-discard');
    const error = byId('panel-error');
    const projectLine = byId('panel-project');
    const projectName = byId('panel-project-name');
    const projectFolder = byId('panel-project-folder');
    const sessionStatus = byId('panel-session-status');
    const sessionButton = byId('panel-session-action');
    document.documentElement.append(host);
    host.showPopover();

    let phase = !compatible ? 'reload' : paused ? 'paused' : 'pick';
    let panelPosition = paused?.position;
    let panelDrag;
    let projectState;
    let projectRevision = 0;
    let previewTimer;
    let previewRevision = 0;
    let pinned;
    let point;
    let anchor;
    let activePointer;
    let baseline;
    let viewRevision = 0;
    let draftId;
    let pendingDraftAction = false;
    let confirmed = null;

    const history = compatible ? reportHistory({
      container: byId('panel-history'), layer: historyLayer, listen, signal: aborter.signal,
      send, share: (report, trigger) => pageExport.open(report, trigger), phase: () => phase, viewport, rectsFor, clipToScrollContainers, textTarget, excludedText,
      draw, pin, placePanel, onError: showError,
    }) : null;

    const panelSize = new ResizeObserver(() => {
      if (!aborter.signal.aborted && !view.hidden) placePanel(phase === 'edit' && pinnedAvailable() ? geometry(pinned).rects : []);
    });
    panelSize.observe(panel);

    function finish() {
      if (aborter.signal.aborted) return;
      if (phase === 'paused' && contextIsValid()) void send('paused-panel', { state: null }).catch(() => {});
      teardown();
    }

    function teardown() {
      if (aborter.signal.aborted) return;
      pageExport.close();
      captureViewer.destroy();
      panelSize.disconnect();
      aborter.abort();
      clearTimeout(previewTimer);
      clearInterval(contextTimer);
      try {
        unmount();
      } finally {
        host.remove();
        verify = () => false;
        dispose = null;
      }
    }

    function checkContext() {
      if (host.isConnected && contextIsValid()) return true;
      finish();
      return false;
    }

    // A manifest read checks the renderer context without waking the worker.
    const contextTimer = setInterval(checkContext, 1000);
    listen(host, retireEvent, teardown, { once: true });

    function underlying(x, y, caret = false) {
      shield.style.pointerEvents = 'none';
      const layerHidden = historyLayer.hidden;
      historyLayer.hidden = true;
      try {
        if (!caret) return document.elementFromPoint(x, y);
        const range = document.caretRangeFromPoint(x, y);
        const text = range?.startContainer;
        return text?.nodeType === Node.TEXT_NODE && !text.parentElement.closest(excludedText) ?
          { text, offset: range.startOffset } : null;
      } finally {
        shield.style.removeProperty('pointer-events');
        historyLayer.hidden = layerHidden;
      }
    }

    function domTarget(element) {
      if (!element || element === host) return null;
      return {
        dom: element, selection: { kind: 'dom', selector: selectorFor(element), tag: element.localName, anchor: elementAnchor(element) },
        rects: () => clipToScrollContainers(element.getClientRects(), element.parentElement),
      };
    }

    function draw(rects, { hover = false, text = false, color: stroke = color } = {}) {
      marks.style.setProperty('--mark', stroke);
      const children = rects.map(rect => {
        const box = node('div', { class: 'mark' + (hover ? ' hover' : '') + (text ? ' text' : '') });
        setBox(box, rect);
        return box;
      });
      marks.replaceChildren(...children);
    }

    function placePanel(rects = []) {
      const v = viewport();
      const pad = 12;
      const limit = (value, min, max) => Math.max(min, Math.min(value, max));
      panel.style.maxWidth = Math.max(0, v.width - 2 * pad) + 'px';
      panel.style.maxHeight = Math.max(0, v.height - 2 * pad) + 'px';
      const width = panel.offsetWidth;
      const height = panel.offsetHeight;
      const bound = { left: v.offsetX + pad, right: v.offsetX + v.width - pad,
        top: v.offsetY + pad, bottom: v.offsetY + v.height - pad };
      let x = panelPosition?.x ?? bound.right - width;
      let y = panelPosition?.y ?? bound.top;
      if (!panelPosition && rects.length) {
        const left = Math.min(...rects.map(rect => rect.x));
        const right = Math.max(...rects.map(rect => rect.x + rect.width));
        const top = Math.min(...rects.map(rect => rect.y));
        const bottom = Math.max(...rects.map(rect => rect.y + rect.height));
        if (right + pad + width <= bound.right) { x = right + pad; y = top; }
        else if (left - pad - width >= bound.left) { x = left - pad - width; y = top; }
        else if (bottom + pad + height <= bound.bottom) { x = left; y = bottom + pad; }
        else if (top - pad - height >= bound.top) { x = left; y = top - pad - height; }
      }
      panel.style.left = limit(x, bound.left, bound.right - width) + 'px';
      panel.style.top = limit(y, bound.top, bound.bottom - height) + 'px';
    }

    function updateHover() {
      if (!point || phase !== 'pick' || mode !== 'dom' || history?.inspecting()) return;
      const element = underlying(point.x, point.y);
      draw(element ? rectsFor(clipToScrollContainers(element.getClientRects(), element.parentElement), viewport()) : [], { hover: true });
    }

    function selectedRange(end) {
      if (!anchor || !end || !anchor.text.isConnected || !end.text.isConnected ||
          anchor.offset > anchor.text.length || end.offset > end.text.length) return null;
      const range = document.createRange();
      const backwards = anchor.text === end.text ? end.offset < anchor.offset :
        Boolean(anchor.text.compareDocumentPosition(end.text) & Node.DOCUMENT_POSITION_PRECEDING);
      const [start, finish] = backwards ? [end, anchor] : [anchor, end];
      range.setStart(start.text, start.offset);
      range.setEnd(finish.text, finish.offset);
      return range;
    }

    function updateText(x, y) {
      const range = selectedRange(underlying(x, y, true));
      if (!range) return null;
      const target = textTarget(range);
      draw(target ? rectsFor(target.rects(), viewport()) : [], { text: true });
      return target;
    }

    function updateArea(x, y, final = false) {
      const x1 = Math.min(anchor.x, x);
      const y1 = Math.min(anchor.y, y);
      const rect = { left: x1, top: y1, right: Math.max(anchor.x, x), bottom: Math.max(anchor.y, y) };
      const visible = rectsFor([rect], viewport());
      draw(visible, { hover: true });
      if (!visible.length || visible[0].width < 5 || visible[0].height < 5) return null;
      const scrollX = window.scrollX;
      const scrollY = window.scrollY;
      let element;
      if (final) {
        element = underlying((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2);
        if (!element || element === host) return null;
        // Prefer the closest container that encloses the entire marked area.
        while (element.parentElement && element !== document.body) {
          const box = element.getBoundingClientRect();
          if (box.left <= rect.left && box.right >= rect.right && box.top <= rect.top && box.bottom >= rect.bottom) break;
          element = element.parentElement;
        }
      }
      return {
        dom: element,
        selection: { kind: 'area', coordinateSpace: 'viewport-css', ...(element && { anchor: areaAnchor(element, rect) }) },
        rects: () => [{
          left: rect.left + scrollX - window.scrollX, right: rect.right + scrollX - window.scrollX,
          top: rect.top + scrollY - window.scrollY, bottom: rect.bottom + scrollY - window.scrollY,
        }],
      };
    }

    function pinnedAvailable() {
      return pinned && (!pinned.dom || pinned.dom.isConnected);
    }

    function geometry(target, privateFields = false) {
      const visible = viewport();
      const rects = rectsFor(target.rects(), visible);
      return {
        viewport: visible,
        scale: pixelScale(),
        screen: screenInfo(),
        rects,
        ...(privateFields && { masks: formMasks(visible) }),
      };
    }

    function pageUnchanged(token) {
      if (phase !== 'capture' || baseline?.token !== token || document.visibilityState !== 'visible' ||
          !host.matches(':popover-open') || !pinnedAvailable() || location.href !== baseline.href ||
          viewRevision !== baseline.revision) return false;
      return JSON.stringify(geometry(pinned, true)) === baseline.geometry;
    }

    function waitForPaint() {
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Volvé a la pestaña y marcá de nuevo.')), 1300);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          clearTimeout(timeout);
          resolve();
        }));
      });
    }

    async function pin(target) {
      if (!target || phase !== 'pick') return;
      const frame = geometry(target, true);
      if (!frame.rects.length) return;
      phase = 'capture';
      pinned = target;
      history.layout();
      view.hidden = true;
      const token = crypto.randomUUID();
      baseline = { token, href: location.href, revision: viewRevision, geometry: JSON.stringify(frame) };
      verify = pageUnchanged;
      draw(frame.rects, { text: target.selection.kind === 'text', color: target.selection.color });
      masks.replaceChildren(...frame.masks.map(rect => {
        const mask = node('div', { class: 'mask' });
        setBox(mask, rect);
        return mask;
      }));

      try {
        await waitForPaint();
        if (!pageUnchanged(token)) throw new Error('Cambió el área visible. Volvé a marcar.');
        const { id, dataUrl } = await send('capture', {
          token, snapshot: {
            viewport: frame.viewport, scale: frame.scale, screen: frame.screen,
            maskedFormAreas: frame.masks.length,
            selection: { ...target.selection, rects: frame.rects,
              ...(target.selection.kind === 'text' && { anchor: elementAnchor(target.dom) }) },
            build: buildEvidence(),
          },
        });
        draftId = id;
        if (aborter.signal.aborted) return;
        phase = 'edit';
        view.hidden = false;
        notice(error);
        syncReportMode();
        const revision = ++previewRevision;
        void showPreview(dataUrl, revision).catch(() => {
          if (phase === 'edit' && revision === previewRevision) {
            notice(error, 'Miniatura no disponible', { kind: 'error', description: 'Podés revisarla desde Borradores.' });
          }
        });
        textarea.focus({ preventScroll: true });
      } catch (reason) {
        if (aborter.signal.aborted) return;
        phase = 'pick';
        pinned = null;
        view.hidden = false;
        draw([]);
        notice(error, 'No se pudo capturar la selección', { kind: 'error', description: reason.message });
        history.layout();
        placePanel();
      } finally {
        masks.replaceChildren();
        if (verify === pageUnchanged) verify = () => false;
      }
    }

    async function showPreview(dataUrl, revision) {
      const bytes = Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), character => character.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), { resizeWidth: 640 });
      if (!aborter.signal.aborted && revision === previewRevision) {
        preview.width = bitmap.width;
        preview.height = bitmap.height;
        preview.getContext('2d').drawImage(bitmap, 0, 0);
      }
      bitmap.close();
    }

    function updateView() {
      viewRevision++;
      history?.schedule();
      if (phase === 'capture') return;
      if (phase === 'edit') {
        const rects = pinnedAvailable() ? geometry(pinned).rects : [];
        draw(rects, { text: pinned.selection.kind === 'text', color: pinned.selection.color });
        placePanel(rects);
      } else {
        updateHover();
        placePanel();
      }
    }

    function changeMode(next) {
      history?.clearDetail();
      history?.layout();
      mode = next;
      anchor = null;
      draw([]);
      shield.classList.toggle('text', mode === 'text');
      notice(error);
      placePanel();
    }

    const suppress = event => { event.preventDefault(); event.stopImmediatePropagation(); };
    for (const type of ['click', 'auxclick', 'dblclick', 'contextmenu', 'dragstart', 'mousedown', 'mouseup']) {
      listen(shield, type, suppress);
    }
    listen(shield, 'pointerdown', event => {
      if (!checkContext()) return;
      suppress(event);
      if (phase !== 'pick' || event.button !== 0) return;
      activePointer = event.pointerId;
      shield.setPointerCapture(event.pointerId);
      notice(error);
      if (mode === 'text') anchor = underlying(event.clientX, event.clientY, true);
      if (mode === 'area') anchor = { x: event.clientX, y: event.clientY };
    });
    listen(shield, 'pointermove', event => {
      event.stopPropagation();
      point = { x: event.clientX, y: event.clientY };
      updateHover();
      if (phase !== 'pick' || !anchor || event.pointerId !== activePointer) return;
      if (mode === 'area') updateArea(point.x, point.y);
      if (mode === 'text') updateText(point.x, point.y);
    });
    listen(shield, 'pointerup', event => {
      suppress(event);
      if (phase !== 'pick' || event.pointerId !== activePointer) return;
      activePointer = null;
      let target;
      if (mode === 'text') target = updateText(event.clientX, event.clientY);
      if (mode === 'area' && anchor) target = updateArea(event.clientX, event.clientY, true);
      if (mode === 'dom') target = domTarget(underlying(event.clientX, event.clientY));
      anchor = null;
      if (target) {
        target.selection.color = color;
        void history.select(target);
      }
      else if (mode !== 'dom') {
        draw([]);
        notice(error, 'Seleccioná un área visible', { description: mode === 'text' ?
          'Arrastrá sobre texto visible para fijar una cita.' : 'Arrastrá para marcar un rectángulo de al menos 5 × 5 píxeles.' });
      }
    });
    listen(shield, 'pointercancel', () => {
      activePointer = anchor = null;
      if (phase === 'pick') draw([]);
    });
    listen(shield, 'pointerleave', () => {
      if (phase === 'pick' && activePointer == null) { point = null; if (!history.inspecting()) draw([]); }
    });
    listen(shield, 'wheel', event => {
      if (!checkContext() || event.ctrlKey || event.metaKey) return;
      suppress(event);
      let element = underlying(event.clientX, event.clientY);
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport().height : 1;
      const left = (event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX) * unit;
      const top = (event.shiftKey && !event.deltaX ? 0 : event.deltaY) * unit;
      while (element && element !== document.scrollingElement) {
        const css = getComputedStyle(element);
        const x = element.scrollLeft;
        const y = element.scrollTop;
        if ((left && /auto|scroll/.test(css.overflowX)) || (top && /auto|scroll/.test(css.overflowY))) {
          element.scrollBy({ left, top, behavior: 'instant' });
          if (element.scrollLeft !== x || element.scrollTop !== y) return;
        }
        element = element.parentElement;
      }
      window.scrollBy({ left, top, behavior: 'instant' });
    }, { passive: false });

    listen(head, 'pointerdown', event => {
      if (event.button !== 0 || event.target.closest('button')) return;
      event.preventDefault();
      const box = panel.getBoundingClientRect();
      panelDrag = { id: event.pointerId, dx: event.clientX - box.left, dy: event.clientY - box.top };
      head.setPointerCapture(event.pointerId);
      head.classList.add('dragging');
    });
    listen(head, 'pointermove', event => {
      if (panelDrag?.id !== event.pointerId) return;
      panelPosition = { x: event.clientX - panelDrag.dx, y: event.clientY - panelDrag.dy };
      placePanel();
    });
    listen(head, 'lostpointercapture', () => {
      panelDrag = null;
      head.classList.remove('dragging');
      if (phase === 'paused') rememberReportMode();
    });
    listen(grip, 'keydown', event => {
      const direction = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[event.key];
      if (!direction) return;
      suppress(event);
      const box = panel.getBoundingClientRect();
      panelPosition = { x: box.left + direction[0] * 24, y: box.top + direction[1] * 24 };
      placePanel();
      if (phase === 'paused') rememberReportMode();
    });
    listen(close, 'click', () => {
      if (phase === 'edit') {
        if (!pendingDraftAction) resetPicker();
        return;
      }
      finish();
    });
    function rememberReportMode() {
      const state = phase === 'paused' ? { mode, color, position: panelPosition } : null;
      void send('paused-panel', { state }).catch(showError);
    }

    function syncReportMode() {
      const paused = phase === 'paused';
      tools.hidden = shield.hidden = phase !== 'pick';
      shield.classList.toggle('text', mode === 'text');
      editor.hidden = phase !== 'edit';
      heading.textContent = paused ? 'Plumon' : phase === 'edit' ? 'Nuevo reporte' : 'Marcar página';
      close.title = phase === 'edit' ? 'Cerrar editor y conservar borrador' : 'Cerrar panel';
      close.setAttribute('aria-label', close.title);
      history?.layout();
      updateView();
    }

    listen(reportMode, 'change', () => {
      if (activePointer != null && shield.hasPointerCapture(activePointer)) shield.releasePointerCapture(activePointer);
      point = activePointer = anchor = null;
      history?.clearDetail();
      draw([]);
      notice(error);
      phase = reportMode.checked ? (draftId ? 'edit' : 'pick') : 'paused';
      syncReportMode();
      rememberReportMode();
    });
    listen(window, 'keydown', event => {
      if (pageExport.isOpen) {
        if (event.key === 'Escape') {
          suppress(event);
          pageExport.close();
        }
        return;
      }
      if (event.key === 'Escape' && captureViewer.isOpen) {
        suppress(event);
        captureViewer.close();
        return;
      }
      if (event.key !== 'Escape' || phase === 'paused' || event.defaultPrevented || !checkContext()) return;
      event.preventDefault();
      event.stopPropagation();
      if (!history?.dismiss()) finish();
    }, { capture: true });
    listen(window, 'resize', () => { history?.schedule(true); updateView(); });
    listen(window, 'scroll', updateView, { capture: true });
    listen(window.visualViewport, 'resize', updateView);
    listen(window.visualViewport, 'scroll', updateView);
    listen(document, 'visibilitychange', () => {
      viewRevision++;
      if (document.visibilityState === 'visible' && checkContext()) {
        void refreshProject();
        void history?.refresh();
        pageExport.reloadProjects();
      }
    });
    listen(window.navigation, 'currententrychange', pageExport.close);
    listen(window, 'focus', checkContext);
    listen(window, 'pagehide', teardown);

    function showError(reason) {
      if (aborter.signal.aborted) return;
      notice(error, 'No se pudo completar la operación', {
        kind: 'error', description: reason.message || 'Abrí Borradores para recuperar el borrador.',
      });
      updateView();
    }

    function showProject(project) {
      if (aborter.signal.aborted) return;
      projectRevision++;
      projectState = project;
      fillClassification(editor, projectChoices(project), readClassification(editor));
      projectLine.hidden = false;
      sessionButton.hidden = false;
      projectName.textContent = project?.name ?? 'Sin proyecto para esta web';
      projectFolder.hidden = !project || Boolean(project.folder);
      sessionStatus.hidden = !project;
      const state = project?.session ? 'active' : project?.sessionEndedAt ? 'finished' : 'idle';
      sessionStatus.dataset.sessionState = state;
      sessionStatus.textContent = { active: 'Sesión activa', finished: 'Sesión finalizada', idle: 'Sin sesión activa' }[state];
      sessionButton.textContent = project?.session ? 'Finalizar sesión' : 'Activar sesión';
      if (phase !== 'capture') updateView();
    }

    async function refreshProject() {
      if (!compatible || sessionButton.disabled) return;
      const revision = ++projectRevision;
      try {
        const { project } = await send('project-state');
        if (revision === projectRevision) showProject(project);
      } catch {}
    }

    listen(sessionButton, 'click', async () => {
      if (projectState === undefined || sessionButton.disabled || pendingDraftAction) return;
      const active = projectState?.session;
      sessionButton.disabled = true;
      projectRevision++;
      try {
        const { project } = active ?
          await send('close-session', { sessionId: active.id }) : await send('start-session');
        showProject(project);
      } catch (reason) { showError(reason); }
      finally { sessionButton.disabled = false; }
    });

    const draftFields = () => ({ id: draftId, comment: textarea.value, classification: readClassification(editor) });
    function persistEdit() {
      const id = draftId;
      void send('edit', draftFields()).catch(reason => {
        if (phase === 'edit' && draftId === id && !pendingDraftAction) showError(reason);
      });
    }
    for (const input of classificationInputs(editor)) listen(input, 'change', persistEdit);
    listen(textarea, 'input', () => {
      save.disabled = share.disabled = !textarea.value.trim();
      persistEdit();
      const revision = ++previewRevision;
      clearTimeout(previewTimer);
      previewTimer = setTimeout(async () => {
        if (!draftId || pendingDraftAction) return;
        try {
          const { dataUrl } = await send('preview', { id: draftId, comment: textarea.value });
          await showPreview(dataUrl, revision);
        } catch {}
      }, 250);
    });
    listen(options, 'click', () => { void send('options').catch(showError); });
    function setDraftBusy(busy) {
      pendingDraftAction = busy;
      for (const input of classificationInputs(editor)) input.disabled = busy || !!confirmed;
      textarea.readOnly = !!confirmed;
      textarea.disabled = discard.disabled = close.disabled = reportMode.disabled = busy;
      save.disabled = share.disabled = busy || !textarea.value.trim();
    }

    function resetPicker() {
      clearTimeout(previewTimer);
      previewRevision++;
      draftId = pinned = point = baseline = null;
      confirmed = null;
      textarea.readOnly = false;
      textarea.value = '';
      fillClassification(editor, projectChoices(projectState));
      preview.width = preview.height = 0;
      phase = 'pick';
      notice(error);
      draw([]);
      syncReportMode();
      tools.querySelector('[data-state="on"]')?.focus({ preventScroll: true });
    }

    listen(discard, 'click', async () => {
      if (phase !== 'edit' || pendingDraftAction) return;
      setDraftBusy(true);
      try {
        await send('discard', { id: draftId });
        if (aborter.signal.aborted) return;
        resetPicker();
      } catch (reason) {
        if (!aborter.signal.aborted) showError(reason);
      } finally {
        setDraftBusy(false);
      }
    });
    async function saveReport(button) {
      if (phase !== 'edit' || pendingDraftAction || !textarea.value.trim()) return;
      clearTimeout(previewTimer);
      setDraftBusy(true);
      const label = button.textContent;
      button.textContent = 'Guardando…';
      notice(error);
      try {
        const id = draftId;
        const result = await send('save', draftFields());
        if (aborter.signal.aborted) return;
        resetPicker();
        showProject(result.project);
        void history.refresh();
        notifySaved(result.folder + '/' + result.relativePath);
        if (button === share) void pageExport.open({ id, relativePath: result.relativePath }, view.querySelector('[data-state="on"]'));
      } catch (reason) {
        if (reason.confirmed) {
          confirmed = reason.confirmed;
          textarea.value = confirmed.comment;
          fillClassification(editor, projectChoices(projectState), confirmed.classification);
        }
        showError(reason);
      } finally {
        setDraftBusy(false);
        button.textContent = label;
      }
    }
    listen(save, 'click', () => saveReport(save));
    listen(share, 'click', () => saveReport(share));
    if (!compatible) {
      panel.dataset.stale = '';
      shield.hidden = true;
      tools.hidden = true;
      byId('report-mode-row').hidden = true;
      heading.textContent = 'Actualizá Plumon';
      hint.textContent = 'En chrome://extensions, recargá Plumon y después actualizá esta página.';
    } else if (paused) syncReportMode();
    placePanel();
    void refreshProject();
    void history?.refresh();
    return finish;
  }
})();
