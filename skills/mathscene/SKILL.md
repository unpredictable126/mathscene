---
name: mathscene
description: Generate verified interactive math visualizations as standalone offline HTML files using MathScene. Use whenever the user asks to visualize, plot, or explain a math concept interactively (derivatives, tangents, limits, Riemann sums, Taylor series, unit circle, 2D linear transformations, Central Limit Theorem).
---

# MathScene Agent Skill

MathScene separates **pedagogical scene design** (which you write as a strict JSON file) from **mathematical computation and SVG rendering** (which MathScene's deterministic engine executes).

**Hard rules:**
1. **Never** hand-write HTML, `<svg>`, `<canvas>`, or plotting JavaScript.
2. **Never** invent or approximate numerical results in explanatory text — refer to what the computed readouts show.
3. Always validate and compile your JSON scene with the MathScene CLI.

## Workflow

1. Read [references/scene-format.md](references/scene-format.md) to pick the right `component.type` (`tangent`, `secant`, `riemann`, `taylor`, `unitCircle`, `epsilonDelta`, `linearMap`, `clt`) and check required fields.
2. Write a `.json` file following the v1 schema (include bilingual `en` / `zh` text if appropriate, `steps`, and a `quiz`).
3. Render it to a self-contained offline HTML file:
   ```bash
   node <mathscene-repo>/cli/render.mjs scene.json -o out.html
   ```
4. If `render.mjs` reports validation errors (with exact JSON paths and typo hints), fix the JSON and re-run until it exits `0`.
5. Deliver `out.html` (or open it in a browser). It works offline with zero external dependencies or API keys.

## Installing This Skill

Copy the `skills/mathscene/` directory into your agent's skills folder:
- **Claude Code**: `~/.claude/skills/mathscene/` (or `.claude/skills/mathscene/` in a project)
- **Codex / OpenAI Agents**: `~/.codex/skills/mathscene/`
- **Gemini CLI / Antigravity**: `~/.gemini/skills/mathscene/` (or `.agents/skills/mathscene/`)
