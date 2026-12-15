# Changelog

## v0.1.0 (2026-12-15)

Initial release of **MathScene** — verified interactive math visuals that any AI can generate.

### Added
- **Core Math Engine** (`src/core/expr.mjs`, `src/core/analysis.mjs`, `src/core/schema.mjs`):
  - Zero-dependency Pratt parser with implicit multiplication, whitelist functions/constants, symbolic differentiation, simplification, and pretty HTML formatting.
  - Deterministic analysis: root finding (including double-root golden-section refinement), critical point classification by `f'` sign, one-sided derivative limits, Simpson reference integration, Taylor coefficients, `ε-δ` search, and seeded `mulberry32` CLT sampling.
  - Strict `mathscene: 1` validator with path-level error messages and Levenshtein typo hints.
- **8 Interactive Components & Bilingual Examples**:
  - `tangent` (`stationary-points`), `secant` (`differentiability`), `riemann` (`riemann-sum`), `taylor` (`taylor-sine`), `unitCircle` (`unit-circle`), `epsilonDelta` (`epsilon-delta`), `linearMap` (`linear-map`), `clt` (`central-limit`).
- **Pages & CLI**:
  - Gallery (`docs/index.html`), Viewer (`docs/scene.html`), Playground (`docs/playground.html`), and 8 standalone offline HTML examples (`docs/examples/*.html`).
  - CLI tools: `cli/validate.mjs` and `cli/render.mjs`.
- **AI Integration**:
  - Agent Skill (`skills/mathscene/SKILL.md` + `references/scene-format.md`).
  - Copyable chat prompts (`prompts/chat-prompt.en.md`, `prompts/chat-prompt.zh.md`).
