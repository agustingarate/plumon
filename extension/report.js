import { classificationLines, reportChips, reportColors, reportFields } from './classification.js';
import { chipTemplates, indexClassifyButton, indexFont, indexLicense, indexStyles, indexSearch, indexButton, indexPreviewButton, indexPreviewLink, indexExportButton, indexExportDialog, indexExportScript } from './index-ui.js';
import { REPORT_ID } from './db.js';
import { isReportFolder, matchesReportFolder, SESSION_FOLDER, shortId } from './names.js';

export const COMMENT_LIMIT = 4000;
const REPORT_VERSION = 1;
const INDEX_SIGNATURE = '<!-- feedback-visual:index -->';
export const TEXT_LIMIT = 256 * 1024;
const JOURNAL = 'pendiente.json';
const JOURNAL_LIMIT = 640 * 1024;
const FILES = { png: 'captura.png', markdown: 'reporte.md', json: 'reporte.json' };

export function publicUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('La página necesita una URL HTTP o HTTPS.');
  return { url: url.origin + url.pathname, path: url.pathname };
}

export function zonedDate(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, -1);
  const offset = -date.getTimezoneOffset();
  const digits = value => String(value).padStart(2, '0');
  const hours = digits(Math.floor(Math.abs(offset) / 60));
  const minutes = digits(Math.abs(offset) % 60);
  return {
    iso: local + (offset < 0 ? '-' : '+') + hours + ':' + minutes,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

export function pngDimensions(blob) {
  return blob.slice(0, 24).arrayBuffer().then(buffer => {
    const bytes = new DataView(buffer);
    if (bytes.byteLength !== 24 || bytes.getUint32(0) !== 0x89504e47 ||
        bytes.getUint32(4) !== 0x0d0a1a0a || bytes.getUint32(12) !== 0x49484452) {
      throw new Error('Chrome no devolvió una captura PNG válida.');
    }
    const width = bytes.getUint32(16);
    const height = bytes.getUint32(20);
    if (!width || !height) throw new Error('La captura está vacía.');
    return { width, height };
  });
}

export function makeReport(draft) {
  const { id, comment, details } = draft;
  const schemaVersion = details.session || details.commentArea ? 2 : REPORT_VERSION;
  return { schemaVersion, id, ...details, comment: comment.trim(), files: FILES };
}

function block(value) {
  const text = String(value);
  const longest = Math.max(2, ...(text.match(/`+/g) || []).map(run => run.length));
  const fence = '`'.repeat(longest + 1);
  return fence + '\n' + text + '\n' + fence;
}

function size(value) {
  return value.width + ' × ' + value.height;
}

export function reportMarkdown(report) {
  const { selection, date, browser, os, screen, viewport, scale, png } = report;
  const target = selection.kind === 'text'
    ? ['### Cita', '', block(selection.quote), '', '### Contexto', '',
      block(selection.before + ' […] ' + selection.after), '', '### Ubicación DOM', '', block(selection.selector)]
    : selection.kind === 'area'
      ? ['### Área libre', '', 'Coordenadas y dimensiones de la marca en píxeles CSS.', '', block(JSON.stringify(selection.rects))]
      : ['### Ubicación DOM', '', block(selection.selector)];
  const build = report.build
    ? ['', '## Build', '', block(report.build.value), '', 'Fuente', '', block(report.build.source)]
    : [];

  const markdown = [
    '# Feedback visual', '',
    '## Comentario', '', block(report.comment), '',
    '![Captura con la marca y el comentario](captura.png)', '',
    ...(report.session ? ['## Sesión', '', block(report.project.name), '', 'Inicio · ' + report.session.startedAt.iso,
      'ID de sesión · ' + shortId(report.session.id), 'ID de reporte · ' + shortId(report.id), ''] : []),
    '## Página', '', block(report.url), '', 'Ruta', '', block(report.path), '',
    '## Selección', '', ...target, '',
    '## Entorno', '',
    '- Fecha y zona horaria · ' + date.iso + ' (' + date.timeZone + ')',
    '- Navegador · ' + [browser.name, browser.version].filter(Boolean).join(' '),
    '- Sistema operativo · ' + [os.name, os.version].filter(Boolean).join(' '),
    '- Pantalla en píxeles CSS · ' + size(screen),
    '- Área visible en píxeles CSS · ' + size(viewport),
    '- Desplazamiento de página en píxeles CSS · ' + viewport.scrollX + ', ' + viewport.scrollY,
    '- Escala · zoom de Chrome ' + scale.browserZoom + '×, densidad CSS ' + scale.devicePixelRatio +
      '×, zoom visual ' + scale.visualViewport + '×',
    '- PNG en píxeles · ' + size(png),
    ...(report.viewportPng ? ['- Área de la página dentro del PNG · ' + size(report.viewportPng)] : []),
    '- Áreas de formularios ocultas en el PNG · ' + (report.privacy?.maskedFormAreas ?? 0), ...build, '',
  ].join('\n');
  return classifiedMarkdown(markdown, report);
}

// Only replace our classification block. A report may contain hand-written notes.
function classifiedMarkdown(markdown, report) {
  const heading = markdown.match(/^# [^\n]*\n+/)?.[0] || '';
  const body = markdown.slice(heading.length).replace(/^## Clasificación\n\n(`{3,})\n[\s\S]*?\n\1\n\n/, '');
  const lines = classificationLines(report);
  return heading + (lines.length ? '## Clasificación\n\n' + block(lines.join('\n')) + '\n\n' : '') + body;
}

const htmlEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const html = value => String(value).replace(/[&<>"']/g, character => htmlEntities[character]);

function reportLink(href, label) {
  return indexButton.replace('__INDEX_HREF__', () => html(href)).replace('__INDEX_LABEL__', () => html(label));
}

function exportButton(scope, label) {
  return indexExportButton.replace('__SCOPE__', scope).replaceAll('__LABEL__', label);
}

const historyDate = new Intl.DateTimeFormat('es-AR', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
});

function displayDate(iso) {
  // The ISO offset records the local time at capture, even when the index travels.
  return historyDate.format(new Date(iso.replace(/[+-]\d{2}:?\d{2}$/, 'Z')));
}

function historyTime(iso, label = '') {
  return '<time datetime="' + html(iso) + '">' + label + html(displayDate(iso)) + '</time>';
}

export function historyParts(reports, { sessionName, projectId, paletteProject, settings = false } = {}) {
  const sorted = [...reports].sort((a, b) => Date.parse(b.date.iso) - Date.parse(a.date.iso));
  const sessionReport = sessionName ? sorted[0] : null;
  const pageTitle = sessionName ? 'Reportes de la sesión' : 'Índice general';
  const sessionMeta = sessionReport ? '<p class="history-meta" id="session-meta"><span>' + html(sessionReport.project.name) + '</span>' +
    historyTime(sessionReport.session.startedAt.iso, 'Inicio · ') +
    '<span class="history-id">ID de sesión ' + shortId(sessionReport.session.id) + '</span></p>' : '';
  const backLink = sessionName ? reportLink('../index.html', 'Índice general') : '';
  const groups = new Map();
  for (const report of sorted) {
    const key = report.session?.directory ?? '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(report);
  }
  const sections = [...groups.values()].map(group => {
    const { session, project } = group[0];
    const title = session ? 'Sesión de ' + project.name : 'Reportes anteriores';
    const groupLabel = session ? title + ' · ' + displayDate(session.startedAt.iso) + ' · ' + shortId(session.id) : title;
    const meta = session ? '<p class="history-meta">' + historyTime(session.startedAt.iso, 'Inicio · ') +
      '<span class="history-id">ID de sesión ' + shortId(session.id) + '</span></p>' : '';
    const rows = group.map(report => {
      const path = html(report.relativePath ?? report.id);
      const capture = path + '/captura.png';
      const thumb = settings ? 'button' : 'a';
      const thumbAttrs = settings ? 'type="button"' : 'href="' + capture + '" target="_blank" rel="noopener"';
      const quote = report.selection.kind === 'text' ? '<p class="quote">' + html(report.selection.quote) + '</p>' : '';
      const target = report.selection.kind === 'area' ? JSON.stringify(report.selection.rects) :
        report.selection.kind === 'text' ? report.selection.quote : report.selection.selector;
      const attributes = reportFields.map(({ key }) => 'data-' + key.toLowerCase() + '="' + html(report.classification?.[key] || '') + '"').join(' ');
      const palette = !report.project?.id || report.project.id === paletteProject?.id ? paletteProject : undefined;
      const classification = reportChips(report, palette).map(chip => {
        const tokens = { __FIELD__: html(chip.label), __VALUE__: html(chip.name), '#010203': chip.color };
        return chipTemplates[chip.icon].replace(/__FIELD__|__VALUE__|#010203/g, token => tokens[token]);
      }).join('');
      return `<li class="report" ${attributes} data-id="${html(report.id)}" data-path="${path}" data-target="${html(target || '')}" data-viewport="${html(report.viewport ? size(report.viewport) : '')}">
      <${thumb} class="thumb" data-capture ${thumbAttrs} aria-label="Ver captura en otra pestaña"><img loading="lazy" ${settings ? 'data-preview="' + html(report.id) + '"' : 'src="' + capture + '"'} alt=""></${thumb}>
      <div class="detail">
        <div class="history-meta">${historyTime(report.date.iso)}<span class="history-id">ID de reporte ${shortId(report.id)}</span></div>
        <p class="comment">${html(report.comment)}</p>
        <p class="url">${html(report.url)}</p>${quote}
        ${classification ? '<div class="report-chips">' + classification + '</div>' : ''}
        <nav aria-label="Archivos del reporte">
          ${settings ? indexClassifyButton : ''}
          ${settings ? '' : reportLink(path + '/reporte.md', 'Markdown')}
          ${settings ? '' : reportLink(path + '/reporte.json', 'JSON')}
          ${settings ? indexPreviewButton : indexPreviewLink.replace('__CAPTURE__', () => capture)}
          ${exportButton('one', 'Exportar')}
        </nav>
      </div>
    </li>`;
    }).join('\n');
    const link = session && !settings ? reportLink(session.directory + '/index.html', 'Ver índice de la sesión') : '';
    const heading = !sessionName && (session || groups.size > 1) ?
      '<div class="session-header"><div><h2>' + html(title) + '</h2>' + meta + '</div>' + link + '</div>' : '';
    const startedAt = session ? ' data-started-at="' + html(session.startedAt.iso) + '"' : '';
    return '<section class="session" data-title="' + html(groupLabel) + '"' + startedAt + '>' + heading + '<ul>' + rows + '</ul></section>';
  }).join('\n');
  const styles = `
${settings ? '@scope (#history) {' : `${indexStyles}
@font-face{font-family:Geist;src:url(${indexFont}) format('woff2');font-weight:100 900;font-display:swap}
:root{color-scheme:light;background:var(--background);color:var(--foreground);font:100%/1.5 Geist,system-ui,sans-serif}
body{font-family:Geist,system-ui,sans-serif}[data-history]{max-width:57rem;margin:auto;padding:clamp(1.25rem,5vw,3rem)}`}
header{border-bottom:1px solid var(--border);padding-bottom:1.25rem}h1{font-size:2rem;font-weight:600;line-height:1.15;letter-spacing:-.03em;margin:0 0 .55rem}.index-tools{display:grid;justify-items:start;gap:.85rem;margin-top:1.25rem}.index-search{width:min(100%,27rem)}.muted{color:var(--muted-foreground);font-size:.875rem;margin-bottom:.6rem}
p{margin:.3rem 0;overflow-wrap:anywhere}.count,.history-meta,.url,.quote{color:var(--muted-foreground);font-size:.875rem}.count{margin-top:1rem}
.session-header{display:flex;align-items:center;justify-content:space-between;gap:.5rem 1rem;flex-wrap:wrap;margin:1.5rem 0 .35rem}
.session h2{font-size:1.05rem;font-weight:600;line-height:1.3;margin:0;overflow-wrap:anywhere}
.history-meta{display:flex;align-items:baseline;flex-wrap:wrap;gap:.15rem .75rem;line-height:1.4}
.history-id{white-space:nowrap}
[hidden]{display:none!important}ul{list-style:none;margin:0;padding:0}.report{display:grid;grid-template-columns:12rem minmax(0,1fr);gap:1.15rem;padding:1.1rem 0;border-bottom:1px solid var(--border)}
.report[hidden]{display:none}.thumb{display:block;align-self:start;background:var(--muted);border-radius:.4rem;overflow:hidden}.thumb img{display:block;width:100%;aspect-ratio:16/10;object-fit:contain}
.thumb:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
.comment{white-space:pre-wrap;font-weight:650}nav{display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.6rem}
@media(max-width:29rem){.report{grid-template-columns:minmax(0,1fr);gap:.6rem}.thumb{max-width:14rem}}
#export-dialog{margin:auto;width:min(42rem,calc(100% - 2rem));max-height:90dvh;overflow-y:auto;overscroll-behavior:contain;border:1px solid var(--border);border-radius:.8rem;background:var(--background);color:var(--foreground);padding:0}
#export-dialog::backdrop{background:rgb(0 0 0 / .45)}
.export-layout{display:grid;gap:1rem;padding:1.25rem}.export-heading,.export-actions{display:flex;justify-content:space-between;gap:.6rem;align-items:center;flex-wrap:wrap}
.export-heading h2{font-size:1.2rem;font-weight:600}.export-actions{justify-content:flex-end}
.classification-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(10rem,100%),1fr));gap:.65rem}
.classification-fields [data-slot=native-select-wrapper]{width:100%}
#report-filters{width:min(100%,40rem)}
#export-list{max-height:30dvh;overflow:auto;padding:.65rem;border:1px solid var(--border);border-radius:.5rem}
#export-list label{display:flex;align-items:center;gap:.65rem;padding:.35rem;overflow-wrap:anywhere;cursor:pointer;font-size:.8125rem;line-height:1.35}
#export-list [data-slot=checkbox]{flex:none}#export-list fieldset{min-width:0;margin-top:.65rem;border-top:1px solid var(--border)}
#export-list legend{max-width:100%}
#export-list legend,#export-list>label{font-weight:600}
#export-list img{width:3rem;height:2rem;object-fit:contain;flex:none;background:var(--muted)}
.export-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(14rem,100%),1fr));gap:.75rem}
.export-fields [data-slot=native-select-wrapper]{width:100%}
.export-select{width:100%;height:2.25rem;padding:0 .75rem;font-size:.875rem;font-weight:400;line-height:1.25rem;border-color:var(--input);background:var(--background)}
select.export-select{padding-inline-end:2.25rem}
.export-select:hover{background:var(--accent);color:var(--accent-foreground)}
.export-select .export-chevron,.export-select+[data-slot=native-select-icon]{color:var(--muted-foreground);opacity:1}
.export-select+[data-slot=native-select-icon]{right:.75rem}
.export-selection-comment{white-space:pre-wrap;font-weight:500}
.export-comment{background:var(--muted);padding:.75rem 1rem;border-radius:.35rem;min-width:0}
.export-comment figcaption{font-size:.75rem;font-weight:600;color:var(--muted-foreground)}
.export-comment blockquote{white-space:pre-wrap;overflow-wrap:anywhere;margin:.3rem 0 0;font-weight:500}
.export-icons,.copy-control{display:inline-flex;align-items:center}
[data-export] .export-divider[data-orientation=vertical]{height:1rem;margin-inline:.125rem}
.export-icons>span,.export-icons>small{display:grid;place-items:center;width:1.6rem;height:1.6rem;border:2px solid var(--background);border-radius:50%;background:var(--secondary);color:var(--foreground)}
.export-icons>*+*{margin-inline-start:-.45rem}.export-icons>small{font:500 .75rem/1 Geist,sans-serif}
.export-icons [data-brand=Figma]{background:#d9f0e8;color:#184f40}.export-icons [data-brand=Claude]{background:#f7daca;color:#8c4129}.export-icons svg{width:.85rem;height:.85rem}
.copy-control button,.copy-control select{height:2.25rem;padding-block:0;font-weight:500;line-height:1.25rem}
.copy-control button{border-radius:.4rem 0 0 .4rem}
.copy-control select{border-radius:0 .4rem .4rem 0;padding-inline:.625rem 1.6rem;field-sizing:content;background:var(--background)}
.copy-control select:hover{background:var(--accent)}
.copy-control [data-slot=native-select-icon]{right:.375rem;width:.875rem;height:.875rem;opacity:1}
.repo-import>summary{display:inline-flex;align-items:center;gap:.5rem;min-height:2rem;max-width:100%;border-radius:.35rem;font-size:.875rem;font-weight:500;cursor:pointer}
.repo-import>summary::-webkit-details-marker{display:none}
.repo-import>summary:hover{text-decoration:underline;text-underline-offset:.18em}
.repo-import>summary:focus-visible{outline:2px solid var(--ring);outline-offset:2px}
.repo-import>summary>svg{width:1rem;height:1rem;color:var(--muted-foreground)}
.repo-import[open]>summary>svg{transform:rotate(180deg)}
.repo-source{display:grid;gap:.625rem;margin-top:.375rem;padding:.75rem;background:var(--muted);border-radius:.5rem;font-size:.8125rem}
.repo-source p{margin:0;overflow-wrap:anywhere}
.repo-source-path{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:.35rem;width:100%}
.repo-source-path textarea{overflow-wrap:anywhere;background:var(--background)}
.repo-source>div:empty{display:none}
.export-agent-value{display:inline-flex;align-items:center;gap:.5rem}
.export-agent-value>svg{color:var(--muted-foreground)}
.agent-menu{min-width:var(--radix-select-trigger-width);max-height:var(--radix-select-content-available-height);overflow:auto;padding:.25rem;border:1px solid var(--border);border-radius:.5rem;background:var(--background);color:var(--foreground);box-shadow:0 .35rem 1rem #0002}
.agent-option{display:grid;grid-template-columns:1rem minmax(0,1fr) 1rem;align-items:center;gap:.5rem;padding:.45rem .5rem;border-radius:.25rem;outline:none;font-size:.875rem;cursor:default}
.agent-option[data-highlighted]{background:var(--accent);color:var(--accent-foreground)}
.agent-option svg{width:1rem;height:1rem}.agent-option>svg{color:var(--muted-foreground)}
.copy-control:has([hidden]) button{border-radius:.4rem}.copy-control select{border-left:0}#export-list fieldset>div>label{padding:.45rem .25rem .45rem 1rem}
#export-dialog footer{display:grid;gap:.75rem}
#export-dialog footer>:empty{display:none}
#export-count,#export-reopen{font-size:.875rem}#export-count{margin:0}#export-reopen a{text-decoration:underline}
${settings ? '}' : ''}`;
  const body = `<section data-history data-exports="${settings ? '' : (globalThis.chrome?.runtime?.getURL?.('exports.html') || '')}" data-project="${html(projectId ?? sessionReport?.project?.id ?? sorted.find(report => report.project?.id)?.project.id ?? '')}">
<header>${settings ? '' : '<h1>' + pageTitle + '</h1>'}${sessionMeta}${backLink}<div class="index-tools">${indexSearch}${sorted.length ? exportButton('many', 'Exportar todos') : ''}</div></header>
<p class="count" role="status" id="count">${sorted.length ? sorted.length + (sorted.length === 1 ? ' reporte' : ' reportes') : 'Todavía no hay reportes.'}</p>
${reports.issues?.length ? '<aside role="status"><p>Archivos pendientes o inválidos:</p><ul>' + reports.issues.map(issue => '<li>' + html(issue.path) + ': ' + html(issue.error) + '</li>').join('') + '</ul></aside>' : ''}${sections}</section>${indexExportDialog}`;
  return { body, styles, pageTitle };
}

export function renderIndex(reports, options) {
  const { body, styles, pageTitle } = historyParts(reports, options);
  return `<!doctype html>
${INDEX_SIGNATURE}
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="feedback-index-id" content="${crypto.randomUUID()}">
<!-- ${indexLicense} -->
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src file: 'self'; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${pageTitle} · Feedback visual</title>
<style>${styles}</style></head><body>${body}
<script>${indexExportScript}</script></body></html>\n`;
}

export async function writeFile(folder, name, content) {
  const handle = await folder.getFileHandle(name, { create: true });
  const stream = await handle.createWritable();
  try {
    await stream.write(content);
    await stream.close();
  } catch (error) {
    try { await stream.abort(); } catch {}
    throw error;
  }
}

async function readText(folder, file, limit = TEXT_LIMIT) {
  const value = await (await folder.getFileHandle(file)).getFile();
  if (value.size > limit) throw Object.assign(new Error(file + ' supera el límite de lectura.'), { name: 'ReportDataError' });
  return value.text();
}

function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}

async function pendingOperation(folder) {
  try { const text = await readText(folder, JOURNAL, JOURNAL_LIMIT); return text.trim() ? JSON.parse(text) : null; }
  catch (error) { if (error.name === 'NotFoundError') return null; throw error; }
}

async function writeOperation(folder, operation) {
  const content = JSON.stringify(operation);
  if (new Blob([JSON.stringify(operation.report, null, 2) + '\n']).size > TEXT_LIMIT ||
      new Blob([operation.markdown]).size > TEXT_LIMIT || new Blob([content]).size > JOURNAL_LIMIT) {
    throw Object.assign(new Error('El reporte supera el límite de texto permitido; los archivos anteriores se conservaron.'), { name: 'ReportDataError' });
  }
  await writeFile(folder, JOURNAL, content);
}

async function finishOperation(folder, operation) {
  await writeFile(folder, FILES.markdown, operation.markdown);
  await writeFile(folder, FILES.json, JSON.stringify(operation.report, null, 2) + '\n');
  await writeFile(folder, JOURNAL, JSON.stringify(operation.kind === 'classification'
    ? { done: true, indexPending: true, beforeClassification: operation.beforeClassification } : { done: true }) + '\n');
}

// Once ready, the PNG is stable. Recovery only rolls the matching text forward.
async function recoverOperation(folder, name, sessionName, restartSave = false) {
  const operation = await pendingOperation(folder);
  if (!operation || operation.done === true) return operation?.indexPending ? operation : null;
  if (!operation.ready) throw Object.assign(new Error('Guardado pendiente; reintentá desde Borradores.'), { name: 'ReportPendingError' });
  if (!validReport(operation.report, name, sessionName) || typeof operation.markdown !== 'string' ||
      new Blob([operation.markdown]).size > TEXT_LIMIT) {
    throw Object.assign(new Error('Registro de recuperación inválido.'), { name: 'ReportDataError' });
  }
  if (restartSave && operation.kind === 'save') {
    let committed;
    try { committed = JSON.parse(await readText(folder, FILES.json)); }
    catch (error) { if (!['NotFoundError', 'SyntaxError'].includes(error.name)) throw error; }
    if (JSON.stringify(committed) !== JSON.stringify(operation.report)) return null;
  }
  await pngDimensions(await (await folder.getFileHandle(FILES.png)).getFile());
  await finishOperation(folder, operation);
  return operation;
}

function validReport(report, name, sessionName) {
  return report && [1, 2].includes(report.schemaVersion) && matchesReportFolder(name, report.id) &&
    typeof report.comment === 'string' && typeof report.url === 'string' && validDate(report.date?.iso) &&
    ['text', 'dom', 'area'].includes(report.selection?.kind) &&
    (sessionName ? report.session?.directory === sessionName && REPORT_ID.test(report.session.id) &&
      validDate(report.session.startedAt?.iso) && typeof report.project?.name === 'string' : !report.session);
}

async function readCompletedReport(folder, name, sessionName, expectedId, include, issues = []) {
  try {
    const operation = await pendingOperation(folder);
    if (operation && operation.done !== true) {
      throw Object.assign(new Error('Operación pendiente; reintentá el guardado o reconstruí el índice.'), { name: 'ReportPendingError' });
    }
    const report = JSON.parse(await readText(folder, FILES.json));
    if (!validReport(report, name, sessionName)) throw Object.assign(new Error('Formato de reporte inválido.'), { name: 'ReportDataError' });
    if (expectedId && report.id !== expectedId) throw new Error('Esa carpeta de reporte ya contiene otro identificador.');
    if (include && !include(report)) return null;
    const png = await (await folder.getFileHandle(FILES.png)).getFile();
    const markdown = await (await folder.getFileHandle(FILES.markdown)).getFile();
    await pngDimensions(png);
    if (!markdown.size) throw Object.assign(new Error('reporte.md está vacío.'), { name: 'ReportDataError' });
    return report;
  } catch (error) {
    if (['NotFoundError', 'TypeMismatchError', 'SyntaxError', 'ReportDataError', 'ReportPendingError'].includes(error.name) ||
        error.message === 'Chrome no devolvió una captura PNG válida.' || error.message === 'La captura está vacía.') {
      issues.push({ path: [sessionName, name].filter(Boolean).join('/'), error: error.message });
      return null;
    }
    throw error;
  }
}

export async function assertIndexTarget(folder) {
  let existing;
  try {
    existing = await (await folder.getFileHandle('index.html')).getFile();
  } catch (error) {
    if (error.name === 'NotFoundError') return false;
    if (error.name !== 'TypeMismatchError') throw error;
  }
  if (existing && (existing.size === 0 || (await existing.slice(0, 256).text()).includes(INDEX_SIGNATURE))) return true;
  throw Object.assign(new Error('La carpeta ya tiene otro index.html. Elegí una carpeta dedicada.'), { name: 'IndexConflictError' });
}

async function collectSessionReports(folder, sessionName, include, issues = []) {
  const reports = [];
  for await (const [name, entry] of folder.entries()) {
    if (entry.kind !== 'directory' || !isReportFolder(name)) continue;
    const report = await readCompletedReport(entry, name, sessionName, undefined, include, issues);
    if (report) reports.push({ ...report, relativePath: name });
  }
  return reports;
}

// Read the same completed reports used by the offline indexes, without rewriting files.
export async function projectReports(folder, projectId, url) {
  const reports = [];
  reports.issues = [];
  const include = report => (!url || report.url === url) && (!report.project?.id || report.project.id === projectId);
  const add = (report, relativePath) => {
    reports.push({ ...report, relativePath });
  };
  for await (const [name, entry] of folder.entries()) {
    if (entry.kind !== 'directory') continue;
    if (SESSION_FOLDER.test(name)) {
      for (const report of await collectSessionReports(entry, name, include, reports.issues)) add(report, name + '/' + report.relativePath);
    } else if (REPORT_ID.test(name)) {
      const report = await readCompletedReport(entry, name, undefined, undefined, include, reports.issues);
      if (report) add(report, name);
    }
  }
  return reports.sort((a, b) => Date.parse(b.date.iso) - Date.parse(a.date.iso));
}

export async function pageReports(folder, projectId, url, project) {
  return (await projectReports(folder, projectId, url)).map(report => {
    const { id, selection, viewport, comment, date, relativePath } = report;
    return { id, selection, viewport, comment, date, relativePath, chips: reportChips(report, project) };
  });
}

async function locateReport(folder, projectId, url, id, path) {
  const parts = typeof path === 'string' ? path.split('/') : [];
  const name = parts.at(-1);
  const session = parts.length === 2 ? parts[0] : undefined;
  if (!((parts.length === 1 && name === id) || (session && SESSION_FOLDER.test(session))) ||
      !matchesReportFolder(name, id)) throw new Error('Ruta de reporte inválida.');
  const parent = session ? await folder.getDirectoryHandle(session) : folder;
  const directory = await parent.getDirectoryHandle(name);
  const report = await readCompletedReport(directory, name, session, id);
  if (!report || report.url !== url || (report.project?.id && report.project.id !== projectId)) {
    throw new Error('El reporte ya no está en esta pantalla.');
  }
  return { report, directory };
}

export async function updateClassification(folder, projectId, record, classification, project) {
  const parts = record.relativePath.split('/');
  if (!((parts.length === 1 && parts[0] === record.id) || (parts.length === 2 && SESSION_FOLDER.test(parts[0]))) ||
      !matchesReportFolder(parts.at(-1), record.id)) throw new Error('Ruta de reporte inválida.');
  const parent = parts.length === 2 ? await folder.getDirectoryHandle(parts[0]) : folder;
  const target = await parent.getDirectoryHandle(parts.at(-1));
  const recovered = await recoverOperation(target, parts.at(-1), parts.length === 2 ? parts[0] : undefined);
  const { report, directory } = await locateReport(folder, projectId, record.url, record.id, record.relativePath);
  for (const { key } of reportFields) {
    if (report.classification?.[key] !== record.classification?.[key] && report.classification?.[key] !== classification[key] &&
        !(recovered && recovered.beforeClassification?.[key] === record.classification?.[key])) {
      throw new Error('La clasificación cambió en otra pestaña. Recargá la lista y volvé a intentarlo.');
    }
  }
  const previousColors = Object.fromEntries(reportFields.filter(({ key }) => classification[key] === report.classification?.[key])
    .map(({ key }) => [key, report.classificationColors?.[key]]));
  report.classification = classification;
  report.classificationColors = reportColors({ classification, classificationColors: previousColors }, project);
  await assertIndexTarget(folder);
  const existing = await (await directory.getFileHandle(FILES.markdown)).getFile();
  if (existing.size > TEXT_LIMIT) throw new Error('reporte.md supera el límite de lectura; las notas se conservaron.');
  const operation = { kind: 'classification', ready: true, report, beforeClassification: record.classification || {}, markdown: classifiedMarkdown(await existing.text(), report) };
  try {
    await writeOperation(directory, operation);
    await finishOperation(directory, operation);
    await rebuildIndex(folder, project);
    await writeFile(directory, JOURNAL, '{"done":true}\n');
  } catch (error) {
    // A failed acknowledgement can follow a fully committed update. Let the
    // editor retry against that revision while retaining its current inputs.
    try {
      const current = await readCompletedReport(directory, parts.at(-1), parts.length === 2 ? parts[0] : undefined);
      if (current) error.record = { ...current, relativePath: record.relativePath };
    } catch {}
    throw error;
  }
}

export async function pageCapture(folder, projectId, url, id, path) {
  const { directory } = await locateReport(folder, projectId, url, id, path);
  const file = await (await directory.getFileHandle(FILES.png)).getFile();
  return file instanceof Blob ? file : file.readImage();
}

async function recoverForIndex(directory, name, session) {
  try { await recoverOperation(directory, name, session); }
  catch (error) {
    if (!['ReportPendingError', 'ReportDataError', 'SyntaxError', 'NotFoundError', 'TypeMismatchError'].includes(error.name) &&
        !['Chrome no devolvió una captura PNG válida.', 'La captura está vacía.'].includes(error.message)) throw error;
  }
}

export async function rebuildIndex(folder, project) {
  await assertIndexTarget(folder);
  const reports = [];
  reports.issues = [];
  const sessions = [];
  for await (const [name, entry] of folder.entries()) {
    if (entry.kind !== 'directory') continue;
    if (SESSION_FOLDER.test(name)) {
      const hasIndex = await assertIndexTarget(entry);
      for await (const [child, directory] of entry.entries()) {
        if (directory.kind === 'directory' && isReportFolder(child)) await recoverForIndex(directory, child, name);
      }
      const group = await collectSessionReports(entry, name, undefined, reports.issues);
      if (group.length || hasIndex) sessions.push({ name, entry, group });
    } else if (REPORT_ID.test(name)) {
      await recoverForIndex(entry, name);
      const report = await readCompletedReport(entry, name, undefined, undefined, undefined, reports.issues);
      if (report) reports.push({ ...report, relativePath: name });
    }
  }
  for (const { name, entry, group } of sessions) {
    await writeFile(entry, 'index.html', renderIndex(group, { sessionName: name, paletteProject: project }));
    for (const report of group) reports.push({ ...report, relativePath: name + '/' + report.relativePath });
  }
  await writeFile(folder, 'index.html', renderIndex(reports, { paletteProject: project }));
  return reports.length;
}

export async function publishReport(folder, draft, project, onConfirmed = async () => {}) {
  const report = makeReport(draft);
  if (report.classification) report.classificationColors = reportColors(report, project);
  const sessionName = report.session?.directory;
  const name = draft.placement?.reportDirectory || report.id;
  const parent = sessionName ? await folder.getDirectoryHandle(sessionName, { create: true }) : folder;
  const directory = await parent.getDirectoryHandle(name, { create: true });
  try { await recoverOperation(directory, name, sessionName, true); }
  catch (error) { if (error.name !== 'ReportPendingError') throw error; }
  const completed = await readCompletedReport(directory, name, sessionName, report.id);
  if (!completed) {
    const operation = { kind: 'save', ready: false, report, markdown: reportMarkdown(report) };
    await writeOperation(directory, operation);
    await writeFile(directory, FILES.png, draft.png);
    operation.ready = true;
    await writeOperation(directory, operation);
    await finishOperation(directory, operation);
  }
  await onConfirmed(completed || report);
  await rebuildIndex(folder, project);
  return name;
}
