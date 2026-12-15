// Strict scene v1 validator & normalizer with path-level error messages and suggestions.

import { parseExpr, ExprError, EXPR_FUNCTIONS, EXPR_CONSTANTS } from './expr.mjs';

export const COMPONENT_TYPES = Object.freeze([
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

export function validateScene(raw) {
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
