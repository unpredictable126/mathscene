// Interactive MathScene viewer: mounts any validated scene into a container.

import { validateScene } from '../core/schema.mjs';
import { formatMeasure } from '../core/analysis.mjs';
import { MS_I18N, msPickText } from './i18n.mjs';
import { MS_COMPONENTS } from '../components/registry.mjs';

export function mountMathScene(root, inputScene, opts = {}) {
  const res = inputScene && inputScene.__normalized === true
    ? { ok: true, scene: inputScene }
    : validateScene(inputScene);

  if (!res.ok) {
    root.innerHTML = `<div class="panel ms-error-box"><h3>Invalid Scene</h3><ul>${res.errors.map(e => `<li><code>${e.path}</code>: ${e.message}</li>`).join('')}</ul></div>`;
    return null;
  }
  const scene = res.scene;
  const paramEntries = Object.entries(scene.params || {});
  const defaults = {};
  for (const [k, p] of paramEntries) defaults[k] = p.value;

  let lang = opts.lang || scene.lang || 'en';
  const values = { ...defaults, ...(opts.initialParams || {}) };
  let playing = false;
  let rafId = null;
  let animStart = 0;
  let stepIdx = typeof opts.initialStep === 'number' ? opts.initialStep : -1;
  let showWhy = false;
  let quizChoice = -1;
  let tweenRaf = null;

  root.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'ms-viewer';
  wrap.innerHTML = `
    <div class="intro">
      <div class="intro-copy">
        <h1 class="ms-title"></h1>
        <p class="ms-lead"></p>
      </div>
      <div class="demo-tools">
        <button type="button" class="button primary ms-play" hidden></button>
        <button type="button" class="button outline ms-reset"></button>
        <button type="button" class="button outline ms-lang" hidden></button>
        <button type="button" class="button outline ms-share" hidden></button>
        <button type="button" class="button dark ms-download" hidden></button>
      </div>
    </div>
    <div class="ms-stage"></div>
    <div class="ms-controls-list"></div>
    <div class="panel ms-steps" hidden>
      <div class="ms-steps-head">
        <strong class="ms-steps-title"></strong>
        <div class="ms-steps-nav">
          <span class="ms-steps-count"></span>
          <button type="button" class="button outline ms-step-prev"></button>
          <button type="button" class="button soft ms-step-next"></button>
        </div>
      </div>
      <p class="ms-steps-body"></p>
    </div>
    <div class="ms-actions-row">
      <button type="button" class="button soft ms-why-btn" hidden></button>
    </div>
    <div class="panel ms-why-box" hidden></div>
    <div class="panel ms-quiz" hidden>
      <h3 class="ms-quiz-title"></h3>
      <p class="ms-quiz-q"></p>
      <div class="ms-quiz-choices"></div>
      <p class="ms-quiz-fb" hidden></p>
    </div>
  `;
  root.appendChild(wrap);

  const titleEl = wrap.querySelector('.ms-title');
  const leadEl = wrap.querySelector('.ms-lead');
  const playBtn = wrap.querySelector('.ms-play');
  const resetBtn = wrap.querySelector('.ms-reset');
  const langBtn = wrap.querySelector('.ms-lang');
  const shareBtn = wrap.querySelector('.ms-share');
  const dlBtn = wrap.querySelector('.ms-download');
  const stageEl = wrap.querySelector('.ms-stage');
  const controlsList = wrap.querySelector('.ms-controls-list');
  const stepsBox = wrap.querySelector('.ms-steps');
  const stepsTitle = wrap.querySelector('.ms-steps-title');
  const stepsCount = wrap.querySelector('.ms-steps-count');
  const stepPrev = wrap.querySelector('.ms-step-prev');
  const stepNext = wrap.querySelector('.ms-step-next');
  const stepsBody = wrap.querySelector('.ms-steps-body');
  const whyBtn = wrap.querySelector('.ms-why-btn');
  const whyBox = wrap.querySelector('.ms-why-box');
  const quizBox = wrap.querySelector('.ms-quiz');
  const quizTitle = wrap.querySelector('.ms-quiz-title');
  const quizQ = wrap.querySelector('.ms-quiz-q');
  const quizChoices = wrap.querySelector('.ms-quiz-choices');
  const quizFb = wrap.querySelector('.ms-quiz-fb');

  const animParams = paramEntries.filter(([, p]) => p.animate).map(([k]) => k);
  if (animParams.length > 0) playBtn.hidden = false;
  if (opts.showLang !== false) langBtn.hidden = false;
  if (opts.onShare) shareBtn.hidden = false;
  if (opts.onDownload) dlBtn.hidden = false;

  // Build sliders
  const sliders = {};
  for (const [name, p] of paramEntries) {
    const row = document.createElement('div');
    row.className = 'panel controls';
    row.innerHTML = `
      <div class="readout"><span class="ms-p-label"></span><span class="ms-p-val"></span></div>
      <div class="slider-wrap">
        <input type="range" class="ms-slider" min="${p.min}" max="${p.max}" step="${p.step}" value="${values[name]}">
      </div>
    `;
    controlsList.appendChild(row);
    const input = row.querySelector('input');
    const valEl = row.querySelector('.ms-p-val');
    const lblEl = row.querySelector('.ms-p-label');
    input.addEventListener('input', () => {
      stopPlay();
      values[name] = Number(input.value);
      render();
    });
    sliders[name] = { input, valEl, lblEl, def: p };
  }

  function setParam(name, val) {
    const p = scene.params[name];
    if (!p) return;
    const stepped = Math.round((val - p.min) / p.step) * p.step + p.min;
    const clamped = Math.max(p.min, Math.min(p.max, stepped));
    values[name] = Number(clamped.toFixed(6));
    render();
  }

  const compImpl = MS_COMPONENTS[scene.component.type];
  const compInstance = compImpl ? compImpl.create(stageEl, {
    scene,
    getScope: () => ({ ...values }),
    setParam,
    requestRender: () => render()
  }) : null;

  function stopPlay() {
    playing = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
  }

  function startPlay() {
    if (animParams.length === 0) return;
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      for (const k of animParams) {
        const p = scene.params[k];
        values[k] = Math.abs(values[k] - p.min) < 1e-6 ? p.max : p.min;
      }
      render();
      return;
    }
    playing = true;
    animStart = performance.now();
    const tick = now => {
      if (!playing) return;
      const elapsed = (now - animStart) / 1000;
      const cycle = (1 - Math.cos(elapsed * 1.1)) * 0.5;
      for (const k of animParams) {
        const p = scene.params[k];
        const raw = p.min + (p.max - p.min) * cycle;
        values[k] = Number((Math.round((raw - p.min) / p.step) * p.step + p.min).toFixed(6));
      }
      render();
      rafId = requestAnimationFrame(tick);
    };
    render();
    rafId = requestAnimationFrame(tick);
  }

  function tweenTo(targetSet) {
    if (tweenRaf) cancelAnimationFrame(tweenRaf);
    const startVals = { ...values };
    const keys = Object.keys(targetSet);
    if (keys.length === 0) return;
    const t0 = performance.now();
    const dur = 380;
    const step = now => {
      const p = Math.min(1, (now - t0) / dur);
      const ease = 1 - Math.pow(1 - p, 3);
      for (const k of keys) {
        values[k] = p >= 1 ? targetSet[k] : startVals[k] + (targetSet[k] - startVals[k]) * ease;
      }
      render();
      if (p < 1) tweenRaf = requestAnimationFrame(step);
    };
    tweenRaf = requestAnimationFrame(step);
  }

  playBtn.addEventListener('click', () => {
    if (playing) { stopPlay(); render(); }
    else startPlay();
  });

  resetBtn.addEventListener('click', () => {
    stopPlay();
    for (const [k, v] of Object.entries(defaults)) values[k] = v;
    stepIdx = scene.steps.length > 0 ? 0 : -1;
    quizChoice = -1;
    render();
  });

  langBtn.addEventListener('click', () => {
    lang = lang === 'en' ? 'zh' : 'en';
    if (opts.onLangChange) opts.onLangChange(lang);
    render();
  });

  shareBtn.addEventListener('click', () => {
    if (opts.onShare) {
      opts.onShare({ values: { ...values }, lang, stepIdx });
      const t = MS_I18N[lang];
      shareBtn.textContent = t.copied;
      setTimeout(() => { shareBtn.textContent = MS_I18N[lang].share; }, 1400);
    }
  });

  dlBtn.addEventListener('click', () => {
    if (opts.onDownload) opts.onDownload(scene, lang);
  });

  if (scene.steps.length > 0) {
    if (stepIdx < 0) stepIdx = 0;
    stepsBox.hidden = false;
    stepPrev.addEventListener('click', () => {
      stopPlay();
      stepIdx = Math.max(0, stepIdx - 1);
      if (scene.steps[stepIdx].set) tweenTo(scene.steps[stepIdx].set);
      render();
    });
    stepNext.addEventListener('click', () => {
      stopPlay();
      stepIdx = Math.min(scene.steps.length - 1, stepIdx + 1);
      if (scene.steps[stepIdx].set) tweenTo(scene.steps[stepIdx].set);
      render();
    });
  }

  if (scene.component.why && (scene.component.why.en || scene.component.why.zh)) {
    whyBtn.hidden = false;
    whyBtn.addEventListener('click', () => {
      showWhy = !showWhy;
      render();
    });
  }

  if (scene.quiz) {
    quizBox.hidden = false;
  }

  function render() {
    const t = MS_I18N[lang] || MS_I18N.en;
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    titleEl.textContent = msPickText(scene.title, lang);
    leadEl.textContent = msPickText(scene.description, lang);
    playBtn.textContent = playing ? t.pause : t.play;
    resetBtn.textContent = t.reset;
    langBtn.textContent = t.langSwitch;
    if (shareBtn.textContent !== t.copied) shareBtn.textContent = t.share;
    dlBtn.textContent = t.download;

    for (const [name, s] of Object.entries(sliders)) {
      const p = s.def;
      const pct = ((values[name] - p.min) / (p.max - p.min)) * 100;
      s.input.value = String(values[name]);
      s.input.style.setProperty('--p', pct.toFixed(2) + '%');
      s.lblEl.textContent = msPickText(p.label, lang) + ' =';
      s.valEl.textContent = Number.isInteger(p.step) ? String(Math.round(values[name])) : formatMeasure(values[name]);
    }

    if (scene.steps.length > 0 && stepIdx >= 0) {
      stepsTitle.textContent = t.stepsTitle;
      stepsCount.textContent = `${stepIdx + 1} / ${scene.steps.length}`;
      stepPrev.textContent = t.prevStep;
      stepNext.textContent = t.nextStep;
      stepPrev.disabled = stepIdx === 0;
      stepNext.disabled = stepIdx === scene.steps.length - 1;
      stepsBody.textContent = msPickText(scene.steps[stepIdx].text, lang);
    }

    if (!whyBtn.hidden) {
      whyBtn.textContent = showWhy ? t.hideWhy : t.why;
      whyBox.hidden = !showWhy;
      whyBox.textContent = msPickText(scene.component.why, lang);
    }

    if (scene.quiz) {
      quizTitle.textContent = t.quizTitle;
      quizQ.textContent = msPickText(scene.quiz.question, lang);
      quizChoices.innerHTML = '';
      scene.quiz.choices.forEach((ch, idx) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'button outline ms-choice' + (quizChoice === idx ? (idx === scene.quiz.answer ? ' is-right' : ' is-wrong') : '');
        b.textContent = msPickText(ch, lang);
        b.addEventListener('click', () => { quizChoice = idx; render(); });
        quizChoices.appendChild(b);
      });
      if (quizChoice >= 0) {
        quizFb.hidden = false;
        const ok = quizChoice === scene.quiz.answer;
        const ex = msPickText(scene.quiz.explain, lang);
        quizFb.textContent = (ok ? t.correct : t.tryAgain) + (ex ? ' ' + ex : '');
        quizFb.className = 'ms-quiz-fb ' + (ok ? 'ok' : 'bad');
      } else {
        quizFb.hidden = true;
      }
    }

    if (compInstance) {
      compInstance.render({ scope: { ...values }, lang, t });
    }
  }

  render();
  window.addEventListener('resize', render);

  return {
    render,
    setParam,
    getState: () => ({ values: { ...values }, lang, stepIdx }),
    destroy: () => { stopPlay(); window.removeEventListener('resize', render); }
  };
}
