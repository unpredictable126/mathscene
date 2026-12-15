// Secant / differentiability component: f(x0 ± h), height vs slope toggle, one-sided limits at h=0.

import { evalAst, astToHTML, astParams } from '../core/expr.mjs';
import { oneSidedDerivative, formatMeasure, snapZero } from '../core/analysis.mjs';
import { svgScales, svgBackdrop, svgCurvePaths, svgLine, svgCircle, svgDot, svgText, svgAutoView } from '../render/svg.mjs';
import { MS_COMPONENTS, msEvalRef, msRefParamName, msBindHorizontalDrag } from './registry.mjs';

MS_COMPONENTS.secant = {
  create(container, ctx) {
    const comp = ctx.scene.component;
    const fns = comp.fns;
    const fnParamSet = new Set();
    fns.forEach(f => astParams(f.ast, fnParamSet));
    const fnParamKeys = Array.from(fnParamSet).sort();
    let mode = comp.view || 'height';

    const toolbar = document.createElement('div');
    toolbar.className = 'compare-info';
    toolbar.innerHTML = `
      <div class="legend">
        <span class="legend-sample" aria-hidden="true"></span>
        <span class="legend-txt-a"></span>
        <span class="legend-dash" aria-hidden="true"></span>
        <span class="legend-txt-b"></span>
      </div>
      <div class="segmented" role="group">
        <button type="button" data-mode="height"></button>
        <button type="button" data-mode="slope"></button>
      </div>
    `;
    container.appendChild(toolbar);

    const grid = document.createElement('div');
    grid.className = 'graph-grid' + (fns.length === 1 ? ' single' : '');
    container.appendChild(grid);

    const btnH = toolbar.querySelector('[data-mode="height"]');
    const btnS = toolbar.querySelector('[data-mode="slope"]');
    const legA = toolbar.querySelector('.legend-txt-a');
    const legB = toolbar.querySelector('.legend-txt-b');

    const hParamName = msRefParamName(comp.h);

    const cards = fns.map((fnObj, idx) => {
      const card = document.createElement('section');
      card.className = 'panel plot-card';
      card.dataset.index = String(idx);
      const labelChar = idx === 0 ? 'f' : 'g';
      card.innerHTML = `
        <div class="plot-heading">
          <div class="function-label">
            <span class="curve-key" aria-hidden="true"></span>
            <span class="math formula"><i>${labelChar}</i>(<i>x</i>) = ${astToHTML(fnObj.ast)}</span>
          </div>
          <div class="measure">
            <span class="measure-label"></span>
            <span class="measure-number"></span>
          </div>
        </div>
        <svg class="plot" role="img"></svg>
        <div class="signs dual">
          <div class="zone"><span class="side"></span><span class="val"></span></div>
          <div class="zone"><span class="side"></span><span class="val"></span></div>
        </div>
      `;
      grid.appendChild(card);

      const svg = card.querySelector('svg.plot');
      const measure = card.querySelector('.measure');
      const measureLabel = card.querySelector('.measure-label');
      const measureNumber = card.querySelector('.measure-number');
      const signsEl = card.querySelector('.signs');
      let map = null;
      let cacheKey = '';

      if (hParamName && ctx.scene.params[hParamName]) {
        const p = ctx.scene.params[hParamName];
        msBindHorizontalDrag(
          svg,
          () => map,
          val => {
            const x0 = msEvalRef(comp.x0, ctx.getScope());
            const nextH = Math.max(p.min, Math.min(p.max, Math.abs(val - x0)));
            ctx.setParam(hParamName, nextH);
          },
          () => -10,
          () => 10
        );
      }

      return {
        render(state) {
          const rect = svg.getBoundingClientRect();
          const w = rect.width || 480;
          const hPx = rect.height || 260;
          const { scope, lang, t } = state;
          const x0 = msEvalRef(comp.x0, scope);
          const hVal = Math.max(0, msEvalRef(comp.h, scope));
          const view = svgAutoView(fns.map(f => (x, sc) => evalAst(f.ast, { ...sc, x })), scope, ctx.scene.view, [-1.5, 1.5]);
          const f = x => evalAst(fnObj.ast, { ...scope, x });

          const fnScopeKey = fnParamKeys.map(p => `${p}=${scope[p]}`).join(',');
          const k = [w, hPx, view.x[0], view.x[1], view.y[0], view.y[1], fnScopeKey, lang, mode].join('|');
          if (k !== cacheKey) {
            cacheKey = k;
            map = svgScales(w, hPx, view.x, view.y);
            svg.setAttribute('viewBox', `0 0 ${w} ${hPx}`);
            svg.innerHTML = svgBackdrop(map, `ms-clip-sec-${idx}`);
            svg.querySelector('.backdrop-extra').innerHTML = svgCurvePaths(map, f, 'function');
          }

          const y0 = f(x0);
          const isLimit = hVal < 1e-9;
          const yLeft = f(x0 - hVal);
          const yRight = f(x0 + hVal);
          const mLeft = isLimit ? oneSidedDerivative(f, x0, -1) : (y0 - yLeft) / hVal;
          const mRight = isLimit ? oneSidedDerivative(f, x0, 1) : (yRight - y0) / hVal;
          const isSlope = mode === 'slope';
          const sameDeriv = Number.isFinite(mLeft) && Number.isFinite(mRight) && Math.abs(mLeft - mRight) < 1e-3;

          measure.classList.toggle('measure-words', isSlope && isLimit);
          if (isSlope) {
            if (isLimit) {
              measureLabel.textContent = sameDeriv ? t.diffYes : t.diffNo;
              measureNumber.textContent = '';
            } else {
              measureLabel.textContent = t.slopeGap;
              measureNumber.textContent = formatMeasure(Math.abs(mRight - mLeft));
            }
          } else {
            measureLabel.textContent = isLimit ? t.bothLimit : t.heightGap;
            measureNumber.textContent = isLimit ? formatMeasure(y0) : `${formatMeasure(yLeft)} / ${formatMeasure(yRight)}`;
          }

          const zones = signsEl.querySelectorAll('.zone');
          zones[0].querySelector('.side').textContent = isSlope ? t.leftDeriv : t.leftSide;
          zones[0].querySelector('.val').textContent = formatMeasure(isSlope ? mLeft : yLeft, isSlope);
          zones[1].querySelector('.side').textContent = isSlope ? t.rightDeriv : t.rightSide;
          zones[1].querySelector('.val').textContent = formatMeasure(isSlope ? mRight : yRight, isSlope);

          const layer = svg.querySelector('.movable');
          const ox = map.X(x0), oy = map.Y(y0);
          let g = '';
          if (isSlope) {
            const slopes = sameDeriv ? [mLeft] : [mLeft, mRight];
            for (const m of slopes) {
              if (!Number.isFinite(m)) continue;
              const yL = y0 + m * (view.x[0] - x0);
              const yR = y0 + m * (view.x[1] - x0);
              g += svgLine(0, map.Y(yL), w, map.Y(yR), 'helper');
            }
          } else if (!isLimit && Number.isFinite(yRight)) {
            g += svgLine(map.X(x0 - hVal), map.Y(yLeft), map.X(x0 + hVal), map.Y(yRight), 'helper');
          }

          if (!isLimit) {
            if (Number.isFinite(y0)) g += svgCircle(ox, oy, 3.4, 'origin-dot');
            for (const [sx, sy] of [[x0 - hVal, yLeft], [x0 + hVal, yRight]]) {
              if (!Number.isFinite(sy)) continue;
              const px = map.X(sx), py = map.Y(sy);
              g += svgLine(px, map.oy, px, py, 'guide');
              g += svgDot(px, py, map.small);
            }
          } else if (Number.isFinite(y0)) {
            g += svgDot(ox, oy, map.small);
            if (isSlope && !map.small && Number.isFinite(mLeft) && Number.isFinite(mRight)) {
              g += svgText(ox - 55, Math.max(20, oy - 24), formatMeasure(mLeft, true), 'line-text');
              g += svgText(ox + 55, Math.max(20, oy - 24), formatMeasure(mRight, true), 'line-text');
            }
          }
          layer.innerHTML = g;
        }
      };
    });

    let lastLang = '';
    function syncToolbar(t) {
      btnH.textContent = t.heightMode;
      btnS.textContent = t.slopeMode;
      btnH.setAttribute('aria-pressed', String(mode === 'height'));
      btnS.setAttribute('aria-pressed', String(mode === 'slope'));
      legA.textContent = 'x₀ ± h';
      legB.textContent = mode === 'slope' ? t.slopeMode : t.heightMode;
    }

    btnH.addEventListener('click', () => { mode = 'height'; ctx.requestRender(); });
    btnS.addEventListener('click', () => { mode = 'slope'; ctx.requestRender(); });

    return {
      render(state) {
        if (state.lang !== lastLang) { lastLang = state.lang; }
        syncToolbar(state.t);
        cards.forEach(c => c.render(state));
      }
    };
  }
};
