import test from 'node:test';
import assert from 'node:assert/strict';
import { parseExpr, evalAst, diffAst, astToHTML, astParams, ExprError } from '../src/core/expr.mjs';

test('expr: >= 30 expressions symbolic derivative matches central difference', () => {
  const cases = [
    'x^2', 'x^3', 'x^4 - 2*x^2 + 1', '-x^2 + 3x', '2x^3 - 5x + 7',
    'sin(x)', 'cos(x)', 'tan(x)', 'sin(2x)', 'cos(x^2)',
    'sin(x)*cos(x)', 'sin(x)/(x^2 + 1)', 'exp(x)', 'exp(-x^2)', 'ln(x)',
    'log(x)', 'sqrt(x)', 'sqrt(x^2 + 1)', 'atan(x)', 'sinh(x)',
    'cosh(x)', 'tanh(x)', 'asin(0.5*x)', 'acos(0.5*x)', '2^x',
    'x^x', 'abs(x)', 'abs(x - 1)', '3*sin(x) + 2*cos(2*x)', '(x^2 - 1)/(x + 2)',
    'pi*x^2 + e*x', '1/(1 + exp(-x))', 'ln(x^2 + 1)'
  ];
  assert.ok(cases.length >= 30);

  const testPoints = [0.35, 0.72, 1.15];
  const h = 1e-6;
  for (const src of cases) {
    const ast = parseExpr(src);
    const dAst = diffAst(ast, 'x');
    for (const x of testPoints) {
      const num = (evalAst(ast, { x: x + h }) - evalAst(ast, { x: x - h })) / (2 * h);
      const sym = evalAst(dAst, { x });
      assert.ok(Number.isFinite(sym), `${src} at ${x}: sym=${sym}`);
      assert.ok(Math.abs(sym - num) < 1e-4, `${src} at ${x}: sym=${sym}, num=${num}`);
    }
  }
});

test('expr: precedence of unary minus vs power (-x^2 == -(x^2))', () => {
  const ast = parseExpr('-x^2');
  assert.equal(evalAst(ast, { x: 3 }), -9);
  assert.equal(evalAst(ast, { x: -3 }), -9);
});

test('expr: implicit multiplication', () => {
  assert.equal(evalAst(parseExpr('3x + 2sin(0)'), { x: 4 }), 12);
  assert.equal(evalAst(parseExpr('x(x+1)'), { x: 3 }), 12);
  assert.ok(Math.abs(evalAst(parseExpr('2pi')) - 2 * Math.PI) < 1e-12);
  assert.equal(evalAst(parseExpr('a*x^2', { params: ['a'] }), { a: 2, x: 3 }), 18);
  assert.equal(evalAst(parseExpr('a x^2', { params: ['a'] }), { a: 2, x: 3 }), 18);
});

test('expr: rejects injection strings and unknown identifiers', () => {
  const bad = ['constructor', 'alert(1)', '__proto__', 'window.location', 'process.exit(1)', 'eval("1")'];
  for (const s of bad) {
    assert.throws(() => parseExpr(s), ExprError, `should reject ${s}`);
  }
});

test('expr: helpful typo suggestion', () => {
  assert.throws(
    () => parseExpr('sinn(x)'),
    err => err instanceof ExprError && err.pos === 0 && err.message.includes('sin')
  );
});

test('expr: pretty HTML output', () => {
  const html = astToHTML(parseExpr('x^3 - 3*x'));
  assert.ok(html.includes('<i>x</i>³'));
  assert.ok(html.includes('−'));
});

test('expr: astParams collects parameter names excluding x', () => {
  const ast = parseExpr('a*x^2 + sin(b*x) + pi', { params: ['a', 'b', 'c'] });
  const p = Array.from(astParams(ast)).sort();
  assert.deepEqual(p, ['a', 'b']);
});
