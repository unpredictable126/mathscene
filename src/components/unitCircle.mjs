// Unit circle & synchronized trigonometric wave strip component.

import { formatMeasure } from '../core/analysis.mjs';
import { svgScales, svgBackdrop, svgCurvePaths, svgLine, svgCircle, svgDot, svgText, svgFixed } from '../render/svg.mjs';
import { MS_COMPONENTS, msEvalRef, msRefParamName, msBindHorizontalDrag } from './registry.mjs';

MS_COMPONENTS.unitCircle = {
  create(container, ctx) {
    const comp = ctx.scene.component;
    const show = comp.show || ['sin', 'cos'];
    const angleParam = msRefParamName(comp.angle);

    const grid = document.createElement('div');
    grid.className = 'graph-grid';
    container.appendChild(grid);

    const circleCard = document.createElement('section');
    circleCard.className = 'panel plot-card';
    circleCard.dataset.index = '0';
    circleCard.innerHTML = `
      <div class="plot-heading">
        <div class="function-label"><span class="curve-key" aria-hidden="true"></span><span class="math formula"><i>x</i>² + <i>y</i>² = 1</span></div>
        <div class="measure"><span class="measure-label m-deg-lbl"></span><span class="measure-number m-deg-val"></span></div>
      </div>
      <svg class="plot plot-circle" role="img"></svg>
      <div class="signs dual">
        <div class="zone"><span class="side">cos θ</span><span class="val v-cos"></span></div>
        <div class="zone"><span class="side">sin θ</span><span class="val v-sin"></span></div>
      </div>
    `;

    const waveCard = document.createElement('section');
    waveCard.className = 'panel plot-card';
    waveCard.dataset.index = '1';
    waveCard.innerHTML = `
      <div class="plot-heading">
        <div class="function-label"><span class="curve-key" aria-hidden="true"></span><span class="math formula">${show.map(s => `${s}(<i>θ</i>)`).join(', ')}</span></div>
        <div class="measure"><span class="measure-label m-rad-lbl"></span><span class="measure-number m-rad-val"></span></div>
      </div>
      <svg class="plot plot-wave" role="img"></svg>
      <div class="signs dual">
        <div class="zone"><span class="side">θ / π</span><span class="val v-pi"></span></div>
        <div class="zone"><span class="side">${show.includes('tan') ? 'tan θ' : 'sin²+cos²'}</span><span class="val v-extra"></span></div>
      </div>
    `;

    grid.appendChild(circleCard);
    grid.appendChild(waveCard);

    const svgC = circleCard.querySelector('.plot-circle');
    const svgW = waveCard.querySelector('.plot-wave');
    let mapC = null, mapW = null, cacheC = '', cacheW = '';

    if (angleParam && ctx.scene.params[angleParam]) {
      const p = ctx.scene.params[angleParam];
      msBindHorizontalDrag(svgW, () => mapW, val => ctx.setParam(angleParam, val), () => p.min, () => p.max);
    }

    return {
      render(state) {
        const { scope, lang, t } = state;
        const theta = msEvalRef(comp.angle, scope);
        const cx = Math.cos(theta), sy = Math.sin(theta);

        // Circle panel (equal aspect ratio)
        const rC = svgC.getBoundingClientRect();
        const wC = rC.width || 420, hC = rC.height || 260;
        const halfY = 1.35;
        const halfX = halfY * (wC / hC);
        const kC = [wC, hC, lang].join('|');
        if (kC !== cacheC) {
          cacheC = kC;
          mapC = svgScales(wC, hC, [-halfX, halfX], [-halfY, halfY]);
          svgC.setAttribute('viewBox', `0 0 ${wC} ${hC}`);
          svgC.innerHTML = svgBackdrop(mapC, 'ms-clip-uc', { xStep: 0.5, yStep: 0.5 });
          svgC.querySelector('.backdrop-extra').innerHTML =
            `<ellipse cx="${svgFixed(mapC.X(0))}" cy="${svgFixed(mapC.Y(0))}" rx="${svgFixed(mapC.sx)}" ry="${svgFixed(mapC.sy)}" class="function"/>`;
        }

        const px = mapC.X(cx), py = mapC.Y(sy);
        let gC = svgLine(mapC.ox, mapC.oy, px, py, 'helper');
        if (show.includes('cos')) gC += svgLine(mapC.ox, mapC.oy, px, mapC.oy, 'vec-i');
        if (show.includes('sin')) gC += svgLine(px, mapC.oy, px, py, 'vec-j');
        if (show.includes('tan') && Math.abs(cx) > 0.05) {
          const tv = Math.tan(theta);
          if (Math.abs(tv) < 3) gC += svgLine(mapC.X(1), mapC.oy, mapC.X(1), mapC.Y(tv), 'guide');
        }
        gC += svgDot(px, py, mapC.small);
        svgC.querySelector('.movable').innerHTML = gC;

        // Wave strip panel
        const rW = svgW.getBoundingClientRect();
        const wW = rW.width || 420, hW = rW.height || 260;
        const kW = [wW, hW, lang].join('|');
        if (kW !== cacheW) {
          cacheW = kW;
          mapW = svgScales(wW, hW, [0, 2 * Math.PI], [-1.35, 1.35]);
          svgW.setAttribute('viewBox', `0 0 ${wW} ${hW}`);
          const piFmt = v => {
            const k = Math.round((v / Math.PI) * 2);
            if (k === 1) return 'π/2';
            if (k === 2) return 'π';
            if (k === 3) return '3π/2';
            if (k === 4) return '2π';
            return '';
          };
          svgW.innerHTML = svgBackdrop(mapW, 'ms-clip-wave', { xStep: Math.PI / 2, yStep: 0.5, xLabel: 'θ', xTickFormat: piFmt });
          let curves = '';
          if (show.includes('sin')) curves += svgCurvePaths(mapW, Math.sin, 'function');
          if (show.includes('cos')) curves += svgCurvePaths(mapW, Math.cos, 'function-cos');
          svgW.querySelector('.backdrop-extra').innerHTML = curves;
        }

        const normTheta = ((theta % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        const wx = mapW.X(normTheta);
        let gW = svgLine(wx, 0, wx, hW, 'guide');
        if (show.includes('sin')) gW += svgDot(wx, mapW.Y(sy), mapW.small);
        if (show.includes('cos')) gW += svgCircle(wx, mapW.Y(cx), mapW.small ? 4.8 : 5.8, 'cos-dot');
        svgW.querySelector('.movable').innerHTML = gW;

        circleCard.querySelector('.m-deg-lbl').textContent = t.degLabel;
        circleCard.querySelector('.m-deg-val').textContent = `${Math.round((theta * 180) / Math.PI)}°`;
        circleCard.querySelector('.v-cos').textContent = formatMeasure(cx, true);
        circleCard.querySelector('.v-sin').textContent = formatMeasure(sy, true);

        waveCard.querySelector('.m-rad-lbl').textContent = t.radLabel;
        waveCard.querySelector('.m-rad-val').textContent = formatMeasure(theta);
        waveCard.querySelector('.v-pi').textContent = formatMeasure(theta / Math.PI) + 'π';
        waveCard.querySelector('.v-extra').textContent = show.includes('tan')
          ? (Math.abs(cx) < 1e-4 ? '∞' : formatMeasure(Math.tan(theta), true))
          : '1.00';
      }
    };
  }
};
