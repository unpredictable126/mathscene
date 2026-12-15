# MathScene

**AI writes the scene, code does the math.**

Verified interactive math visuals that any AI can generate — zero hallucinations, zero API keys, zero build tools at runtime, works offline in a single HTML file.

[Live Demo](https://unpredictable126.github.io/mathscene/) · [Playground](https://unpredictable126.github.io/mathscene/playground.html) · [简体中文](README.zh-CN.md)

![MathScene Demo](docs/assets/demo.gif)

---

## Why not just ask ChatGPT to draw it?

| Feature | Ad-hoc AI HTML / Canvas | **MathScene** |
|---|---|---|
| **Mathematical accuracy** | LLM guesses coordinates & derivatives (often wrong or out of sync) | Deterministic Pratt parser, symbolic differentiation, and numerical analysis |
| **Reproducibility** | Different layout & bugs every prompt | Strict `mathscene: 1` JSON schema with path-level error hints |
| **Offline & single-file** | Often relies on external CDNs (Tailwind/KaTeX/Three.js) | Pure SVG + inline JS/CSS — double-click `out.html` offline |
| **Works with any AI** | Locked to one chat UI | Any AI (ChatGPT, Claude, Codex, Gemini) outputs JSON for Playground or CLI |
| **Pedagogy built in** | Raw code dump | Guided steps, parameter animation, "Why?" derivation, and self-check quiz |

---

## Quick Starts

### 1. Playground (Browser — Zero Setup)
1. Open the [MathScene Playground](https://unpredictable126.github.io/mathscene/playground.html).
2. Click **Copy AI Prompt** and paste it into ChatGPT, Claude, or Gemini with your math topic.
3. Paste the returned JSON into the Playground to validate, preview live, share via URL, or **Download Standalone HTML**.

### 2. Agent Skill (Claude Code, Codex, Gemini CLI, Antigravity)
Copy `skills/mathscene/` into your agent's skills directory (e.g., `~/.claude/skills/mathscene/` or `~/.codex/skills/mathscene/`). Then ask your agent:
> *"Use mathscene to create an interactive visualization of why x³ has f′(0)=0 without an extremum."*

### 3. CLI
```bash
node cli/validate.mjs examples/stationary-points.json
node cli/render.mjs examples/stationary-points.json -o out.html
```

---

## Interactive Gallery

| Topic | Component | Preview | Try It |
|---|---|---|---|
| **Stationary Points & Extrema** | `tangent` | <img src="docs/assets/thumbs/stationary-points.png" width="220" alt="Stationary Points"> | [Live](https://unpredictable126.github.io/mathscene/scene.html#ex=stationary-points) · [JSON](examples/stationary-points.json) |
| **Continuity vs. Differentiability** | `secant` | <img src="docs/assets/thumbs/differentiability.png" width="220" alt="Differentiability"> | [Live](https://unpredictable126.github.io/mathscene/scene.html#ex=differentiability) · [JSON](examples/differentiability.json) |
| **Riemann Sums & Integrals** | `riemann` | <img src="docs/assets/thumbs/riemann-sum.png" width="220" alt="Riemann Sum"> | [Live](https://unpredictable126.github.io/mathscene/scene.html#ex=riemann-sum) · [JSON](examples/riemann-sum.json) |
| **Taylor Series Approximation** | `taylor` | <img src="docs/assets/thumbs/taylor-sine.png" width="220" alt="Taylor Sine"> | [Live](https://unpredictable126.github.io/mathscene/scene.html#ex=taylor-sine) · [JSON](examples/taylor-sine.json) |
| **Unit Circle & Trig Waves** | `unitCircle` | <img src="docs/assets/thumbs/unit-circle.png" width="220" alt="Unit Circle"> | [Live](https://unpredictable126.github.io/mathscene/scene.html#ex=unit-circle) · [JSON](examples/unit-circle.json) |
| **Epsilon-Delta Limits** | `epsilonDelta` | <img src="docs/assets/thumbs/epsilon-delta.png" width="220" alt="Epsilon Delta"> | [Live](https://unpredictable126.github.io/mathscene/scene.html#ex=epsilon-delta) · [JSON](examples/epsilon-delta.json) |
| **2D Linear Transformations** | `linearMap` | <img src="docs/assets/thumbs/linear-map.png" width="220" alt="Linear Map"> | [Live](https://unpredictable126.github.io/mathscene/scene.html#ex=linear-map) · [JSON](examples/linear-map.json) |
| **Central Limit Theorem** | `clt` | <img src="docs/assets/thumbs/central-limit.png" width="220" alt="Central Limit"> | [Live](https://unpredictable126.github.io/mathscene/scene.html#ex=central-limit) · [JSON](examples/central-limit.json) |

---

## Scene JSON Snippet

```json
{
  "mathscene": 1,
  "title": { "en": "Stationary Points & Extrema", "zh": "驻点与极值" },
  "params": {
    "a": { "min": -1, "max": 1, "step": 0.01, "value": -0.7, "label": "x", "animate": true }
  },
  "component": {
    "type": "tangent",
    "fn": ["x^2", "x^3"],
    "at": "a"
  }
}
```

## Components

- **`tangent`**: Side-by-side curves, live tangent line, slope readout, and derivative sign bar with double-root & corner detection.
- **`secant`**: `f(x₀ ± h)` height vs. slope comparison, computing one-sided derivatives by limit at `h = 0` (never `0/0`).
- **`riemann`**: Left, Right, Midpoint, and Trapezoid rules with Simpson reference integral and absolute error.
- **`taylor`**: Symbolic Taylor polynomial `Pₙ(x)` up to order 20 and probe-point error.
- **`unitCircle`**: Equal-aspect unit circle synced with sine/cosine wave strip and `π`-tick labels.
- **`epsilonDelta`**: `L ± ε` band, bisected maximum valid `δ`, and open-circle hole detection.
- **`linearMap`**: Transformed coordinate grid, basis vectors `î′`/`ĵ′`, determinant area, and real eigenvectors.
- **`clt`**: Seeded deterministic sample-means histogram with Normal PDF overlay.

## Roadmap

- More math components (polar curves, slope fields / ODEs, Fourier series, 2D vectors).
- Embeddable `<math-scene>` web component.
- Community-contributed example packs.

## Contributing

Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for how to add a new component or example.

## License

[MIT](LICENSE) © MathScene contributors
