import assert from 'node:assert/strict';
import test from 'node:test';
import { pageCapture, pageReports, projectReports, updateClassification, publishReport, publicUrl, rebuildIndex, zonedDate } from '../extension/report.js';

class Directory {
  kind = 'directory';
  entriesByName = new Map();

  constructor(name, fail = { file: null }) {
    this.name = name;
    this.fail = fail;
  }

  async *entries() {
    yield* this.entriesByName;
  }

  async getDirectoryHandle(name, { create = false } = {}) {
    if (!this.entriesByName.has(name) && create) this.entriesByName.set(name, new Directory(name, this.fail));
    const entry = this.entriesByName.get(name);
    if (!entry) throw new DOMException('Falta la carpeta.', 'NotFoundError');
    if (entry.kind !== 'directory') throw new DOMException('No es una carpeta.', 'TypeMismatchError');
    return entry;
  }

  async getFileHandle(name, { create = false } = {}) {
    if (!this.entriesByName.has(name) && create) this.entriesByName.set(name, { content: new Blob() });
    const entry = this.entriesByName.get(name);
    if (!entry) throw new DOMException('Falta el archivo.', 'NotFoundError');
    if (entry.kind === 'directory') throw new DOMException('No es un archivo.', 'TypeMismatchError');
    return {
      getFile: async () => entry.content,
      createWritable: async () => {
        let staged;
        return {
          write: async value => { staged = new Blob([value]); },
          close: async () => {
            if (this.fail.file === name) throw new Error('Fallo simulado de escritura');
            entry.content = staged;
          },
          abort: async () => { staged = undefined; },
        };
      },
    };
  }
}

const id = '0ad9b0f9-1cdd-4641-8027-60202c709934';
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jw4UAAAAASUVORK5CYII=', 'base64');
const draft = {
  id,
  png: new Blob([image], { type: 'image/png' }),
  comment: '<script>literal</script>',
  details: {
    ...publicUrl('http://localhost:3000/login?secret=test#private'),
    date: zonedDate(new Date('2026-11-24T18:00:00Z')),
    selection: { kind: 'dom', selector: 'main:nth-of-type(1)' },
    browser: { name: 'Chrome' }, os: { name: 'macOS' },
    screen: { width: 800, height: 600 },
    viewport: { width: 390, height: 220, scrollX: 0, scrollY: 10 },
    scale: { browserZoom: 1, devicePixelRatio: 1, visualViewport: 1 },
    png: { width: 1, height: 1 },
  },
};

async function read(folder, name) {
  return (await (await folder.getFileHandle(name)).getFile()).text();
}

test('omite la query y el fragmento y conserva fecha con desplazamiento horario', () => {
  assert.equal(draft.details.url, 'http://localhost:3000/login');
  assert.match(draft.details.date.iso, /[+-]\d{2}:\d{2}$/);
  assert.equal(Date.parse(draft.details.date.iso), Date.parse('2026-11-24T18:00:00Z'));
});

test('reintenta el índice después de confirmar el JSON sin duplicar el reporte', async () => {
  const folder = new Directory('reportes');
  folder.fail.file = 'index.html';
  await assert.rejects(publishReport(folder, draft), /Fallo simulado/);
  const report = await folder.getDirectoryHandle(id);
  assert.equal(JSON.parse(await read(report, 'reporte.json')).id, id);
  folder.fail.file = null;

  assert.equal(await publishReport(folder, draft), id);
  assert.deepEqual([...folder.entriesByName.keys()], [id, 'index.html']);
  const index = await read(folder, 'index.html');
  assert.match(index, /&lt;script&gt;literal&lt;\/script&gt;/);
  assert.equal(await rebuildIndex(folder), 1);
});

test('preserva un index.html preexistente de otro proyecto', async () => {
  const folder = new Directory('otro-proyecto');
  const entry = await folder.getFileHandle('index.html', { create: true });
  const stream = await entry.createWritable();
  await stream.write('<h1>Contenido previo</h1>');
  await stream.close();
  await assert.rejects(rebuildIndex(folder), { name: 'IndexConflictError' });
  assert.equal(await read(folder, 'index.html'), '<h1>Contenido previo</h1>');
});

test('agrupa un reporte de área en su sesión junto al índice de reportes anteriores', async () => {
  const folder = new Directory('reportes');
  await publishReport(folder, draft);
  const { reportFolderName, sessionFolderName } = await import('../extension/names.js');
  const nextId = '57a587dd-6d8c-4d22-aa3b-6b7f7df04b54';
  const sessionId = '93a10ff5-d7ca-4e1f-a7ee-40299d5da69a';
  const directory = sessionFolderName(draft.details.date, sessionId);
  const comment = 'Área con íconos';
  const name = reportFolderName(comment, nextId);
  const areaDraft = {
    ...draft, id: nextId, comment,
    placement: { reportDirectory: name },
    details: {
      ...draft.details,
      date: { ...draft.details.date, iso: '2026-11-24T15:02:00-03:00' },
      selection: { kind: 'area', rects: [{ x: 1, y: 2, width: 10, height: 20 }] },
      project: { name: 'Revisión web', id: 'revision-web' },
      session: { id: sessionId, directory, startedAt: draft.details.date },
    },
  };
  assert.equal(name, 'area-con-iconos--57a587dd6d8c');
  assert.equal(reportFolderName('✨', nextId), nextId);
  assert.equal(await publishReport(folder, areaDraft), name);
  const index = await read(folder, 'index.html');
  assert.ok(index.includes(directory + '/' + name + '/captura.png'));
  assert.ok(index.includes(id + '/captura.png'));
  assert.ok(index.includes(directory + '/index.html'));
  assert.match(index, /Reportes anteriores/);
  assert.match(index, /<h2>Sesión de Revisión web<\/h2>/);
  assert.match(index, /ID de sesión 93a10ff5d7ca/);
  assert.match(index, /ID de reporte 57a587dd6d8c/);
  assert.match(index, /datetime="2026-11-24T15:02:00-03:00">24 de nov de 2026, 15:02/);
  const session = await folder.getDirectoryHandle(directory);
  const sessionIndex = await read(session, 'index.html');
  assert.match(sessionIndex, /href="\.\.\/index\.html"/);
  assert.ok(sessionIndex.includes(name + '/captura.png'));
  assert.ok(!sessionIndex.includes(directory + '/' + name + '/captura.png'));
  assert.match(sessionIndex, /ID de sesión 93a10ff5d7ca/);
  assert.doesNotMatch(sessionIndex, /literal/);
  assert.equal(await rebuildIndex(folder), 2);

  const history = await pageReports(folder, 'revision-web', draft.details.url);
  assert.deepEqual(new Set(history.map(item => item.id)), new Set([id, nextId]));
  assert.deepEqual(await pageReports(folder, 'revision-web', 'http://localhost:3000/otra'), []);
  assert.deepEqual((await pageReports(folder, 'otro', draft.details.url)).map(item => item.id), [id]);
  const path = directory + '/' + name;
  assert.equal((await pageCapture(folder, 'revision-web', draft.details.url, nextId, path)).size, image.length);
  await assert.rejects(pageCapture(folder, 'otro', draft.details.url, nextId, path));
  await assert.rejects(pageCapture(folder, 'revision-web', 'http://localhost:3000/otra', nextId, path));
  await assert.rejects(pageCapture(folder, 'revision-web', draft.details.url, nextId, '../' + name));
});

test('reclasifica un reporte anterior, conserva sus notas y reintenta un guardado interrumpido', async () => {
  const folder = new Directory('reportes');
  await publishReport(folder, draft);
  const [record] = await projectReports(folder, 'revision-web');
  const dir = await folder.getDirectoryHandle(id);
  const original = await read(dir, 'reporte.md');
  const writer = await (await dir.getFileHandle('reporte.md')).createWritable();
  await writer.write(original + '\nNota del equipo.');
  await writer.close();

  const values = { source: 'Diseño (Figma)', priority: 'Alta', issueType: 'Control <visual>' };
  folder.fail.file = 'reporte.json';
  await assert.rejects(updateClassification(folder, 'revision-web', record, values), /Fallo simulado/);
  folder.fail.file = null;
  await updateClassification(folder, 'revision-web', record, values);
  assert.deepEqual(JSON.parse(await read(dir, 'reporte.json')).classification, values);
  const markdown = await read(dir, 'reporte.md');
  assert.equal(markdown.match(/## Clasificación/g).length, 1);
  assert.match(markdown, /Control <visual>/);
  assert.ok(markdown.endsWith('Nota del equipo.'));
  assert.ok((await read(folder, 'index.html')).includes('Control &lt;visual&gt;'));

  await assert.rejects(updateClassification(folder, 'revision-web', record, {}), /otra pestaña/);
  const [latest] = await projectReports(folder, 'revision-web');
  await updateClassification(folder, 'revision-web', latest, {});
  assert.equal(await read(dir, 'reporte.md'), original + '\nNota del equipo.');
});

// Reopen each destination between failure and retry, as after a worker restart.
for (const destination of ['browser', 'native']) {
  test(destination + ': contratos de lectura, guardado y reclasificación tras cada escritura', { timeout: 60000 }, async () => {
    const { nativeFixture, interruptWrites } = await import('./native-destination.mjs');
    const fixture = destination === 'native' ? await nativeFixture() : null;
    // Browser fixture must retain handles between sessions too.
    const fresh = async () => {
      if (fixture) return fixture.folder();
      const directory = new Directory('reports');
      return operation => operation(directory);
    };
    try {
      for (let failure = 1; failure <= 7; failure++) {
        const run = await fresh();
        await assert.rejects(run(dir => publishReport(interruptWrites(dir, failure), draft)), /Interrupción/);
        const interrupted = await run(dir => projectReports(dir, 'revision-web'));
        assert.ok(interrupted.length === 1 || interrupted.issues.length === 1);
        const edited = { ...draft, comment: 'Edición posterior', png: new Blob([image, 'revisión 2']),
          details: { ...draft.details, classification: { priority: 'Alta' } } };
        await run(dir => publishReport(dir, edited));
        const [report] = await run(dir => projectReports(dir, 'revision-web'));
        const confirmed = failure >= 5;
        assert.equal(report.comment, confirmed ? draft.comment : edited.comment);
        const markdown = await run(async dir => read(await dir.getDirectoryHandle(id), 'reporte.md'));
        assert.ok(markdown.includes(report.comment));
        const png = await run(dir => pageCapture(dir, 'revision-web', report.url, id, id));
        assert.equal(png.size, confirmed ? image.length : edited.png.size);
        assert.deepEqual(report.classification || {}, confirmed ? {} : edited.details.classification);
      }
      for (let failure = 1; failure <= 6; failure++) {
        const run = await fresh();
        await run(dir => publishReport(dir, draft));
        const [record] = await run(dir => projectReports(dir, 'revision-web'));
        await run(async dir => {
          const report = await dir.getDirectoryHandle(id);
          const { writeFile } = await import('../extension/report.js');
          await writeFile(report, 'reporte.md', (await read(report, 'reporte.md')) + '\nNotas manuales ñ.');
        });
        const error = await run(dir => updateClassification(interruptWrites(dir, failure), 'revision-web', record, { priority: 'Alta' })).catch(error => error);
        assert.match(error.message, /Interrupción/);
        // A pending journal is identified instead of exposing mixed Markdown/JSON.
        const interrupted = await run(dir => projectReports(dir, 'revision-web'));
        assert.ok(interrupted.length === 1 || interrupted.issues.length === 1);
        await run(dir => updateClassification(dir, 'revision-web', error.record || record, { priority: 'Baja' }));
        const [updated] = await run(dir => projectReports(dir, 'revision-web'));
        assert.equal(updated.classification.priority, 'Baja');
        const markdown = await run(async dir => read(await dir.getDirectoryHandle(id), 'reporte.md'));
        assert.ok(markdown.endsWith('Notas manuales ñ.'));
        assert.equal(markdown.match(/## Clasificación/g).length, 1);
      }
      const notes = await fresh();
      await notes(dir => publishReport(dir, draft));
      const { TEXT_LIMIT, writeFile: writeNote } = await import('../extension/report.js');
      const longNotes = 'ñ'.repeat(TEXT_LIMIT / 2);
      await notes(async dir => writeNote(await dir.getDirectoryHandle(id), 'reporte.md', longNotes));
      assert.equal(await notes(async dir => read(await dir.getDirectoryHandle(id), 'reporte.md')), longNotes);
      const [noteRecord] = await notes(dir => projectReports(dir, 'revision-web'));
      await assert.rejects(notes(dir => updateClassification(dir, 'revision-web', noteRecord, { priority: 'Alta' })), /límite de texto/);
      assert.equal(await notes(async dir => read(await dir.getDirectoryHandle(id), 'reporte.md')), longNotes);
      await notes(async dir => writeNote(await dir.getDirectoryHandle(id), 'reporte.md', longNotes + 'x'));
      await assert.rejects(notes(dir => updateClassification(dir, 'revision-web', noteRecord, {})), /límite de lectura/);
      const run = await fresh();
      await run(dir => publishReport(dir, draft));
      const invalid = '57a587dd-6d8c-4d22-aa3b-6b7f7df04b54';
      const { writeFile, makeReport } = await import('../extension/report.js');
      for (const contents of ['{invalid', JSON.stringify({ ...makeReport(draft), id: invalid, date: { iso: 123 } }), ' '.repeat(256 * 1024 + 1)]) {
        await run(async dir => writeFile(await dir.getDirectoryHandle(invalid, { create: true }), 'reporte.json', contents));
        const records = await run(dir => projectReports(dir, 'revision-web'));
        assert.equal(records.length, 1);
        assert.equal(records.issues[0].path, invalid);
        await run(dir => publishReport(dir, draft));
        assert.ok((run.readIndex ? await run.readIndex() : await run(dir => read(dir, 'index.html'))).includes(invalid));
      }
    } finally { await fixture?.close(); }
  });
}
