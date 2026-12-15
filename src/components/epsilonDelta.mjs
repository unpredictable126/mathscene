// Epsilon-Delta limit definition component: L ± ε band, valid δ band, and hole detection.

import { evalAst, astToHTML, astParams } from '../core/expr.mjs';
import { numericalLimit, findDelta, formatMeasure } from '../core/analysis.mjs';
import { svgScales, svgBackdrop, svgCurvePaths, svgRect, svgLine, svgDot, svgHole, svgAutoView } from '../render/svg.mjs';
import { MS_COMPONENTS, msEvalRef } from './registry.mjs';

MS_COMPONENTS.epsilonDelta = {
  create(container, ctx) {
    const comp = ctx.scene.component;
    const fnObj = comp.fn;
    const fnParamKeys = Array.from(astParams(fnObj.ast)).sort();

    const grid = document.createElement('div');
    grid.className = 'graph-grid single';
    container.appendChild(grid);

    const card = document.createElement('section');
    card.className = 'panel plot-card';
    card.dataset.index = '0';
    card.innerHTML = `
      <div class="plot-heading">
        <div class="function-label">
          <span class="curve-key" aria-hidden="true"></span>
          <span class="math formula"><i>f</i>(<i>x</i>) = ${astToHTML(fnObj.ast)}</span>
        </div>
        <div class="measure">
          <span class="measure-label"></span>
          <span class="measure-number"></span>
        </div>
      </div>
      <svg class="plot" role="img"></svg>
      <div class="signs dual">
        <div class="zone"><span class="side s-eps"></span><span class="val v-eps"></span></div>
        <div class="zone"><span class="side s-del"></span><span class="val v-del"></span></div>
      </div>
    `;
    grid.appendChild(card);

    const svg = card.querySelector('svg.plot');
    const mLbl = card.querySelector('.measure-label');
    const mNum = card.querySelector('.measure-number');
    const sEps = card.querySelector('.s-eps');
    const vEps = card.querySelector('.v-eps');
    const sDel = card.querySelector('.s-del');
    const vDel = card.querySelector('.v-del');

    let map = null;
    let cacheKey = '';

    return {
      render(state) {
        const { scope, lang, t } = state;
        const rect = svg.getBoundingClientRect();
        const w = rect.width || 680;
        const hPx = rect.height || 280;
        const a = msEvalRef(comp.at, scope);
        const eps = Math.max(1e-4, msEvalRef(comp.epsilon, scope));
        const f = x => evalAst(fnObj.ast, { ...scope, x });
        const L = comp.limit ? msEvalRef(comp.limit, scope) : numericalLimit(f, a);
        const view = svgAutoView([(x, sc) => evalAst(fnObj.ast, { ...sc, x })], scope, ctx.scene.view, [a - 2, a + 2]);

        const fnScopeKey = fnParamKeys.map(p => `${p}=${scope[p]}`).join(',');
        const k = [w, hPx, view.x[0], view.x[1], view.y[0], view.y[1], fnScopeKey, lang].join('|');
        if (k !== cacheKey) {
          cacheKey = k;
          map = svgScales(w, hPx, view.x, view.y);
          svg.setAttribute('viewBox', `0 0 ${w} ${hPx}`);
          svg.innerHTML = svgBackdrop(map, 'ms-clip-ed');
          svg.querySelector('.backdrop-extra').innerHTML = svgCurvePaths(map, f, 'function');
        }

        const delta = Number.isFinite(L) ? findDelta(f, a, L, eps, view.x[0], view.x[1]) : 0;
        const layer = svg.querySelector('.movable');
        let g = '';
        if (Number.isFinite(L)) {
          const yTop = map.Y(L + eps), yBot = map.Y(L - eps);
          g += svgRect(0, Math.min(yTop, yBot), w, Math.abs(yBot - yTop), 'band-eps');
          g += svgLine(0, map.Y(L), w, map.Y(L), 'helper');
          if (delta > 0) {
            const xL = map.X(a - delta), xR = map.X(a + delta);
            g += svgRect(Math.min(xL, xR), 0, Math.abs(xR - xL), hPx, 'band-delta');
          }
          g += svgLine(map.X(a), 0, map.X(a), hPx, 'guide');
          const fa = f(a);
          if (Number.isFinite(fa) && Math.abs(fa - L) < 1e-6) {
            g += svgDot(map.X(a), map.Y(L), map.small);
          } else {
            g += svgHole(map.X(a), map.Y(L), map.small);
          }
        }
        layer.innerHTML = g;

        const isHole = !Number.isFinite(f(a));
        mLbl.textContent = isHole ? t.holeAt : t.epsDeltaOk;
        mNum.textContent = Number.isFinite(L) ? `L = ${formatMeasure(L)}` : '—';
        sEps.textContent = t.epsBand;
        vEps.textContent = `ε = ${formatMeasure(eps)}`;
        sDel.textContent = t.deltaBand;
        vDel.textContent = `δ = ${formatMeasure(delta)}`;
      }
    };
  }
};
