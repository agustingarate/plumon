import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, cp, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate, openChrome, wait } from './chrome-cdp.mjs';

const html = `<!doctype html><meta charset=utf-8><style>
  body{margin:0;font:18px Arial;height:200vh}main{margin:100px;width:460px}button{width:120px;height:44px}
  p{margin:60px 0}aside{width:140px;height:80px;background:#dedede}</style>
  <main><button id="action" onclick="this.dataset.used='yes'">Guardar</button><p>Seleccioná estas palabras para comentar.</p><aside id="box"></aside><a href="/siguiente">Continuar</a></main>`;
const server = createServer((_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end(html); });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const output = await mkdtemp(join(tmpdir(), 'feedback-history-'));
const project = fileURLToPath(new URL('../', import.meta.url));
const native = process.argv.includes('--native');
const extension = native ? join(output, 'extension') : join(project, 'extension');
if (native) {
  await cp(join(project, 'extension'), extension, { recursive: true });
  const manifest = JSON.parse(await readFile(join(extension, 'manifest.json')));
  manifest.permissions.push(...manifest.optional_permissions);
  delete manifest.optional_permissions;
  await writeFile(join(extension, 'manifest.json'), JSON.stringify(manifest));
  await mkdir(join(output, 'reports'));
}
const profile = join(output, 'profile');
const app = openChrome(profile, ['--headless=new']);
async function until(check, label) {
  for (let i = 0; i < 100; i++) {
    const result = await check();
    if (result) return result;
    await wait(60);
  }
  throw Error('Tiempo agotado · ' + label);
}

try {
  const { id } = await app.send('Extensions.loadUnpacked', { path: extension });
  if (native) execFileSync('python3', [join(project, 'native/instalar.py'), id, '--chrome-user-data-dir', profile]);
  const initialSettings = await app.page('chrome-extension://' + id + '/options.html');
  await until(() => evaluate(initialSettings.call, "document.querySelector('#choose')?.disabled === false"), 'extensión lista');
  const destination = native ? `await (await import('./destination.js')).chooseNativeFolder(${JSON.stringify(join(output, 'reports'))})` :
    "await (await navigator.storage.getDirectory()).getDirectoryHandle('reportes',{create:true})";
  const tab = await app.page(origin + '/pantalla');
  await until(() => evaluate(tab.call, "!!document.querySelector('#action')"), 'pantalla');
  async function activate() {
    await app.send('Target.activateTarget', { targetId: tab.targetId });
    const { targetInfos } = await app.send('Target.getTargets', { filter: [{ type: 'tab' }] });
    const active = targetInfos.find(info => info.url.startsWith(origin) && info.embedderData.tabActive);
    await app.send('Extensions.triggerAction', { id, targetId: active.targetId });
  }
  let root;
  async function findPanel() {
    root = null;
    await until(async () => {
      const { root: doc } = await tab.call('DOM.getDocument', { depth: -1, pierce: true });
      const find = node => node.attributes?.includes('data-feedback-visual-panel') ? node : node.children?.map(find).find(Boolean);
      const shadow = find(doc)?.shadowRoots?.[0];
      if (shadow) root = (await tab.call('DOM.resolveNode', { backendNodeId: shadow.backendNodeId })).object.objectId;
      return root;
    }, 'panel');
  }
  async function open() {
    await activate();
    await findPanel();
  }
  async function ui(expression) {
    const result = await tab.call('Runtime.callFunctionOn', { objectId: root, returnByValue: true, userGesture: true,
      functionDeclaration: 'function(){const q=s=>this.querySelector(s);const btn=t=>[...this.querySelectorAll("button")].find(b=>b.textContent===t || b.getAttribute("aria-label")===t);return (' + expression + ')}' });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception.description);
    return result.result.value;
  }
  async function button(name) { await ui(`btn(${JSON.stringify(name)}).click()`); }
  async function see(text) { await until(() => ui(`this.textContent.includes(${JSON.stringify(text)})`), text); }
  async function mouse(type, x, y) {
    await tab.call('Input.dispatchMouseEvent', { type, x, y, ...(type !== 'mouseMoved' && { button: 'left', clickCount: 1 }) });
  }
  async function drag(x, y, endX = x, endY = y) {
    await mouse('mouseMoved', x, y);
    await mouse('mousePressed', x, y);
    await mouse('mouseMoved', endX, endY);
    await mouse('mouseReleased', endX, endY);
  }
  async function save(comment, share = false) {
    await until(() => ui('!q("#panel-editor").hidden'), 'editor');
    await ui(`(q("textarea").value=${JSON.stringify(comment)},q("textarea").dispatchEvent(new Event("input",{bubbles:true})),q(${JSON.stringify(share ? '#panel-share' : '#panel-save')}).click())`);
    await until(() => ui('q("#panel-editor").hidden'), 'guardado');
  }
  async function verifyExport(comment, keyboard = false) {
    await until(() => ui('q("#export-dialog")?.open'), 'modal abierto en la web revisada');
    assert.equal(await ui('q("#export-title").textContent'), 'Exportar reporte');
    assert.equal(await ui('q("#export-count").textContent'), '1 reporte seleccionado');
    assert.equal(await ui('q("#export-summary blockquote").textContent'), comment);
    assert.equal(await ui('q("#export-folder") === null'), true);
    const { targetInfos } = await app.send('Target.getTargets');
    assert.ok(targetInfos.every(target => !target.url.includes('/exports.html')));
    if (keyboard) {
      await ui('q("#export-copy").click()');
      await until(() => ui('q("#export-message").textContent.includes("Prompt copiado")'), 'copia desde el modal en la web');
    }
    if (keyboard) {
      await tab.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
      await tab.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
    } else await ui('q("#export-close").click()');
    await until(() => ui('!q("#export-dialog")'), 'modal cerrado');
    assert.equal(await ui('!!q("#panel-heading")'), true);
  }
  await open();
  await until(() => ui('!q("#panel-session-action").hidden'), 'activar sesión en una web sin proyecto');
  assert.equal(await ui('q("#panel-project-name").textContent'), 'Sin proyecto para esta web');
  await button('Activar sesión');
  await until(() => ui('q("#panel-session-status").textContent === "Sesión activa"'), 'sesión recién creada');
  const host = new URL(origin).host;
  assert.equal(await ui('q("#panel-project-name").textContent'), host);
  assert.equal(await ui('q("#panel-project-folder").hidden'), false);

  await button('Abrir configuración');
  const { targetId } = await until(async () => {
    const { targetInfos } = await app.send('Target.getTargets');
    return targetInfos.find(target => target.type === 'page' && target.url.startsWith('chrome-extension://' + id + '/options.html?web='));
  }, 'configuración del nuevo proyecto');
  const settings = await app.attach(targetId);
  await until(() => evaluate(settings, "document.querySelector('#session-state')?.textContent === 'Sesión activa'"), 'sesión en Configuración');
  assert.equal(await evaluate(settings, "document.querySelector('#project-name').value"), host);
  assert.equal(await evaluate(settings, "document.querySelector('#folder-name').textContent"), 'Sin configurar');
  const before = await evaluate(settings, `(async() => {
    const {listProjects, startSession} = await import('./projects.js');
    await Promise.all([startSession(${JSON.stringify(origin)}), startSession(${JSON.stringify(origin)})]);
    const [{id, name, origins, session}, ...others] = await listProjects();
    return {id, name, origins, session, count: others.length + 1};
  })()`);
  assert.equal(before.count, 1);
  assert.deepEqual(before.origins, [origin]);
  assert.equal(before.id, await evaluate(settings, "document.querySelector('#project-select').value"));
  if (native) {
    await evaluate(settings, `(async() => {
      const {updateProject} = await import('./projects.js');
      await updateProject(${JSON.stringify(before.id)}, {name: ${JSON.stringify(host)}, origins: [${JSON.stringify(origin)}]}, ${destination});
    })()`);
  } else {
    await evaluate(settings, `window.showDirectoryPicker = async () => ${destination};
      document.querySelector('#choose').click()`);
    await until(() => evaluate(settings, "document.querySelector('#folder-name').textContent === 'reportes'"), 'primera carpeta en Configuración');
  }
  assert.equal(await evaluate(settings, "import('./projects.js').then(async m => (await m.listProjects())[0].session.id)"), before.session.id);
  await evaluate(settings, `import('./projects.js').then(m => m.updateProjectStatus(${JSON.stringify(before.id)},
    { action: 'color', key: 'priority', name: 'Alta', color: '#c72055' }))`);
  await app.send('Target.activateTarget', { targetId: tab.targetId });
  await until(() => ui('q("#panel-project-folder").hidden'), 'panel con primera carpeta');
  assert.equal(await ui('q("#panel-session-action").textContent'), 'Finalizar sesión');
  assert.match(await ui('btn("Texto").title'), /Arrastrá desde el inicio/);
  assert.equal(await ui('q("#panel-hint").textContent'), '');
  assert.equal(await ui('this.querySelectorAll(".swatch").length'), 5);
  await button('Azul');
  await ui('q("#report-mode").click()');
  await drag(130, 121);
  assert.equal(await evaluate(tab.call, 'document.querySelector("#action").dataset.used'), 'yes');
  await tab.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape' });
  assert.equal(await ui('q("#report-mode").checked'), false);
  const link = await evaluate(tab.call, '(()=>{const r=document.querySelector("a").getBoundingClientRect();return [r.left+5,r.top+5]})()');
  await drag(...link);
  await until(() => evaluate(tab.call, 'location.pathname === "/siguiente"'), 'navegación con el panel pausado');
  await findPanel();
  assert.equal(await ui('q("#report-mode").checked'), false);
  await evaluate(tab.call, 'history.back()');
  await until(() => evaluate(tab.call, 'location.pathname === "/pantalla"'), 'volver con el panel pausado');
  await findPanel();
  await ui('q("#report-mode").click()');
  await drag(130, 121);
  await until(() => ui('!q("#panel-editor").hidden'), 'editor de la marca azul');
  assert.equal(await ui('getComputedStyle(q(".mark")).borderTopColor'), 'rgb(40, 115, 211)');
  await ui('q("textarea").value="Borrador de prueba"');
  await ui('q("#report-mode").click()');
  await ui('q("#report-mode").click()');
  assert.equal(await ui('q("textarea").value'), 'Borrador de prueba');
  const currentComment = 'Comentario reciente para ampliar sin esperar la miniatura';
  await ui(`(q('textarea').value=${JSON.stringify(currentComment)},q('textarea').dispatchEvent(new Event('input',{bubbles:true})),q('#panel-expand').click())`);
  await until(() => ui('q(".capture-viewer img")?.naturalWidth > 520'), 'captura ampliada a resolución completa');
  assert.equal(await ui('q(".capture-viewer-stage").dataset.fit'), 'true');
  const expectedPreview = await evaluate(settings, `(async()=>{
    const [draft] = await (await import('./db.js')).listDrafts();
    return (await chrome.runtime.sendMessage({channel:'feedback-visual',type:'preview',id:draft.id,comment:${JSON.stringify(currentComment)},full:true})).dataUrl;
  })()`);
  assert.equal(await ui('q(".capture-viewer img").src'), expectedPreview);
  await writeFile(join(output, 'captura-ampliada.png'), Buffer.from((await tab.call('Page.captureScreenshot')).data, 'base64'));
  await tab.call('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 1, mobile: false });
  assert.equal(await ui('q(".capture-viewer").scrollWidth <= q(".capture-viewer").clientWidth'), true);
  await writeFile(join(output, 'captura-ampliada-320.png'), Buffer.from((await tab.call('Page.captureScreenshot')).data, 'base64'));
  await tab.call('Emulation.clearDeviceMetricsOverride');
  await button('100 %');
  assert.equal(await ui('q(".capture-viewer-stage").dataset.fit'), 'false');
  assert.equal(await ui('q(".capture-viewer img").getBoundingClientRect().width === q(".capture-viewer img").naturalWidth'), true);
  await tab.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape' });
  assert.equal(await ui('q(".capture-viewer").open'), false);
  assert.equal(await ui('q("textarea").value'), currentComment);
  await until(() => ui('this.activeElement?.id === "panel-expand"'), 'foco en miniatura después de Esc');
  const expected = { source: 'Diseño (Figma)', priority: 'Alta', issueType: 'Quality review' };
  for (const [key, value] of Object.entries(expected)) {
    await ui(`(q('#picker-${key}').value = ${JSON.stringify(value)}, q('#picker-${key}').dispatchEvent(new Event('change')))`);
  }
  await save('Corregir el botón', true);
  await verifyExport('Corregir el botón', true);
  await see('1 reporte en esta pantalla');
  assert.deepEqual(await evaluate(settings, `(async () => {
    const { listProjects } = await import('./projects.js');
    const { withDestination } = await import('./destination.js');
    const { projectReports } = await import('./report.js');
    const [project] = await listProjects();
    return withDestination(project.destination, async folder => (await projectReports(folder, project.id))[0].classification);
  })()`), expected);
  assert.equal(await evaluate(settings, "import('./projects.js').then(async m => (await m.listProjects())[0].session.id)"), before.session.id);
  await button('Violeta');
  const center = await ui('(()=>{const r=q(".report-pin").getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()');
  await mouse('mouseMoved', ...center);
  await see('Corregir el botón');
  await drag(...center);
  await mouse('mouseMoved', 350, 160);
  assert.equal(await ui('q(".history-comments p").textContent'), 'Corregir el botón');
  assert.equal(await ui('getComputedStyle(q(".mark")).borderTopColor'), 'rgb(40, 115, 211)');
  assert.match(await ui('getComputedStyle(q(".report-comment")).fontFamily'), /Courier/);
  assert.deepEqual(await ui('[...this.querySelectorAll(".history-comments .status-chip")].map(chip => chip.title)'),
    ['Área de resolución · Diseño (Figma)', 'Prioridad · Alta', 'Tipo de issue · Quality review']);
  assert.equal(await ui(`q('.history-comments [title="Prioridad · Alta"]').style.getPropertyValue('--status-color')`), '#c72055');
  assert.equal(await ui('this.querySelectorAll(".history-comments .status-chip svg").length'), 3);
  await writeFile(join(output, 'detalle.png'), Buffer.from((await tab.call('Page.captureScreenshot')).data, 'base64'));
  await tab.call('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 1, mobile: false });
  await until(() => ui('q(".panel").getBoundingClientRect().right <= 320'), 'panel angosto');
  assert.equal(await ui('q(".panel").scrollWidth <= q(".panel").clientWidth'), true);
  await writeFile(join(output, 'panel-320.png'), Buffer.from((await tab.call('Page.captureScreenshot')).data, 'base64'));
  await tab.call('Emulation.clearDeviceMetricsOverride');
  await button('Compartir reporte');
  await verifyExport('Corregir el botón');
  const selectedStyle = await ui(`(() => {
    const button = btn("Compartir reporte");
    return [getComputedStyle(button).color, button.dataset.variant, button.dataset.size, button.querySelector('.export-icons').innerHTML];
  })()`);
  assert.equal(await ui('this.activeElement?.getAttribute("aria-label")'), 'Compartir reporte');
  await button('Cerrar detalle');
  await button('Ocultar marcas');
  await drag(130, 121);
  await see('Esta selección ya tiene reportes');
  assert.equal(await ui('q("#panel-editor").hidden'), true);
  await button('Volver');
  await drag(130, 121);
  await see('Esta selección ya tiene reportes');
  await button('Crear otro reporte');
  await save('Aumentar el contraste');
  await button('Mostrar marcas');
  await until(() => ui('q(".report-pin")?.textContent==="2"'), 'reportes agrupados');
  await button('Finalizar sesión');
  await button('Texto');
  const [x,y,endX] = await evaluate(tab.call, `(()=>{const n=document.querySelector('p').firstChild,r=document.createRange();r.setStart(n,11);r.setEnd(n,25);const b=r.getBoundingClientRect();return [b.left+.1,b.top+b.height/2,b.right-.1]})()`);
  await drag(x,y,endX,y);
  await save('Revisar estas palabras');
  await see('3 reportes en esta pantalla');
  await button('Área libre');
  const box = await evaluate(tab.call, "(()=>{const r=document.querySelector('aside').getBoundingClientRect();return [r.x+8,r.y+8]})()");
  await drag(...box,box[0]+65,box[1]+30);
  await save('Alinear el recuadro');
  await see('4 reportes en esta pantalla');
  await evaluate(tab.call, "scrollTo(0,60)");
  await until(() => ui('Math.round(q(".report-pin").getBoundingClientRect().top) < 120'), 'marcas al desplazar');
  await evaluate(tab.call, "scrollTo(0,0)");
  await tab.call('Page.reload');
  await until(() => evaluate(tab.call, "!!document.querySelector('aside') && !document.querySelector('[data-feedback-visual-panel]')"), 'recarga');
  root = null;
  await open();
  await see('4 reportes en esta pantalla');
  assert.equal(await ui('this.querySelectorAll(".report-pin").length'), 3);
  assert.equal(await ui('[...this.querySelectorAll(".report-pin")].every(pin => pin.style.getPropertyValue("--mark")==="#8852c7")'), true);
  await evaluate(tab.call, "document.querySelector('aside').remove()");
  await see('1 reporte sin ubicación');
  await ui('q("summary").click()');
  assert.deepEqual(await ui(`(() => {
    const button = q('.history-missing [aria-label="Compartir reporte"]');
    return [getComputedStyle(button).color, button.dataset.variant, button.dataset.size, button.querySelector('.export-icons').innerHTML];
  })()`), selectedStyle);
  await button('Compartir reporte');
  await verifyExport('Alinear el recuadro');
  await button('Ver captura original');
  await until(() => ui('q(".history-comments canvas")?.width > 300'), 'captura original');
  await evaluate(tab.call, "history.pushState({},'', '/otra')");
  await until(() => ui('this.querySelectorAll(".report-pin").length===0 && !q("summary")'), 'otra pantalla');
  await evaluate(tab.call, "history.back()");
  await see('4 reportes en esta pantalla');
  await ui('q("#report-mode").click()');
  await button('Cerrar panel');
  await tab.call('Page.reload');
  await until(() => evaluate(tab.call, 'document.readyState === "complete"'), 'cierre');
  await wait(300);
  assert.equal(await evaluate(tab.call, '!!document.querySelector("[data-feedback-visual-panel]")'), false);
  console.log(output);
  console.log('Chrome verificó las marcas de elemento, texto y área, los duplicados, las sesiones, la navegación y la captura original con '+(native?'Native Messaging':'File System Access')+'.');
} finally {
  try { await app.close(); } finally { server.close(); }
}
