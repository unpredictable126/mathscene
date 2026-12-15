import test from 'node:test';
import assert from 'node:assert/strict';
import { parseExpr, diffAst, evalAst } from '../src/core/expr.mjs';
import {
  findCriticalPoints,
  oneSidedDerivative,
  riemannSum,
  taylorCoefficients,
  evalTaylor,
  findDelta,
  cltSampleMeans,
  numericalLimit
} from '../src/core/analysis.mjs';

test('analysis: x^3 - 3x has max at -1 and min at 1', () => {
  const f = parseExpr('x^3 - 3*x');
  const df = diffAst(f, 'x');
  const pts = findCriticalPoints(f, df, {}, -3, 3);
  assert.equal(pts.length, 2);
  assert.ok(Math.abs(pts[0].x - (-1)) < 1e-3 && pts[0].classification === 'max');
  assert.ok(Math.abs(pts[1].x - 1) < 1e-3 && pts[1].classification === 'min');
});

test('analysis: x^3 stationary at 0 classified none (double root)', () => {
  const f = parseExpr('x^3');
  const df = diffAst(f, 'x');
  const pts = findCriticalPoints(f, df, {}, -2, 2);
  assert.equal(pts.length, 1);
  assert.ok(Math.abs(pts[0].x) < 1e-3);
  assert.equal(pts[0].classification, 'none');
});

test('analysis: x^4 stationary at 0 classified min', () => {
  const f = parseExpr('x^4');
  const df = diffAst(f, 'x');
  const pts = findCriticalPoints(f, df, {}, -2, 2);
  assert.equal(pts.length, 1);
  assert.ok(Math.abs(pts[0].x) < 1e-3);
  assert.equal(pts[0].classification, 'min');
});

test('analysis: abs(x) nondiff at 0 and one-sided derivatives', () => {
  const f = parseExpr('abs(x)');
  const df = diffAst(f, 'x');
  const pts = findCriticalPoints(f, df, {}, -2, 2);
  assert.equal(pts.length, 1);
  assert.equal(pts[0].kind, 'nondiff');
  assert.equal(pts[0].classification, 'min');

  const fn = x => evalAst(f, { x });
  assert.ok(Math.abs(oneSidedDerivative(fn, 0, -1) - (-1)) < 1e-4);
  assert.ok(Math.abs(oneSidedDerivative(fn, 0, 1) - 1) < 1e-4);
});

test('analysis: riemann midpoint error decreases with n', () => {
  const f = parseExpr('sin(x) + 1.5');
  const fn = x => evalAst(f, { x });
  const r4 = riemannSum(fn, 0, 3, 4, 'mid');
  const r40 = riemannSum(fn, 0, 3, 40, 'mid');
  assert.ok(r40.error < r4.error);
  assert.ok(r40.error < 1e-3);
});

test('analysis: taylor coefficients for sin(x) at 0', () => {
  const f = parseExpr('sin(x)');
  const c = taylorCoefficients(f, 0, 5, {});
  assert.ok(Math.abs(c[0]) < 1e-9);
  assert.ok(Math.abs(c[1] - 1) < 1e-9);
  assert.ok(Math.abs(c[2]) < 1e-9);
  assert.ok(Math.abs(c[3] - (-1 / 6)) < 1e-9);
  assert.ok(Math.abs(c[4]) < 1e-9);
  assert.ok(Math.abs(c[5] - 1 / 120) < 1e-9);
  assert.ok(Math.abs(evalTaylor(c, 0, 0.5) - Math.sin(0.5)) < 1e-4);
});

test('analysis: epsilon-delta for 2x+1 with eps=0.5 gives delta ~= 0.25 and hole limit', () => {
  const f = parseExpr('2*x + 1');
  const fn = x => evalAst(f, { x });
  const delta = findDelta(fn, 1, 3, 0.5, -2, 4);
  assert.ok(Math.abs(delta - 0.25) < 1e-3, `delta=${delta}`);

  const hole = parseExpr('(x^2 - 1)/(x - 1)');
  const hfn = x => evalAst(hole, { x });
  assert.ok(Number.isNaN(hfn(1)));
  assert.ok(Math.abs(numericalLimit(hfn, 1) - 2) < 1e-5);
});

test('analysis: CLT deterministic with seed', () => {
  const a = cltSampleMeans('dice', 10, 500, 42);
  const b = cltSampleMeans('dice', 10, 500, 42);
  assert.deepEqual(Array.from(a), Array.from(b));
});
