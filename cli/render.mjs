#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateScene } from '../src/core/schema.mjs';

const CLI_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(CLI_DIR, '..');

function parseArgs(argv) {
  let input = null, output = null, lang = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o' || a === '--out') { output = argv[++i]; }
    else if (a === '--lang') { lang = argv[++i]; }
    else if (!a.startsWith('-')) { input = a; }
  }
  return { input, output, lang };
}

const { input, output, lang } = parseArgs(process.argv.slice(2));
if (!input) {
  console.error('Usage: node cli/render.mjs <scene.json> [-o out.html] [--lang en|zh]');
  process.exit(1);
}

let raw;
try {
  raw = JSON.parse(await readFile(input, 'utf8'));
} catch (err) {
  console.error(`Error reading ${input}: ${err.message}`);
  process.exit(1);
}

const res = validateScene(raw);
if (!res.ok) {
  console.error(`Validation failed for ${input}:`);
  for (const e of res.errors) {
    console.error(`  - ${e.path || 'root'}: ${e.message}`);
  }
  process.exit(1);
}

const [css, runtime] = await Promise.all([
  readFile(path.join(ROOT, 'dist/mathscene.css'), 'utf8'),
  readFile(path.join(ROOT, 'dist/mathscene.runtime.js'), 'utf8')
]);

const useLang = lang || res.scene.lang || 'en';
const title = (typeof raw.title === 'string' ? raw.title : (raw.title[useLang] || raw.title.en || raw.title.zh)) || 'MathScene';
const safeTitle = String(title).replace(/</g, '&lt;').replace(/>/g, '&gt;');
const safeJson = JSON.stringify(raw).replace(/<\//g, '<\\/');

const html = [
  '<!doctype html>',
  `<html lang="${useLang === 'zh' ? 'zh-CN' : 'en'}">`,
  '<head>',
  '  <meta charset="utf-8">',
  '  <meta name="viewport" content="width=device-width,initial-scale=1">',
  `  <title>${safeTitle} — MathScene</title>`,
  `  <style id="ms-style">${css}</style>`,
  '</head>',
  '<body>',
  '  <main class="wrap"><div id="ms-root"></div></main>',
  '  <script id="ms-scene" type="application/json">' + safeJson + '</scr' + 'ipt>',
  '  <script id="ms-runtime">' + runtime + '</scr' + 'ipt>',
  '  <script>',
  '    (function(){',
  '      var s = JSON.parse(document.getElementById("ms-scene").textContent);',
  `      window.MathScene.mount(document.getElementById("ms-root"), s, { lang: ${JSON.stringify(useLang)} });`,
  '    })();',
  '  </scr' + 'ipt>',
  '</body>',
  '</html>'
].join('\n') + '\n';

const outPath = output || input.replace(/\.json$/i, '') + '.html';
await writeFile(outPath, html);
console.log(`Rendered ${outPath} (${Buffer.byteLength(html)} bytes)`);
