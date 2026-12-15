import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const readSrc = async rel => (await readFile(path.join(ROOT, rel), 'utf8')).replaceAll('\r\n', '\n').trim();

const MODULE_ORDER = [
  'src/core/expr.mjs',
  'src/core/analysis.mjs',
  'src/core/schema.mjs',
  'src/render/svg.mjs',
  'src/components/registry.mjs',
  'src/components/tangent.mjs',
  'src/components/secant.mjs',
  'src/components/riemann.mjs',
  'src/components/taylor.mjs',
  'src/components/unitCircle.mjs',
  'src/components/epsilonDelta.mjs',
  'src/components/linearMap.mjs',
  'src/components/clt.mjs',
  'src/ui/i18n.mjs',
  'src/ui/viewer.mjs',
  'src/ui/export.mjs'
];

async function fileExists(p) {
  try { await readFile(p); return true; } catch { return false; }
}

async function main() {
  const css = await readSrc('src/styles/mathscene.css');
  const modules = [];
  for (const m of MODULE_ORDER) {
    const full = path.join(ROOT, m);
    if (await fileExists(full)) {
      const code = await readSrc(m);
      modules.push(`// --- ${m} ---\n` + code.replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '').replace(/^export\s+/gm, ''));
    }
  }

  const runtime = `(() => {\n'use strict';\n${modules.join('\n\n')}\n})();`;
  new Function(runtime); // Syntax check only at build time.

  await mkdir(path.join(ROOT, 'dist'), { recursive: true });
  await mkdir(path.join(ROOT, 'docs/examples'), { recursive: true });
  await mkdir(path.join(ROOT, 'docs/assets'), { recursive: true });

  await writeFile(path.join(ROOT, 'dist/mathscene.runtime.js'), runtime + '\n');
  await writeFile(path.join(ROOT, 'dist/mathscene.css'), css + '\n');

  // Load all examples
  const exFiles = (await readdir(path.join(ROOT, 'examples'))).filter(f => f.endsWith('.json')).sort();
  const examples = {};
  for (const f of exFiles) {
    const name = f.replace(/\.json$/, '');
    examples[name] = JSON.parse(await readSrc(path.join('examples', f)));
  }
  const examplesJson = JSON.stringify(examples).replace(/<\//g, '<\\/');

  // Build scene.html
  const sceneTpl = await readSrc('src/pages/scene.html');
  const sceneHtml = sceneTpl
    .replaceAll('@base', '.')
    .replace('/* @css */', () => css)
    .replace('/* @examples */', () => examplesJson)
    .replace('/* @scene */', () => 'null')
    .replace('/* @js */', () => runtime);

  assertOfflineSafe(sceneHtml, 'docs/scene.html');
  await writeFile(path.join(ROOT, 'docs/scene.html'), sceneHtml + '\n');

  // Build standalone docs/examples/<name>.html
  for (const [name, sc] of Object.entries(examples)) {
    const exHtml = sceneTpl
      .replaceAll('@base', '..')
      .replace('/* @css */', () => css)
      .replace('/* @examples */', () => '{}')
      .replace('/* @scene */', () => JSON.stringify(sc).replace(/<\//g, '<\\/'))
      .replace('/* @js */', () => runtime);
    assertOfflineSafe(exHtml, `docs/examples/${name}.html`);
    await writeFile(path.join(ROOT, `docs/examples/${name}.html`), exHtml + '\n');
  }

  // Optional pages: index.html and playground.html
  if (await fileExists(path.join(ROOT, 'src/pages/index.html'))) {
    const idxTpl = await readSrc('src/pages/index.html');
    const idxHtml = idxTpl
      .replace('/* @css */', () => css)
      .replace('/* @examples */', () => examplesJson)
      .replace('/* @js */', () => runtime);
    assertOfflineSafe(idxHtml, 'docs/index.html');
    await writeFile(path.join(ROOT, 'docs/index.html'), idxHtml + '\n');
  }

  if (await fileExists(path.join(ROOT, 'src/pages/playground.html'))) {
    const pgTpl = await readSrc('src/pages/playground.html');
    const promptEn = (await fileExists(path.join(ROOT, 'prompts/chat-prompt.en.md'))) ? await readSrc('prompts/chat-prompt.en.md') : '';
    const promptZh = (await fileExists(path.join(ROOT, 'prompts/chat-prompt.zh.md'))) ? await readSrc('prompts/chat-prompt.zh.md') : '';
    const promptsJson = JSON.stringify({ en: promptEn, zh: promptZh }).replace(/<\//g, '<\\/');
    const pgHtml = pgTpl
      .replace('/* @css */', () => css)
      .replace('/* @examples */', () => examplesJson)
      .replace('/* @prompts */', () => promptsJson)
      .replace('/* @js */', () => runtime);
    assertOfflineSafe(pgHtml, 'docs/playground.html');
    await writeFile(path.join(ROOT, 'docs/playground.html'), pgHtml + '\n');
  }

  await writeFile(path.join(ROOT, 'docs/.nojekyll'), '');
  console.log(`Built MathScene: ${exFiles.length} examples, runtime ${Buffer.byteLength(runtime)} bytes.`);
}

function assertOfflineSafe(html, label) {
  if (/<script[^>]*\bsrc=|@import|<link[^>]*\bhref="http/.test(html)) {
    throw new Error(`External dependency detected in ${label}`);
  }
}

main().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
