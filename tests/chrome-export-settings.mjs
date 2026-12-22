// Exercise the standard Chrome folder flow with no registered native host.
import assert from 'node:assert/strict';
import { cp, mkdtemp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openChrome, evaluate, wait } from './chrome-cdp.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const temp = await mkdtemp(join(tmpdir(), 'feedback-shell-'));
const ext = join(temp, 'extension');
await cp(join(project, 'extension'), ext, { recursive: true });
const optionsPage = join(ext, 'options.html');
const optionsHTML = await readFile(optionsPage, 'utf8');
await writeFile(optionsPage, optionsHTML.replace('<script type="module"', '<script src="test-permission.js"></script><script type="module"'));
await writeFile(join(ext, 'test-permission.js'), `
  if (new URLSearchParams(location.search).has('permission-test')) {
    for (const method of ['queryPermission', 'requestPermission']) {
      const original = FileSystemHandle.prototype[method];
      FileSystemHandle.prototype[method] = function (options) {
        if (this.name === 'reportes') return new Promise(() => {});
        return original.call(this, options);
      };
    }
    const originalSetTimeout = window.setTimeout;
    window.setTimeout = (callback, delay, ...args) =>
      originalSetTimeout(callback, delay === 30000 ? 75 : delay, ...args);
  }
`);
const launchPage = join(ext, 'launch.html');
const launchHTML = await readFile(launchPage, 'utf8');
await writeFile(launchPage, launchHTML.replace('<script type="module"', '<script src="test-launch.js"></script><script type="module"'));
await writeFile(join(ext, 'test-launch.js'), `
  window.launchRequests = [];
  document.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!['cursor:', 'claude:', 'codex:'].includes(link?.protocol)) return;
    event.preventDefault();
    window.launchRequests.push(link.href);
  }, true);
`);
const manifest = JSON.parse(await readFile(join(ext, 'manifest.json')));
assert.ok(![...manifest.permissions, ...manifest.optional_permissions].includes('downloads'));
const downloads = join(temp, 'downloads');
await mkdir(downloads);
const originals = join(temp, 'reportes');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jw4UAAAAASUVORK5CYII=', 'base64');
const app = openChrome(join(temp, 'profile'), ['--headless=new']);
try {
  await app.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  const { id } = await app.send('Extensions.loadUnpacked', { path: ext });
  const tab = await app.page('chrome-extension://' + id + '/options.html');
  const run = expr => evaluate(tab.call, expr, { userGesture: true });
  async function until(expr) {
    for (let i = 0; i < 160; i++) {
      if (await run(expr)) return;
      await wait(50);
    }
    throw new Error(expr + ' · ' + await run("location.href + ' · ' + document.body.innerText.slice(-700)"));
  }
  await until("!!document.querySelector('#project-form')");
  const originalIds = await run(`(async()=>{
    const folder=await(await navigator.storage.getDirectory()).getDirectoryHandle('reportes',{create:true});
    const {putSetting,putDraft}=await import('./db.js');
    const portalFolder=await(await navigator.storage.getDirectory()).getDirectoryHandle('portal',{create:true});
    await putSetting('projects',[{id:'checkout',name:'Checkout',origins:['https://example.test'],destination:folder},{id:'portal',name:'Portal',origins:['https://portal.example.test'],destination:portalFolder}]);
    const canvas = new OffscreenCanvas(320, 180);
    canvas.getContext('2d').fillRect(0, 0, 320, 180);
    const capture = await canvas.convertToBlob({type:'image/png'});
    for (const [host, project] of [['example.test'], ['portal.example.test'], ['unknown.example.test'],
      ['portal.example.test', {id:'checkout',name:'Checkout'}]]) {
      await putDraft({id:crypto.randomUUID(),comment:'Prueba',png:capture,
        details:{url:'https://'+host,path:'/',date:{iso:'2026-11-24T12:00:00Z'},selection:{kind:'dom',selector:'main'},browser:{name:'Chrome'},os:{name:'macOS'},
          screen:{width:800,height:600},viewport:{width:800,height:600,scrollX:0,scrollY:0},scale:{browserZoom:1,devicePixelRatio:1,visualViewport:1}},
        ...(project ? {placement:{project}} : {})});
    }
    const {writeFile}=await import('./report.js');
    const ids = [];
    for(let i=0;i<8;i++){
      const id=crypto.randomUUID(), dir=await folder.getDirectoryHandle(id,{create:true});
      ids.push(id);
      const report={id, schemaVersion:1, comment:'Hallazgo '+(i+1), url:'https://example.test/pago',date:{iso:'2026-11-24T12:00:00Z'},selection:{kind:'dom',selector:'main'}};
      await writeFile(dir,'reporte.json',JSON.stringify(report));await writeFile(dir,'reporte.md',report.comment);
      await writeFile(dir,'captura.png',Uint8Array.from(atob(${JSON.stringify(png.toString('base64'))}),c=>c.charCodeAt(0)));
    }
    return ids;
  })()`);
  for (const id of originalIds) {
    await mkdir(join(originals, id), { recursive: true });
    await writeFile(join(originals, id, 'captura.png'), png);
  }
  const optionsURL = 'chrome-extension://' + id + '/options.html?project=checkout';
  await tab.call('Page.navigate', { url: optionsURL + '&permission-test=1' });
  await until("document.querySelector('#folder-name')?.textContent === 'reportes'");
  assert.equal(await run("document.querySelector('#choose').disabled"), false);
  await until("document.querySelector('#folder-state').textContent.includes('No se pudo comprobar el permiso')");
  assert.equal(await run("document.querySelector('#authorize').hidden"), false);
  assert.equal(await run("document.querySelector('#rebuild').disabled"), true);
  await run("document.querySelector('#authorize').click()");
  await until("document.querySelector('#folder-notice').textContent.includes('Chrome no respondió')");
  assert.equal(await run("document.querySelector('#choose').disabled"), false);
  await tab.call('Page.navigate', { url: optionsURL });
  await until("document.querySelector('#folder-state')?.textContent === 'Escritura autorizada.'");
  const selectProject = value => run(`{
    const select = document.querySelector('#project-select');
    select.value = ${JSON.stringify(value)};
    select.dispatchEvent(new Event('change'));
  }`);
  await until("document.querySelector('#project-name')?.value === 'Checkout'");
  assert.equal(await run("document.querySelector('#drafts') === null"), true);
  await run(`window.setInput = (input, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  window.statusButton = label => [...document.querySelectorAll('#status-settings button')].find(b => b.getAttribute('aria-label') === label);
  window.chip = name => [...document.querySelectorAll('#status-settings .status-chip')].find(c => c.title.endsWith(' · ' + name));
  setInput(document.querySelector('#new-priority'), 'Urgente');
  setInput(document.querySelector('#new-priority').closest('form').querySelector('[type=color]'), '#713da1');`);
  await run("statusButton('Agregar estado de Prioridad').click()");
  await until("chip('Urgente')?.style.getPropertyValue('--status-color') === '#713da1'");
  await run("setInput(chip('Urgente').closest('li').querySelector('[type=color]'), '#a92850')");
  await until("chip('Urgente')?.style.getPropertyValue('--status-color') === '#a92850'");
  await run("setInput(document.querySelector('#new-priority'), 'urgente'); statusButton('Agregar estado de Prioridad').click()");
  await until("document.querySelector('#error-priority')?.textContent.includes('Ya existe')");
  for (const name of ['Diseño (Figma)', 'Desarrollo']) {
    await run(`statusButton(${JSON.stringify('Eliminar ' + name)}).click()`);
    await until(`!chip(${JSON.stringify(name)})`);
  }
  await selectProject('portal');
  assert.equal(await run("!!chip('Urgente') || !chip('Desarrollo')"), false);
  await selectProject('checkout');
  assert.equal(await run("chip('Urgente').style.getPropertyValue('--status-color')"), '#a92850');
  assert.equal(await run("!!chip('Desarrollo')"), false);
  for (const width of [1200, 390]) {
    await tab.call('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await run("document.querySelector('#classification-heading').scrollIntoView({block:'start'})");
    assert.ok(await run('document.documentElement.scrollWidth <= innerWidth'));
    const shot = await tab.call('Page.captureScreenshot', {format:'png'});
    await writeFile(join(temp, 'clasificacion-' + width + '.png'), Buffer.from(shot.data, 'base64'));
  }
  await tab.call('Emulation.clearDeviceMetricsOverride');
  await until("!!document.querySelector('a[data-page=\"drafts.html\"]')");
  const go = async page => {
    await run(`document.querySelector('a[data-page="${page}"]').click()`);
    await until(`location.pathname.endsWith('${page}') && document.querySelector('#project-select')?.value === 'checkout'`);
  };
  await go('drafts.html');
  await until("document.querySelector('#draft-count')?.textContent === '2 borradores pendientes.'");
  await selectProject('portal');
  await until("document.querySelector('#draft-count').textContent === '1 borrador pendiente.'");
  await selectProject('');
  await until("document.querySelector('#draft-count').textContent === '4 borradores pendientes.'");
  await selectProject('checkout');
  await go('options.html');
  await until("!document.querySelector('#open-folder').disabled");
  await run(`window.showDirectoryPicker = async options => {
    const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('reportes');
    window.openedFolder = options.mode === 'read' && await folder.isSameEntry(options.startIn);
    throw new DOMException('Cancelado', 'AbortError');
  }; document.querySelector('#open-folder').click();`);
  await until('window.openedFolder === true');
  assert.equal(await run("document.querySelector('#native-setup') === null"), true);
  await go('drafts.html');
  await run("document.querySelector('#delete-drafts').click()");
  await until("document.querySelector('[role=alertdialog]')?.textContent.includes('¿Eliminar los 2 borradores?')");
  await run("document.querySelector('[data-slot=alert-dialog-action]').click()");
  await until("document.querySelector('#draft-count').textContent === 'Este proyecto no tiene borradores pendientes.'");
  await selectProject('');
  await until("document.querySelector('#draft-count').textContent === '2 borradores pendientes.'");
  await selectProject('checkout');
  const rect = "(()=>{const {x,y,height}=document.querySelector('.shell-header h1').getBoundingClientRect();return {x,y,height}})()";
  const before = await run(rect);
  await run("document.querySelector('a[data-page=\"exports.html\"]').click()");
  await until("document.querySelectorAll('[data-slot=checkbox]').length >= 8");
  assert.deepEqual(await run(rect), before);
  assert.equal(await run("document.querySelector('.shell-header h1').textContent"), 'Reportes');
  await run("document.querySelector('[data-classify]').click(); document.querySelector('#edit-priority').value='Urgente'; document.querySelector('#classification-form').requestSubmit()");
  await until("document.querySelector('.report[data-priority=Urgente]') !== null");
  assert.equal(await run("document.querySelector('.report[data-priority=Urgente] .status-chip').style.getPropertyValue('--status-color')"), '#a92850');
  const historyURL = await run('location.href');
  for (const selector of ['.report nav [data-capture]', '.report .thumb']) {
    await run(`document.querySelector(${JSON.stringify(selector)}).click()`);
    let preview;
    for (let i = 0; i < 100 && !preview; i++) {
      const { targetInfos } = await app.send('Target.getTargets');
      preview = targetInfos.find(target => target.url.startsWith('blob:chrome-extension://' + id + '/') && target.type === 'page');
      if (!preview) await wait(40);
    }
    assert.ok(preview, 'La captura debe abrir en otra pestaña desde ' + selector);
    const call = await app.attach(preview.targetId);
    for (let i = 0; i < 100 && !await evaluate(call, 'document.images[0]?.naturalWidth'); i++) await wait(40);
    assert.equal(await evaluate(call, 'document.images[0]?.naturalWidth'), 1);
    assert.equal(await run('location.href'), historyURL);
    await app.send('Target.closeTarget', { targetId: preview.targetId });
  }
  for (const width of [1024, 375]) {
    await tab.call('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    assert.ok(await run('document.documentElement.scrollWidth <= innerWidth'));
    const offset = await run(`(() => {
      const icon = document.querySelector('.shell-project > svg').getBoundingClientRect();
      const select = document.querySelector('#project-select').getBoundingClientRect();
      return Math.abs(icon.y + icon.height / 2 - select.y - select.height / 2);
    })()`);
    assert.ok(offset < 0.5, 'El icono de carpeta debe estar centrado a ' + width + 'px');
    const shot = await tab.call('Page.captureScreenshot', {format:'png'});
    await writeFile(join(temp, 'exportaciones-'+width+'.png'),Buffer.from(shot.data,'base64'));
  }
  await tab.call('Emulation.clearDeviceMetricsOverride');
  await run(`window.q=s=>document.querySelector(s);q('[aria-label="Exportar todos"]').click();
    q('#export-agent-trigger').focus()`);
  const selectTypography = await run(`[...document.querySelectorAll('.export-select')].map(control => {
    const { fontFamily, fontSize, fontWeight, lineHeight, height } = getComputedStyle(control);
    return { fontFamily, fontSize, fontWeight, lineHeight, height };
  })`);
  assert.equal(selectTypography.length, 4);
  for (const style of selectTypography) assert.deepEqual(style, selectTypography[0]);
  await tab.call('Input.dispatchKeyEvent', {type:'keyDown', key:'ArrowDown', code:'ArrowDown'});
  await until("document.querySelectorAll('.agent-option > svg:first-child').length === 4");
  assert.equal(await run("q('.agent-option:last-child').textContent"), 'ChatGPT');
  await until("q('.agent-menu').getBoundingClientRect().top > 0");
  const menuOnTop = await run(`(() => {
    const layout = q('.export-layout');
    const field = q('#export-mode');
    const { left, top, width, height } = field.getBoundingClientRect();
    // Radix disables pointer events outside the list while it is open.
    // Include the underlying form temporarily to check its actual stacking order.
    layout.style.pointerEvents = 'auto';
    try {
      const layers = document.elementsFromPoint(left + width / 2, top + height / 2);
      const menu = layers.findIndex(element => element.closest('.agent-menu'));
      const control = layers.indexOf(field);
      return menu >= 0 && control > menu;
    } finally {
      layout.style.removeProperty('pointer-events');
    }
  })()`);
  assert.ok(menuOnTop, 'El menú de Agente debe quedar por encima del selector de conversaciones');
  assert.equal(await run("getComputedStyle(q('.agent-menu')).backgroundColor"),
    await run("getComputedStyle(q('#export-dialog')).backgroundColor"));
  const dropdown = await tab.call('Page.captureScreenshot', {format:'png'});
  await writeFile(join(temp, 'agentes.png'), Buffer.from(dropdown.data, 'base64'));
  await run("q('.agent-option:nth-child(3)').focus()");
  await tab.call('Input.dispatchKeyEvent', {type:'keyDown', key:'Enter', code:'Enter'});
  await until("q('#export-agent').value === 'cowork'");
  assert.ok(await run("!!q('#export-agent-trigger .export-agent-value > svg:first-child')"));
  assert.equal(await run("q('[data-export] .export-divider').dataset.orientation"), 'vertical');
  await run(`
    window.launched=[];document.addEventListener('click',e=>{const a=e.target.closest('a');if(['cursor:', 'claude:', 'codex:'].includes(a?.protocol)){e.preventDefault();launched.push(a.href)}},true);
    q('#export-open').click()`);
  await until('window.launched?.length === 1');
  assert.equal(await run("q('#export-folder')"), null);
  const link = new URL(await run('launched[0]'));
  assert.equal(link.hostname, 'cowork');
  assert.deepEqual(link.searchParams.getAll('file'), []);
  const batchPrompt = link.searchParams.get('q');
  assert.match(batchPrompt, /carpeta local de reportes «reportes»/);
  for (const id of originalIds) assert.ok(batchPrompt.includes('reportes/' + id + '/captura.png'));
  assert.deepEqual(await readdir(downloads), []);
  await run(`q('#export-close').click(); q('[data-export=one]').click();
    Object.defineProperty(navigator.clipboard, 'writeText', {configurable: true, value: async text => { window.copiedReport = text; }});
    q('#export-copy').click()`);
  const singleId = await run("q('[data-export=one]').closest('.report').dataset.id");
  const singlePrompt = await run('window.copiedReport');
  assert.ok(singlePrompt.includes('reportes/' + singleId + '/captura.png'));
  assert.ok(singlePrompt.includes('reportes/' + singleId + '/reporte.md'));
  assert.equal(originalIds.filter(id => singlePrompt.includes(id)).length, 1);
  assert.deepEqual(await readdir(downloads), []);

  const handoff = new URLSearchParams({ project: 'checkout', ids: originalIds.join(','), agent: 'cowork', root: originals });
  const indexed = await app.page('chrome-extension://' + id + '/exports.html#' + handoff);
  const indexRun = expr => evaluate(indexed.call, expr, { userGesture: true });
  for (let i = 0; i < 100 && !await indexRun("document.querySelector('#export-dialog')?.open"); i++) await wait(40);
  const absoluteLink = new URL(await indexRun(`(() => {
    let result;
    document.addEventListener('click', event => {
      const anchor = event.target.closest('a');
      if (anchor?.protocol !== 'claude:') return;
      event.preventDefault();
      result = anchor.href;
    }, true);
    document.querySelector('#export-open').click();
    return result;
  })()`));
  const files = absoluteLink.searchParams.getAll('file');
  assert.deepEqual(new Set(files), new Set(originalIds.map(id => join(originals, id, 'captura.png'))));
  for (const file of files) assert.deepEqual(await readFile(file), png);
  await app.send('Target.closeTarget', { targetId: indexed.targetId });
  await app.send('Target.activateTarget', { targetId: tab.targetId });
  await run("q('#export-close').click(); q('[data-export=many]').click()");
  await run(`q('#export-task').value='figma';q('#export-task').dispatchEvent(new Event('input'));
    q('#export-figma').value='https://www.figma.com/design/fixture/Feedback?node-id=1-2&note=' + 'x'.repeat(11000);
    q('#export-open').click()`);
  await until("q('#export-message').textContent.includes('Selección guardada')");
  const manifestFile = await run(`(async () => {
    const { listProjects } = await import('./projects.js');
    const { destination } = (await listProjects()).find(project => project.id === 'checkout');
    for await (const entry of destination.values()) {
      if (entry.name.startsWith('seleccion-')) return { name: entry.name, text: await (await entry.getFile()).text() };
    }
  })()`);
  assert.ok(manifestFile.text.includes('reportes/' + singleId + '/captura.png'));
  await run("q('#export-open').click()");
  const manifestLink = new URL(await run('launched[1]'));
  assert.ok(manifestLink.searchParams.get('q').includes('reportes/' + manifestFile.name));
  assert.deepEqual(await readdir(downloads), []);
  await run("q('#export-task').value='resolve'; q('#export-task').dispatchEvent(new Event('input'))");
  assert.ok(await run("q('#export-copy-target').parentElement.hidden"));
  await run(`q('#export-mode').value='separate';q('#export-mode').dispatchEvent(new Event('input'));q('#export-agent').value='cursor';q('#export-agent').dispatchEvent(new Event('change'))`);
  assert.equal(await run("q('#export-project').options.length"), 1);
  assert.ok(await run("!q('#export-project-menu').contains(q('.repo-import'))"));
  await run(`window.writeCursorHistory = async path => {
    const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('workspaceStorage',{create:true});
    const entry = await folder.getDirectoryHandle('reciente',{create:true});
    const stream = await (await entry.getFileHandle('workspace.json',{create:true})).createWritable();
    await stream.write(JSON.stringify({folder:path}));
    await stream.close();
    return folder;
  };
  window.cursorPicks = 0;
  window.showDirectoryPicker = async () => {
    cursorPicks++;
    return writeCursorHistory('file:///mi%20espacio/detectado');
  };
  q('.repo-import summary').click()`);
  await until("!!q('.repo-source-path textarea')");
  assert.match(await run("q('.repo-source-path textarea').value"), /Cursor.*workspaceStorage$/);
  await run("q('#import-projects').click()");
  await until("q('#export-project').options[1]?.text === 'detectado'");
  assert.equal(await run("q('#export-project').options[1].value"), '/mi espacio/detectado');
  assert.equal(await run("import('./db.js').then(async db => (await db.getSetting('agent-source:cursor')).name)"), 'workspaceStorage');
  await run(`(async () => {
    await writeCursorHistory('file:///mi%20espacio/actualizado');
    q('#export-close').click();
    q('[data-export=many]').click();
  })()`);
  await until("q('#export-project').options[1]?.text === 'actualizado'");
  assert.ok(await run("q('#export-project').options.length === 2 && cursorPicks === 1"));
  await run(`window.chooseRepo = () => {
    const select = q('#export-project');
    select.selectedIndex = 1;
    select.dispatchEvent(new Event('change', {bubbles:true}));
  };
  chooseRepo();
  q('.repo-import').open = false;
  q('#export-mode').value='separate';
  q('#export-mode').dispatchEvent(new Event('input'))`);
  assert.equal(await run("q('#export-project').selectedOptions[0].text"), 'actualizado');
  assert.equal(await run("q('#export-copy-target').value"),'all');
  assert.ok(await run(`(() => {
    const select = q('#export-copy-target');
    const width = select.getBoundingClientRect().width;
    select.value = select.options[1].value;
    const fits = select.getBoundingClientRect().width > width;
    select.value = 'all';
    return fits;
  })()`));
  await tab.call('Emulation.setDeviceMetricsOverride', {width:1024,height:850,deviceScaleFactor:1,mobile:false});
  const modal = await tab.call('Page.captureScreenshot', {format:'png'});
  await writeFile(join(temp,'seleccion.png'),Buffer.from(modal.data,'base64'));
  await run("q('#export-open').click()");
  await until("document.querySelector('#export-message').textContent.includes('Apertura solicitada')");
  const cursorLinks = (await run('launched')).filter(link => link.startsWith('cursor:'));
  assert.equal(cursorLinks.length, 1);
  const cursorPrompt = new URL(cursorLinks[0]).searchParams.get('text');
  const reportIds = prompt => [...prompt.matchAll(/^Reporte ([\w-]+)/gm)].map(match => match[1]);
  const ids = new Set(reportIds(cursorPrompt));
  assert.equal(ids.size, 8);
  assert.match(cursorPrompt, /tarea independiente/);
  assert.match(cursorPrompt, /confirma la creación y el inicio de las tareas y qué modelo quiere usar/);
  assert.ok(cursorPrompt.includes('/mi espacio/actualizado'));
  assert.deepEqual(await run(`(() => {
    const alert = q('#export-message [data-slot=alert]');
    return [alert.dataset.kind, !!alert.querySelector('svg'), !!alert.querySelector('[data-slot=alert-description]').textContent,
      getComputedStyle(alert).animationName];
  })()`), ['success', true, true, 'feedback-alert-in']);
  for (const width of [1024, 375]) {
    await tab.call('Emulation.setDeviceMetricsOverride', {width,height:850,deviceScaleFactor:1,mobile:false});
    await run("q('#export-dialog').scrollTop = q('#export-dialog').scrollHeight");
    await wait(200);
    const screenshot = await tab.call('Page.captureScreenshot', {format:'png'});
    await writeFile(join(temp,'aviso-'+width+'.png'),Buffer.from(screenshot.data,'base64'));
  }
  await run("q('#export-message [data-dismiss-notice]').click()");
  assert.equal(await run("getComputedStyle(q('#export-message [data-slot=alert]')).animationName"), 'feedback-alert-out');
  await until("!q('#export-message [data-slot=alert]')");
  await run(`window.showOpenFilePicker = async options => {
    if (options.id !== 'agent-source-codex') throw new Error('Selector de agente incorrecto');
    const root = await navigator.storage.getDirectory();
    const file = await root.getFileHandle('.codex-global-state.json', { create: true });
    const stream = await file.createWritable();
    await stream.write(JSON.stringify({'electron-saved-workspace-roots': ['/proyecto/codex']}));
    await stream.close();
    return [file];
  };
  q('#export-agent').value='codex';q('#export-agent').dispatchEvent(new Event('change'));
  q('.repo-import summary').click()`);
  await until("!!q('.repo-source-path textarea')");
  assert.match(await run("q('.repo-source-path textarea').value"), /\.codex-global-state\.json$/);
  const source = await tab.call('Page.captureScreenshot', {format:'png'});
  await writeFile(join(temp,'importacion-chatgpt.png'),Buffer.from(source.data,'base64'));
  await run(`Object.defineProperty(navigator.clipboard, 'writeText', {value: async path => { window.copiedSource = path; }});
    q('[aria-label="Copiar ruta sugerida"]').click()`);
  assert.equal(await run('window.copiedSource'), await run("q('.repo-source-path textarea').value"));
  await run("q('#import-projects').click()");
  await until("q('#export-project').options[1]?.text === 'codex'");
  assert.equal(await run("import('./db.js').then(async db => (await db.getSetting('agent-source:codex')).kind)"), 'file');
  await run("chooseRepo()");
  await run(`Object.defineProperty(navigator, 'userActivation', {configurable: true, value: {isActive: false}});
    q('#export-open').click()`);
  await until("q('#export-message').textContent.includes('Apertura solicitada')");
  const relays = (await app.send('Target.getTargets')).targetInfos.filter(target => target.url.includes('/launch.html#'));
  assert.equal(relays.length, 1);
  const codex = await app.attach(relays[0].targetId);
  for (let i = 0; i < 100 && !await evaluate(codex, 'window.launchRequests?.length'); i++) await wait(40);
  const requested = await evaluate(codex, 'window.launchRequests');
  assert.equal(requested.length, 1);
  const codexLink = new URL(requested[0]);
  assert.equal(codexLink.protocol, 'codex:');
  assert.equal(codexLink.searchParams.get('path'), '/proyecto/codex');
  const codexPrompt = codexLink.searchParams.get('prompt');
  assert.deepEqual(new Set(reportIds(codexPrompt)), ids);
  assert.match(codexPrompt, /Esperá la confirmación y la elección del modelo/);
  await app.send('Target.activateTarget', { targetId: tab.targetId });
  await run("q('#reset-projects').click()");
  await until("q('.repo-import').open && !!q('.repo-source-path textarea') && q('#export-project').options.length === 1");
  assert.equal(await run("q('#export-project').value"), '');
  assert.equal(await run("import('./db.js').then(db => db.getSetting('agent-source:codex'))"), undefined);
  await run("q('#export-close').click();q('[data-export=many]').click()");
  assert.equal(await run("q('#export-project').options.length"), 1);
  await run("q('#export-agent').value='cursor';q('#export-agent').dispatchEvent(new Event('change'))");
  await until("q('#export-project').options[1]?.text === 'actualizado'");
  await run("q('#export-close').click();q('#project-select').value='';q('#project-select').dispatchEvent(new Event('change'))");
  await until("location.search.includes('new=1') && document.activeElement?.id === 'project-name'");
  await tab.call('Emulation.clearDeviceMetricsOverride');
  await until("!!document.querySelector('a[data-page=\"drafts.html\"]')");
  await selectProject('portal');
  await run("document.querySelector('a[data-page=\"drafts.html\"]').click()");
  await until("document.querySelector('#draft-count')?.textContent === '1 borrador pendiente.'");
  await run("document.querySelector('.draft:not([hidden]) details').open = true");
  await until("!!document.querySelector('.draft:not([hidden]) [data-classification=priority]')");
  await run(`const draft = document.querySelector('.draft:not([hidden])');
    const priority = draft.querySelector('[data-classification=priority]');
    priority.value = 'Baja'; priority.dispatchEvent(new Event('change'));`);
  await until("import('./db.js').then(async db => (await db.listDrafts()).some(d => d.details.classification?.priority === 'Baja'))");
  await tab.call('Page.reload');
  await until("document.querySelector('#draft-count')?.textContent === '1 borrador pendiente.'");
  await run("document.querySelector('.draft:not([hidden]) details').open = true");
  await until("document.querySelector('.draft:not([hidden]) [data-classification=priority]')?.value === 'Baja'");
  await run(`const row=document.querySelector('.draft:not([hidden])');
    row.querySelector('textarea').value='Prueba ampliada reciente';
    row.querySelector('textarea').dispatchEvent(new Event('input',{bubbles:true}));
    row.querySelector('[data-action=expand]').click();`);
  await until("document.querySelector('.capture-viewer img')?.naturalHeight > 180");
  const fullPreview = await run(`(async()=>{
    const [draft] = (await (await import('./db.js')).listDrafts()).filter(d=>d.details.url==='https://portal.example.test');
    return (await chrome.runtime.sendMessage({channel:'feedback-visual',type:'preview',id:draft.id,comment:'Prueba ampliada reciente',full:true})).dataUrl;
  })()`);
  assert.equal(await run("document.querySelector('.capture-viewer img').src"), fullPreview);
  await writeFile(join(temp, 'borrador-ampliado.png'), Buffer.from((await tab.call('Page.captureScreenshot')).data, 'base64'));
  await run("[...document.querySelectorAll('.capture-viewer button')].find(b=>b.textContent==='100 %').click()");
  assert.equal(await run("document.querySelector('.capture-viewer-stage').dataset.fit"), 'false');
  await tab.call('Input.dispatchKeyEvent', { type:'keyDown', key:'Escape' });
  await until("!document.querySelector('.capture-viewer').open");
  assert.equal(await run("document.querySelector('.draft:not([hidden]) textarea').value"), 'Prueba ampliada reciente');
  await run("document.querySelector('.draft:not([hidden]) [data-action=save]').click()");
  await until("document.querySelector('#draft-count').textContent === 'Este proyecto no tiene borradores pendientes.'");
  await run("document.querySelector('a[data-page=\"exports.html\"]').click()");
  await until("document.querySelector('.report[data-priority=Baja]')?.textContent.includes('Prueba')");
  console.log('Chrome verificó importación, actualización, nombres de proyectos, reinicio por agente y exportación a Cowork, Cursor y ChatGPT.');
  console.log(temp);
} finally {await app.close();}
