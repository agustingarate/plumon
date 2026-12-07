import { openChrome, evaluate, wait } from './chrome-cdp.mjs';
import { createServer } from 'node:http';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { reportFolderName, SESSION_FOLDER, shortId } from '../extension/names.js';

const output = await mkdtemp(join(tmpdir(), 'plumon-workflow-'));
const project = fileURLToPath(new URL('../', import.meta.url));
const startChrome = () => openChrome(join(output, 'profile'), ['--headless=new']);
const nativeMode = process.argv.includes('--native');
const revealMode = process.argv.includes('--reveal');
const staleMode = process.argv.includes('--stale');
const reloadMode = process.argv.includes('--reload');
const path = nativeMode || staleMode ? join(output, 'extension') : join(project, 'extension');
const destA = output + '/reportes-a';
const destB = output + '/reportes-b';
const destC = output + '/reportes-c';
if (nativeMode || staleMode) {
  await cp(join(project, 'extension'), path, { recursive: true });
  const manifest = JSON.parse(await readFile(path + '/manifest.json', 'utf8'));
  if (nativeMode) {
    // Pregrant the optional permission in this throwaway browser profile.
    manifest.permissions.push(...manifest.optional_permissions);
    delete manifest.optional_permissions;
    await Promise.all([mkdir(destA), mkdir(destB), mkdir(destC)]);
  } else {
    manifest.version = '0.1.0';
    // Reproduce an old worker reading the current unpacked picker and settings files.
    await writeFile(join(path, 'worker.js'), `
      chrome.action.onClicked.addListener(async tab => {
        await chrome.scripting.executeScript({target:{tabId:tab.id},files:['picker.js']});
        await chrome.tabs.sendMessage(tab.id,{channel:'feedback-visual',type:'activate'},{frameId:0});
      });
      chrome.runtime.onMessage.addListener((message,sender,reply) => {
        reply({ok:false,error:'Acción no disponible.'});
      });
    `);
  }
  await writeFile(path + '/manifest.json', JSON.stringify(manifest));
}
const html = `<!doctype html>
<meta charset="utf-8">
<title>Pantalla de prueba</title>
<style>
  body { margin: 0; min-height: 160vh; font: 20px/1.5 system-ui, sans-serif; }
  main { width: 460px; margin: 80px; }
  label { display: block; }
  input { width: 260px; font: inherit; }
  a { display: inline-block; }
  section { margin-top: 100px; }
</style>
<main>
  <h1>Ingresá a tu cuenta</h1>
  <p>Ingresá tu correo para acceder a la cuenta y consultar tus solicitudes recientes en un mismo lugar.</p>
  <label for="email">Correo electrónico</label>
  <input id="email" type="email">
  <p><a href="/signup">Crear una cuenta</a></p>
  <section><h2>¿Necesitás ayuda?</h2><p>Consultá las preguntas frecuentes sobre el acceso a tu cuenta.</p></section>
</main>`;
const server = createServer((request, response) => {
  if (request.url === '/') {
    response.writeHead(302, { Location: '/login' }).end();
    return;
  }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
});
await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
const origin = 'http://127.0.0.1:' + server.address().port;
let app = startChrome();

async function until(operation) {
  for (let i = 0; i < 80; i++) {
    const result = await operation();
    if (result) return result;
    await wait(125);
  }
  throw new Error('Tiempo agotado');
}
async function shadow(tab) {
  const { root } = await tab.call('DOM.getDocument', { depth: -1, pierce: true });
  const walk = (node) => {
    if (node.shadowRootType === 'closed' && find(node, child => child.attributes?.includes('panel-heading'))) return node;
    for (const sub of [...(node.children || []), ...(node.shadowRoots || [])]) {
      const match = walk(sub);
      if (match) return match;
    }
  };
  return walk(root);
}
const find = (node, predicate) => predicate(node) ? node : (node.children || []).map(child => find(child, predicate)).find(Boolean);
const nodeText = node => !node ? '' : [node.nodeValue, ...(node.children || []).map(nodeText)].join('');
async function click(tab, x, y) {
  await tab.call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await tab.call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}
async function drag(tab, start, end) {
  const [x, y] = start;
  await tab.call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await tab.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: end[0], y: end[1], button: 'left', buttons: 1 });
  await tab.call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: end[0], y: end[1], button: 'left', clickCount: 1 });
}
const button = (root, label) => find(root, node => node.localName === 'button' && nodeText(node) === label);
const sessionFolders = async folder => (await readdir(folder)).filter(name => SESSION_FOLDER.test(name));

async function coords(tab, node) {
  const { model } = await tab.call('DOM.getBoxModel', { backendNodeId: node.backendNodeId });
  return [(model.content[0] + model.content[4]) / 2, (model.content[1] + model.content[5]) / 2];
}
async function panelSessionColor(tab, state) {
  const badge = find(await shadow(tab), node => node.attributes?.includes(state));
  const { object } = await tab.call('DOM.resolveNode', { backendNodeId: badge.backendNodeId });
  const { result } = await tab.call('Runtime.callFunctionOn', {
    objectId: object.objectId,
    functionDeclaration: "function(){return getComputedStyle(this,'::before').backgroundColor;}",
    returnByValue: true,
  });
  return result.value;
}

async function pixelEvidence(settings, id, baseline, field) {
  return evaluate(settings.call, `(async()=>{
    const {getDraft}=await import('./db.js');
    const {png,details}=await getDraft(${JSON.stringify(id)});
    async function pixels(data){
      const bitmap=await createImageBitmap(data);
      const canvas=new OffscreenCanvas(bitmap.width,bitmap.height);
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(bitmap,0,0);
      return {ctx,width:bitmap.width,height:bitmap.height};
    }
    const {ctx,width,height}=await pixels(png);
    const sx=details.scale.pngPerCssPixelX, sy=details.scale.pngPerCssPixelY;
    const ox=details.viewport.offsetX, oy=details.viewport.offsetY;
    const colors=details.selection.rects.map(r=>{
      const x=Math.max(0,Math.round((r.x-ox)*sx));
      const y=Math.max(0,Math.round((r.y-oy)*sy)-1);
      const w=Math.min(width-x,Math.floor(r.width*sx));
      const data=ctx.getImageData(x,y,w,Math.min(height-y,5)).data;
      let count=0;
      for(let i=0;i<data.length;i+=4) if(data[i]===237&&data[i+1]===44&&data[i+2]===102) count++;
      return {width:w,count};
    });
    let comparison = null;
    if(${Boolean(baseline)}){
      const original=Uint8Array.from(atob(${JSON.stringify(baseline || '')}), c=>c.charCodeAt(0));
      const base=await pixels(new Blob([original],{type:'image/png'}));
      const sample=[width-330,14,310,100];
      const actual=ctx.getImageData(...sample).data, expected=base.ctx.getImageData(...sample).data;
      let changed=0;
      for(let i=0;i<actual.length;i+=4) if(actual[i]!==expected[i]||actual[i+1]!==expected[i+1]||actual[i+2]!==expected[i+2]) changed++;
      comparison={changed,total:actual.length/4};
    }
    const field=${JSON.stringify(field || null)};
    const mask = field ? [...ctx.getImageData(Math.round((field.x+field.width/2)*sx),Math.round((field.y+field.height/2)*sy),1,1).data] : null;
    return {colors,comparison,mask,width,height};
  })()`);
}
async function closeEditor(tab) {
  await click(tab, ...await coords(tab, find(await shadow(tab), node => node.attributes?.includes('panel-close'))));
  const picker = await shadow(tab);
  assert.match(nodeText(picker), /Marcar página/);
  assert.ok(find(picker, node => node.attributes?.includes('panel-editor')).attributes.includes('hidden'));
  const shield = find(picker, node => node.attributes?.some(attribute => attribute.split(' ').includes('shield')));
  assert.ok(!shield.attributes.includes('hidden'));
  return picker;
}
async function trigger(tab, id) {
  await app.send('Target.activateTarget', { targetId: tab.targetId });
  const { targetInfos } = await app.send('Target.getTargets', { filter: [{ type: 'tab' }] });
  const activeTab = targetInfos.find(info => info.url.startsWith(origin + '/') && info.embedderData.tabActive);
  await app.send('Extensions.triggerAction', { id, targetId: activeTab.targetId });
  return until(() => shadow(tab));
}
async function optionsData(settings) {
  return evaluate(settings.call, "(async()=>{const db=await import('./db.js');return (await db.listDrafts()).map(({id,details,comment})=>({id,details,comment}));})()");
}
async function saveEvidence(settings, id, name) {
  const base64 = await evaluate(settings.call, `(async()=>{const db=await import('./db.js');const draft=await db.getDraft(${JSON.stringify(id)});const r=new FileReader(); return new Promise(resolve=>{r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(draft.png);});})()`);
  await writeFile(output + '/' + name + '.png', Buffer.from(base64, 'base64'));
}
async function footerEvidence(settings, capturePath, rawPath) {
  const [capture, raw] = await Promise.all([readFile(capturePath), readFile(rawPath)]);
  return evaluate(settings.call, `(async()=>{
    async function decoded(base64){
      const bytes = Uint8Array.from(atob(base64), byte=>byte.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], {type:'image/png'}));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d', {willReadFrequently:true});
      context.drawImage(bitmap,0,0);
      return {canvas,context};
    }
    const [saved,raw]=await Promise.all([decoded(${JSON.stringify(capture.toString('base64'))}),decoded(${JSON.stringify(raw.toString('base64'))})]);
    const {width,height}=raw.canvas;
    const oldPixels=raw.context.getImageData(0,0,width,height).data;
    const newPixels=saved.context.getImageData(0,0,width,height).data;
    const footer=saved.context.getImageData(0,height,width,saved.canvas.height-height).data;
    let changed=0, commentInk=0;
    for(let i=0;i<oldPixels.length;i++) if(oldPixels[i]!==newPixels[i]) changed++;
    for(let i=0;i<footer.length;i+=4) if(footer[i]===23&&footer[i+1]===23&&footer[i+2]===23) commentInk++;
    return {changed,commentInk,originalHeight:height,finalHeight:saved.canvas.height};
  })()`);
}

try {
  const { id } = await app.send('Extensions.loadUnpacked', { path });
  if (nativeMode) {
    execFileSync('python3', [join(project, 'native/instalar.py'), id, '--chrome-user-data-dir', join(output, 'profile')]);
  }
  console.log('Loaded', id, (await app.send('Browser.getVersion')).product, output);
  const settings = await app.page('chrome-extension://' + id + '/options.html');
  if (staleMode) await verifyStaleWorker(id, settings);
  else if (reloadMode) await verifyReload(id, settings);
  else await verifyExtension(id, settings);
} finally {
  try {
    await app.close();
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

async function verifyStaleWorker(id, settings) {
  await until(() => evaluate(settings.call, "!!document.querySelector('#reload-notice [data-kind=error]')"));
  assert.match(await evaluate(settings.call, "document.querySelector('#reload-notice').textContent"), /0\.1\.0/);
  assert.equal(await evaluate(settings.call, "[...document.querySelectorAll('[data-ready]')].every(section=>section.hidden)"), true);
  const tab = await app.page(origin);
  await until(() => evaluate(tab.call, "!!document.querySelector('h1')"));
  const root = await trigger(tab, id);
  assert.match(nodeText(root), /Actualizá Feedback visual/);
  const picker = find(root, node => node.attributes?.includes('shield'));
  assert.ok(picker.attributes.includes('hidden'));
  assert.equal((await optionsData(settings)).length, 0);
  console.log('El panel y Configuración bloquearon el worker antiguo de Chrome');
}

async function verifyReload(id, settings) {
  await until(() => evaluate(settings.call, "document.querySelector('#folder-name')?.textContent === 'Sin configurar'"));
  const tab = await app.page(origin);
  await until(() => evaluate(tab.call, "!!document.querySelector('h1')"));
  const pageStart = await evaluate(tab.call, 'performance.timeOrigin');
  await tab.call('Runtime.enable');
  const exceptions = [];
  app.listeners.add(event => {
    if (event.method === 'Runtime.exceptionThrown') exceptions.push(JSON.stringify(event.params));
  });
  await trigger(tab, id);
  const [x, y] = await evaluate(tab.call, "(()=>{const r=document.querySelector('h1').getBoundingClientRect();return [r.x+20,r.y+r.height/2];})()");
  await click(tab, x, y);
  await until(async () => nodeText(await shadow(tab)).includes('Nuevo reporte'));
  const comment = 'Borrador antes de recargar';
  await tab.call('Input.insertText', { text: comment });
  await until(async () => (await optionsData(settings)).some(draft => draft.comment === comment));

  const manager = await app.page('chrome://extensions/');
  await until(() => evaluate(manager.call, 'typeof chrome.developerPrivate?.reload === "function"'));
  // DevTools can load an unpacked extension initially even in a fresh profile.
  // Chrome's normal reload requires developer mode in that profile.
  await evaluate(manager.call, 'chrome.developerPrivate.updateProfileConfiguration({inDeveloperMode:true})');
  const hasWorker = async () => (await app.send('Target.getTargets')).targetInfos.find(target =>
    target.type === 'service_worker' && target.url === 'chrome-extension://' + id + '/worker.js');
  async function invalidate() {
    await app.send('Target.activateTarget', { targetId: tab.targetId });
    const formerWorker = await until(hasWorker);
    await evaluate(manager.call, `chrome.developerPrivate.reload(${JSON.stringify(id)})`);
    await until(async () => (await hasWorker())?.targetId !== formerWorker.targetId);
  }

  await invalidate();

  const oldPanel = await shadow(tab);
  if (oldPanel) {
    const field = find(oldPanel, node => node.localName === 'textarea');
    try {
      const { object } = await tab.call('DOM.resolveNode', { backendNodeId: field.backendNodeId });
      await tab.call('Runtime.callFunctionOn', {
        objectId: object.objectId,
        functionDeclaration: "function(){this.dispatchEvent(new Event('input',{bubbles:true}));}",
      });
    } catch (error) {
      if (await shadow(tab)) throw error;
    }
  }

  assert.ok(!exceptions.some(message => message.includes('Extension context invalidated')), 'El panel anterior dejó escapar un error de Chrome');
  await until(async () => !(await shadow(tab)));
  const reopened = await app.page('chrome-extension://' + id + '/drafts.html');
  await until(() => evaluate(reopened.call, "document.querySelector('#draft-count')?.textContent === '1 borrador pendiente.'"));
  assert.deepEqual((await optionsData(reopened)).map(draft => draft.comment), [comment]);

  const root = await trigger(tab, id);
  assert.match(nodeText(root), /Marcar página/);
  assert.equal(await evaluate(tab.call, 'performance.timeOrigin'), pageStart);

  await invalidate();
  await until(async () => !(await shadow(tab)));
  assert.ok(!exceptions.some(message => message.includes('Extension context invalidated')));
  console.log('Recarga real: borrador conservado, panel reabierto sin recargar la página y limpieza aun sin interacción');
}

async function verifyExtension(id, settings) {
  await until(() => evaluate(settings.call, "document.querySelector('#folder-name')?.textContent === 'Sin configurar'"));
  const configuredFonts = await evaluate(settings.call, `(async()=>{
    const sans=await document.fonts.load('16px Geist');
    const mono=await document.fonts.load('16px "Geist Mono"');
    return [sans[0]?.status,mono[0]?.status,getComputedStyle(document.body).fontFamily];
  })()`);
  assert.deepEqual(configuredFonts.slice(0, 2), ['loaded', 'loaded']);
  assert.match(configuredFonts[2], /Geist/);
  assert.equal(await evaluate(settings.call, "document.querySelector('#project-select').dataset.slot"), 'native-select');
  const way = await app.page(origin);
  await until(() => evaluate(way.call, "!!document.querySelector('a[href=\"/signup\"]')"));
  const originalPath = await evaluate(way.call, "(history.replaceState(history.state,'',location.pathname+'?prueba=local#referencia'),location.pathname)");
  const field = await evaluate(way.call, `(()=>{
    const field=document.querySelector('input[type="email"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'prueba-only@example.invalid');
    field.dispatchEvent(new Event('input',{bubbles:true}));
    return field.getBoundingClientRect().toJSON();
  })()`);
  const baseImage = (await way.call('Page.captureScreenshot', { format: 'png' })).data;
  console.log('Página de prueba', originalPath);
  let root = await trigger(way, id);
  assert.ok(find(root, node => node.attributes?.includes('toggle-group-item')));
  const modeIcons = ['Elemento', 'Texto', 'Área libre'].map(label => {
    const icon = find(button(root, label), node => node.localName === 'svg');
    assert.ok(icon?.attributes.includes('inline-start'));
    return icon.attributes[icon.attributes.indexOf('class') + 1];
  });
  assert.equal(new Set(modeIcons).size, 3);
  const card = find(root, node => node.attributes?.includes('Feedback visual') && node.attributes?.includes('card'));
  const { object: cardObject } = await way.call('DOM.resolveNode', { backendNodeId: card.backendNodeId });
  const { result: cardStyles } = await way.call('Runtime.callFunctionOn', {
    objectId: cardObject.objectId,
    functionDeclaration: "function(){const style=getComputedStyle(this);return [style.borderTopWidth,style.boxShadow];}",
    returnByValue: true,
  });
  assert.equal(cardStyles.value[0], '1px');
  assert.notEqual(cardStyles.value[1], 'none');
  assert.equal(await evaluate(way.call, "Array.from(document.fonts).some(font=>font.family==='Feedback Geist' && font.status==='loaded')"), true);
  await writeFile(join(output, 'panel.png'), Buffer.from((await way.call('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  const grip = node => node.attributes?.some(attribute => attribute.split(' ').includes('grip'));
  const config = node => node.localName === 'button' && node.attributes?.includes('Abrir configuración');
  const position = await coords(way, find(root, grip));
  await drag(way, position, [position[0] - 520, position[1] + 140]);
  const newPosition = await coords(way, find(await shadow(way), grip));
  assert.ok(newPosition[0] < position[0] - 500 && newPosition[1] > position[1] + 125);
  await drag(way, newPosition, position);
  await click(way, ...await coords(way, find(await shadow(way), config)));
  const optionsTarget = await until(async () => (await app.send('Target.getTargets')).targetInfos
    .find(target => target.type === 'page' && target.url.startsWith('chrome-extension://' + id + '/options.html?web=')));
  const siteSettings = { targetId: optionsTarget.targetId, call: await app.attach(optionsTarget.targetId) };
  assert.equal(new URL(optionsTarget.url).searchParams.get('web'), origin);
  await until(() => evaluate(siteSettings.call, `document.querySelector('#project-webs')?.value === ${JSON.stringify(origin)}`));
  await app.send('Target.activateTarget', { targetId: way.targetId });
  console.log('Panel arrastrado y engranaje abierto con la web activa');
  const candidate = await evaluate(way.call, `document.querySelector('a[href="/signup"]').getBoundingClientRect().toJSON()`);
  const x = candidate.x + candidate.width / 2;
  const y = candidate.y + candidate.height / 2;
  await way.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  root = await until(async () => {
    const current = await shadow(way);
    return find(current, node => node.attributes?.includes('mark hover')) && current;
  });
  assert.ok(root);
  await click(way, x, y);
  const firstResult = await until(async () => {
    const current = await shadow(way);
    const words = nodeText(current);
    return words.includes('Nuevo reporte') || words.includes('Volvé a marcar') ? words : null;
  });
  assert.match(firstResult, /Nuevo reporte/);
  const [first] = await optionsData(settings);
  assert.equal(first.details.selection.kind, 'dom');
  assert.equal(first.details.url, origin + '/login');
  assert.equal(await evaluate(way.call, 'location.pathname'), originalPath);
  await saveEvidence(settings, first.id, 'dom');
  const domCheck = await pixelEvidence(settings, first.id, baseImage, field);
  assert.ok(domCheck.colors.every(rect => rect.count >= rect.width * 0.65));
  assert.deepEqual(domCheck.mask, [230,235,232,255]);
  assert.equal(first.details.privacy.maskedFormAreas, 1);
  assert.ok(domCheck.comparison.changed / domCheck.comparison.total < 0.015);
  console.log('PNG DOM sin editor y campo oculto', domCheck);
  await way.call('Input.insertText', { text: 'Comprobación local' });
  root = await shadow(way);
  await click(way, ...await coords(way, find(root, n => n.localName === 'button' && nodeText(n) === 'Guardar reporte')));
  await until(async () => nodeText(await shadow(way)).includes('El borrador sigue disponible.'));
  assert.equal((await optionsData(settings))[0].comment, 'Comprobación local');
  console.log('Borrador conservado al guardar sin destino');
  root = await closeEditor(way);
  await click(way, ...await coords(way, find(root, n => n.localName === 'button' && nodeText(n) === 'Texto')));
  const textPositions = await evaluate(way.call, `(()=>{
    const candidates=[...document.querySelectorAll('p,h1,h2,h3')].flatMap(element=>[...element.childNodes].filter(n=>n.nodeType===3&&n.length>7).map(n=>({element,n})));
    const hits=candidates.flatMap(({element,n})=>{const r=document.createRange();r.setStart(n,0);r.setEnd(n,n.length);const rects=[...r.getClientRects()];return rects.length ? [{text:n.data,start:rects[0].toJSON(),end:rects.at(-1).toJSON()}] : [];}).filter(({start,end})=>start.left>0&&start.top>0&&end.bottom<innerHeight&&start.right<innerWidth-310);
    const one=hits.find(({start,end})=>start.top<end.top);
    if(one) return one;
    return {start:hits[0]?.start,end:hits.find(x=>x.end.top>hits[0]?.start.top+20)?.end};
  })()`);
  const start = [textPositions.start.left + 3, (textPositions.start.top + textPositions.start.bottom) / 2];
  const end = [textPositions.end.right - 3, (textPositions.end.top + textPositions.end.bottom) / 2];
  await way.call('Input.dispatchMouseEvent', { type: 'mousePressed', x: start[0], y: start[1], button: 'left', buttons: 1, clickCount: 1 });
  await way.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: end[0], y: end[1], button: 'left', buttons: 1 });
  await way.call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: end[0], y: end[1], button: 'left', clickCount: 1 });
  await until(async () => nodeText(await shadow(way)).includes('Nuevo reporte'));
  const second = (await optionsData(settings)).find(draft => draft.details.selection.kind === 'text');
  assert.ok(second?.details.selection.rects.length > 1);
  await saveEvidence(settings, second.id, 'text');
  const textCheck = await pixelEvidence(settings, second.id);
  assert.ok(textCheck.colors.every(rect => rect.count >= rect.width * 0.65));
  console.log('PNG multilínea', textCheck);

  root = await closeEditor(way);
  const textMode = button(root, 'Texto').attributes;
  assert.equal(textMode[textMode.indexOf('data-state') + 1], 'on');
  await click(way, ...await coords(way, button(root, 'Elemento')));
  await evaluate(settings.call, "(async()=>{ const [tab]=await chrome.tabs.query({active:true,currentWindow:true}); await chrome.tabs.setZoom(tab.id,1.25);})()");
  await until(() => evaluate(way.call, "devicePixelRatio === 1.25"));
  const scroll = await evaluate(way.call,"(window.scrollTo(0,260), new Promise(resolve=>requestAnimationFrame(()=>resolve(scrollY))))");
  assert.ok(scroll > 0);
  const afterScroll = await evaluate(way.call, `(()=>{
    for(const el of document.querySelectorAll('h1,h2,h3,label,p,a[href]')){
      const r=el.getBoundingClientRect();
      if(r.width>40&&r.height>10&&r.top>50&&r.bottom<innerHeight-35&&r.left>15&&r.left<innerWidth-380)
        return {x:r.left+Math.min(20,r.width/2),y:r.top+r.height/2};
    }
    return null;
  })()`);
  assert.ok(afterScroll);
  await click(way, afterScroll.x, afterScroll.y);
  await until(async () => nodeText(await shadow(way)).includes('Nuevo reporte'));
  const zoomed = (await optionsData(settings)).find(draft => draft.details.scale.browserZoom === 1.25);
  assert.ok(zoomed?.details.viewport.scrollY >= scroll);
  const zoomCheck = await pixelEvidence(settings, zoomed.id);
  assert.ok(zoomCheck.colors.every(rect => rect.count >= rect.width * 0.65));
  await saveEvidence(settings, zoomed.id, 'zoom-scroll');
  console.log('PNG a 125% después de scroll', zoomed.details.viewport, zoomCheck);
  root = await closeEditor(way);
  await click(way, ...await coords(way, button(root, 'Área libre')));
  await drag(way, [235, 210], [70, 105]);
  await until(async () => nodeText(await shadow(way)).includes('Nuevo reporte'));
  const discarded = (await optionsData(settings)).find(draft => draft.details.selection.kind === 'area');
  await way.call('Input.insertText', { text: 'Borrador a descartar' });
  await click(way, ...await coords(way, button(await shadow(way), 'Descartar')));
  const restored = await until(async () => {
    const current = await shadow(way);
    return nodeText(current).includes('Marcar página') && current;
  });
  const restoredMode = button(restored, 'Área libre').attributes;
  assert.equal(restoredMode[restoredMode.indexOf('data-state') + 1], 'on');
  assert.ok(!find(restored, node => node.attributes?.includes('mark')));
  assert.ok(!(await optionsData(settings)).some(draft => draft.id === discarded.id));

  await drag(way, [235, 210], [70, 105]);
  await until(async () => nodeText(await shadow(way)).includes('Nuevo reporte'));
  const area = (await optionsData(settings)).find(draft => draft.details.selection.kind === 'area');
  assert.equal(area.comment, '');
  const commentField = find(await shadow(way), node => node.localName === 'textarea');
  const { object } = await way.call('DOM.resolveNode', { backendNodeId: commentField.backendNodeId });
  const { result: newComment } = await way.call('Runtime.callFunctionOn', {
    objectId: object.objectId, functionDeclaration: 'function(){return this.value;}', returnByValue: true,
  });
  assert.equal(newComment.value, '');
  console.log('Descartar eliminó el borrador y dejó el selector listo en el mismo modo');
  assert.deepEqual(area.details.selection.rects, [{ x: 70, y: 105, width: 165, height: 105 }]);
  assert.equal(area.details.selection.selector, undefined);
  assert.equal(area.details.build, undefined);
  const areaCheck = await pixelEvidence(settings, area.id);
  assert.ok(areaCheck.colors[0].count >= areaCheck.colors[0].width * 0.65);
  await saveEvidence(settings, area.id, 'area');
  await until(async () => {
    const canvas = find(await shadow(way), node => node.localName === 'canvas');
    return canvas.attributes?.includes('640');
  });
  const beforeText = find(await shadow(way), node => node.localName === 'canvas').attributes;
  await way.call('Input.insertText', { text: 'Vista previa del comentario' });
  await until(async () => {
    const canvas = find(await shadow(way), node => node.localName === 'canvas');
    return canvas.attributes.some((value, i) => i > 0 && canvas.attributes[i - 1] === 'height' &&
      Number(value) > Number(beforeText[beforeText.indexOf('height') + 1]));
  });
  root = await closeEditor(way);
  assert.equal((await optionsData(settings)).find(draft => draft.id === area.id).comment, 'Vista previa del comentario');
  const areaMode = button(root, 'Área libre').attributes;
  assert.equal(areaMode[areaMode.indexOf('data-state') + 1], 'on');
  await click(way, ...await coords(way, find(root, node => node.attributes?.includes('panel-close'))));
  assert.equal(await shadow(way), undefined);
  console.log('Cerrar el reporte conservó el borrador y devolvió al selector en el mismo modo');
  console.log('Área libre con contorno y vista previa del comentario', area.details.selection.rects[0]);

  const other = await app.page('about:blank');
  root = await trigger(way, id);
  const workerTarget = (await app.send('Target.getTargets')).targetInfos.find(info=>info.type==='service_worker'&&info.url.endsWith('/worker.js'));
  const worker = await app.attach(workerTarget.targetId);
  assert.equal(await evaluate(worker, "Boolean(globalThis.fonts && [...fonts].some(font=>font.family==='Geist' && font.status==='loaded'))"), true);
  await worker('Debugger.enable');
  const captureLine = (await readFile(path + '/worker.js','utf8')).split('\n').findIndex(line=>line.includes('await chrome.tabs.captureVisibleTab'));
  const breakpoint = await worker('Debugger.setBreakpointByUrl', { lineNumber: captureLine, url: workerTarget.url });
  assert.ok(breakpoint.locations.length);
  let paused;
  const listener = event => { if(event.method==='Debugger.paused') paused = event; };
  app.listeners.add(listener);
  const clickTask = click(way, afterScroll.x, afterScroll.y);
  await until(() => paused);
  await app.send('Target.activateTarget', { targetId: other.targetId });
  await worker('Debugger.resume');
  await clickTask;
  await until(async()=>nodeText(await shadow(way)).includes('Volvé a marcar'));
  assert.equal((await optionsData(settings)).length, 4);
  console.log('Captura descartada al cambiar de pestaña durante la solicitud');

  if (!nativeMode) {
    // Exercise the real File System Access API and legacy handle migration without a native chooser.
    await evaluate(settings.call, `(async()=>{
      const db=await import('./db.js');
      const {publishReport}=await import('./report.js');
      const folder=await (await navigator.storage.getDirectory()).getDirectoryHandle('carpeta-anterior',{create:true});
      const previous=await db.getDraft(${JSON.stringify(first.id)});
      await publishReport(folder,{...previous,comment:'Reporte existente'});
      await db.putSetting('destination',folder);
    })()`);
    await siteSettings.call('Page.reload');
    await until(() => evaluate(siteSettings.call, "document.querySelector('#legacy')?.hidden === false"));
    await evaluate(siteSettings.call, "document.querySelector('#legacy').click()");
    await until(() => evaluate(siteSettings.call, "document.querySelector('#folder-name')?.textContent === 'carpeta-anterior'"));
    await evaluate(siteSettings.call, "document.querySelector('#toggle-session').click()");
    await until(() => evaluate(siteSettings.call, "document.querySelector('#toggle-session').textContent === 'Finalizar sesión'"));
    assert.equal(await evaluate(siteSettings.call, "getComputedStyle(document.querySelector('#session-state'),'::before').backgroundColor"), 'rgb(21, 128, 61)');
    const result = await evaluate(siteSettings.call, `chrome.runtime.sendMessage({channel:'feedback-visual',type:'save',id:${JSON.stringify(area.id)},comment:'Reporte en la carpeta anterior'})`);
    assert.ok(result.ok, result.error);
    assert.match(result.relativePath, /^sesion-.*\/reporte-en-la-carpeta-ante--[0-9a-f]{12}$/);
    const index = await evaluate(siteSettings.call, "(async()=>{const db=await import('./db.js');const folder=await db.getLegacyDestination(); return (await (await folder.getFileHandle('index.html')).getFile()).text();})()");
    assert.match(index, /Reportes anteriores/);
    assert.match(index, /Reporte existente/);
    assert.match(index, /Reporte en la carpeta anterior/);
    assert.match(index, /Ver índice de la sesión/);
    await writeFile(join(output, 'configuracion.png'), Buffer.from((await siteSettings.call('Page.captureScreenshot', {format:'png'})).data, 'base64'));
    await siteSettings.call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await writeFile(join(output, 'configuracion-390.png'), Buffer.from((await siteSettings.call('Page.captureScreenshot', {format:'png'})).data, 'base64'));
    console.log('File System Access con carpeta privada del perfil, migración e índice mixto verificados');
  }

  if (nativeMode) {
    const optionPage = siteSettings;
    await app.send('Target.activateTarget', { targetId: optionPage.targetId });
    await optionPage.call('Page.reload');
    await until(() => evaluate(optionPage.call, "document.querySelector('#choose')?.disabled === false"));
    async function visit(page) {
      await evaluate(optionPage.call, `document.querySelector('a[data-page="${page}"]').click()`);
      const ready = page === 'drafts.html' ? "document.querySelector('#draft-count')?.textContent.includes('borrador')" : "document.querySelector('#choose')?.disabled === false";
      await until(() => evaluate(optionPage.call, ready));
    }

    // Pre-existing native destinations remain usable in the updated extension.
    async function setNative(destination) {
      await evaluate(optionPage.call, `(async()=>{
        const {chooseNativeFolder} = await import('./destination.js');
        const {projectFields,updateProject} = await import('./projects.js');
        const current = document.querySelector('#project-select').value;
        const fields = projectFields(document.querySelector('#project-name').value,document.querySelector('#project-webs').value);
        const project = await updateProject(current, fields, await chooseNativeFolder(${JSON.stringify(destination)}));
        location.replace('options.html?project='+encodeURIComponent(project.id));
      })()`);
      await until(() => evaluate(optionPage.call, `document.querySelector('#folder-name')?.textContent===${JSON.stringify(destination.split('/').at(-1))}`));
      await evaluate(optionPage.call, "document.querySelector('#rebuild').click()");
      await until(() => evaluate(optionPage.call, "document.querySelector('#folder-notice').textContent.includes('Índices actualizados')"));
    }

    async function selectProject(name) {
      await evaluate(optionPage.call, `(()=>{
        const select=document.querySelector('#project-select');
        select.value=[...select.options].find(option=>option.text===${JSON.stringify(name)})?.value ?? '';
        select.dispatchEvent(new Event('change'));
      })()`);
    }

    async function saveFromOptions(draftIndex, comment) {
      await evaluate(optionPage.call, `(document.querySelectorAll('#drafts li:not([hidden]) details')[${draftIndex}].open=true,true)`);
      await until(() => evaluate(optionPage.call,`!!document.querySelectorAll('#drafts li:not([hidden]) details')[${draftIndex}]?.querySelector('textarea')`));
      await evaluate(optionPage.call, `(()=>{
        const draft=document.querySelectorAll('#drafts li:not([hidden]) details')[${draftIndex}];
        const textarea=draft.querySelector('textarea');
        textarea.value=${JSON.stringify(comment)};
        textarea.dispatchEvent(new Event('input',{bubbles:true}));
        draft.querySelector('[data-action=save]').click();
      })()`);
    }

    const waitForDraftCount = count => until(() => evaluate(optionPage.call, `document.querySelectorAll('#drafts li:not([hidden]) details').length === ${count}`));

    await evaluate(optionPage.call, `(document.querySelector('#project-name').value='Revisión web',document.querySelector('#project-webs').value+=${JSON.stringify('\nhttps://previa.example')},true)`);
    await setNative(destA);
    await visit('drafts.html');
    assert.equal(await evaluate(optionPage.call, "document.querySelectorAll('#drafts details').length"), 4);
    assert.equal(await evaluate(optionPage.call, "[...document.querySelectorAll('[data-draft-project]')].every(row => row.textContent === 'Proyecto · Revisión web')"), true);
    await visit('options.html');
    assert.equal(await evaluate(optionPage.call, "document.querySelector('#rebuild').textContent"), 'Actualizar lista de reportes');
    await evaluate(optionPage.call, "document.querySelector('[aria-label=\"Qué hace Actualizar lista de reportes\"]').focus()");
    await until(() => evaluate(optionPage.call, "document.querySelector('[data-slot=tooltip-content]')?.textContent.includes('índice general')"));
    await evaluate(optionPage.call, "document.activeElement.blur()");
    if (revealMode) {
      const proof = randomUUID();
      const marker = join(destA, '.feedback-visual-link-' + proof);
      const nativeRequest = fields => evaluate(optionPage.call,
        `chrome.runtime.sendNativeMessage('local.feedback_visual', ${JSON.stringify({ id: 1, ...fields })})`);
      await writeFile(marker, '');
      try {
        const mismatch = await nativeRequest({ op: 'register-reveal', path: destC, proof });
        assert.equal(mismatch.name, 'FolderMismatchError');
        const restricted = await nativeRequest({ op: 'register-reveal', path: destA, proof });
        assert.equal(restricted.value.kind, 'native-reveal');
        const blocked = await nativeRequest({ op: 'access', destination: restricted.value.id });
        assert.equal(blocked.name, 'NotAllowedError');
        const opened = await nativeRequest({ op: 'reveal', destination: restricted.value.id });
        assert.equal(opened.ok, true, opened.error);
      } finally {
        await rm(marker);
      }
      await evaluate(optionPage.call, "document.querySelector('#open-folder').click()");
      await until(() => evaluate(optionPage.call, "!document.querySelector('#open-folder').disabled"));
      assert.equal(await evaluate(optionPage.call, "document.querySelector('#folder-notice').textContent"), '');
      console.log('Abrir carpeta abrió un destino nativo preexistente');
    }
    await selectProject('');
    await evaluate(optionPage.call, `(document.querySelector('#project-name').value='Otro proyecto',document.querySelector('#project-webs').value='https://separado.example',true)`);
    await setNative(destC);
    const routes = await evaluate(optionPage.call, `(async()=>{const m=await import('./projects.js'); const p=await m.listProjects();return [${JSON.stringify(origin)},'https://previa.example','https://separado.example'].map(url=>m.forWeb(p,url)?.destination.name);})()`);
    assert.deepEqual(routes, ['reportes-a', 'reportes-a', 'reportes-c']);

    await selectProject('Revisión web');
    await visit('drafts.html');
    const firstComment = 'Este botón debería ser grande';
    await saveFromOptions(3, firstComment);
    await waitForDraftCount(3);
    const [sessionA] = await sessionFolders(destA);
    const firstName = reportFolderName(firstComment, first.id);
    assert.match(firstName, /^este-boton-deberia-ser-gra--/);
    assert.ok(await readFile(join(destA, sessionA, firstName, 'reporte.json')));
    assert.deepEqual(await sessionFolders(destC), []);
    console.log('Destinos independientes por proyecto y dos webs con el mismo destino');

    const areaComment = 'Área con varios elementos';
    const areaFolderName = reportFolderName(areaComment, area.id);
    const areaFolder = join(destA, sessionA, areaFolderName);
    await mkdir(areaFolder);
    await mkdir(join(areaFolder, 'reporte.md'));
    await saveFromOptions(0, areaComment);
    await until(() => evaluate(optionPage.call, "[...document.querySelectorAll('.draft .notice')].some(node=>node.textContent.includes('El borrador sigue disponible'))"));
    assert.doesNotMatch(await readFile(join(destA, 'index.html'), 'utf8'), new RegExp(shortId(area.id)));
    assert.equal((await optionsData(settings)).length, 3);
    await rm(join(areaFolder, 'reporte.md'), { recursive: true });
    await selectProject('Revisión web');
    await visit('options.html');
    await setNative(destB);
    await visit('drafts.html');
    const finalAreaComment = 'Área con varios elementos, corregido';
    await saveFromOptions(0, finalAreaComment);
    await waitForDraftCount(2);
    const written = JSON.parse(await readFile(join(areaFolder, 'reporte.json'), 'utf8'));
    assert.equal(written.comment, finalAreaComment);
    assert.equal(written.session.directory, sessionA);
    assert.equal(written.commentArea.y, written.viewportPng.height);
    assert.equal(written.png.height, written.viewportPng.height + written.commentArea.height);
    assert.equal(written.selection.kind, 'area');
    assert.deepEqual(await readdir(join(destA, sessionA)).then(names=>names.sort()), [areaFolderName, firstName, 'index.html'].sort());
    assert.doesNotMatch(await readFile(join(destB, 'index.html'), 'utf8'), new RegExp(shortId(area.id)));
    const footer = await footerEvidence(optionPage, join(areaFolder, 'captura.png'), join(output, 'area.png'));
    assert.equal(footer.changed, 0);
    assert.ok(footer.commentInk > 50);
    console.log('Reintento en el destino y sesión originales; PNG con pie y píxeles originales intactos', footer);

    await saveFromOptions(1, 'Cita de dos líneas <strong>literal</strong>');
    await waitForDraftCount(1);
    const [sessionB] = await sessionFolders(destB);
    assert.notEqual(sessionA, sessionB);
    const sessionIndexPath = join(destB, sessionB, 'index.html');
    await Promise.all([rm(join(destB, 'index.html')), rm(sessionIndexPath)]);
    await visit('options.html');
    await evaluate(optionPage.call, "(document.querySelector('#rebuild').click(), true)");
    await until(() => evaluate(optionPage.call, "document.querySelector('#folder-notice').textContent.includes('Índices actualizados con 1 reporte.')"));
    assert.match(await readFile(join(destB, 'index.html'), 'utf8'), new RegExp(sessionB + '/[^"]+'));
    const index = await app.page(pathToFileURL(join(destB, 'index.html')).href);
    await until(() => evaluate(index.call, "document.querySelector('.thumb img')?.naturalWidth > 0"));
    assert.equal(await evaluate(index.call, "document.querySelector('.report strong')"), null);
    const sessionHref = await evaluate(index.call, "document.querySelector('.session-header a').href");
    assert.equal(sessionHref, pathToFileURL(sessionIndexPath).href);
    const sessionIndex = await app.page(sessionHref);
    await until(() => evaluate(sessionIndex.call, "document.querySelector('.thumb img')?.naturalWidth > 0"));
    assert.equal(await evaluate(sessionIndex.call, "(async()=>{await document.fonts.ready;return Array.from(document.fonts).some(font=>font.family==='Geist'&&font.status==='loaded');})()"), true);
    assert.equal(await evaluate(sessionIndex.call, "document.querySelector('h1').textContent"), 'Reportes de la sesión');
    assert.equal(await evaluate(sessionIndex.call, "document.querySelector('#search').dataset.slot"), 'input');
    assert.equal(await evaluate(sessionIndex.call, "document.querySelector('header a').href"), pathToFileURL(join(destB, 'index.html')).href);
    assert.equal(await evaluate(sessionIndex.call, "document.querySelector('.thumb').getAttribute('href').split('/').length"), 2);
    await evaluate(index.call, "(document.querySelector('#search').value='DOS LINEAS',document.querySelector('#search').dispatchEvent(new Event('input')),true)");
    assert.equal(await evaluate(index.call, "document.querySelector('#count').textContent"), '1 reporte');
    await evaluate(index.call, `(document.querySelector('#search').value=${JSON.stringify(shortId(second.id))},document.querySelector('#search').dispatchEvent(new Event('input')),true)`);
    assert.equal(await evaluate(index.call, "document.querySelector('#count').textContent"), '1 reporte');
    console.log('Índice reconstruido por sesiones y búsqueda sin conexión por comentario o ID');

    await app.send('Target.activateTarget', { targetId: optionPage.targetId });
    await visit('drafts.html');
    const [remaining] = await optionsData(optionPage);
    await evaluate(optionPage.call, `(async () => {
      const { getDraft, putDraft } = await import('./db.js');
      const draft = await getDraft(${JSON.stringify(remaining.id)});
      await putDraft({ ...draft, id: crypto.randomUUID() });
      await putDraft({ ...draft, id: crypto.randomUUID(),
        details: { ...draft.details, url: 'https://separado.example/login' } });
    })()`);
    await optionPage.call('Page.reload');
    await waitForDraftCount(2);
    await selectProject('');
    await waitForDraftCount(3);
    const initialDrafts = await optionsData(optionPage);
    const deleteReviewDraft = "[...document.querySelectorAll('#drafts li')].find(row=>row.querySelector('[data-draft-project]').textContent==='Proyecto · Revisión web').querySelector('[data-action=discard]').click()";
    await evaluate(optionPage.call, deleteReviewDraft);
    await until(() => evaluate(optionPage.call, "document.querySelector('[role=alertdialog]')?.textContent.includes('¿Eliminar este borrador?')"));
    await evaluate(optionPage.call, "document.querySelector('[data-slot=alert-dialog-cancel]').click()");
    await until(() => evaluate(optionPage.call, "!document.querySelector('[role=alertdialog]')"));
    assert.equal((await optionsData(optionPage)).length, initialDrafts.length);
    await evaluate(optionPage.call, deleteReviewDraft);
    await until(() => evaluate(optionPage.call, "!!document.querySelector('[data-slot=alert-dialog-action]')"));
    await evaluate(optionPage.call, "document.querySelector('[data-slot=alert-dialog-action]').click()");
    await waitForDraftCount(2);
    const draftProjects = await evaluate(optionPage.call, "[...document.querySelectorAll('[data-draft-project]')].map(row => row.textContent).sort()");
    assert.deepEqual(draftProjects, ['Proyecto · Otro proyecto', 'Proyecto · Revisión web']);
    await evaluate(optionPage.call, "document.querySelector('#delete-drafts').click()");
    await until(() => evaluate(optionPage.call, "document.querySelector('[role=alertdialog]')?.textContent.includes('¿Eliminar los 2 borradores?')"));
    await evaluate(optionPage.call, "document.querySelector('[data-slot=alert-dialog-action]').click()");
    await waitForDraftCount(0);
    assert.equal((await optionsData(optionPage)).length, 0);
    assert.equal(JSON.parse(await readFile(join(areaFolder, 'reporte.json'), 'utf8')).comment, finalAreaComment);
    console.log('Proyectos de los borradores, cancelación, papelera individual y borrado general verificados');

    await app.close();
    app = startChrome();
    const reloaded = await app.send('Extensions.loadUnpacked', { path });
    assert.equal(reloaded.id, id);
    const restartedTab = await app.page(origin);
    await until(() => evaluate(restartedTab.call, "location.pathname==='/login' && !!document.querySelector('h1')"));
    const successToast = (root, reportSlug = '') => find(root, node =>
      node.attributes?.includes('data-sonner-toast') && node.attributes.includes('success') &&
      nodeText(node).includes(reportSlug));
    async function captureAndSave(comment) {
      const heading = await evaluate(restartedTab.call, `document.querySelector('h1').getBoundingClientRect().toJSON()`);
      await click(restartedTab, heading.x + 20, heading.y + heading.height / 2);
      const selection = await until(async () => {
        const panel = await shadow(restartedTab);
        return /Nuevo reporte|Esta selección ya tiene reportes/.test(nodeText(panel)) && panel;
      });
      if (nodeText(selection).includes('Esta selección ya tiene reportes')) {
        await click(restartedTab, ...await coords(restartedTab, button(selection, 'Crear otro reporte')));
      }
      await until(async () => nodeText(await shadow(restartedTab)).includes('Nuevo reporte'));
      await restartedTab.call('Input.insertText', { text: comment });
      await click(restartedTab, ...await coords(restartedTab, button(await shadow(restartedTab), 'Guardar reporte')));
      const reportSlug = reportFolderName(comment, '00000000-0000-4000-8000-000000000000').split('--')[0];
      const saved = await until(async () => {
        const panel = await shadow(restartedTab);
        return successToast(panel, reportSlug) && panel;
      });
      assert.match(nodeText(successToast(saved, reportSlug)), /^Reporte guardadoreportes-b\/sesion-.*\//);
      assert.equal(nodeText(find(saved, node => node.attributes?.includes('panel-hint'))), '');
      assert.ok(button(saved, 'Elemento').attributes.includes('Hacé clic sobre el elemento que querés marcar.'));
      assert.match(nodeText(saved), /Marcar página/);
      assert.ok(!find(saved, node => node.attributes?.includes('shield')).attributes.includes('hidden'));
    }
    await trigger(restartedTab, id);
    await captureAndSave('Guardado de un clic después de reiniciar Chrome');
    await captureAndSave('Segundo reporte sin cerrar el panel');
    assert.deepEqual(await sessionFolders(destB), [sessionB]);
    assert.equal((await readdir(join(destB, sessionB))).filter(name => name !== 'index.html').length, 3);
    console.log('Dos reportes guardados de forma consecutiva con una sola activación del panel');
    assert.equal(await panelSessionColor(restartedTab, 'active'), 'rgb(21, 128, 61)');
    await click(restartedTab, ...await coords(restartedTab, button(await shadow(restartedTab), 'Finalizar sesión')));
    await until(async () => nodeText(await shadow(restartedTab)).includes('Sesión finalizada'));
    assert.equal(await panelSessionColor(restartedTab, 'finished'), 'rgb(190, 18, 60)');
    await click(restartedTab, ...await coords(restartedTab, button(await shadow(restartedTab), 'Activar sesión')));
    await until(async () => nodeText(await shadow(restartedTab)).includes('Sesión activa'));
    assert.deepEqual(await sessionFolders(destB), [sessionB]);
    await captureAndSave('Nuevo reporte después de cerrar la sesión');
    assert.equal((await sessionFolders(destB)).length, 2);
    const general = await readFile(join(destB, 'index.html'), 'utf8');
    assert.match(general, /Nuevo reporte después de cerrar la sesión/);
    assert.equal([...general.matchAll(/Ver índice de la sesión/g)].length, 2);
    const scoped = await readFile(sessionIndexPath, 'utf8');
    assert.match(scoped, /Guardado de un clic después de reiniciar Chrome/);
    assert.match(scoped, /Segundo reporte sin cerrar el panel/);
    assert.doesNotMatch(scoped, /Nuevo reporte después de cerrar la sesión/);
    const toastPanel = await shadow(restartedTab);
    const toaster = find(toastPanel, node => node.attributes?.includes('data-sonner-toaster'));
    const { object: toastObject } = await restartedTab.call('DOM.resolveNode', { backendNodeId: toaster.backendNodeId });
    const { result: toastStyle } = await restartedTab.call('Runtime.callFunctionOn', {
      objectId: toastObject.objectId,
      functionDeclaration: 'function () { const css = getComputedStyle(this); return [css.position, css.fontFamily]; }',
      returnByValue: true,
    });
    assert.equal(toastStyle.value[0], 'fixed');
    assert.match(toastStyle.value[1], /Feedback Geist/);
    await until(async () => {
      const panel = await shadow(restartedTab);
      return panel && !successToast(panel) && nodeText(panel).includes('Marcar página');
    });
    console.log('Notificación temporal de guardado con ruta, sin ocupar el mensaje del selector');
    console.log('Sesión activa en verde, finalizada en rojo y ambos índices separados y navegables');
  }
}
