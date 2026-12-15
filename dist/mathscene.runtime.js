(() => {
'use strict';
// --- src/core/expr.mjs ---
// Safe mathematical expression parser, evaluator, symbolic differentiator, and pretty-printer.
// No eval or new Function is ever used at runtime.

const EXPR_FUNCTIONS = Object.freeze({
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  exp: Math.exp,
  ln: Math.log,
  log: Math.log10,
  sqrt: Math.sqrt,
  abs: Math.abs,
  sign: Math.sign
});

const EXPR_CONSTANTS = Object.freeze({
  pi: Math.PI,
  e: Math.E
});

const EXPR_FUNC_NAMES = Object.keys(EXPR_FUNCTIONS);
const EXPR_CONST_NAMES = Object.keys(EXPR_CONSTANTS);

class ExprError extends Error {
  constructor(message, pos = 0, hint = '') {
    super(message);
    this.name = 'ExprError';
    this.pos = pos;
    this.hint = hint;
  }
}

function exprLevenshtein(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i]);
  for (let j = 1; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function exprClosest(name, candidates) {
  let best = null, bestDist = Infinity;
  for (const c of candidates) {
    const d = exprLevenshtein(name.toLowerCase(), c.toLowerCase());
    if (d < bestDist && d <= Math.max(2, Math.floor(c.length / 2))) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

function exprTokenize(src) {
  if (typeof src !== 'string') throw new ExprError('expression must be a string', 0);
  const tokens = [];
  let i = 0;
  const len = src.length;
  while (i < len) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') { i++; continue; }
    if ((ch >= '0' && ch <= '9') || (ch === '.' && i + 1 < len && src[i + 1] >= '0' && src[i + 1] <= '9')) {
      const start = i;
      while (i < len && src[i] >= '0' && src[i] <= '9') i++;
      if (i < len && src[i] === '.') {
        i++;
        while (i < len && src[i] >= '0' && src[i] <= '9') i++;
      }
      if (i < len && (src[i] === 'e' || src[i] === 'E')) {
        const expStart = i++;
        if (i < len && (src[i] === '+' || src[i] === '-')) i++;
        if (i < len && src[i] >= '0' && src[i] <= '9') {
          while (i < len && src[i] >= '0' && src[i] <= '9') i++;
        } else {
          i = expStart;
        }
      }
      const raw = src.slice(start, i);
      const val = Number(raw);
      if (!Number.isFinite(val)) throw new ExprError(`invalid number "${raw}" at position ${start}`, start);
      tokens.push({ type: 'num', value: val, raw, pos: start });
      continue;
    }
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
      const start = i;
      while (i < len && ((src[i] >= 'a' && src[i] <= 'z') || (src[i] >= 'A' && src[i] <= 'Z') || (src[i] >= '0' && src[i] <= '9') || src[i] === '_')) i++;
      tokens.push({ type: 'id', value: src.slice(start, i), pos: start });
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^' || ch === '(' || ch === ')') {
      tokens.push({ type: ch === '(' || ch === ')' ? ch : 'op', value: ch, pos: i });
      i++;
      continue;
    }
    throw new ExprError(`unexpected character "${ch}" at position ${i}`, i);
  }
  return tokens;
}

function exprInsertImplicitMul(tokens, allowedVars) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const cur = tokens[i];
    out.push(cur);
    if (i + 1 >= tokens.length) break;
    const next = tokens[i + 1];
    const curIsVal = cur.type === 'num' || cur.type === ')' || cur.type === 'id';
    const nextStartsFactor = next.type === 'num' || next.type === 'id' || next.type === '(';
    if (!curIsVal || !nextStartsFactor) continue;
    if (cur.type === 'id') {
      const isFunc = Object.prototype.hasOwnProperty.call(EXPR_FUNCTIONS, cur.value);
      const isKnownVarOrConst = allowedVars.has(cur.value) || Object.prototype.hasOwnProperty.call(EXPR_CONSTANTS, cur.value);
      // If it's a function followed by '(', it's a call: sin(x).
      // If it's an unknown identifier followed by '(', keep it as a call so parser reports "unknown function".
      if (next.type === '(' && (isFunc || !isKnownVarOrConst)) continue;
      // Two adjacent identifiers without space wouldn't happen, but with space e.g. "x y" or "2 x" -> mul
    }
    out.push({ type: 'op', value: '*', pos: next.pos, implicit: true });
  }
  return out;
}

function parseExpr(src, options = {}) {
  const allowX = options.allowX !== false;
  const params = Array.isArray(options.params) ? options.params : [];
  const allowedVars = new Set(params);
  if (allowX) allowedVars.add('x');

  const rawTokens = exprTokenize(src);
  if (rawTokens.length === 0) throw new ExprError('expression cannot be empty', 0);
  const tokens = exprInsertImplicitMul(rawTokens, allowedVars);

  let idx = 0;
  const peek = () => tokens[idx] || null;
  const consume = () => tokens[idx++];

  function lbp(tok) {
    if (!tok || tok.type !== 'op') return 0;
    if (tok.value === '+' || tok.value === '-') return 10;
    if (tok.value === '*' || tok.value === '/') return 20;
    if (tok.value === '^') return 35;
    return 0;
  }

  function nud(tok) {
    if (!tok) throw new ExprError('unexpected end of expression', src.length);
    if (tok.type === 'num') return { type: 'num', value: tok.value };
    if (tok.type === '(') {
      const inner = expr(0);
      const close = peek();
      if (!close || close.type !== ')') {
        throw new ExprError(`missing closing ")" for "(" at position ${tok.pos}`, tok.pos);
      }
      consume();
      return inner;
    }
    if (tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      const right = expr(25);
      return tok.value === '+' ? right : { type: 'unary', op: '-', arg: right };
    }
    if (tok.type === 'id') {
      const name = tok.value;
      const next = peek();
      if (next && next.type === '(') {
        if (!Object.prototype.hasOwnProperty.call(EXPR_FUNCTIONS, name)) {
          const sug = exprClosest(name, EXPR_FUNC_NAMES);
          const hint = sug ? `did you mean "${sug}"?` : `supported functions: ${EXPR_FUNC_NAMES.join(', ')}`;
          throw new ExprError(`unknown function "${name}" at position ${tok.pos}${sug ? ` — ${hint}` : ''}`, tok.pos, hint);
        }
        consume(); // '('
        if (peek() && peek().type === ')') {
          throw new ExprError(`function "${name}()" requires an argument at position ${tok.pos}`, tok.pos);
        }
        const arg = expr(0);
        const close = peek();
        if (!close || close.type !== ')') {
          throw new ExprError(`missing closing ")" for ${name}( at position ${tok.pos}`, tok.pos);
        }
        consume();
        return { type: 'call', fn: name, arg };
      }
      if (Object.prototype.hasOwnProperty.call(EXPR_CONSTANTS, name)) {
        return { type: 'const', name };
      }
      if (allowedVars.has(name)) {
        return { type: 'var', name };
      }
      if (Object.prototype.hasOwnProperty.call(EXPR_FUNCTIONS, name)) {
        throw new ExprError(`function "${name}" must be followed by "(...)" at position ${tok.pos}`, tok.pos);
      }
      const candidates = [...allowedVars, ...EXPR_CONST_NAMES, ...EXPR_FUNC_NAMES];
      const sug = exprClosest(name, candidates);
      const hint = sug ? `did you mean "${sug}"?` : '';
      throw new ExprError(`unknown identifier "${name}" at position ${tok.pos}${sug ? ` — ${hint}` : ''}`, tok.pos, hint);
    }
    throw new ExprError(`unexpected token "${tok.value}" at position ${tok.pos}`, tok.pos);
  }

  function expr(rbp) {
    let left = nud(consume());
    while (lbp(peek()) > rbp) {
      const op = consume();
      const rightBp = op.value === '^' ? 34 : lbp(op);
      const right = expr(rightBp);
      left = { type: 'bin', op: op.value, left, right };
    }
    return left;
  }

  const ast = expr(0);
  if (idx < tokens.length) {
    const leftover = tokens[idx];
    throw new ExprError(`unexpected "${leftover.value}" at position ${leftover.pos}`, leftover.pos);
  }
  return ast;
}

function evalAst(node, scope = {}) {
  switch (node.type) {
    case 'num': return node.value;
    case 'const': return EXPR_CONSTANTS[node.name];
    case 'var': {
      const v = scope[node.name];
      return typeof v === 'number' ? v : NaN;
    }
    case 'unary': return -evalAst(node.arg, scope);
    case 'bin': {
      const l = evalAst(node.left, scope);
      const r = evalAst(node.right, scope);
      switch (node.op) {
        case '+': return l + r;
        case '-': return l - r;
        case '*': return l * r;
        case '/': return r === 0 ? NaN : l / r;
        case '^': return Math.pow(l, r);
      }
      return NaN;
    }
    case 'call': {
      const a = evalAst(node.arg, scope);
      if (node.fn === 'ln' && a <= 0) return NaN;
      if (node.fn === 'log' && a <= 0) return NaN;
      if (node.fn === 'sqrt' && a < 0) return NaN;
      return EXPR_FUNCTIONS[node.fn](a);
    }
    default: return NaN;
  }
}

function astHasVar(node, name = 'x') {
  switch (node.type) {
    case 'var': return node.name === name;
    case 'unary': case 'call': return astHasVar(node.arg, name);
    case 'bin': return astHasVar(node.left, name) || astHasVar(node.right, name);
    default: return false;
  }
}

function astParams(node, out = new Set()) {
  if (!node) return out;
  switch (node.type) {
    case 'var':
      if (node.name !== 'x') out.add(node.name);
      break;
    case 'unary':
    case 'call':
      astParams(node.arg, out);
      break;
    case 'bin':
      astParams(node.left, out);
      astParams(node.right, out);
      break;
  }
  return out;
}

function simplifyAst(node) {
  if (!node || node.type === 'num' || node.type === 'var' || node.type === 'const') return node;
  if (node.type === 'unary') {
    const arg = simplifyAst(node.arg);
    if (arg.type === 'num') return { type: 'num', value: arg.value === 0 ? 0 : -arg.value };
    if (arg.type === 'unary') return arg.arg;
    return { type: 'unary', op: '-', arg };
  }
  if (node.type === 'call') {
    const arg = simplifyAst(node.arg);
    if (arg.type === 'num') {
      const v = evalAst({ type: 'call', fn: node.fn, arg });
      if (Number.isFinite(v) && Math.abs(v - Math.round(v)) < 1e-12) {
        return { type: 'num', value: Math.round(v) };
      }
    }
    return { type: 'call', fn: node.fn, arg };
  }
  if (node.type === 'bin') {
    const left = simplifyAst(node.left);
    const right = simplifyAst(node.right);
    if (left.type === 'num' && right.type === 'num') {
      const v = evalAst({ type: 'bin', op: node.op, left, right });
      if (Number.isFinite(v) && (node.op !== '/' || Number.isInteger(v))) {
        return { type: 'num', value: v === 0 ? 0 : v };
      }
    }
    switch (node.op) {
      case '+':
        if (left.type === 'num' && left.value === 0) return right;
        if (right.type === 'num' && right.value === 0) return left;
        if (right.type === 'unary') return simplifyAst({ type: 'bin', op: '-', left, right: right.arg });
        if (right.type === 'num' && right.value < 0) return simplifyAst({ type: 'bin', op: '-', left, right: { type: 'num', value: -right.value } });
        break;
      case '-':
        if (right.type === 'num' && right.value === 0) return left;
        if (left.type === 'num' && left.value === 0) return simplifyAst({ type: 'unary', op: '-', arg: right });
        if (right.type === 'num' && right.value < 0) return simplifyAst({ type: 'bin', op: '+', left, right: { type: 'num', value: -right.value } });
        break;
      case '*':
        if ((left.type === 'num' && left.value === 0) || (right.type === 'num' && right.value === 0)) return { type: 'num', value: 0 };
        if (left.type === 'num' && left.value === 1) return right;
        if (right.type === 'num' && right.value === 1) return left;
        if (left.type === 'num' && left.value === -1) return simplifyAst({ type: 'unary', op: '-', arg: right });
        if (right.type === 'num' && right.value === -1) return simplifyAst({ type: 'unary', op: '-', arg: left });
        break;
      case '/':
        if (left.type === 'num' && left.value === 0) return { type: 'num', value: 0 };
        if (right.type === 'num' && right.value === 1) return left;
        break;
      case '^':
        if (right.type === 'num' && right.value === 0) return { type: 'num', value: 1 };
        if (right.type === 'num' && right.value === 1) return left;
        if (left.type === 'num' && left.value === 0 && right.type === 'num' && right.value > 0) return { type: 'num', value: 0 };
        if (left.type === 'num' && left.value === 1) return { type: 'num', value: 1 };
        break;
    }
    return { type: 'bin', op: node.op, left, right };
  }
  return node;
}

function diffAst(node, wrt = 'x') {
  const num = v => ({ type: 'num', value: v });
  const bin = (op, left, right) => ({ type: 'bin', op, left, right });
  const call = (fn, arg) => ({ type: 'call', fn, arg });

  function d(n) {
    switch (n.type) {
      case 'num': case 'const': return num(0);
      case 'var': return num(n.name === wrt ? 1 : 0);
      case 'unary': return { type: 'unary', op: '-', arg: d(n.arg) };
      case 'bin': {
        const u = n.left, v = n.right;
        if (n.op === '+' || n.op === '-') return bin(n.op, d(u), d(v));
        if (n.op === '*') return bin('+', bin('*', d(u), v), bin('*', u, d(v)));
        if (n.op === '/') return bin('/', bin('-', bin('*', d(u), v), bin('*', u, d(v))), bin('^', v, num(2)));
        if (n.op === '^') {
          const uHas = astHasVar(u, wrt), vHas = astHasVar(v, wrt);
          if (!uHas && !vHas) return num(0);
          if (!vHas) return bin('*', bin('*', v, bin('^', u, bin('-', v, num(1)))), d(u));
          if (!uHas) return bin('*', bin('*', n, call('ln', u)), d(v));
          return bin('*', n, bin('+', bin('*', d(v), call('ln', u)), bin('/', bin('*', v, d(u)), u)));
        }
        return num(0);
      }
      case 'call': {
        const u = n.arg, du = d(u);
        switch (n.fn) {
          case 'sin': return bin('*', call('cos', u), du);
          case 'cos': return bin('*', { type: 'unary', op: '-', arg: call('sin', u) }, du);
          case 'tan': return bin('/', du, bin('^', call('cos', u), num(2)));
          case 'asin': return bin('/', du, call('sqrt', bin('-', num(1), bin('^', u, num(2)))));
          case 'acos': return bin('/', { type: 'unary', op: '-', arg: du }, call('sqrt', bin('-', num(1), bin('^', u, num(2)))));
          case 'atan': return bin('/', du, bin('+', num(1), bin('^', u, num(2))));
          case 'sinh': return bin('*', call('cosh', u), du);
          case 'cosh': return bin('*', call('sinh', u), du);
          case 'tanh': return bin('/', du, bin('^', call('cosh', u), num(2)));
          case 'exp': return bin('*', n, du);
          case 'ln': return bin('/', du, u);
          case 'log': return bin('/', du, bin('*', u, call('ln', num(10))));
          case 'sqrt': return bin('/', du, bin('*', num(2), call('sqrt', u)));
          case 'abs': return bin('*', call('sign', u), du);
          case 'sign': return num(0);
        }
      }
    }
    return num(0);
  }
  return simplifyAst(d(node));
}

function collectNondiffTargets(node, out = []) {
  if (!node) return out;
  if (node.type === 'call') {
    if (node.fn === 'abs' || node.fn === 'sqrt' || node.fn === 'sign') {
      out.push({ fn: node.fn, inner: node.arg });
    }
    collectNondiffTargets(node.arg, out);
  } else if (node.type === 'unary') {
    collectNondiffTargets(node.arg, out);
  } else if (node.type === 'bin') {
    collectNondiffTargets(node.left, out);
    collectNondiffTargets(node.right, out);
  }
  return out;
}

const EXPR_SUPERSCRIPTS = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻' };

function exprSup(str) {
  let out = '';
  for (const c of str) {
    if (!EXPR_SUPERSCRIPTS[c]) return null;
    out += EXPR_SUPERSCRIPTS[c];
  }
  return out;
}

function astToHTML(node, parentPrec = 0) {
  switch (node.type) {
    case 'num': return node.value < 0 ? '−' + Math.abs(node.value) : String(node.value);
    case 'const': return node.name === 'pi' ? 'π' : '<i>e</i>';
    case 'var': return `<i>${node.name}</i>`;
    case 'unary': {
      const s = '−' + astToHTML(node.arg, 25);
      return parentPrec > 25 ? `(${s})` : s;
    }
    case 'call': {
      if (node.fn === 'abs') return `|${astToHTML(node.arg, 0)}|`;
      if (node.fn === 'sqrt') return `√(${astToHTML(node.arg, 0)})`;
      return `${node.fn}(${astToHTML(node.arg, 0)})`;
    }
    case 'bin': {
      const prec = node.op === '+' || node.op === '-' ? 10 : node.op === '*' || node.op === '/' ? 20 : 35;
      if (node.op === '^' && node.right.type === 'num' && Number.isInteger(node.right.value)) {
        const sup = exprSup(String(node.right.value));
        if (sup) {
          const base = astToHTML(node.left, 36);
          const s = base + sup;
          return parentPrec > 35 ? `(${s})` : s;
        }
      }
      const l = astToHTML(node.left, prec);
      const r = astToHTML(node.right, node.op === '^' ? 34 : prec + (node.op === '-' || node.op === '/' ? 1 : 0));
      let s;
      if (node.op === '*') {
        const omitDot = (node.left.type === 'num' || node.left.type === 'const') && (node.right.type === 'var' || node.right.type === 'call' || (node.right.type === 'bin' && node.right.op === '^'));
        s = omitDot ? `${l}${r}` : `${l} · ${r}`;
      } else if (node.op === '-') {
        s = `${l} − ${r}`;
      } else if (node.op === '+') {
        s = `${l} + ${r}`;
      } else if (node.op === '/') {
        s = `${l} / ${r}`;
      } else {
        s = `${l}^${r}`;
      }
      return parentPrec > prec ? `(${s})` : s;
    }
    default: return '';
  }
}

function compileExpr(src, options = {}) {
  const ast = parseExpr(src, options);
  return {
    src,
    ast,
    eval: (scope) => evalAst(ast, scope),
    derivative: (wrt = 'x') => diffAst(ast, wrt),
    html: () => astToHTML(ast)
  };
}

// --- src/core/analysis.mjs ---
// Deterministic mathematical analysis: root finding (including double roots),
// critical point classification by f' sign, one-sided limits, Riemann sums,
// Simpson reference integration, Taylor coefficients, epsilon-delta search, and seeded CLT.


function snapZero(v, eps = 1e-9) {
  if (!Number.isFinite(v)) return v;
  return Math.abs(v) < eps ? 0 : v;
}

function formatNum(value, digits = 2, showPlus = false) {
  if (!Number.isFinite(value)) return '—';
  const cleaned = snapZero(value, 1e-9);
  const rounded = Number(cleaned.toFixed(digits));
  const prefix = rounded < 0 ? '−' : showPlus && rounded > 0 ? '+' : '';
  return prefix + Math.abs(rounded).toFixed(digits);
}

function formatMeasure(value, plus = false) {
  if (!Number.isFinite(value)) return '—';
  const cleaned = snapZero(value, 1e-9);
  const n = Number(cleaned.toFixed(4));
  const decimals = Math.abs(n * 100 - Math.round(n * 100)) < 1e-8 ? 2
    : (Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-8 ? 3 : 4);
  return formatNum(n, decimals, plus);
}

function sampleCurve(fn, xMin, xMax, count = 320, ySpan = 10) {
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

function findRoots(fn, xMin, xMax, samples = 400) {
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

function findCriticalPoints(fnAst, d1Ast, scope, xMin, xMax) {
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

function oneSidedDerivative(fn, x0, dir) {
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

function numericalLimit(fn, a) {
  const hs = [1e-4, 1e-6, 1e-8];
  const left = hs.map(h => fn(a - h));
  const right = hs.map(h => fn(a + h));
  if (!left.every(Number.isFinite) || !right.every(Number.isFinite)) return NaN;
  const l = left[2], r = right[2];
  if (Math.abs(l - r) > 1e-3 * Math.max(1, Math.abs(l))) return NaN;
  return snapZero(0.5 * (l + r), 1e-8);
}

function simpsonIntegral(fn, a, b, intervals = 2000) {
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

function riemannSum(fn, a, b, n, method = 'mid') {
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

function taylorCoefficients(fnAst, center, order, scope = {}) {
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

function evalTaylor(coeffs, center, x) {
  const dx = x - center;
  let acc = 0;
  for (let k = coeffs.length - 1; k >= 0; k--) {
    const c = coeffs[k];
    if (!Number.isFinite(c)) return NaN;
    acc = acc * dx + c;
  }
  return acc;
}

function findDelta(fn, a, L, epsilon, xMin, xMax) {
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

function mulberry32(seed) {
  let t = seed >>> 0;
  return function () {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function cltStats(distribution) {
  switch (distribution) {
    case 'uniform': return { mean: 0.5, sd: 1 / Math.sqrt(12), min: 0, max: 1 };
    case 'exponential': return { mean: 1, sd: 1, min: 0, max: 4 };
    case 'bernoulli': return { mean: 0.5, sd: 0.5, min: 0, max: 1 };
    case 'dice': default: return { mean: 3.5, sd: Math.sqrt(35 / 12), min: 1, max: 6 };
  }
}

function cltSampleMeans(distribution, n, samples = 2000, seed = 42) {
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

// --- src/core/schema.mjs ---
// Strict scene v1 validator & normalizer with path-level error messages and suggestions.


const COMPONENT_TYPES = Object.freeze([
  'tangent',
  'secant',
  'riemann',
  'taylor',
  'unitCircle',
  'epsilonDelta',
  'linearMap',
  'clt'
]);

const SCHEMA_TOP_KEYS = new Set(['mathscene', 'title', 'description', 'lang', 'view', 'params', 'component', 'steps', 'quiz']);
const SCHEMA_PARAM_KEYS = new Set(['min', 'max', 'step', 'value', 'label', 'animate']);
const SCHEMA_COMP_KEYS = {
  tangent: new Set(['type', 'fn', 'at', 'why']),
  secant: new Set(['type', 'fn', 'x0', 'h', 'view', 'why']),
  riemann: new Set(['type', 'fn', 'from', 'to', 'n', 'method', 'why']),
  taylor: new Set(['type', 'fn', 'center', 'order', 'probe', 'why']),
  unitCircle: new Set(['type', 'angle', 'show', 'why']),
  epsilonDelta: new Set(['type', 'fn', 'at', 'limit', 'epsilon', 'why']),
  linearMap: new Set(['type', 'matrix', 'vectors', 'why']),
  clt: new Set(['type', 'distribution', 'n', 'samples', 'seed', 'why'])
};

function schemaLevenshtein(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i]);
  for (let j = 1; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + c);
    }
  }
  return dp[m][n];
}

function schemaSuggest(key, allowed) {
  let best = null, bestD = Infinity;
  for (const k of allowed) {
    const d = schemaLevenshtein(key.toLowerCase(), k.toLowerCase());
    if (d < bestD && d <= Math.max(2, Math.floor(k.length / 2))) {
      bestD = d;
      best = k;
    }
  }
  return best ? `did you mean "${best}"?` : '';
}

function normText(val, path, errors, required = false) {
  if (val === undefined || val === null) {
    if (required) errors.push({ path, message: 'is required', hint: 'Provide a string or {"en": "...", "zh": "..."}' });
    return { en: '', zh: '' };
  }
  if (typeof val === 'string') {
    const s = val.trim();
    if (required && !s) errors.push({ path, message: 'cannot be empty', hint: '' });
    return { en: s, zh: s };
  }
  if (typeof val === 'object' && !Array.isArray(val)) {
    const en = typeof val.en === 'string' ? val.en.trim() : '';
    const zh = typeof val.zh === 'string' ? val.zh.trim() : '';
    if (required && !en && !zh) {
      errors.push({ path, message: 'must have non-empty "en" or "zh"', hint: '' });
    }
    for (const k of Object.keys(val)) {
      if (k !== 'en' && k !== 'zh') {
        errors.push({ path: `${path}.${k}`, message: `unknown language key "${k}"`, hint: 'Use "en" or "zh"' });
      }
    }
    return { en: en || zh, zh: zh || en };
  }
  errors.push({ path, message: 'must be a string or {"en": "...", "zh": "..."}', hint: '' });
  return { en: '', zh: '' };
}

function parseNumericRef(val, path, paramNames, errors, defaultVal = undefined) {
  if (val === undefined) return defaultVal !== undefined ? { kind: 'num', value: defaultVal } : null;
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) {
      errors.push({ path, message: 'must be a finite number', hint: '' });
      return null;
    }
    return { kind: 'num', value: val };
  }
  if (typeof val === 'string') {
    try {
      const ast = parseExpr(val, { allowX: false, params: paramNames });
      return { kind: 'expr', src: val, ast };
    } catch (e) {
      const hint = e instanceof ExprError ? e.hint : '';
      errors.push({ path, message: e.message, hint });
      return null;
    }
  }
  errors.push({ path, message: 'must be a number or parameter expression', hint: '' });
  return null;
}

function parseFnExpr(val, path, paramNames, errors) {
  if (typeof val !== 'string' || !val.trim()) {
    errors.push({ path, message: 'must be a non-empty math expression string', hint: 'e.g. "x^3 - 3*x"' });
    return null;
  }
  try {
    const ast = parseExpr(val, { allowX: true, params: paramNames });
    return { src: val, ast };
  } catch (e) {
    const hint = e instanceof ExprError ? e.hint : '';
    errors.push({ path, message: e.message, hint });
    return null;
  }
}

function checkUnknownKeys(obj, allowedSet, basePath, errors) {
  for (const k of Object.keys(obj)) {
    if (!allowedSet.has(k)) {
      const hint = schemaSuggest(k, allowedSet);
      errors.push({
        path: basePath ? `${basePath}.${k}` : k,
        message: `unknown key "${k}"${hint ? ` — ${hint}` : ''}`,
        hint
      });
    }
  }
}

function validateScene(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, scene: null, errors: [{ path: '', message: 'scene must be a JSON object', hint: '' }] };
  }

  checkUnknownKeys(raw, SCHEMA_TOP_KEYS, '', errors);

  if (raw.mathscene !== 1) {
    errors.push({ path: 'mathscene', message: 'must be 1', hint: 'Set "mathscene": 1' });
  }

  const title = normText(raw.title, 'title', errors, true);
  const description = normText(raw.description, 'description', errors, false);
  let lang = 'en';
  if (raw.lang !== undefined) {
    if (raw.lang === 'en' || raw.lang === 'zh') lang = raw.lang;
    else errors.push({ path: 'lang', message: `invalid lang "${raw.lang}"`, hint: 'Use "en" or "zh"' });
  }

  let view = null;
  if (raw.view !== undefined) {
    if (!raw.view || typeof raw.view !== 'object' || Array.isArray(raw.view)) {
      errors.push({ path: 'view', message: 'must be an object {x: [min, max], y: [min, max]}', hint: '' });
    } else {
      view = {};
      for (const axis of ['x', 'y']) {
        if (raw.view[axis] !== undefined) {
          const arr = raw.view[axis];
          if (!Array.isArray(arr) || arr.length !== 2 || !Number.isFinite(arr[0]) || !Number.isFinite(arr[1]) || arr[0] >= arr[1]) {
            errors.push({ path: `view.${axis}`, message: 'must be [min, max] with min < max', hint: '' });
          } else {
            view[axis] = [arr[0], arr[1]];
          }
        }
      }
      for (const k of Object.keys(raw.view)) {
        if (k !== 'x' && k !== 'y') errors.push({ path: `view.${k}`, message: `unknown key "${k}"`, hint: 'Use "x" or "y"' });
      }
    }
  }

  const params = {};
  const paramNames = [];
  if (raw.params !== undefined) {
    if (!raw.params || typeof raw.params !== 'object' || Array.isArray(raw.params)) {
      errors.push({ path: 'params', message: 'must be an object', hint: '' });
    } else {
      for (const [name, p] of Object.entries(raw.params)) {
        const pPath = `params.${name}`;
        if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) {
          errors.push({ path: pPath, message: `invalid parameter name "${name}"`, hint: 'Use letters, digits, underscores' });
          continue;
        }
        if (name === 'x' || Object.prototype.hasOwnProperty.call(EXPR_FUNCTIONS, name) || Object.prototype.hasOwnProperty.call(EXPR_CONSTANTS, name)) {
          errors.push({ path: pPath, message: `reserved name "${name}" cannot be a parameter`, hint: 'Choose another name such as "a" or "h"' });
          continue;
        }
        if (!p || typeof p !== 'object' || Array.isArray(p)) {
          errors.push({ path: pPath, message: 'parameter must be an object', hint: '' });
          continue;
        }
        checkUnknownKeys(p, SCHEMA_PARAM_KEYS, pPath, errors);
        const min = p.min, max = p.max;
        if (typeof min !== 'number' || !Number.isFinite(min)) errors.push({ path: `${pPath}.min`, message: 'must be a finite number', hint: '' });
        if (typeof max !== 'number' || !Number.isFinite(max)) errors.push({ path: `${pPath}.max`, message: 'must be a finite number', hint: '' });
        if (Number.isFinite(min) && Number.isFinite(max) && min >= max) {
          errors.push({ path: `${pPath}.max`, message: 'must be greater than min', hint: '' });
        }
        const value = p.value !== undefined ? p.value : min;
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          errors.push({ path: `${pPath}.value`, message: 'must be a finite number', hint: '' });
        } else if (Number.isFinite(min) && Number.isFinite(max) && (value < min || value > max)) {
          errors.push({ path: `${pPath}.value`, message: `value ${value} is outside [${min}, ${max}]`, hint: '' });
        }
        const step = p.step !== undefined ? p.step : (Number.isFinite(min) && Number.isFinite(max) ? Number(((max - min) / 100).toPrecision(2)) : 0.01);
        if (typeof step !== 'number' || !Number.isFinite(step) || step <= 0) {
          errors.push({ path: `${pPath}.step`, message: 'must be a positive number', hint: '' });
        }
        const label = normText(p.label, `${pPath}.label`, errors, false);
        if (!label.en) { label.en = name; label.zh = name; }
        params[name] = { min, max, step, value, label, animate: Boolean(p.animate) };
        paramNames.push(name);
      }
    }
  }

  let component = null;
  if (!raw.component || typeof raw.component !== 'object' || Array.isArray(raw.component)) {
    errors.push({ path: 'component', message: 'is required and must be an object', hint: '' });
  } else {
    const c = raw.component;
    const type = c.type;
    if (typeof type !== 'string' || !COMPONENT_TYPES.includes(type)) {
      const hint = typeof type === 'string' ? schemaSuggest(type, COMPONENT_TYPES) : `Supported: ${COMPONENT_TYPES.join(', ')}`;
      errors.push({ path: 'component.type', message: `unsupported component type "${type}"${hint ? ` — ${hint}` : ''}`, hint });
    } else {
      checkUnknownKeys(c, SCHEMA_COMP_KEYS[type], 'component', errors);
      const why = c.why !== undefined ? normText(c.why, 'component.why', errors, false) : null;
      component = { type, why };

      if (type === 'tangent') {
        const fns = Array.isArray(c.fn) ? c.fn : [c.fn];
        if (fns.length < 1 || fns.length > 2) {
          errors.push({ path: 'component.fn', message: 'must be a string or array of 1–2 strings', hint: '' });
        } else {
          component.fns = fns.map((f, i) => parseFnExpr(f, Array.isArray(c.fn) ? `component.fn[${i}]` : 'component.fn', paramNames, errors)).filter(Boolean);
        }
        if (c.at === undefined) errors.push({ path: 'component.at', message: 'is required', hint: 'Set to a number or parameter name' });
        else component.at = parseNumericRef(c.at, 'component.at', paramNames, errors);
      } else if (type === 'secant') {
        const fns = Array.isArray(c.fn) ? c.fn : [c.fn];
        if (fns.length < 1 || fns.length > 2) {
          errors.push({ path: 'component.fn', message: 'must be a string or array of 1–2 strings', hint: '' });
        } else {
          component.fns = fns.map((f, i) => parseFnExpr(f, Array.isArray(c.fn) ? `component.fn[${i}]` : 'component.fn', paramNames, errors)).filter(Boolean);
        }
        component.x0 = parseNumericRef(c.x0, 'component.x0', paramNames, errors, 0);
        if (c.h === undefined) errors.push({ path: 'component.h', message: 'is required', hint: 'Set to a parameter name like "h"' });
        else component.h = parseNumericRef(c.h, 'component.h', paramNames, errors);
        component.view = c.view === 'slope' ? 'slope' : 'height';
        if (c.view !== undefined && c.view !== 'height' && c.view !== 'slope') {
          errors.push({ path: 'component.view', message: `invalid view "${c.view}"`, hint: 'Use "height" or "slope"' });
        }
      } else if (type === 'riemann') {
        component.fn = parseFnExpr(c.fn, 'component.fn', paramNames, errors);
        if (c.from === undefined) errors.push({ path: 'component.from', message: 'is required', hint: '' });
        else component.from = parseNumericRef(c.from, 'component.from', paramNames, errors);
        if (c.to === undefined) errors.push({ path: 'component.to', message: 'is required', hint: '' });
        else component.to = parseNumericRef(c.to, 'component.to', paramNames, errors);
        if (c.n === undefined) errors.push({ path: 'component.n', message: 'is required', hint: '' });
        else component.n = parseNumericRef(c.n, 'component.n', paramNames, errors);
        const m = c.method !== undefined ? c.method : 'mid';
        if (!['left', 'right', 'mid', 'trapezoid'].includes(m)) {
          errors.push({ path: 'component.method', message: `invalid method "${m}"`, hint: 'Use left, right, mid, or trapezoid' });
        }
        component.method = m;
      } else if (type === 'taylor') {
        component.fn = parseFnExpr(c.fn, 'component.fn', paramNames, errors);
        component.center = parseNumericRef(c.center, 'component.center', paramNames, errors, 0);
        if (c.order === undefined) errors.push({ path: 'component.order', message: 'is required', hint: '' });
        else component.order = parseNumericRef(c.order, 'component.order', paramNames, errors);
        component.probe = parseNumericRef(c.probe, 'component.probe', paramNames, errors, 1);
      } else if (type === 'unitCircle') {
        if (c.angle === undefined) errors.push({ path: 'component.angle', message: 'is required', hint: '' });
        else component.angle = parseNumericRef(c.angle, 'component.angle', paramNames, errors);
        const show = c.show !== undefined ? c.show : ['sin', 'cos'];
        if (!Array.isArray(show) || show.length === 0 || show.some(s => !['sin', 'cos', 'tan'].includes(s))) {
          errors.push({ path: 'component.show', message: 'must be a non-empty subset of ["sin","cos","tan"]', hint: '' });
        }
        component.show = Array.isArray(show) ? show : ['sin', 'cos'];
      } else if (type === 'epsilonDelta') {
        component.fn = parseFnExpr(c.fn, 'component.fn', paramNames, errors);
        if (c.at === undefined) errors.push({ path: 'component.at', message: 'is required', hint: '' });
        else component.at = parseNumericRef(c.at, 'component.at', paramNames, errors);
        component.limit = c.limit !== undefined ? parseNumericRef(c.limit, 'component.limit', paramNames, errors) : null;
        if (c.epsilon === undefined) errors.push({ path: 'component.epsilon', message: 'is required', hint: '' });
        else component.epsilon = parseNumericRef(c.epsilon, 'component.epsilon', paramNames, errors);
      } else if (type === 'linearMap') {
        if (!Array.isArray(c.matrix) || c.matrix.length !== 2 || !Array.isArray(c.matrix[0]) || c.matrix[0].length !== 2 || !Array.isArray(c.matrix[1]) || c.matrix[1].length !== 2) {
          errors.push({ path: 'component.matrix', message: 'must be a 2x2 array [[a,b],[c,d]]', hint: '' });
        } else {
          component.matrix = [
            [parseNumericRef(c.matrix[0][0], 'component.matrix[0][0]', paramNames, errors), parseNumericRef(c.matrix[0][1], 'component.matrix[0][1]', paramNames, errors)],
            [parseNumericRef(c.matrix[1][0], 'component.matrix[1][0]', paramNames, errors), parseNumericRef(c.matrix[1][1], 'component.matrix[1][1]', paramNames, errors)]
          ];
        }
      } else if (type === 'clt') {
        const dist = c.distribution !== undefined ? c.distribution : 'dice';
        if (!['uniform', 'exponential', 'bernoulli', 'dice'].includes(dist)) {
          errors.push({ path: 'component.distribution', message: `invalid distribution "${dist}"`, hint: 'Use uniform, exponential, bernoulli, or dice' });
        }
        component.distribution = dist;
        if (c.n === undefined) errors.push({ path: 'component.n', message: 'is required', hint: '' });
        else component.n = parseNumericRef(c.n, 'component.n', paramNames, errors);
        component.samples = parseNumericRef(c.samples, 'component.samples', paramNames, errors, 2000);
        component.seed = parseNumericRef(c.seed, 'component.seed', paramNames, errors, 42);
      }
    }
  }

  const steps = [];
  if (raw.steps !== undefined) {
    if (!Array.isArray(raw.steps)) {
      errors.push({ path: 'steps', message: 'must be an array', hint: '' });
    } else {
      raw.steps.forEach((st, i) => {
        const sPath = `steps[${i}]`;
        if (!st || typeof st !== 'object' || Array.isArray(st)) {
          errors.push({ path: sPath, message: 'must be an object {text, set?}', hint: '' });
          return;
        }
        const text = normText(st.text, `${sPath}.text`, errors, true);
        const set = {};
        if (st.set !== undefined) {
          if (!st.set || typeof st.set !== 'object' || Array.isArray(st.set)) {
            errors.push({ path: `${sPath}.set`, message: 'must be an object mapping param names to numbers', hint: '' });
          } else {
            for (const [k, v] of Object.entries(st.set)) {
              if (!params[k]) {
                const hint = schemaSuggest(k, paramNames);
                errors.push({ path: `${sPath}.set.${k}`, message: `unknown parameter "${k}"${hint ? ` — ${hint}` : ''}`, hint });
              } else if (typeof v !== 'number' || !Number.isFinite(v) || v < params[k].min || v > params[k].max) {
                errors.push({ path: `${sPath}.set.${k}`, message: `value must be within [${params[k].min}, ${params[k].max}]`, hint: '' });
              } else {
                set[k] = v;
              }
            }
          }
        }
        steps.push({ text, set });
      });
    }
  }

  let quiz = null;
  if (raw.quiz !== undefined) {
    const q = raw.quiz;
    if (!q || typeof q !== 'object' || Array.isArray(q)) {
      errors.push({ path: 'quiz', message: 'must be an object', hint: '' });
    } else {
      const question = normText(q.question, 'quiz.question', errors, true);
      const choices = [];
      if (!Array.isArray(q.choices) || q.choices.length < 2 || q.choices.length > 6) {
        errors.push({ path: 'quiz.choices', message: 'must be an array of 2–6 choices', hint: '' });
      } else {
        q.choices.forEach((ch, idx) => choices.push(normText(ch, `quiz.choices[${idx}]`, errors, true)));
      }
      if (!Number.isInteger(q.answer) || (Array.isArray(q.choices) && (q.answer < 0 || q.answer >= q.choices.length))) {
        errors.push({ path: 'quiz.answer', message: 'must be a valid 0-based choice index', hint: '' });
      }
      const explain = normText(q.explain, 'quiz.explain', errors, false);
      quiz = { question, choices, answer: q.answer, explain };
    }
  }

  if (errors.length > 0) return { ok: false, scene: null, errors };

  return {
    ok: true,
    scene: { __normalized: true, mathscene: 1, title, description, lang, view, params, component, steps, quiz },
    errors: []
  };
}

// --- src/render/svg.mjs ---
// Pure SVG rendering primitives, coordinate transforms, and smart auto-view.


function svgFixed(n) {
  return Number(n.toFixed(3));
}

function svgEsc(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function svgLine(x1, y1, x2, y2, cls, extra = '') {
  return `<line x1="${svgFixed(x1)}" y1="${svgFixed(y1)}" x2="${svgFixed(x2)}" y2="${svgFixed(y2)}" class="${cls}"${extra ? ' ' + extra : ''}/>`;
}

function svgCircle(x, y, r, cls, extra = '') {
  return `<circle cx="${svgFixed(x)}" cy="${svgFixed(y)}" r="${svgFixed(r)}" class="${cls}"${extra ? ' ' + extra : ''}/>`;
}

function svgRect(x, y, w, h, cls, extra = '') {
  return `<rect x="${svgFixed(x)}" y="${svgFixed(y)}" width="${svgFixed(Math.max(0, w))}" height="${svgFixed(Math.max(0, h))}" class="${cls}"${extra ? ' ' + extra : ''}/>`;
}

function svgText(x, y, text, cls = 'tick-label', anchor = 'middle') {
  return `<text x="${svgFixed(x)}" y="${svgFixed(y)}" class="${cls}" text-anchor="${anchor}">${svgEsc(text)}</text>`;
}

function svgDot(x, y, small = false, cls = 'move-dot') {
  return svgCircle(x, y, small ? 9 : 13, 'halo') + svgCircle(x, y, small ? 4.8 : 6.5, cls);
}

function svgHole(x, y, small = false) {
  return svgCircle(x, y, small ? 4.5 : 5.8, 'hole-dot');
}

function svgScales(w, h, xRange, yRange) {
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

function svgNiceStep(span, targetTicks = 6) {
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

function svgBackdrop(a, clipId, opts = {}) {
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

function svgCurvePaths(a, fn, cls = 'function', count = 320) {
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

function svgAutoView(fns, scope, explicitView, fallbackX = [-2.5, 2.5]) {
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

// --- src/components/registry.mjs ---
// Component registry and shared helpers for evaluating numeric refs and binding SVG drag.


const MS_COMPONENTS = {};

function msEvalRef(ref, scope) {
  if (!ref) return NaN;
  if (ref.kind === 'num') return ref.value;
  return evalAst(ref.ast, scope);
}

function msRefParamName(ref) {
  if (!ref || ref.kind !== 'expr') return null;
  if (ref.ast && ref.ast.type === 'var') return ref.ast.name;
  return null;
}

function msBindHorizontalDrag(svg, getMap, onValue, clampMin, clampMax) {
  let dragging = false;
  let pointerId = null;

  function updateFromClientX(clientX) {
    const map = getMap();
    if (!map) return;
    const rect = svg.getBoundingClientRect();
    const raw = map.invX(clientX - rect.left);
    const clamped = Math.max(clampMin(), Math.min(clampMax(), raw));
    onValue(clamped);
  }

  svg.addEventListener('pointerdown', e => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragging = true;
    pointerId = e.pointerId;
    svg.classList.add('dragging');
    try { svg.setPointerCapture(pointerId); } catch {}
    updateFromClientX(e.clientX);
    e.preventDefault();
  });

  svg.addEventListener('pointermove', e => {
    if (!dragging) return;
    updateFromClientX(e.clientX);
  });

  function stop(e) {
    if (!dragging) return;
    dragging = false;
    svg.classList.remove('dragging');
    try { if (pointerId !== null) svg.releasePointerCapture(pointerId); } catch {}
    pointerId = null;
    if (e && e.cancelable) e.preventDefault();
  }

  svg.addEventListener('pointerup', stop);
  svg.addEventListener('pointercancel', stop);
}

// --- src/components/tangent.mjs ---
// Tangent & critical-point component: curve(s), tangent line, slope readout, and derivative sign bar.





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

// --- src/components/secant.mjs ---
// Secant / differentiability component: f(x0 ± h), height vs slope toggle, one-sided limits at h=0.





MS_COMPONENTS.secant = {
  create(container, ctx) {
    const comp = ctx.scene.component;
    const fns = comp.fns;
    const fnParamSet = new Set();
    fns.forEach(f => astParams(f.ast, fnParamSet));
    const fnParamKeys = Array.from(fnParamSet).sort();
    let mode = comp.view || 'height';

    const toolbar = document.createElement('div');
    toolbar.className = 'compare-info';
    toolbar.innerHTML = `
      <div class="legend">
        <span class="legend-sample" aria-hidden="true"></span>
        <span class="legend-txt-a"></span>
        <span class="legend-dash" aria-hidden="true"></span>
        <span class="legend-txt-b"></span>
      </div>
      <div class="segmented" role="group">
        <button type="button" data-mode="height"></button>
        <button type="button" data-mode="slope"></button>
      </div>
    `;
    container.appendChild(toolbar);

    const grid = document.createElement('div');
    grid.className = 'graph-grid' + (fns.length === 1 ? ' single' : '');
    container.appendChild(grid);

    const btnH = toolbar.querySelector('[data-mode="height"]');
    const btnS = toolbar.querySelector('[data-mode="slope"]');
    const legA = toolbar.querySelector('.legend-txt-a');
    const legB = toolbar.querySelector('.legend-txt-b');

    const hParamName = msRefParamName(comp.h);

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
        <div class="signs dual">
          <div class="zone"><span class="side"></span><span class="val"></span></div>
          <div class="zone"><span class="side"></span><span class="val"></span></div>
        </div>
      `;
      grid.appendChild(card);

      const svg = card.querySelector('svg.plot');
      const measure = card.querySelector('.measure');
      const measureLabel = card.querySelector('.measure-label');
      const measureNumber = card.querySelector('.measure-number');
      const signsEl = card.querySelector('.signs');
      let map = null;
      let cacheKey = '';

      if (hParamName && ctx.scene.params[hParamName]) {
        const p = ctx.scene.params[hParamName];
        msBindHorizontalDrag(
          svg,
          () => map,
          val => {
            const x0 = msEvalRef(comp.x0, ctx.getScope());
            const nextH = Math.max(p.min, Math.min(p.max, Math.abs(val - x0)));
            ctx.setParam(hParamName, nextH);
          },
          () => -10,
          () => 10
        );
      }

      return {
        render(state) {
          const rect = svg.getBoundingClientRect();
          const w = rect.width || 480;
          const hPx = rect.height || 260;
          const { scope, lang, t } = state;
          const x0 = msEvalRef(comp.x0, scope);
          const hVal = Math.max(0, msEvalRef(comp.h, scope));
          const view = svgAutoView(fns.map(f => (x, sc) => evalAst(f.ast, { ...sc, x })), scope, ctx.scene.view, [-1.5, 1.5]);
          const f = x => evalAst(fnObj.ast, { ...scope, x });

          const fnScopeKey = fnParamKeys.map(p => `${p}=${scope[p]}`).join(',');
          const k = [w, hPx, view.x[0], view.x[1], view.y[0], view.y[1], fnScopeKey, lang, mode].join('|');
          if (k !== cacheKey) {
            cacheKey = k;
            map = svgScales(w, hPx, view.x, view.y);
            svg.setAttribute('viewBox', `0 0 ${w} ${hPx}`);
            svg.innerHTML = svgBackdrop(map, `ms-clip-sec-${idx}`);
            svg.querySelector('.backdrop-extra').innerHTML = svgCurvePaths(map, f, 'function');
          }

          const y0 = f(x0);
          const isLimit = hVal < 1e-9;
          const yLeft = f(x0 - hVal);
          const yRight = f(x0 + hVal);
          const mLeft = isLimit ? oneSidedDerivative(f, x0, -1) : (y0 - yLeft) / hVal;
          const mRight = isLimit ? oneSidedDerivative(f, x0, 1) : (yRight - y0) / hVal;
          const isSlope = mode === 'slope';
          const sameDeriv = Number.isFinite(mLeft) && Number.isFinite(mRight) && Math.abs(mLeft - mRight) < 1e-3;

          measure.classList.toggle('measure-words', isSlope && isLimit);
          if (isSlope) {
            if (isLimit) {
              measureLabel.textContent = sameDeriv ? t.diffYes : t.diffNo;
              measureNumber.textContent = '';
            } else {
              measureLabel.textContent = t.slopeGap;
              measureNumber.textContent = formatMeasure(Math.abs(mRight - mLeft));
            }
          } else {
            measureLabel.textContent = isLimit ? t.bothLimit : t.heightGap;
            measureNumber.textContent = isLimit ? formatMeasure(y0) : `${formatMeasure(yLeft)} / ${formatMeasure(yRight)}`;
          }

          const zones = signsEl.querySelectorAll('.zone');
          zones[0].querySelector('.side').textContent = isSlope ? t.leftDeriv : t.leftSide;
          zones[0].querySelector('.val').textContent = formatMeasure(isSlope ? mLeft : yLeft, isSlope);
          zones[1].querySelector('.side').textContent = isSlope ? t.rightDeriv : t.rightSide;
          zones[1].querySelector('.val').textContent = formatMeasure(isSlope ? mRight : yRight, isSlope);

          const layer = svg.querySelector('.movable');
          const ox = map.X(x0), oy = map.Y(y0);
          let g = '';
          if (isSlope) {
            const slopes = sameDeriv ? [mLeft] : [mLeft, mRight];
            for (const m of slopes) {
              if (!Number.isFinite(m)) continue;
              const yL = y0 + m * (view.x[0] - x0);
              const yR = y0 + m * (view.x[1] - x0);
              g += svgLine(0, map.Y(yL), w, map.Y(yR), 'helper');
            }
          } else if (!isLimit && Number.isFinite(yRight)) {
            g += svgLine(map.X(x0 - hVal), map.Y(yLeft), map.X(x0 + hVal), map.Y(yRight), 'helper');
          }

          if (!isLimit) {
            if (Number.isFinite(y0)) g += svgCircle(ox, oy, 3.4, 'origin-dot');
            for (const [sx, sy] of [[x0 - hVal, yLeft], [x0 + hVal, yRight]]) {
              if (!Number.isFinite(sy)) continue;
              const px = map.X(sx), py = map.Y(sy);
              g += svgLine(px, map.oy, px, py, 'guide');
              g += svgDot(px, py, map.small);
            }
          } else if (Number.isFinite(y0)) {
            g += svgDot(ox, oy, map.small);
            if (isSlope && !map.small && Number.isFinite(mLeft) && Number.isFinite(mRight)) {
              g += svgText(ox - 55, Math.max(20, oy - 24), formatMeasure(mLeft, true), 'line-text');
              g += svgText(ox + 55, Math.max(20, oy - 24), formatMeasure(mRight, true), 'line-text');
            }
          }
          layer.innerHTML = g;
        }
      };
    });

    let lastLang = '';
    function syncToolbar(t) {
      btnH.textContent = t.heightMode;
      btnS.textContent = t.slopeMode;
      btnH.setAttribute('aria-pressed', String(mode === 'height'));
      btnS.setAttribute('aria-pressed', String(mode === 'slope'));
      legA.textContent = 'x₀ ± h';
      legB.textContent = mode === 'slope' ? t.slopeMode : t.heightMode;
    }

    btnH.addEventListener('click', () => { mode = 'height'; ctx.requestRender(); });
    btnS.addEventListener('click', () => { mode = 'slope'; ctx.requestRender(); });

    return {
      render(state) {
        if (state.lang !== lastLang) { lastLang = state.lang; }
        syncToolbar(state.t);
        cards.forEach(c => c.render(state));
      }
    };
  }
};

// --- src/components/riemann.mjs ---
// Riemann sum & definite integral component.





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

// --- src/components/taylor.mjs ---
// Taylor polynomial approximation component.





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

// --- src/components/unitCircle.mjs ---
// Unit circle & synchronized trigonometric wave strip component.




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

// --- src/components/epsilonDelta.mjs ---
// Epsilon-Delta limit definition component: L ± ε band, valid δ band, and hole detection.





MS_COMPONENTS.epsilonDelta = {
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
        <div class="zone"><span class="side s-eps"></span><span class="val v-eps"></span></div>
        <div class="zone"><span class="side s-del"></span><span class="val v-del"></span></div>
      </div>
    `;
    grid.appendChild(card);

    const svg = card.querySelector('svg.plot');
    const mLbl = card.querySelector('.measure-label');
    const mNum = card.querySelector('.measure-number');
    const sEps = card.querySelector('.s-eps');
    const vEps = card.querySelector('.v-eps');
    const sDel = card.querySelector('.s-del');
    const vDel = card.querySelector('.v-del');

    let map = null;
    let cacheKey = '';

    return {
      render(state) {
        const { scope, lang, t } = state;
        const rect = svg.getBoundingClientRect();
        const w = rect.width || 680;
        const hPx = rect.height || 280;
        const a = msEvalRef(comp.at, scope);
        const eps = Math.max(1e-4, msEvalRef(comp.epsilon, scope));
        const f = x => evalAst(fnObj.ast, { ...scope, x });
        const L = comp.limit ? msEvalRef(comp.limit, scope) : numericalLimit(f, a);
        const view = svgAutoView([(x, sc) => evalAst(fnObj.ast, { ...sc, x })], scope, ctx.scene.view, [a - 2, a + 2]);

        const fnScopeKey = fnParamKeys.map(p => `${p}=${scope[p]}`).join(',');
        const k = [w, hPx, view.x[0], view.x[1], view.y[0], view.y[1], fnScopeKey, lang].join('|');
        if (k !== cacheKey) {
          cacheKey = k;
          map = svgScales(w, hPx, view.x, view.y);
          svg.setAttribute('viewBox', `0 0 ${w} ${hPx}`);
          svg.innerHTML = svgBackdrop(map, 'ms-clip-ed');
          svg.querySelector('.backdrop-extra').innerHTML = svgCurvePaths(map, f, 'function');
        }

        const delta = Number.isFinite(L) ? findDelta(f, a, L, eps, view.x[0], view.x[1]) : 0;
        const layer = svg.querySelector('.movable');
        let g = '';
        if (Number.isFinite(L)) {
          const yTop = map.Y(L + eps), yBot = map.Y(L - eps);
          g += svgRect(0, Math.min(yTop, yBot), w, Math.abs(yBot - yTop), 'band-eps');
          g += svgLine(0, map.Y(L), w, map.Y(L), 'helper');
          if (delta > 0) {
            const xL = map.X(a - delta), xR = map.X(a + delta);
            g += svgRect(Math.min(xL, xR), 0, Math.abs(xR - xL), hPx, 'band-delta');
          }
          g += svgLine(map.X(a), 0, map.X(a), hPx, 'guide');
          const fa = f(a);
          if (Number.isFinite(fa) && Math.abs(fa - L) < 1e-6) {
            g += svgDot(map.X(a), map.Y(L), map.small);
          } else {
            g += svgHole(map.X(a), map.Y(L), map.small);
          }
        }
        layer.innerHTML = g;

        const isHole = !Number.isFinite(f(a));
        mLbl.textContent = isHole ? t.holeAt : t.epsDeltaOk;
        mNum.textContent = Number.isFinite(L) ? `L = ${formatMeasure(L)}` : '—';
        sEps.textContent = t.epsBand;
        vEps.textContent = `ε = ${formatMeasure(eps)}`;
        sDel.textContent = t.deltaBand;
        vDel.textContent = `δ = ${formatMeasure(delta)}`;
      }
    };
  }
};

// --- src/components/linearMap.mjs ---
// 2D Linear Transformation component: transformed grid, basis vectors, determinant area, and real eigenvectors.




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

// --- src/components/clt.mjs ---
// Central Limit Theorem component: cached seeded sample means histogram + normal PDF overlay.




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

// --- src/ui/i18n.mjs ---
// Bilingual UI dictionary (en / zh).

const MS_I18N = {
  en: {
    brand: 'MathScene',
    subbrand: 'Verified Math Visuals',
    gallery: 'Gallery',
    playground: 'Playground',
    github: 'GitHub',
    play: 'Auto Demo',
    pause: 'Pause',
    reset: 'Reset',
    share: 'Share',
    copied: 'Copied',
    download: 'Download HTML',
    why: 'Why?',
    hideWhy: 'Hide',
    stepsTitle: 'Guided Steps',
    prevStep: 'Prev',
    nextStep: 'Next',
    quizTitle: 'Check Understanding',
    correct: 'Correct!',
    tryAgain: 'Not quite — try dragging the graph to check.',
    langSwitch: '中文',
    slope: 'Slope f′',
    tangent: 'Tangent',
    stationaryMin: 'Local minimum',
    stationaryMax: 'Local maximum',
    stationaryNone: 'Stationary, no extremum',
    nondiff: 'Not differentiable',
    cpMin: 'min',
    cpMax: 'max',
    cpNone: 'no ext.',
    cpCorner: 'corner',
    signTitle: 'Derivative sign',
    signDown: 'Decreasing',
    signUp: 'Increasing',
    heightMode: 'Compare heights',
    slopeMode: 'Compare slopes',
    heightGap: 'Values at ±h',
    slopeGap: 'Slope difference',
    bothLimit: 'Limit at x₀',
    leftSide: 'Left',
    rightSide: 'Right',
    leftDeriv: 'Left deriv.',
    rightDeriv: 'Right deriv.',
    diffYes: 'Differentiable (left = right)',
    diffNo: 'Not differentiable (left ≠ right)',
    riemannSum: 'Approx. sum',
    exactIntegral: 'Reference integral',
    absError: 'Abs. error',
    methodLeft: 'Left',
    methodRight: 'Right',
    methodMid: 'Midpoint',
    methodTrap: 'Trapezoid',
    taylorPoly: 'Taylor Pₙ(x)',
    taylorErr: 'Error at probe',
    taylorTerms: 'Non-zero terms',
    degLabel: 'Degrees',
    radLabel: 'Radians',
    epsDeltaOk: 'Valid δ found',
    epsBand: 'L ± ε band',
    deltaBand: 'x₀ ± δ band',
    holeAt: 'Hole (undefined at x₀)',
    detLabel: 'Determinant (area)',
    orientSame: 'Preserves orientation',
    orientFlip: 'Flips orientation',
    orientFlat: 'Collapses area (det = 0)',
    eigReal: 'Real eigenvectors',
    eigNone: 'No real eigenvectors',
    cltMean: 'Sample means avg',
    cltSd: 'Theoretical SE (σ/√n)',
    cltSamples: 'samples',
    cltDistNames: { uniform: 'Uniform(0,1)', exponential: 'Exp(1)', bernoulli: 'Bernoulli(0.5)', dice: 'Fair Die (1–6)' },
    dragHint: 'Drag point on graph or use slider',
    pgTitle: 'Scene Playground',
    pgSubtitle: 'Paste any AI-generated MathScene JSON to validate, preview live, or export a standalone offline HTML.',
    pgLoadEx: 'Load example…',
    pgCopyPrompt: 'Copy AI Prompt',
    pgCopyLink: 'Copy Share Link',
    pgDownload: 'Download Standalone HTML',
    pgValid: 'Valid scene — live preview updated',
    pgErrors: 'Validation errors',
    pgPromptCopied: 'AI prompt copied! Paste it into ChatGPT / Claude / Gemini.'
  },
  zh: {
    brand: 'MathScene',
    subbrand: '可验证数学可视化',
    gallery: '示例库',
    playground: '演练场',
    github: 'GitHub',
    play: '自动演示',
    pause: '暂停',
    reset: '重置',
    share: '分享',
    copied: '已复制',
    download: '导出离线 HTML',
    why: '为什么？',
    hideWhy: '收起',
    stepsTitle: '分步引导',
    prevStep: '上一步',
    nextStep: '下一步',
    quizTitle: '自检小题',
    correct: '回答正确！',
    tryAgain: '再想想——拖动图像观察一下变化。',
    langSwitch: 'EN',
    slope: '导数斜率 f′',
    tangent: '切线',
    stationaryMin: '极小值',
    stationaryMax: '极大值',
    stationaryNone: '驻点（非极值）',
    nondiff: '不可导',
    cpMin: '极小',
    cpMax: '极大',
    cpNone: '非极值',
    cpCorner: '尖点',
    signTitle: '导数符号',
    signDown: '下降',
    signUp: '上升',
    heightMode: '看高度',
    slopeMode: '看斜率',
    heightGap: '±h 处函数值',
    slopeGap: '左右斜率差',
    bothLimit: '在 x₀ 处的极限',
    leftSide: '左侧',
    rightSide: '右侧',
    leftDeriv: '左导数',
    rightDeriv: '右导数',
    diffYes: '可导（左导数 = 右导数）',
    diffNo: '不可导（左导数 ≠ 右导数）',
    riemannSum: '近似和',
    exactIntegral: '参考积分',
    absError: '绝对误差',
    methodLeft: '左矩形',
    methodRight: '右矩形',
    methodMid: '中点',
    methodTrap: '梯形',
    taylorPoly: '泰勒多项式 Pₙ(x)',
    taylorErr: '探测点误差',
    taylorTerms: '非零项',
    degLabel: '角度',
    radLabel: '弧度',
    epsDeltaOk: '找到有效 δ',
    epsBand: 'L ± ε 带',
    deltaBand: 'x₀ ± δ 带',
    holeAt: '空心点（x₀ 处无定义）',
    detLabel: '行列式（面积）',
    orientSame: '保持定向',
    orientFlip: '翻转定向',
    orientFlat: '面积坍缩 (det = 0)',
    eigReal: '实特征向量',
    eigNone: '无实特征向量',
    cltMean: '样本均值平均',
    cltSd: '理论标准误 (σ/√n)',
    cltSamples: '组样本',
    cltDistNames: { uniform: '均匀分布 U(0,1)', exponential: '指数分布 Exp(1)', bernoulli: '伯努利(0.5)', dice: '均匀骰子(1–6)' },
    dragHint: '拖动图像上的点或下方滑块',
    pgTitle: '场景演练场',
    pgSubtitle: '粘贴任意 AI 生成的 MathScene JSON，实时校验、预览并一键导出独立离线 HTML。',
    pgLoadEx: '载入示例…',
    pgCopyPrompt: '复制 AI 提示词',
    pgCopyLink: '复制分享链接',
    pgDownload: '导出独立 HTML',
    pgValid: '校验通过 — 已实时渲染',
    pgErrors: '校验错误',
    pgPromptCopied: '已复制 AI 提示词！可直接发给 ChatGPT / Claude / Gemini。'
  }
};

function msPickText(val, lang) {
  if (!val) return '';
  if (typeof val === 'string') return val;
  return val[lang] || val.en || val.zh || '';
}

// --- src/ui/viewer.mjs ---
// Interactive MathScene viewer: mounts any validated scene into a container.





function mountMathScene(root, inputScene, opts = {}) {
  const res = inputScene && inputScene.__normalized === true
    ? { ok: true, scene: inputScene }
    : validateScene(inputScene);

  if (!res.ok) {
    root.innerHTML = `<div class="panel ms-error-box"><h3>Invalid Scene</h3><ul>${res.errors.map(e => `<li><code>${e.path}</code>: ${e.message}</li>`).join('')}</ul></div>`;
    return null;
  }
  const scene = res.scene;
  const paramEntries = Object.entries(scene.params || {});
  const defaults = {};
  for (const [k, p] of paramEntries) defaults[k] = p.value;

  let lang = opts.lang || scene.lang || 'en';
  const values = { ...defaults, ...(opts.initialParams || {}) };
  let playing = false;
  let rafId = null;
  let animStart = 0;
  let stepIdx = typeof opts.initialStep === 'number' ? opts.initialStep : -1;
  let showWhy = false;
  let quizChoice = -1;
  let tweenRaf = null;

  root.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'ms-viewer';
  wrap.innerHTML = `
    <div class="intro">
      <div class="intro-copy">
        <h1 class="ms-title"></h1>
        <p class="ms-lead"></p>
      </div>
      <div class="demo-tools">
        <button type="button" class="button primary ms-play" hidden></button>
        <button type="button" class="button outline ms-reset"></button>
        <button type="button" class="button outline ms-lang" hidden></button>
        <button type="button" class="button outline ms-share" hidden></button>
        <button type="button" class="button dark ms-download" hidden></button>
      </div>
    </div>
    <div class="ms-stage"></div>
    <div class="ms-controls-list"></div>
    <div class="panel ms-steps" hidden>
      <div class="ms-steps-head">
        <strong class="ms-steps-title"></strong>
        <div class="ms-steps-nav">
          <span class="ms-steps-count"></span>
          <button type="button" class="button outline ms-step-prev"></button>
          <button type="button" class="button soft ms-step-next"></button>
        </div>
      </div>
      <p class="ms-steps-body"></p>
    </div>
    <div class="ms-actions-row">
      <button type="button" class="button soft ms-why-btn" hidden></button>
    </div>
    <div class="panel ms-why-box" hidden></div>
    <div class="panel ms-quiz" hidden>
      <h3 class="ms-quiz-title"></h3>
      <p class="ms-quiz-q"></p>
      <div class="ms-quiz-choices"></div>
      <p class="ms-quiz-fb" hidden></p>
    </div>
  `;
  root.appendChild(wrap);

  const titleEl = wrap.querySelector('.ms-title');
  const leadEl = wrap.querySelector('.ms-lead');
  const playBtn = wrap.querySelector('.ms-play');
  const resetBtn = wrap.querySelector('.ms-reset');
  const langBtn = wrap.querySelector('.ms-lang');
  const shareBtn = wrap.querySelector('.ms-share');
  const dlBtn = wrap.querySelector('.ms-download');
  const stageEl = wrap.querySelector('.ms-stage');
  const controlsList = wrap.querySelector('.ms-controls-list');
  const stepsBox = wrap.querySelector('.ms-steps');
  const stepsTitle = wrap.querySelector('.ms-steps-title');
  const stepsCount = wrap.querySelector('.ms-steps-count');
  const stepPrev = wrap.querySelector('.ms-step-prev');
  const stepNext = wrap.querySelector('.ms-step-next');
  const stepsBody = wrap.querySelector('.ms-steps-body');
  const whyBtn = wrap.querySelector('.ms-why-btn');
  const whyBox = wrap.querySelector('.ms-why-box');
  const quizBox = wrap.querySelector('.ms-quiz');
  const quizTitle = wrap.querySelector('.ms-quiz-title');
  const quizQ = wrap.querySelector('.ms-quiz-q');
  const quizChoices = wrap.querySelector('.ms-quiz-choices');
  const quizFb = wrap.querySelector('.ms-quiz-fb');

  const animParams = paramEntries.filter(([, p]) => p.animate).map(([k]) => k);
  if (animParams.length > 0) playBtn.hidden = false;
  if (opts.showLang !== false) langBtn.hidden = false;
  if (opts.onShare) shareBtn.hidden = false;
  if (opts.onDownload) dlBtn.hidden = false;

  // Build sliders
  const sliders = {};
  for (const [name, p] of paramEntries) {
    const row = document.createElement('div');
    row.className = 'panel controls';
    row.innerHTML = `
      <div class="readout"><span class="ms-p-label"></span><span class="ms-p-val"></span></div>
      <div class="slider-wrap">
        <input type="range" class="ms-slider" min="${p.min}" max="${p.max}" step="${p.step}" value="${values[name]}">
      </div>
    `;
    controlsList.appendChild(row);
    const input = row.querySelector('input');
    const valEl = row.querySelector('.ms-p-val');
    const lblEl = row.querySelector('.ms-p-label');
    input.addEventListener('input', () => {
      stopPlay();
      values[name] = Number(input.value);
      render();
    });
    sliders[name] = { input, valEl, lblEl, def: p };
  }

  function setParam(name, val) {
    const p = scene.params[name];
    if (!p) return;
    const stepped = Math.round((val - p.min) / p.step) * p.step + p.min;
    const clamped = Math.max(p.min, Math.min(p.max, stepped));
    values[name] = Number(clamped.toFixed(6));
    render();
  }

  const compImpl = MS_COMPONENTS[scene.component.type];
  const compInstance = compImpl ? compImpl.create(stageEl, {
    scene,
    getScope: () => ({ ...values }),
    setParam,
    requestRender: () => render()
  }) : null;

  function stopPlay() {
    playing = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
  }

  function startPlay() {
    if (animParams.length === 0) return;
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      for (const k of animParams) {
        const p = scene.params[k];
        values[k] = Math.abs(values[k] - p.min) < 1e-6 ? p.max : p.min;
      }
      render();
      return;
    }
    playing = true;
    animStart = performance.now();
    const tick = now => {
      if (!playing) return;
      const elapsed = (now - animStart) / 1000;
      const cycle = (1 - Math.cos(elapsed * 1.1)) * 0.5;
      for (const k of animParams) {
        const p = scene.params[k];
        const raw = p.min + (p.max - p.min) * cycle;
        values[k] = Number((Math.round((raw - p.min) / p.step) * p.step + p.min).toFixed(6));
      }
      render();
      rafId = requestAnimationFrame(tick);
    };
    render();
    rafId = requestAnimationFrame(tick);
  }

  function tweenTo(targetSet) {
    if (tweenRaf) cancelAnimationFrame(tweenRaf);
    const startVals = { ...values };
    const keys = Object.keys(targetSet);
    if (keys.length === 0) return;
    const t0 = performance.now();
    const dur = 380;
    const step = now => {
      const p = Math.min(1, (now - t0) / dur);
      const ease = 1 - Math.pow(1 - p, 3);
      for (const k of keys) {
        values[k] = p >= 1 ? targetSet[k] : startVals[k] + (targetSet[k] - startVals[k]) * ease;
      }
      render();
      if (p < 1) tweenRaf = requestAnimationFrame(step);
    };
    tweenRaf = requestAnimationFrame(step);
  }

  playBtn.addEventListener('click', () => {
    if (playing) { stopPlay(); render(); }
    else startPlay();
  });

  resetBtn.addEventListener('click', () => {
    stopPlay();
    for (const [k, v] of Object.entries(defaults)) values[k] = v;
    stepIdx = scene.steps.length > 0 ? 0 : -1;
    quizChoice = -1;
    render();
  });

  langBtn.addEventListener('click', () => {
    lang = lang === 'en' ? 'zh' : 'en';
    if (opts.onLangChange) opts.onLangChange(lang);
    render();
  });

  shareBtn.addEventListener('click', () => {
    if (opts.onShare) {
      opts.onShare({ values: { ...values }, lang, stepIdx });
      const t = MS_I18N[lang];
      shareBtn.textContent = t.copied;
      setTimeout(() => { shareBtn.textContent = MS_I18N[lang].share; }, 1400);
    }
  });

  dlBtn.addEventListener('click', () => {
    if (opts.onDownload) opts.onDownload(scene, lang);
  });

  if (scene.steps.length > 0) {
    if (stepIdx < 0) stepIdx = 0;
    stepsBox.hidden = false;
    stepPrev.addEventListener('click', () => {
      stopPlay();
      stepIdx = Math.max(0, stepIdx - 1);
      if (scene.steps[stepIdx].set) tweenTo(scene.steps[stepIdx].set);
      render();
    });
    stepNext.addEventListener('click', () => {
      stopPlay();
      stepIdx = Math.min(scene.steps.length - 1, stepIdx + 1);
      if (scene.steps[stepIdx].set) tweenTo(scene.steps[stepIdx].set);
      render();
    });
  }

  if (scene.component.why && (scene.component.why.en || scene.component.why.zh)) {
    whyBtn.hidden = false;
    whyBtn.addEventListener('click', () => {
      showWhy = !showWhy;
      render();
    });
  }

  if (scene.quiz) {
    quizBox.hidden = false;
  }

  function render() {
    const t = MS_I18N[lang] || MS_I18N.en;
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    titleEl.textContent = msPickText(scene.title, lang);
    leadEl.textContent = msPickText(scene.description, lang);
    playBtn.textContent = playing ? t.pause : t.play;
    resetBtn.textContent = t.reset;
    langBtn.textContent = t.langSwitch;
    if (shareBtn.textContent !== t.copied) shareBtn.textContent = t.share;
    dlBtn.textContent = t.download;

    for (const [name, s] of Object.entries(sliders)) {
      const p = s.def;
      const pct = ((values[name] - p.min) / (p.max - p.min)) * 100;
      s.input.value = String(values[name]);
      s.input.style.setProperty('--p', pct.toFixed(2) + '%');
      s.lblEl.textContent = msPickText(p.label, lang) + ' =';
      s.valEl.textContent = Number.isInteger(p.step) ? String(Math.round(values[name])) : formatMeasure(values[name]);
    }

    if (scene.steps.length > 0 && stepIdx >= 0) {
      stepsTitle.textContent = t.stepsTitle;
      stepsCount.textContent = `${stepIdx + 1} / ${scene.steps.length}`;
      stepPrev.textContent = t.prevStep;
      stepNext.textContent = t.nextStep;
      stepPrev.disabled = stepIdx === 0;
      stepNext.disabled = stepIdx === scene.steps.length - 1;
      stepsBody.textContent = msPickText(scene.steps[stepIdx].text, lang);
    }

    if (!whyBtn.hidden) {
      whyBtn.textContent = showWhy ? t.hideWhy : t.why;
      whyBox.hidden = !showWhy;
      whyBox.textContent = msPickText(scene.component.why, lang);
    }

    if (scene.quiz) {
      quizTitle.textContent = t.quizTitle;
      quizQ.textContent = msPickText(scene.quiz.question, lang);
      quizChoices.innerHTML = '';
      scene.quiz.choices.forEach((ch, idx) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'button outline ms-choice' + (quizChoice === idx ? (idx === scene.quiz.answer ? ' is-right' : ' is-wrong') : '');
        b.textContent = msPickText(ch, lang);
        b.addEventListener('click', () => { quizChoice = idx; render(); });
        quizChoices.appendChild(b);
      });
      if (quizChoice >= 0) {
        quizFb.hidden = false;
        const ok = quizChoice === scene.quiz.answer;
        const ex = msPickText(scene.quiz.explain, lang);
        quizFb.textContent = (ok ? t.correct : t.tryAgain) + (ex ? ' ' + ex : '');
        quizFb.className = 'ms-quiz-fb ' + (ok ? 'ok' : 'bad');
      } else {
        quizFb.hidden = true;
      }
    }

    if (compInstance) {
      compInstance.render({ scope: { ...values }, lang, t });
    }
  }

  render();
  window.addEventListener('resize', render);

  return {
    render,
    setParam,
    getState: () => ({ values: { ...values }, lang, stepIdx }),
    destroy: () => { stopPlay(); window.removeEventListener('resize', render); }
  };
}

// --- src/ui/export.mjs ---
// Browser-side standalone offline HTML exporter + public window.MathScene entry.





function exportStandaloneHTML(rawScene, lang = 'en') {
  const styleEl = document.getElementById('ms-style');
  const runtimeEl = document.getElementById('ms-runtime');
  const css = styleEl ? styleEl.textContent : '';
  const js = runtimeEl ? runtimeEl.textContent : '';
  const title = msPickText(rawScene.title, lang) || 'MathScene';
  const safeJson = JSON.stringify(rawScene).replace(/<\//g, '<\\/');
  const safeTitle = String(title).replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return [
    '<!doctype html>',
    `<html lang="${lang === 'zh' ? 'zh-CN' : 'en'}">`,
    '<head>',
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width,initial-scale=1">',
    `  <title>${safeTitle} — MathScene</title>`,
    `  <style id="ms-style">${css}</style>`,
    '</head>',
    '<body>',
    '  <main class="wrap"><div id="ms-root"></div></main>',
    '  <script id="ms-scene" type="application/json">' + safeJson + '</scr' + 'ipt>',
    '  <script id="ms-runtime">' + js + '</scr' + 'ipt>',
    '  <script>',
    '    (function(){',
    '      var s = JSON.parse(document.getElementById("ms-scene").textContent);',
    `      window.MathScene.mount(document.getElementById("ms-root"), s, { lang: ${JSON.stringify(lang)} });`,
    '    })();',
    '  </scr' + 'ipt>',
    '</body>',
    '</html>'
  ].join('\n') + '\n';
}

if (typeof window !== 'undefined') {
  window.MathScene = {
    mount: mountMathScene,
    validate: validateScene,
    I18N: MS_I18N,
    pickText: msPickText,
    exportStandaloneHTML,
    COMPONENTS: MS_COMPONENTS
  };
}
})();
