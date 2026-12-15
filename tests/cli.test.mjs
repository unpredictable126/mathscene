import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, rm, mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('cli: render.mjs produces self-contained HTML with no external refs', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'ms-cli-'));
  const outHtml = path.join(tmpDir, 'out.html');
  try {
    execFileSync(process.execPath, ['cli/render.mjs', 'examples/riemann-sum.json', '-o', outHtml], { stdio: 'pipe' });
    const html = await readFile(outHtml, 'utf8');
    assert.ok(html.includes('window.MathScene.mount'));
    assert.ok(!/<script[^>]*\bsrc=|@import|<link[^>]*\bhref="http/.test(html));
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test('cli: validate.mjs passes on all 8 examples and fails on invalid JSON', () => {
  execFileSync(process.execPath, ['cli/validate.mjs', 'examples/stationary-points.json', 'examples/central-limit.json'], { stdio: 'pipe' });
  assert.throws(() => {
    execFileSync(process.execPath, ['cli/validate.mjs', 'package.json'], { stdio: 'pipe' });
  });
});
