// Taylor polynomial approximation component.

import { evalAst, astToHTML, astParams } from '../core/expr.mjs';
import { taylorCoefficients, evalTaylor, formatMeasure } from '../core/analysis.mjs';
import { svgScales, svgBackdrop, svgCurvePaths, svgLine, svgDot, svgAutoView } from '../render/svg.mjs';
import { MS_COMPONENTS, msEvalRef } from './registry.mjs';

MS_COMPONENTS.taylor = {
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
        <div class="zone"><span class="side s-poly"></span><span class="val v-poly"></span></div>
        <div class="zone"><span class="side s-terms"></span><span class="val v-terms"></span></div>
      </div>
    `;
    grid.appendChild(card);

    const svg = card.querySelector('svg.plot');
    const mLbl = card.querySelector('.measure-label');
    const mNum = card.querySelector('.measure-number');
    const sPoly = card.querySelector('.s-poly');
    const vPoly = card.querySelector('.v-poly');
    const sTerms = card.querySelector('.s-terms');
    const vTerms = card.querySelector('.v-terms');

    let map = null;
    let bgCacheKey = '';
    let coeffCacheKey = '';
    let cachedCoeffs = [];

    return {
      render(state) {
        const { scope, lang, t } = state;
        const rect = svg.getBoundingClientRect();
        const w = rect.width || 680;
        const hPx = rect.height || 280;
        const center = msEvalRef(comp.center, scope);
        const order = Math.max(0, Math.min(20, Math.round(msEvalRef(comp.order, scope))));
        const probe = msEvalRef(comp.probe, scope);
        const view = svgAutoView([(x, sc) => evalAst(fnObj.ast, { ...sc, x })], scope, ctx.scene.view, [-4, 4]);
        const f = x => evalAst(fnObj.ast, { ...scope, x });

        const fnScopeKey = fnParamKeys.map(p => `${p}=${scope[p]}`).join(',');
        const bk = [w, hPx, view.x[0], view.x[1], view.y[0], view.y[1], fnScopeKey, lang].join('|');
        if (bk !== bgCacheKey) {
          bgCacheKey = bk;
          map = svgScales(w, hPx, view.x, view.y);
          svg.setAttribute('viewBox', `0 0 ${w} ${hPx}`);
          svg.innerHTML = svgBackdrop(map, 'ms-clip-taylor');
          svg.querySelector('.backdrop-extra').innerHTML = svgCurvePaths(map, f, 'function');
        }

        const ck = [center, order, fnScopeKey].join('|');
        if (ck !== coeffCacheKey) {
          coeffCacheKey = ck;
          cachedCoeffs = taylorCoefficients(fnObj.ast, center, order, scope);
        }

        const polyFn = x => evalTaylor(cachedCoeffs, center, x);
        const layer = svg.querySelector('.movable');
        let g = svgCurvePaths(map, polyFn, 'function-alt');
        const yC = f(center);
        if (Number.isFinite(yC)) {
          g += svgDot(map.X(center), map.Y(yC), map.small);
        }
        const yP = f(probe), pP = polyFn(probe);
        if (Number.isFinite(yP) && Number.isFinite(pP)) {
          const px = map.X(probe);
          g += svgLine(px, map.Y(yP), px, map.Y(pP), 'guide');
        }
        layer.innerHTML = g;

        const err = Number.isFinite(yP) && Number.isFinite(pP) ? Math.abs(yP - pP) : NaN;
        mLbl.textContent = `${t.taylorErr} (x=${formatMeasure(probe)})`;
        mNum.textContent = formatMeasure(err);
        sPoly.textContent = t.taylorPoly;
        vPoly.textContent = `n = ${order}`;
        const nonZero = cachedCoeffs.filter(c => Number.isFinite(c) && Math.abs(c) > 1e-9).length;
        sTerms.textContent = t.taylorTerms;
        vTerms.textContent = String(nonZero);
      }
    };
  }
};
