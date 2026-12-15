// 2D Linear Transformation component: transformed grid, basis vectors, determinant area, and real eigenvectors.

import { formatMeasure, snapZero } from '../core/analysis.mjs';
import { svgScales, svgBackdrop, svgLine, svgText, svgFixed } from '../render/svg.mjs';
import { MS_COMPONENTS, msEvalRef } from './registry.mjs';

MS_COMPONENTS.linearMap = {
  create(container, ctx) {
    const comp = ctx.scene.component;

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
          <span class="math formula ms-mat-lbl"></span>
        </div>
        <div class="measure">
          <span class="measure-label"></span>
          <span class="measure-number"></span>
        </div>
      </div>
      <svg class="plot" role="img"></svg>
      <div class="signs dual">
        <div class="zone"><span class="side s-orient"></span><span class="val v-orient"></span></div>
        <div class="zone"><span class="side s-eig"></span><span class="val v-eig"></span></div>
      </div>
    `;
    grid.appendChild(card);

    const svg = card.querySelector('svg.plot');
    const matLbl = card.querySelector('.ms-mat-lbl');
    const mLbl = card.querySelector('.measure-label');
    const mNum = card.querySelector('.measure-number');
    const sOrient = card.querySelector('.s-orient');
    const vOrient = card.querySelector('.v-orient');
    const sEig = card.querySelector('.s-eig');
    const vEig = card.querySelector('.v-eig');

    let map = null;
    let cacheKey = '';

    function arrow(x1, y1, x2, y2, cls, color) {
      const dx = x2 - x1, dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (len < 4) return svgLine(x1, y1, x2, y2, cls);
      const ux = dx / len, uy = dy / len;
      const ax = x2 - ux * 9 + uy * 4.5, ay = y2 - uy * 9 - ux * 4.5;
      const bx = x2 - ux * 9 - uy * 4.5, by = y2 - uy * 9 + ux * 4.5;
      return svgLine(x1, y1, x2, y2, cls) +
        `<polygon points="${svgFixed(x2)},${svgFixed(y2)} ${svgFixed(ax)},${svgFixed(ay)} ${svgFixed(bx)},${svgFixed(by)}" fill="${color}"/>`;
    }

    return {
      render(state) {
        const { scope, lang, t } = state;
        const rect = svg.getBoundingClientRect();
        const w = rect.width || 680;
        const hPx = rect.height || 300;
        const a = msEvalRef(comp.matrix[0][0], scope);
        const b = msEvalRef(comp.matrix[0][1], scope);
        const c = msEvalRef(comp.matrix[1][0], scope);
        const d = msEvalRef(comp.matrix[1][1], scope);

        const halfY = ctx.scene.view && ctx.scene.view.y ? 0.5 * (ctx.scene.view.y[1] - ctx.scene.view.y[0]) : 3;
        const halfX = halfY * (w / hPx);
        const k = [w, hPx, halfX.toFixed(3), halfY.toFixed(3), lang].join('|');
        if (k !== cacheKey) {
          cacheKey = k;
          map = svgScales(w, hPx, [-halfX, halfX], [-halfY, halfY]);
          svg.setAttribute('viewBox', `0 0 ${w} ${hPx}`);
          svg.innerHTML = svgBackdrop(map, 'ms-clip-lm', { xStep: 1, yStep: 1 });
        }

        const T = (x, y) => [a * x + b * y, c * x + d * y];
        let g = '';
        // Transformed grid lines
        for (let i = -4; i <= 4; i++) {
          const [x1, y1] = T(i, -5);
          const [x2, y2] = T(i, 5);
          g += svgLine(map.X(x1), map.Y(y1), map.X(x2), map.Y(y2), 'tgrid');
          const [u1, v1] = T(-5, i);
          const [u2, v2] = T(5, i);
          g += svgLine(map.X(u1), map.Y(v1), map.X(u2), map.Y(v2), 'tgrid');
        }

        // Unit square parallelogram
        const p0 = [map.X(0), map.Y(0)];
        const pi = [map.X(a), map.Y(c)];
        const pij = [map.X(a + b), map.Y(c + d)];
        const pj = [map.X(b), map.Y(d)];
        g += `<polygon class="unit-poly" points="${p0.map(svgFixed).join(',')} ${pi.map(svgFixed).join(',')} ${pij.map(svgFixed).join(',')} ${pj.map(svgFixed).join(',')}"/>`;

        // Real eigenvectors: (a - lambda)(d - lambda) - bc = 0 => lambda^2 - (a+d)lambda + (ad-bc) = 0
        const tr = a + d, det = snapZero(a * d - b * c, 1e-9);
        const disc = tr * tr - 4 * det;
        let eigCount = 0;
        if (disc >= -1e-9) {
          const sq = Math.sqrt(Math.max(0, disc));
          const lambdas = sq < 1e-6 ? [tr / 2] : [(tr + sq) / 2, (tr - sq) / 2];
          for (const lam of lambdas) {
            let vx, vy;
            if (Math.abs(b) > 1e-6 || Math.abs(a - lam) > 1e-6) {
              vx = Math.abs(b) > Math.abs(a - lam) ? b : lam - d;
              vy = Math.abs(b) > Math.abs(a - lam) ? lam - a : c;
              if (Math.hypot(vx, vy) < 1e-6) { vx = a - lam; vy = c; }
            } else {
              vx = 1; vy = 0;
            }
            const norm = Math.hypot(vx, vy);
            if (norm > 1e-6) {
              eigCount++;
              const ux = (vx / norm) * 5, uy = (vy / norm) * 5;
              g += svgLine(map.X(-ux), map.Y(-uy), map.X(ux), map.Y(uy), 'vec-eig');
            }
          }
        }

        // Basis vectors i and j
        g += arrow(p0[0], p0[1], pi[0], pi[1], 'vec-i', '#345eef');
        g += arrow(p0[0], p0[1], pj[0], pj[1], 'vec-j', '#e76b2b');
        if (!map.small) {
          g += svgText(pi[0] + 10, pi[1] - 6, 'î′', 'graph-text');
          g += svgText(pj[0] + 10, pj[1] - 6, 'ĵ′', 'line-text');
        }
        svg.querySelector('.movable').innerHTML = g;

        matLbl.innerHTML = `<i>A</i> = <span class="ms-matrix"><span>${formatMeasure(a)}</span><span>${formatMeasure(b)}</span><span>${formatMeasure(c)}</span><span>${formatMeasure(d)}</span></span>`;
        mLbl.textContent = t.detLabel;
        mNum.textContent = formatMeasure(det, true);
        sOrient.textContent = Math.abs(det) < 1e-6 ? t.orientFlat : det > 0 ? t.orientSame : t.orientFlip;
        vOrient.textContent = '';
        sEig.textContent = eigCount > 0 ? t.eigReal : t.eigNone;
        vEig.textContent = eigCount > 0 ? String(eigCount) : '';
      }
    };
  }
};
