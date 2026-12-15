// Pure SVG rendering primitives, coordinate transforms, and smart auto-view.

import { sampleCurve, snapZero } from '../core/analysis.mjs';

export function svgFixed(n) {
  return Number(n.toFixed(3));
}

export function svgEsc(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function svgLine(x1, y1, x2, y2, cls, extra = '') {
  return `<line x1="${svgFixed(x1)}" y1="${svgFixed(y1)}" x2="${svgFixed(x2)}" y2="${svgFixed(y2)}" class="${cls}"${extra ? ' ' + extra : ''}/>`;
}

export function svgCircle(x, y, r, cls, extra = '') {
  return `<circle cx="${svgFixed(x)}" cy="${svgFixed(y)}" r="${svgFixed(r)}" class="${cls}"${extra ? ' ' + extra : ''}/>`;
}

export function svgRect(x, y, w, h, cls, extra = '') {
  return `<rect x="${svgFixed(x)}" y="${svgFixed(y)}" width="${svgFixed(Math.max(0, w))}" height="${svgFixed(Math.max(0, h))}" class="${cls}"${extra ? ' ' + extra : ''}/>`;
}

export function svgText(x, y, text, cls = 'tick-label', anchor = 'middle') {
  return `<text x="${svgFixed(x)}" y="${svgFixed(y)}" class="${cls}" text-anchor="${anchor}">${svgEsc(text)}</text>`;
}

export function svgDot(x, y, small = false, cls = 'move-dot') {
  return svgCircle(x, y, small ? 9 : 13, 'halo') + svgCircle(x, y, small ? 4.8 : 6.5, cls);
}

export function svgHole(x, y, small = false) {
  return svgCircle(x, y, small ? 4.5 : 5.8, 'hole-dot');
}

export function svgScales(w, h, xRange, yRange) {
  const [xMin, xMax] = xRange;
  const [yMin, yMax] = yRange;
  const sx = w / (xMax - xMin);
  const sy = h / (yMax - yMin);
  const X = x => (x - xMin) * sx;
  const Y = y => (yMax - y) * sy;
  const invX = px => xMin + px / sx;
  const invY = py => yMax - py / sy;
  return {
    w, h, xMin, xMax, yMin, yMax, sx, sy,
    ox: X(0), oy: Y(0), small: w < 300,
    X, Y, invX, invY
  };
}

export function svgNiceStep(span, targetTicks = 6) {
  const raw = span / targetTicks;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / pow;
  const mult = norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10;
  return mult * pow;
}

function svgFmtTick(v) {
  const s = snapZero(v, 1e-9);
  if (s === 0) return '0';
  const abs = Math.abs(s);
  const str = abs >= 100 || Number.isInteger(s) ? String(Math.round(abs)) : String(Number(abs.toFixed(2)));
  return s < 0 ? '−' + str : str;
}

export function svgBackdrop(a, clipId, opts = {}) {
  const { w, h, xMin, xMax, yMin, yMax, ox, oy, small, X, Y } = a;
  let base = `<defs><clipPath id="${clipId}"><rect width="${w}" height="${h}" rx="6"/></clipPath></defs>`;
  let grid = '';
  let labels = '';

  const xStep = opts.xStep || svgNiceStep(xMax - xMin, small ? 5 : 7);
  const yStep = opts.yStep || svgNiceStep(yMax - yMin, small ? 4 : 6);
  const subX = xStep / 2;
  const subY = yStep / 2;

  const xAxisVisible = oy >= 12 && oy <= h - 12;
  const yAxisVisible = ox >= 16 && ox <= w - 16;
  const xLabelY = xAxisVisible ? (oy + (small ? 14 : 17)) : (h - 6);
  const yLabelX = yAxisVisible ? (ox - 8) : 28;

  const startX = Math.ceil(xMin / subX) * subX;
  for (let x = startX; x <= xMax + 1e-9; x += subX) {
    const sx = snapZero(x, 1e-9);
    if (sx === 0 && yAxisVisible) continue;
    const px = X(sx);
    if (px < 2 || px > w - 2) continue;
    grid += svgLine(px, 1, px, h - 1, 'grid');
    const isMajor = Math.abs(sx / xStep - Math.round(sx / xStep)) < 1e-6;
    if (isMajor && px > 18 && px < w - 18) {
      const lbl = opts.xTickFormat ? opts.xTickFormat(sx) : svgFmtTick(sx);
      if (lbl !== '') labels += svgText(px, xLabelY, lbl);
    }
  }

  const startY = Math.ceil(yMin / subY) * subY;
  for (let y = startY; y <= yMax + 1e-9; y += subY) {
    const sy = snapZero(y, 1e-9);
    if (sy === 0 && xAxisVisible) continue;
    const py = Y(sy);
    if (py < 2 || py > h - 2) continue;
    grid += svgLine(0, py, w, py, 'grid');
    const isMajor = Math.abs(sy / yStep - Math.round(sy / yStep)) < 1e-6;
    if (isMajor && py > 14 && py < h - 14) {
      labels += svgText(yLabelX, py + 4, svgFmtTick(sy), 'tick-label', 'end');
    }
  }

  const ink = '#9baabf';
  let axes = '';
  if (xAxisVisible) {
    axes += svgLine(3, oy, w - 5, oy, 'axis');
    axes += `<path fill="${ink}" d="M${w - 2} ${svgFixed(oy)}l-7 -3.3v6.6z"/>`;
    labels += svgText(w - 7, oy - 8, opts.xLabel || 'x', 'end-label', 'end');
  }
  if (yAxisVisible) {
    axes += svgLine(ox, h - 2, ox, 5, 'axis');
    axes += `<path fill="${ink}" d="M${svgFixed(ox)} 2l-3.3 7h6.6z"/>`;
    labels += svgText(ox + 9, 14, opts.yLabel || 'y', 'end-label', 'start');
  }
  if (xAxisVisible && yAxisVisible) {
    labels += svgText(ox - 8, oy + (small ? 14 : 17), '0', 'tick-label', 'end');
  }

  return `${base}<g clip-path="url(#${clipId})">${grid}${axes}<g class="backdrop-extra"></g></g><g class="axis-labels">${labels}</g><g class="movable" clip-path="url(#${clipId})"></g>`;
}

export function svgCurvePaths(a, fn, cls = 'function', count = 320) {
  const segs = sampleCurve(fn, a.xMin, a.xMax, count, a.yMax - a.yMin);
  return segs.map(seg => {
    if (seg.length < 2) return '';
    let d = '';
    for (let i = 0; i < seg.length; i++) {
      d += (i === 0 ? 'M' : 'L') + svgFixed(a.X(seg[i].x)) + ' ' + svgFixed(a.Y(seg[i].y));
    }
    return `<path class="${cls}" d="${d}"/>`;
  }).join('');
}

export function svgAutoView(fns, scope, explicitView, fallbackX = [-2.5, 2.5]) {
  const xRange = explicitView && explicitView.x ? explicitView.x : fallbackX;
  if (explicitView && explicitView.y) return { x: xRange, y: explicitView.y };
  let yMin = Infinity, yMax = -Infinity;
  const [x0, x1] = xRange;
  for (const fn of fns) {
    for (let i = 0; i <= 120; i++) {
      const x = x0 + (x1 - x0) * (i / 120);
      const y = fn(x, scope);
      if (Number.isFinite(y) && Math.abs(y) < 1e4) {
        if (y < yMin) yMin = y;
        if (y > yMax) yMax = y;
      }
    }
  }
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) return { x: xRange, y: [-2, 4] };
  if (yMax - yMin < 0.5) { yMin -= 1; yMax += 1; }
  const pad = (yMax - yMin) * 0.16;
  return { x: xRange, y: [Math.min(yMin - pad, -0.5), Math.max(yMax + pad, 0.5)] };
}
