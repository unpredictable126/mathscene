// Tangent & critical-point component: curve(s), tangent line, slope readout, and derivative sign bar.

import { evalAst, diffAst, astToHTML, astParams } from '../core/expr.mjs';
import { findCriticalPoints, formatMeasure, snapZero } from '../core/analysis.mjs';
import { svgScales, svgBackdrop, svgCurvePaths, svgLine, svgCircle, svgDot, svgText, svgAutoView, svgEsc } from '../render/svg.mjs';
import { MS_COMPONENTS, msEvalRef, msRefParamName, msBindHorizontalDrag } from './registry.mjs';

MS_COMPONENTS.tangent = {
  create(container, ctx) {
    const comp = ctx.scene.component;
    const fns = comp.fns;
    const d1s = fns.map(f => diffAst(f.ast, 'x'));
    const fnParamSet = new Set();
    fns.forEach(f => astParams(f.ast, fnParamSet));
    const fnParamKeys = Array.from(fnParamSet).sort();
    const grid = document.createElement('div');
    grid.className = 'graph-grid' + (fns.length === 1 ? ' single' : '');
    container.appendChild(grid);

    const paramName = msRefParamName(comp.at);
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
        <div class="signs"></div>
      `;
      grid.appendChild(card);

      const svg = card.querySelector('svg.plot');
      const measureLabel = card.querySelector('.measure-label');
      const measureNumber = card.querySelector('.measure-number');
      const signsEl = card.querySelector('.signs');
      let map = null;
      let cacheKey = '';
      let cachedCps = [];

      if (paramName && ctx.scene.params[paramName]) {
        const p = ctx.scene.params[paramName];
        msBindHorizontalDrag(svg, () => map, val => ctx.setParam(paramName, val), () => p.min, () => p.max);
      }

      return {
        render(state) {
          const rect = svg.getBoundingClientRect();
          const w = rect.width || 480;
          const h = rect.height || 260;
          const { scope, lang, t } = state;
          const at = msEvalRef(comp.at, scope);
          const fnScopeKey = fnParamKeys.map(p => `${p}=${scope[p]}`).join(',');
          const view = svgAutoView(fns.map(f => (x, sc) => evalAst(f.ast, { ...sc, x })), scope, ctx.scene.view);
          const xMin = view.x[0], xMax = view.x[1];
          const f = x => evalAst(fnObj.ast, { ...scope, x });
          const df = x => evalAst(d1s[idx], { ...scope, x });

          const k = [w, h, xMin, xMax, view.y[0], view.y[1], fnScopeKey, lang].join('|');
          if (k !== cacheKey) {
            cacheKey = k;
            map = svgScales(w, h, view.x, view.y);
            svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
            svg.innerHTML = svgBackdrop(map, `ms-clip-tan-${idx}`);
            svg.querySelector('.backdrop-extra').innerHTML = svgCurvePaths(map, f, 'function');
            cachedCps = findCriticalPoints(fnObj.ast, d1s[idx], scope, xMin, xMax);

            // Build sign zones from critical points
            const bounds = [xMin, ...cachedCps.map(c => c.x), xMax];
            let zonesHtml = '';
            for (let z = 0; z < bounds.length - 1; z++) {
              const mid = 0.5 * (bounds[z] + bounds[z + 1]);
              const sVal = df(mid);
              const isPos = Number.isFinite(sVal) && sVal > 0;
              const isNeg = Number.isFinite(sVal) && sVal < 0;
              const sym = isPos ? '+' : isNeg ? '−' : '0';
              const txt = isPos ? t.signUp : isNeg ? t.signDown : '0';
              const arrow = isPos
                ? '<path d="M3 13L17 3M10 3H17V10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>'
                : '<path d="M3 3L17 13M10 13H17V6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>';
              zonesHtml += `<div class="zone" data-z="${z}" data-lo="${bounds[z]}" data-hi="${bounds[z + 1]}"><span class="sym">${sym}</span><span>${txt}</span><svg class="trend" viewBox="0 0 20 16" aria-hidden="true">${arrow}</svg></div>`;
              if (z < cachedCps.length) {
                const cp = cachedCps[z];
                const cpText = cp.kind === 'nondiff' ? t.cpCorner
                  : cp.classification === 'min' ? `0 · ${t.cpMin}`
                  : cp.classification === 'max' ? `0 · ${t.cpMax}`
                  : `0 · ${t.cpNone}`;
                const cpTitle = cp.kind === 'nondiff' ? t.nondiff
                  : cp.classification === 'min' ? t.stationaryMin
                  : cp.classification === 'max' ? t.stationaryMax
                  : t.stationaryNone;
                zonesHtml += `<div class="zone middle" data-cp="${z}" title="${svgEsc(cpTitle)}">${svgEsc(cpText)}</div>`;
              }
            }
            signsEl.setAttribute('aria-label', t.signTitle);
            signsEl.innerHTML = zonesHtml;
          }

          const y = f(at);
          const nearNondiff = cachedCps.find(c => c.kind === 'nondiff' && Math.abs(c.x - at) < 1e-3);
          const m = nearNondiff ? NaN : df(at);
          const nearCp = cachedCps.find(c => Math.abs(c.x - at) < 0.035);

          measureLabel.textContent = nearCp
            ? (nearCp.kind === 'nondiff' ? t.nondiff
              : nearCp.classification === 'min' ? t.stationaryMin
              : nearCp.classification === 'max' ? t.stationaryMax
              : t.stationaryNone)
            : t.slope;
          measureNumber.textContent = Number.isFinite(m) ? formatMeasure(m, true) : '—';

          // Highlight current sign zone or critical point
          const tol = (xMax - xMin) * 0.012;
          Array.from(signsEl.children).forEach(el => {
            if (el.dataset.cp !== undefined) {
              const cp = cachedCps[Number(el.dataset.cp)];
              el.classList.toggle('current', Boolean(cp && Math.abs(at - cp.x) <= tol));
            } else if (el.dataset.z !== undefined) {
              const lo = Number(el.dataset.lo), hi = Number(el.dataset.hi);
              const onCp = cachedCps.some(cp => Math.abs(at - cp.x) <= tol);
              el.classList.toggle('current', !onCp && at >= lo && at <= hi);
            }
          });

          // Draw movable tangent + critical point markers
          const layer = svg.querySelector('.movable');
          let g = '';
          for (const cp of cachedCps) {
            g += svgCircle(map.X(cp.x), map.Y(cp.y), 3.4, 'cp-dot');
          }
          if (Number.isFinite(y)) {
            const px = map.X(at), py = map.Y(y);
            g += svgLine(px, map.oy, px, py, 'guide');
            if (Number.isFinite(m)) {
              const b = y - m * at;
              const yL = m * xMin + b, yR = m * xMax + b;
              g += svgLine(0, map.Y(yL), w, map.Y(yR), 'helper');
              if (!map.small) {
                const tx = at > 0 ? map.X(xMin + (xMax - xMin) * 0.2) : map.X(xMax - (xMax - xMin) * 0.2);
                const ty = map.Y(m * map.invX(tx) + b);
                if (ty > 16 && ty < h - 12) {
                  g += svgText(tx, ty - 8, t.tangent, 'line-text');
                }
              }
            }
            g += svgDot(px, py, map.small);
          }
          layer.innerHTML = g;
          svg.setAttribute('aria-label', `${labelChar}(x) · ${measureLabel.textContent} ${measureNumber.textContent}`);
        }
      };
    });

    return {
      render(state) {
        cards.forEach(c => c.render(state));
      }
    };
  }
};
