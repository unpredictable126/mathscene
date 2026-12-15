# MathScene v1 Scene Format Reference

Every scene is a JSON object with `"mathscene": 1`, `"title"`, `"component"`, and optional `"description"`, `"lang"`, `"view"`, `"params"`, `"steps"`, `"quiz"`.

All text fields accept either a plain string `"..."` or `{"en": "...", "zh": "..."}`.

## Supported Expressions
- Operators: `+`, `-`, `*`, `/`, `^` (right-associative, `-x^2` = `-(x^2)`), implicit multiplication (`3x`, `2sin(x)`).
- Functions: `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `sinh`, `cosh`, `tanh`, `exp`, `ln`, `log` (base 10), `sqrt`, `abs`, `sign`.
- Constants: `pi`, `e`.
- Variables: `x` (in `fn` fields) and any declared `params` keys.

## Components & Minimal Examples

### 1. `tangent`
Curve(s), tangent line, slope readout, and derivative sign bar with auto-detected extrema.
- `fn`: string or array of 1–2 expression strings
- `at`: number, param name, or param expression
- `why` (optional): derivation text
```json
{
  "mathscene": 1,
  "title": "Tangent & Extrema",
  "params": { "a": { "min": -2, "max": 2, "step": 0.01, "value": 0.5, "animate": true } },
  "component": { "type": "tangent", "fn": ["x^2", "x^3 - 3x"], "at": "a" }
}
```

### 2. `secant`
Compares `f(x0 ± h)` heights and secant slopes; computes one-sided derivatives by limit at `h = 0`.
- `fn`: string or array of 1–2 expression strings
- `x0` (optional, default `0`), `h`, `view` (`"height"` | `"slope"`)
```json
{
  "mathscene": 1,
  "title": "Differentiability",
  "params": { "h": { "min": 0, "max": 1, "step": 0.01, "value": 0.5 } },
  "component": { "type": "secant", "fn": ["x^2", "abs(x)"], "x0": 0, "h": "h", "view": "slope" }
}
```

### 3. `riemann`
Rectangles/trapezoids, Riemann sum, Simpson reference integral, and error.
- `fn`, `from`, `to`, `n`, `method` (`"left"` | `"right"` | `"mid"` | `"trapezoid"`)
```json
{
  "mathscene": 1,
  "title": "Riemann Sum",
  "params": { "n": { "min": 1, "max": 50, "step": 1, "value": 8 } },
  "component": { "type": "riemann", "fn": "x^2", "from": 0, "to": 2, "n": "n", "method": "mid" }
}
```

### 4. `taylor`
Symbolic Taylor polynomial `P_n(x)` up to order 20 and error at `probe`.
- `fn`, `center` (default `0`), `order`, `probe` (default `1`)
```json
{
  "mathscene": 1,
  "title": "Taylor Series",
  "params": { "n": { "min": 1, "max": 15, "step": 1, "value": 5 } },
  "component": { "type": "taylor", "fn": "exp(x)", "center": 0, "order": "n", "probe": 1.5 }
}
```

### 5. `unitCircle`
Unit circle synced with trig wave strip.
- `angle`: radians (number or param)
- `show`: subset of `["sin", "cos", "tan"]`
```json
{
  "mathscene": 1,
  "title": "Unit Circle",
  "params": { "theta": { "min": 0, "max": 6.28, "step": 0.02, "value": 1.0 } },
  "component": { "type": "unitCircle", "angle": "theta", "show": ["sin", "cos"] }
}
```

### 6. `epsilonDelta`
`L ± ε` band, auto-computed largest valid `δ`, and open-circle hole detection.
- `fn`, `at`, `limit` (optional — computed numerically if omitted), `epsilon`
```json
{
  "mathscene": 1,
  "title": "Epsilon-Delta",
  "params": { "eps": { "min": 0.05, "max": 1, "step": 0.01, "value": 0.4 } },
  "component": { "type": "epsilonDelta", "fn": "(x^2-1)/(x-1)", "at": 1, "epsilon": "eps" }
}
```

### 7. `linearMap`
2×2 matrix grid transformation, unit square area (`det`), and real eigenvectors.
- `matrix`: `[[a, b], [c, d]]` (numbers or param expressions)
```json
{
  "mathscene": 1,
  "title": "Linear Map",
  "params": { "b": { "min": -2, "max": 2, "step": 0.05, "value": 1 } },
  "component": { "type": "linearMap", "matrix": [[1, "b"], [0, 1]] }
}
```

### 8. `clt`
Seeded Central Limit Theorem histogram + Normal PDF overlay.
- `distribution`: `"uniform"` | `"exponential"` | `"bernoulli"` | `"dice"`
- `n`, `samples` (default `2000`), `seed` (default `42`)
```json
{
  "mathscene": 1,
  "title": "CLT",
  "params": { "n": { "min": 1, "max": 30, "step": 1, "value": 5 } },
  "component": { "type": "clt", "distribution": "dice", "n": "n", "samples": 2000, "seed": 42 }
}
```
