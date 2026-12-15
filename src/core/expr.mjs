// Safe mathematical expression parser, evaluator, symbolic differentiator, and pretty-printer.
// No eval or new Function is ever used at runtime.

export const EXPR_FUNCTIONS = Object.freeze({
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

export const EXPR_CONSTANTS = Object.freeze({
  pi: Math.PI,
  e: Math.E
});

const EXPR_FUNC_NAMES = Object.keys(EXPR_FUNCTIONS);
const EXPR_CONST_NAMES = Object.keys(EXPR_CONSTANTS);

export class ExprError extends Error {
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

export function parseExpr(src, options = {}) {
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

export function evalAst(node, scope = {}) {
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

export function astHasVar(node, name = 'x') {
  switch (node.type) {
    case 'var': return node.name === name;
    case 'unary': case 'call': return astHasVar(node.arg, name);
    case 'bin': return astHasVar(node.left, name) || astHasVar(node.right, name);
    default: return false;
  }
}

export function astParams(node, out = new Set()) {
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

export function simplifyAst(node) {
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

export function diffAst(node, wrt = 'x') {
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

export function collectNondiffTargets(node, out = []) {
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

export function astToHTML(node, parentPrec = 0) {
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

export function compileExpr(src, options = {}) {
  const ast = parseExpr(src, options);
  return {
    src,
    ast,
    eval: (scope) => evalAst(ast, scope),
    derivative: (wrt = 'x') => diffAst(ast, wrt),
    html: () => astToHTML(ast)
  };
}
