// Riemann sum & definite integral component.

import { evalAst, astToHTML, astParams } from '../core/expr.mjs';
import { riemannSum, formatMeasure } from '../core/analysis.mjs';
import { svgScales, svgBackdrop, svgCurvePaths, svgRect, svgAutoView, svgFixed } from '../render/svg.mjs';
import { MS_COMPONENTS, msEvalRef } from './registry.mjs';

MS_COMPONENTS.riemann = {
  create(container, ctx) {
    const comp = ctx.scene.component;
    const fnObj = comp.fn;
    const fnParamKeys = Array.from(astParams(fnObj.ast)).sort();
    let method = comp.method || 'mid';

    const toolbar = document.createElement('div');
    toolbar.className = 'compare-info';
    toolbar.innerHTML = `
      <div class="legend"><span class="legend-sample" aria-hidden="true"></span><span class="leg-txt"></span></div>
      <div class="segmented" role="group">
        <button type="button" data-m="left"></button>
        <button type="button" data-m="right"></button>
        <button type="button" data-m="mid"></button>
        <button type="button" data-m="trapezoid"></button>
      </div>
    `;
    container.appendChild(toolbar);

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
        <div class="zone"><span class="side s-exact"></span><span class="val v-exact"></span></div>
        <div class="zone"><span class="side s-err"></span><span class="val v-err"></span></div>
      </div>
    `;
    grid.appendChild(card);

    const svg = card.querySelector('svg.plot');
    const mLbl = card.querySelector('.measure-label');
    const mNum = card.querySelector('.measure-number');
    const sExact = card.querySelector('.s-exact');
    const vExact = card.querySelector('.v-exact');
    const sErr = card.querySelector('.s-err');
    const vErr = card.querySelector('.v-err');
    const legTxt = toolbar.querySelector('.leg-txt');
    const methodBtns = toolbar.querySelectorAll('[data-m]');

    methodBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        method = btn.dataset.m;
        ctx.requestRender();
      });
    });

    let map = null;
    let cacheKey = '';

    return {
      render(state) {
        const { scope, lang, t } = state;
        const rect = svg.getBoundingClientRect();
        const w = rect.width || 680;
        const hPx = rect.height || 280;
        const a = msEvalRef(comp.from, scope);
        const b = msEvalRef(comp.to, scope);
        const n = Math.max(1, Math.round(msEvalRef(comp.n, scope)));
        const fallbackX = [Math.min(a, b) - 0.5, Math.max(a, b) + 0.5];
        const view = svgAutoView([(x, sc) => evalAst(fnObj.ast, { ...sc, x })], scope, ctx.scene.view, fallbackX);
        const f = x => evalAst(fnObj.ast, { ...scope, x });

        const fnScopeKey = fnParamKeys.map(p => `${p}=${scope[p]}`).join(',');
        const k = [w, hPx, view.x[0], view.x[1], view.y[0], view.y[1], fnScopeKey, lang].join('|');
        if (k !== cacheKey) {
          cacheKey = k;
          map = svgScales(w, hPx, view.x, view.y);
          svg.setAttribute('viewBox', `0 0 ${w} ${hPx}`);
          svg.innerHTML = svgBackdrop(map, 'ms-clip-riemann');
          svg.querySelector('.backdrop-extra').innerHTML = svgCurvePaths(map, f, 'function');
        }

        const res = riemannSum(f, a, b, n, method);
        const layer = svg.querySelector('.movable');
        let g = '';
        const y0Px = map.Y(0);
        for (const r of res.rects) {
          const x0Px = map.X(r.x0);
          const x1Px = map.X(r.x1);
          if (method === 'trapezoid') {
            const yAPx = map.Y(r.y0), yBPx = map.Y(r.y1);
            g += `<polygon class="riemann-rect" points="${svgFixed(x0Px)},${svgFixed(y0Px)} ${svgFixed(x0Px)},${svgFixed(yAPx)} ${svgFixed(x1Px)},${svgFixed(yBPx)} ${svgFixed(x1Px)},${svgFixed(y0Px)}"/>`;
          } else {
            const yPx = map.Y(r.y);
            const top = Math.min(y0Px, yPx);
            const rh = Math.abs(y0Px - yPx);
            g += svgRect(Math.min(x0Px, x1Px), top, Math.abs(x1Px - x0Px), rh, 'riemann-rect');
          }
        }
        // Redraw curve on top of semi-transparent bars for crispness
        g += svgCurvePaths(map, f, 'function');
        layer.innerHTML = g;

        const mNames = { left: t.methodLeft, right: t.methodRight, mid: t.methodMid, trapezoid: t.methodTrap };
        methodBtns.forEach(btn => {
          btn.textContent = mNames[btn.dataset.m];
          btn.setAttribute('aria-pressed', String(btn.dataset.m === method));
        });
        legTxt.textContent = `n = ${n}`;
        mLbl.textContent = t.riemannSum;
        mNum.textContent = formatMeasure(res.sum);
        sExact.textContent = t.exactIntegral;
        vExact.textContent = formatMeasure(res.exact);
        sErr.textContent = t.absError;
        vErr.textContent = formatMeasure(res.error);
      }
    };
  }
};
