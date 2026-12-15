// Browser-side standalone offline HTML exporter + public window.MathScene entry.

import { validateScene } from '../core/schema.mjs';
import { MS_I18N, msPickText } from './i18n.mjs';
import { mountMathScene } from './viewer.mjs';
import { MS_COMPONENTS } from '../components/registry.mjs';

export function exportStandaloneHTML(rawScene, lang = 'en') {
  const styleEl = document.getElementById('ms-style');
  const runtimeEl = document.getElementById('ms-runtime');
  const css = styleEl ? styleEl.textContent : '';
  const js = runtimeEl ? runtimeEl.textContent : '';
  const title = msPickText(rawScene.title, lang) || 'MathScene';
  const safeJson = JSON.stringify(rawScene).replace(/<\//g, '<\\/');
  const safeTitle = String(title).replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return [
    '<!doctype html>',
    `<html lang="${lang === 'zh' ? 'zh-CN' : 'en'}">`,
    '<head>',
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width,initial-scale=1">',
    `  <title>${safeTitle} — MathScene</title>`,
    `  <style id="ms-style">${css}</style>`,
    '</head>',
    '<body>',
    '  <main class="wrap"><div id="ms-root"></div></main>',
    '  <script id="ms-scene" type="application/json">' + safeJson + '</scr' + 'ipt>',
    '  <script id="ms-runtime">' + js + '</scr' + 'ipt>',
    '  <script>',
    '    (function(){',
    '      var s = JSON.parse(document.getElementById("ms-scene").textContent);',
    `      window.MathScene.mount(document.getElementById("ms-root"), s, { lang: ${JSON.stringify(lang)} });`,
    '    })();',
    '  </scr' + 'ipt>',
    '</body>',
    '</html>'
  ].join('\n') + '\n';
}

if (typeof window !== 'undefined') {
  window.MathScene = {
    mount: mountMathScene,
    validate: validateScene,
    I18N: MS_I18N,
    pickText: msPickText,
    exportStandaloneHTML,
    COMPONENTS: MS_COMPONENTS
  };
}
