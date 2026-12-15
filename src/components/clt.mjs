// Central Limit Theorem component: cached seeded sample means histogram + normal PDF overlay.

import { cltStats, cltSampleMeans, formatMeasure } from '../core/analysis.mjs';
import { svgScales, svgBackdrop, svgCurvePaths, svgRect } from '../render/svg.mjs';
import { MS_COMPONENTS, msEvalRef } from './registry.mjs';

MS_COMPONENTS.clt = {
  create(container, ctx) {
    const comp = ctx.scene.component;
    const dist = comp.distribution || 'dice';
    const stats = cltStats(dist);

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
          <span class="math formula ms-dist-lbl"></span>
        </div>
        <div class="measure">
          <span class="measure-label"></span>
          <span class="measure-number"></span>
        </div>
      </div>
      <svg class="plot" role="img"></svg>
      <div class="signs dual">
        <div class="zone"><span class="side s-mean"></span><span class="val v-mean"></span></div>
        <div class="zone"><span class="side s-sd"></span><span class="val v-sd"></span></div>
      </div>
    `;
    grid.appendChild(card);

    const svg = card.querySelector('svg.plot');
    const distLbl = card.querySelector('.ms-dist-lbl');
    const mLbl = card.querySelector('.measure-label');
    const mNum = card.querySelector('.measure-number');
    const sMean = card.querySelector('.s-mean');
    const vMean = card.querySelector('.v-mean');
    const sSd = card.querySelector('.s-sd');
    const vSd = card.querySelector('.v-sd');

    let sampleKey = '';
    let cachedMeans = null;
    let empMean = 0;

    return {
      render(state) {
        const { scope, lang, t } = state;
        const rect = svg.getBoundingClientRect();
        const w = rect.width || 680;
        const hPx = rect.height || 280;
        const n = Math.max(1, Math.round(msEvalRef(comp.n, scope)));
        const samples = Math.max(50, Math.round(msEvalRef(comp.samples, scope)));
        const seed = Math.round(msEvalRef(comp.seed, scope));

        const sk = `${dist}|${n}|${samples}|${seed}`;
        if (sk !== sampleKey) {
          sampleKey = sk;
          cachedMeans = cltSampleMeans(dist, n, samples, seed);
          let sum = 0;
          for (let i = 0; i < cachedMeans.length; i++) sum += cachedMeans[i];
          empMean = sum / cachedMeans.length;
        }

        const se = stats.sd / Math.sqrt(n);
        const xMin = ctx.scene.view && ctx.scene.view.x ? ctx.scene.view.x[0] : stats.min;
        const xMax = ctx.scene.view && ctx.scene.view.x ? ctx.scene.view.x[1] : stats.max;
        const bins = 24;
        const binW = (xMax - xMin) / bins;
        const counts = new Array(bins).fill(0);
        for (let i = 0; i < cachedMeans.length; i++) {
          const b = Math.floor((cachedMeans[i] - xMin) / binW);
          if (b >= 0 && b < bins) counts[b]++;
        }
        const densities = counts.map(c => c / (cachedMeans.length * binW));
        const peakNorm = 1 / (se * Math.sqrt(2 * Math.PI));
        const maxY = Math.max(peakNorm * 1.18, ...densities.map(d => d * 1.15), 0.5);

        const map = svgScales(w, hPx, [xMin, xMax], [0, maxY]);
        svg.setAttribute('viewBox', `0 0 ${w} ${hPx}`);
        svg.innerHTML = svgBackdrop(map, 'ms-clip-clt');

        let g = '';
        const y0 = map.Y(0);
        for (let i = 0; i < bins; i++) {
          const bx0 = map.X(xMin + i * binW);
          const bx1 = map.X(xMin + (i + 1) * binW);
          const by = map.Y(densities[i]);
          g += svgRect(bx0, by, bx1 - bx0, y0 - by, 'hist-bar');
        }
        const normalPdf = x => {
          const z = (x - stats.mean) / se;
          return Math.exp(-0.5 * z * z) / (se * Math.sqrt(2 * Math.PI));
        };
        g += svgCurvePaths(map, normalPdf, 'function-alt');
        svg.querySelector('.movable').innerHTML = g;

        distLbl.textContent = (t.cltDistNames && t.cltDistNames[dist]) || dist;
        mLbl.textContent = `n = ${n}`;
        mNum.textContent = `${samples} ${t.cltSamples}`;
        sMean.textContent = `${t.cltMean} (μ = ${formatMeasure(stats.mean)})`;
        vMean.textContent = formatMeasure(empMean);
        sSd.textContent = t.cltSd;
        vSd.textContent = formatMeasure(se);
      }
    };
  }
};
