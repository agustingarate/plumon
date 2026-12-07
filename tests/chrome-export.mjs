// Check the local index in Chromium. Intercept the outbound Cursor link before
// the OS handles it, so this test never submits a report or starts an agent.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { renderIndex } from '../extension/report.js';
import { evaluate, openChrome, wait } from './chrome-cdp.mjs';

const temp = await mkdtemp(join(tmpdir(), 'feedback-export-'));
const output = join(temp, 'Revisión #1');
await mkdir(output);
const reports = ['Botón pequeño', 'Texto cortado', 'Área incorrecta', 'Anterior'].map((comment, index) => {
  const id = crypto.randomUUID();
  const directory = 'sesion-' + (index < 2 ? 1 : 2);
  const date = { iso: '2026-11-24T12:00:00Z' };
  return {
    classification: [
      { source: 'Desarrollo', priority: 'Alta', issueType: 'Quality review' },
      { source: 'Diseño (Figma)', priority: 'Alta', issueType: 'Change request' },
      { source: 'Desarrollo', priority: 'Baja', issueType: 'Change request' },
    ][index],
    id, comment, date, url: 'https://ejemplo.test/pago', selection: { kind: 'dom' },
    project: { id: 'proyecto', name: 'Proyecto' },
    session: index < 3 ? { id, directory, startedAt: date } : null,
    relativePath: index < 3 ? directory + '/' + id : id,
  };
});
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jw4UAAAAASUVORK5CYII=', 'base64');
for (const report of reports) {
  const folder = join(output, report.relativePath);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'captura.png'), png);
  await writeFile(join(folder, 'reporte.md'), report.comment);
}
const index = join(output, 'index.html');
await writeFile(index, renderIndex(reports));
const app = openChrome(join(temp, 'profile'), ['--headless=new']);
try {
  const tab = await app.page(pathToFileURL(index).href);
  const run = expression => evaluate(tab.call, expression, { userGesture: true });
  for (let i = 0; i < 100 && !await run('document.readyState === "complete" && !!document.querySelector("#export-list fieldset")'); i++) await wait(40);
  await run(`window.chooseFilter = (id, value) => {
    const input = document.getElementById(id);
    input.value = value;
    input.dispatchEvent(new Event('change'));
  };
  chooseFilter('filter-source', '=Desarrollo');
  chooseFilter('filter-priority', '=Alta');
  chooseFilter('filter-issueType', '=Quality review');`);
  assert.equal(await run("document.querySelector('#count').textContent"), '1 reporte');
  await run("document.querySelector('[data-export=many]').click()");
  assert.equal(await run("document.querySelector('#export-count').textContent"), '1 reporte seleccionado');
  await run("chooseFilter('export-priority', '=Baja')");
  assert.equal(await run("document.querySelector('#export-open').disabled"), true);
  await run("chooseFilter('export-issueType', '=Change request')");
  assert.equal(await run("document.querySelector('#export-list .export-selection-comment').textContent"), 'Área incorrecta');
  await run("document.querySelector('#export-close').click(); chooseFilter('filter-source', ''); chooseFilter('filter-priority', ''); chooseFilter('filter-issueType', '=')");
  assert.equal(await run("document.querySelector('.report:not([hidden]) .comment').textContent"), 'Anterior');
  await run("chooseFilter('filter-issueType', '')");
  const firstCapture = pathToFileURL(join(output, reports[0].relativePath, 'captura.png')).href;
  for (const selector of ['.report .thumb', '.report nav [data-capture]']) {
    await run(`document.querySelector(${JSON.stringify(selector)}).click()`);
    let preview;
    for (let i = 0; i < 100 && !preview; i++) {
      const { targetInfos } = await app.send('Target.getTargets');
      preview = targetInfos.find(target => target.url === firstCapture && target.targetId !== tab.targetId);
      if (!preview) await wait(40);
    }
    assert.ok(preview, 'La captura debe abrir en otra pestaña desde ' + selector);
    assert.equal(await run('location.href'), pathToFileURL(index).href);
    await app.send('Target.closeTarget', { targetId: preview.targetId });
  }
  await run(`window.q = s => document.querySelector(s);
    window.links = [];
    document.addEventListener('click', e => {
      const link = e.target.closest('a');
      if (link?.protocol === 'cursor:') { e.preventDefault(); links.push(link.href); }
    }, true);
    q('[data-export=one]').click();`);
  for (const width of [375, 1024]) {
    await tab.call('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await run("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))");
    const spacing = await run("q('[data-export=many]').getBoundingClientRect().top - q('#search').getBoundingClientRect().bottom");
    assert.ok(spacing >= 12, 'Separación entre búsqueda y exportación a ' + width + 'px');
    await run("q('#export-agent-trigger').focus()");
    await tab.call('Input.dispatchKeyEvent', {type:'keyDown', key:'ArrowDown', code:'ArrowDown'});
    await tab.call('Input.dispatchKeyEvent', {type:'keyUp', key:'ArrowDown', code:'ArrowDown'});
    const menuOpen = "!!q('#export-dialog > [data-radix-popper-content-wrapper] .agent-menu')";
    for (let i = 0; i < 100 && !await run(menuOpen); i++) await wait(40);
    assert.ok(await run(menuOpen), 'Menú visible a ' + width + 'px');
    await tab.call('Input.dispatchKeyEvent', {type:'keyDown', key:'Escape', code:'Escape'});
    await tab.call('Input.dispatchKeyEvent', {type:'keyUp', key:'Escape', code:'Escape'});
    const menuClosed = "q('#export-dialog').open && !q('.agent-menu') && document.activeElement === q('#export-agent-trigger')";
    for (let i = 0; i < 100 && !await run(menuClosed); i++) await wait(40);
    assert.ok(await run(menuClosed), 'El foco vuelve al selector a ' + width + 'px');
  }
  const prompt = async () => new URL(await run('links.at(-1)')).searchParams.get('text');
  await run("q('#export-open').click()");
  assert.match(await prompt(), /Botón pequeño/);
  assert.doesNotMatch(await prompt(), /tarea independiente/);
  const capturePath = (await prompt()).split('Captura original: ').at(-1);
  assert.equal(capturePath, join(output, reports[0].relativePath, 'captura.png'));
  assert.deepEqual(await readFile(capturePath), png);
  assert.ok(!(await prompt()).includes(reports[1].id));

  await run("q('#export-close').click(); q('[data-export=many]').click()");
  assert.equal(await run("q('#export-open').disabled"), false);
  assert.equal(await run("q('#export-count').textContent"), '4 reportes seleccionados');
  await run("q('#export-list>label [role=checkbox]').click(); q('#export-list legend [role=checkbox]').click(); q('#export-list fieldset:nth-of-type(3) div [role=checkbox]').click(); q('#export-open').click()");
  assert.equal(await run('links.length'), 2);
  const combined = await prompt();
  for (const i of [0, 1, 3]) assert.ok(combined.includes(reports[i].id));
  assert.ok(!combined.includes(reports[2].id));
  assert.doesNotMatch(combined, /qué modelo quiere usar/);

  await run("q('#export-mode').value='separate';q('#export-mode').dispatchEvent(new Event('input'));q('#export-open').click()");
  assert.equal(await run('links.length'), 3);
  const separated = await prompt();
  for (const i of [0, 1, 3]) assert.ok(separated.includes(reports[i].id));
  assert.ok(!separated.includes(reports[2].id));
  assert.match(separated, /tarea independiente/);
  assert.match(separated, /confirma la creación y el inicio de las tareas y qué modelo quiere usar/);
  assert.match(separated, /Esperá la confirmación y la elección del modelo/);
  assert.equal(await run("q('#export-copy-target').value"), 'all');
  const alignment = await run(`(() => {
    const copy = q('#export-copy').getBoundingClientRect();
    const target = q('#export-copy-target').getBoundingClientRect();
    return { sameTop: copy.top === target.top, sameHeight: copy.height === target.height };
  })()`);
  assert.deepEqual(alignment, { sameTop: true, sameHeight: true });
  await run(`Object.defineProperty(navigator.clipboard,'writeText',{value:async value=>window.copied=value});
    q('#export-copy-target').value=${JSON.stringify(reports[1].id)}`);
  const shot = await tab.call('Page.captureScreenshot', {format:'png'});
  await writeFile(join(temp, 'prompt-individual.png'), Buffer.from(shot.data, 'base64'));
  await run("q('#export-copy').click()");
  assert.ok((await run('copied')).includes(reports[1].id));
  assert.ok(!(await run('copied')).includes(reports[0].id));
  await run("q('#export-copy-target').value='all'; q('#export-copy').click()");
  assert.equal(await run('copied'), separated);
  assert.equal(await run("q('#export-open').disabled"), true);

  await run("q('#export-task').value='figma'; q('#export-task').dispatchEvent(new Event('input')); q('#export-open').click()");
  assert.match(await run("q('#export-figma-notice').textContent"), /node-id/);
  await run("q('#export-figma').value='https://www.figma.com/design/fixture/Feedback?node-id=1-2'; q('#export-open').click()");
  assert.match(await prompt(), /MCP de Figma/);

  await run(`window.codexLinks = [];
    document.addEventListener('click', event => {
      const link = event.target.closest('a');
      if (link?.protocol === 'codex:') { event.preventDefault(); codexLinks.push(link.href); }
    }, true);
    q('#export-task').value='resolve';
    q('#export-agent').value='codex';q('#export-agent').dispatchEvent(new Event('change'));
    q('#export-open').click()`);
  assert.equal(await run("q('#export-agent-trigger').textContent"), 'ChatGPT');
  assert.equal(await run("q('#export-open').textContent"), 'Abrir chat en ChatGPT');
  assert.equal(await run("q('#export-hint') === null"), true);
  const codexCombined = await run('codexLinks');
  assert.equal(codexCombined.length, 1);
  const codexPrompt = new URL(codexCombined[0]).searchParams.get('prompt');
  for (const i of [0, 1, 3]) assert.ok(codexPrompt.includes(reports[i].id));
  assert.ok(!codexPrompt.includes(reports[2].id));
  assert.match(codexPrompt, /confirma la creación y el inicio de las tareas y qué modelo quiere usar/);
  await run("localStorage.removeItem('feedback-visual:export:proyecto')");

  reports[0].comment = 'Á'.repeat(4000);
  await writeFile(index, renderIndex(reports));
  await tab.call('Page.reload');
  for (let i = 0; i < 100 && !await run("document.readyState === 'complete' && document.querySelector('.comment')?.textContent.length === 4000"); i++) await wait(40);
  // Chromium intercepts the native chooser dialog in headless tests. Verify the
  // real user-gesture path first, then supply its directory result as a fixture.
  await tab.call('Page.enable');
  await tab.call('Page.setInterceptFileChooserDialog', { enabled: true });
  await run("window.q=s=>document.querySelector(s);q('[data-export=many]').click();q('#export-mode').value='separate';q('#export-mode').dispatchEvent(new Event('input'));q('#export-open').click();q('#export-open').click()");
  for (let i = 0; i < 100 && !await run("q('#export-message').textContent.includes('cancelada')"); i++) await wait(40);
  assert.match(await run("q('#export-message').textContent"), /cancelada/);
  await run(`window.showDirectoryPicker = async () => {
      return { async getFileHandle(name) {
        if (name === 'index.html') return {getFile: () => new Blob([document.documentElement.outerHTML])};
        window.manifestName = name;
        return {createWritable: () => ({ write(text){window.manifestText = text}, close(){} })};
      } };
    };
    q('#export-open').click();`);
  for (let i = 0; i < 100 && !await run("q('#export-message').textContent.includes('guardada')"); i++) await wait(40);
  assert.match(await run("q('#export-message').textContent"), /guardada/);
  await run("window.nextLink=''; document.addEventListener('click',e=>{const a=e.target.closest('a');if(a){e.preventDefault();window.nextLink=a.href}},true); q('#export-open').click()");
  const short = new URL(await run('nextLink'));
  assert.ok(short.href.length < 10000);
  assert.match(short.searchParams.get('text'), /confirma la creación y el inicio de las tareas y qué modelo quiere usar/);
  const name = short.searchParams.get('text').split('/').at(-1);
  assert.match(name, /^seleccion-.*\.md$/);
  assert.equal(name, await run('manifestName'));
  const content = await run('manifestText');
  assert.ok(content.includes(reports[0].comment));
  for (const report of reports) assert.ok(content.includes(report.id));
  assert.match(content, /tarea independiente/);
  console.log('Captura de comprobación: ' + join(temp, 'prompt-individual.png'));
  console.log('Chrome verificó un chat por selección, confirmación de inicio y modelo, copia individual y Markdown para selecciones extensas.');
} finally {
  await app.close();
}
