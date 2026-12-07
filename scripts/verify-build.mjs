import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));
const clean = await mkdtemp(join(tmpdir(), 'feedback-clean-'));
const generated = ['shadcn.css', 'picker.js', 'options-view.js', 'export-controls.js', 'index-ui.js', 'feedback-ui.js',
  'assets/geist.woff2', 'assets/geist-mono.woff2', 'assets/GEIST-LICENSE'];
function run(command, args, cwd) {
  execFileSync(command, args, { cwd, stdio: 'inherit', timeout: 120000,
    env: { ...process.env, npm_config_logs_dir: join(clean, 'npm-logs') } });
}
try {
  // Explicit source roots include new files without requiring a commit or staging.
  for (const path of ['ui', 'extension', 'native', 'tests', 'scripts', 'package.json', 'package-lock.json', 'tsconfig.json', 'components.json', '.gitignore', 'README.md', 'PRUEBAS.md']) {
    await cp(join(project, path), join(clean, path), { recursive: true, filter: source => !source.includes('__pycache__') });
  }
  run('npm', ['ci', '--offline'], clean);
  run('npm', ['run', 'build:ui'], clean);
  for (const path of generated) assert.deepEqual(await readFile(join(clean, 'extension', path)),
    await readFile(join(project, 'extension', path)), 'Generado desactualizado: ' + path);
  run('node', ['--test', 'tests/report.test.mjs', 'tests/chrome-cdp.test.mjs'], clean);
  run('python3', ['-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_*.py', '-v'], clean);
  run('python3', ['scripts/package.py'], project);
  run('python3', ['scripts/package.py'], clean);
  const version = JSON.parse(await readFile(join(project, 'extension/manifest.json'))).version;
  const zip = 'dist/feedback-visual-' + version + '.zip';
  assert.deepEqual(await readFile(join(project, zip)), await readFile(join(clean, zip)), 'Paquete no reproducible');
  console.log('Copia limpia: nueve generados idénticos, contratos y paquete ZIP reproducibles.');
} finally { await rm(clean, { recursive: true, force: true }); }
