// Deterministic mathematical analysis: root finding (including double roots),
// critical point classification by f' sign, one-sided limits, Riemann sums,
// Simpson reference integration, Taylor coefficients, epsilon-delta search, and seeded CLT.

import { evalAst, diffAst, collectNondiffTargets } from './expr.mjs';

export function snapZero(v, eps = 1e-9) {
  if (!Number.isFinite(v)) return v;
  return Math.abs(v) < eps ? 0 : v;
}

export function formatNum(value, digits = 2, showPlus = false) {
  if (!Number.isFinite(value)) return '—';
  const cleaned = snapZero(value, 1e-9);
  const rounded = Number(cleaned.toFixed(digits));
  const prefix = rounded < 0 ? '−' : showPlus && rounded > 0 ? '+' : '';
  return prefix + Math.abs(rounded).toFixed(digits);
}

export function formatMeasure(value, plus = false) {
  if (!Number.isFinite(value)) return '—';
  const cleaned = snapZero(value, 1e-9);
  const n = Number(cleaned.toFixed(4));
  const decimals = Math.abs(n * 100 - Math.round(n * 100)) < 1e-8 ? 2
    : (Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-8 ? 3 : 4);
  return formatNum(n, decimals, plus);
}

export function sampleCurve(fn, xMin, xMax, count = 320, ySpan = 10) {
  const segments = [];
  let current = [];
  let prevY = null;
  const jumpLimit = Math.max(20, ySpan * 4);
  for (let i = 0; i <= count; i++) {
    const x = xMin + (xMax - xMin) * (i / count);
    const y = fn(x);
    if (!Number.isFinite(y)) {
      if (current.length > 0) { segments.push(current); current = []; }
      prevY = null;
      continue;
    }
    if (prevY !== null && Math.abs(y - prevY) > jumpLimit) {
      if (current.length > 0) { segments.push(current); current = []; }
    }
    current.push({ x, y });
    prevY = y;
  }
  if (current.length > 0) segments.push(current);
  return segments;
}

function bisectRoot(fn, a, b, iters = 60) {
  let fa = fn(a), fb = fn(b);
  if (!Number.isFinite(fa) || !Number.isFinite(fb)) return null;
  if (Math.abs(fa) < 1e-12) return a;
  if (Math.abs(fb) < 1e-12) return b;
  if (fa * fb > 0) return null;
  let lo = a, hi = b;
  for (let i = 0; i < iters; i++) {
    const mid = 0.5 * (lo + hi);
    const fm = fn(mid);
    if (!Number.isFinite(fm)) return null;
    if (Math.abs(fm) < 1e-12) return mid;
    if (fa * fm <= 0) {
      hi = mid; fb = fm;
    } else {
      lo = mid; fa = fm;
    }
  }
  return 0.5 * (lo + hi);
}

function goldenMinAbs(fn, a, b, iters = 60) {
  const phi = (Math.sqrt(5) - 1) / 2;
  let lo = a, hi = b;
  let c = hi - phi * (hi - lo);
  let d = lo + phi * (hi - lo);
  let fc = Math.abs(fn(c)), fd = Math.abs(fn(d));
  for (let i = 0; i < iters; i++) {
    if (!Number.isFinite(fc) || !Number.isFinite(fd)) return null;
    if (fc < fd) {
      hi = d; d = c; fd = fc;
      c = hi - phi * (hi - lo);
      fc = Math.abs(fn(c));
    } else {
      lo = c; c = d; fc = fd;
      d = lo + phi * (hi - lo);
      fd = Math.abs(fn(d));
    }
  }
  const x = 0.5 * (lo + hi);
  const val = Math.abs(fn(x));
  return Number.isFinite(val) && val < 1e-5 ? snapZero(x, 1e-6) : null;
}

export function findRoots(fn, xMin, xMax, samples = 400) {
  const xs = [];
  const ys = [];
  for (let i = 0; i <= samples; i++) {
    const x = xMin + (xMax - xMin) * (i / samples);
    xs.push(x);
    ys.push(fn(x));
  }
  const rawRoots = [];
  for (let i = 0; i < samples; i++) {
    const y0 = ys[i], y1 = ys[i + 1];
    if (!Number.isFinite(y0) || !Number.isFinite(y1)) continue;
    if (Math.abs(y0) < 1e-9) { rawRoots.push(snapZero(xs[i], 1e-7)); continue; }
    if (y0 * y1 < 0) {
      const r = bisectRoot(fn, xs[i], xs[i + 1]);
      if (r !== null && Math.abs(fn(r)) < 1e-4) rawRoots.push(snapZero(r, 1e-7));
    }
  }
  if (Number.isFinite(ys[samples]) && Math.abs(ys[samples]) < 1e-9) {
    rawRoots.push(snapZero(xs[samples], 1e-7));
  }
  // Double-root / tangent-touch detection via local minima of |fn(x)|
  for (let i = 1; i < samples; i++) {
    const a0 = Math.abs(ys[i - 1]), a1 = Math.abs(ys[i]), a2 = Math.abs(ys[i + 1]);
    if (Number.isFinite(a0) && Number.isFinite(a1) && Number.isFinite(a2)) {
      if (a1 <= a0 && a1 <= a2 && a1 < 0.15) {
        const r = goldenMinAbs(fn, xs[i - 1], xs[i + 1]);
        if (r !== null) rawRoots.push(r);
      }
    }
  }
  rawRoots.sort((a, b) => a - b);
  const deduped = [];
  for (const r of rawRoots) {
    if (deduped.length === 0 || Math.abs(r - deduped[deduped.length - 1]) > 1e-4) {
      deduped.push(r);
    }
  }
  return deduped;
}

export function findCriticalPoints(fnAst, d1Ast, scope, xMin, xMax) {
  const f = x => evalAst(fnAst, { ...scope, x });
  const df = x => evalAst(d1Ast, { ...scope, x });
  const roots = findRoots(df, xMin, xMax, 400);

  // Also check nondifferentiable targets (e.g., abs(u) where u = 0)
  const nondiffTargets = collectNondiffTargets(fnAst);
  const nondiffXs = [];
  for (const t of nondiffTargets) {
    const innerFn = x => evalAst(t.inner, { ...scope, x });
    const innerRoots = findRoots(innerFn, xMin, xMax, 300);
    for (const r of innerRoots) nondiffXs.push(r);
  }

  const allPts = [];
  const addPoint = (x, kind) => {
    if (x < xMin + 1e-6 || x > xMax - 1e-6) return;
    if (allPts.some(p => Math.abs(p.x - x) < 1e-3)) return;
    const h = Math.min(0.05, (xMax - xMin) * 0.015);
    const leftSlope = df(x - h);
    const rightSlope = df(x + h);
    const y = f(x);
    if (!Number.isFinite(y)) return;
    let classification = 'none';
    if (Number.isFinite(leftSlope) && Number.isFinite(rightSlope)) {
      if (leftSlope < -1e-12 && rightSlope > 1e-12) classification = 'min';
      else if (leftSlope > 1e-12 && rightSlope < -1e-12) classification = 'max';
    }
    allPts.push({ x: snapZero(x, 1e-7), y: snapZero(y, 1e-7), kind, classification });
  };

  for (const r of nondiffXs) addPoint(r, 'nondiff');
  for (const r of roots) addPoint(r, 'stationary');
  allPts.sort((a, b) => a.x - b.x);
  return allPts;
}

export function oneSidedDerivative(fn, x0, dir) {
  // Use shrinking step sizes without ever evaluating 0/0.
  const hs = [1e-4, 1e-5, 1e-6];
  const f0 = fn(x0);
  if (!Number.isFinite(f0)) return NaN;
  const vals = [];
  for (const h of hs) {
    const f1 = fn(x0 + dir * h);
    if (!Number.isFinite(f1)) return NaN;
    vals.push((f1 - f0) / (dir * h));
  }
  const diff = Math.abs(vals[2] - vals[1]);
  if (diff > 1e-1 * Math.max(1, Math.abs(vals[2]))) {
    // Check if diverging (e.g., vertical tangent / cusp)
    if (Math.abs(vals[2]) > Math.abs(vals[1]) * 1.5 && Math.abs(vals[2]) > 50) return NaN;
  }
  return snapZero(vals[2], 1e-7);
}

export function numericalLimit(fn, a) {
  const hs = [1e-4, 1e-6, 1e-8];
  const left = hs.map(h => fn(a - h));
  const right = hs.map(h => fn(a + h));
  if (!left.every(Number.isFinite) || !right.every(Number.isFinite)) return NaN;
  const l = left[2], r = right[2];
  if (Math.abs(l - r) > 1e-3 * Math.max(1, Math.abs(l))) return NaN;
  return snapZero(0.5 * (l + r), 1e-8);
}

export function simpsonIntegral(fn, a, b, intervals = 2000) {
  if (a === b) return 0;
  const n = intervals % 2 === 0 ? intervals : intervals + 1;
  const h = (b - a) / n;
  let sum = fn(a) + fn(b);
  if (!Number.isFinite(sum)) return NaN;
  for (let i = 1; i < n; i++) {
    const y = fn(a + i * h);
    if (!Number.isFinite(y)) return NaN;
    sum += (i % 2 === 0 ? 2 : 4) * y;
  }
  return snapZero((h / 3) * sum, 1e-10);
}

export function riemannSum(fn, a, b, n, method = 'mid') {
  const count = Math.max(1, Math.round(n));
  const dx = (b - a) / count;
  const rects = [];
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const x0 = a + i * dx;
    const x1 = x0 + dx;
    if (method === 'trapezoid') {
      const y0 = fn(x0), y1 = fn(x1);
      if (Number.isFinite(y0) && Number.isFinite(y1)) {
        sum += 0.5 * (y0 + y1) * dx;
        rects.push({ x0, x1, y0, y1 });
      }
    } else {
      const sampleX = method === 'left' ? x0 : method === 'right' ? x1 : 0.5 * (x0 + x1);
      const y = fn(sampleX);
      if (Number.isFinite(y)) {
        sum += y * dx;
        rects.push({ x0, x1, y, sampleX });
      }
    }
  }
  const exact = simpsonIntegral(fn, a, b, 2000);
  const error = Number.isFinite(exact) ? Math.abs(sum - exact) : NaN;
  return { sum: snapZero(sum, 1e-10), exact, error: snapZero(error, 1e-10), rects, dx };
}

export function taylorCoefficients(fnAst, center, order, scope = {}) {
  const maxOrder = Math.max(0, Math.min(20, Math.round(order)));
  const coeffs = [];
  let curAst = fnAst;
  let fact = 1;
  for (let k = 0; k <= maxOrder; k++) {
    if (k > 0) {
      fact *= k;
      curAst = diffAst(curAst, 'x');
    }
    const val = evalAst(curAst, { ...scope, x: center });
    coeffs.push(Number.isFinite(val) ? snapZero(val / fact, 1e-12) : NaN);
  }
  return coeffs;
}

export function evalTaylor(coeffs, center, x) {
  const dx = x - center;
  let acc = 0;
  for (let k = coeffs.length - 1; k >= 0; k--) {
    const c = coeffs[k];
    if (!Number.isFinite(c)) return NaN;
    acc = acc * dx + c;
  }
  return acc;
}

export function findDelta(fn, a, L, epsilon, xMin, xMax) {
  const maxSpan = Math.max(0.01, Math.min(a - xMin, xMax - a, 4));
  const steps = 400;
  const okAt = d => {
    for (const s of [-1, 1]) {
      const x = a + s * d;
      const y = fn(x);
      if (!Number.isFinite(y) || Math.abs(y - L) >= epsilon) return false;
    }
    return true;
  };
  let lastValid = 0;
  for (let i = 1; i <= steps; i++) {
    const d = (maxSpan * i) / steps;
    if (okAt(d)) {
      lastValid = d;
    } else {
      // Bisect between lastValid and d
      let lo = lastValid, hi = d;
      for (let j = 0; j < 40; j++) {
        const mid = 0.5 * (lo + hi);
        if (okAt(mid)) lo = mid; else hi = mid;
      }
      return snapZero(lo, 1e-8);
    }
  }
  return snapZero(lastValid, 1e-8);
}

export function mulberry32(seed) {
  let t = seed >>> 0;
  return function () {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function cltStats(distribution) {
  switch (distribution) {
    case 'uniform': return { mean: 0.5, sd: 1 / Math.sqrt(12), min: 0, max: 1 };
    case 'exponential': return { mean: 1, sd: 1, min: 0, max: 4 };
    case 'bernoulli': return { mean: 0.5, sd: 0.5, min: 0, max: 1 };
    case 'dice': default: return { mean: 3.5, sd: Math.sqrt(35 / 12), min: 1, max: 6 };
  }
}

export function cltSampleMeans(distribution, n, samples = 2000, seed = 42) {
  const rng = mulberry32(seed);
  const count = Math.max(1, Math.round(n));
  const numSamples = Math.max(50, Math.min(10000, Math.round(samples)));
  const means = new Float64Array(numSamples);
  for (let i = 0; i < numSamples; i++) {
    let sum = 0;
    for (let j = 0; j < count; j++) {
      const u = rng();
      if (distribution === 'uniform') sum += u;
      else if (distribution === 'exponential') sum += -Math.log(Math.max(1e-12, 1 - u));
      else if (distribution === 'bernoulli') sum += u < 0.5 ? 0 : 1;
      else sum += 1 + Math.floor(u * 6);
    }
    means[i] = sum / count;
  }
  return means;
}
