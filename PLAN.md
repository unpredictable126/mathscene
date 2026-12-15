# MathScene Project Plan

**Goal**: Open-source math-only visualization engine ("AI writes the scene, code does the math") ready for GitHub Stars and GitHub Pages.

## Architecture
- `src/core/expr.mjs` — Pratt parser, implicit multiplication, whitelist functions/constants, symbolic differentiation, simplification, HTML pretty-printer.
- `src/core/analysis.mjs` — root finding (+ double roots), critical point classification by `f'` sign, one-sided limits, Simpson integration, Riemann sums, Taylor coefficients, `ε-δ` bisection, seeded CLT.
- `src/core/schema.mjs` — strict `mathscene: 1` validator with path + typo suggestions.
- `src/render/svg.mjs` + `src/components/*.mjs` — 8 deterministic SVG components.
- `src/ui/` + `src/pages/` — Gallery, Viewer, Playground, Standalone HTML exporter.
- `cli/` — `validate.mjs` and `render.mjs`.
- `skills/mathscene/` + `prompts/` — Agent Skill and copyable chat prompts.

## Checklist
- [x] Core engine (`expr`, `analysis`, `schema`) + 16 unit tests
- [x] SVG renderer, viewer, `tangent` & `secant` components + Checkpoint 1
- [x] Remaining 6 components (`riemann`, `taylor`, `unitCircle`, `epsilonDelta`, `linearMap`, `clt`) + 8 bilingual examples
- [x] Gallery, Playground, CLI, JSON Schema, 20 unit tests + Playwright `browser.cjs` + Checkpoint 2 polish
- [x] Agent Skill, Chat Prompts, `README.md`, `README.zh-CN.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `AGENTS.md`, CI workflow, `demo.gif`
- [ ] Checkpoint 3 review
- [ ] Install `gh`, user auth, push to GitHub, enable Pages, verify live URL
