import assert from 'node:assert/strict';
import test from 'node:test';
import { chmod, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openChrome } from './chrome-cdp.mjs';

test('CDP conserva el error de arranque y nombra el comando que vence', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'feedback-cdp-'));
  const originalBinary = process.env.FEEDBACK_TEST_CHROME;
  const originalTimeout = process.env.FEEDBACK_TEST_CDP_TIMEOUT_MS;
  try {
    process.env.FEEDBACK_TEST_CHROME = join(temp, 'missing-chrome');
    const missing = openChrome(join(temp, 'missing'));
    await assert.rejects(missing.send('Target.getTargets'), /No se pudo iniciar Chrome.*ENOENT/);
    await missing.close();
    const fake = join(temp, 'unresponsive');
    await writeFile(fake, '#!/usr/bin/env python3\nimport time\ntime.sleep(30)\n');
    await chmod(fake, 0o755);
    process.env.FEEDBACK_TEST_CHROME = fake;
    process.env.FEEDBACK_TEST_CDP_TIMEOUT_MS = '50';
    const hung = openChrome(join(temp, 'hung'));
    try { await assert.rejects(hung.send('Target.getTargets'), /CDP Target.getTargets superó 50 ms.*hung.log/); }
    finally { await hung.close(); }
  } finally {
    if (originalBinary === undefined) delete process.env.FEEDBACK_TEST_CHROME; else process.env.FEEDBACK_TEST_CHROME = originalBinary;
    if (originalTimeout === undefined) delete process.env.FEEDBACK_TEST_CDP_TIMEOUT_MS; else process.env.FEEDBACK_TEST_CDP_TIMEOUT_MS = originalTimeout;
    await rm(temp, { recursive: true, force: true });
  }
});
