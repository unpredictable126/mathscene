# MathScene Development & Agent Guidelines

## Environment Notes (Windows)
- `node` may not be on the default system PATH in Codex sessions. If `node` is not found, use:
  - Node binary: `C:\Users\fengz\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe`
  - Playwright/Sharp `NODE_PATH`: `C:\Users\fengz\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\node_modules`
  - Chrome binary: `C:\Program Files\Google\Chrome\Application\chrome.exe`

## Build & Test Commands
```powershell
node build.mjs
node --test tests/*.test.mjs
node tests/browser.cjs
node tests/thumbs.cjs   # regenerate gallery thumbnails
node tests/gif.cjs      # regenerate docs/assets/demo.gif
```

## Architecture & Conventions
1. **Edit `src/` and `examples/`, never `dist/` or `docs/` by hand.** Always run `node build.mjs` after editing `src/`, `examples/`, or `prompts/`, and verify `git diff --exit-code docs dist` is clean after a rebuild.
2. **Single-file IIFE bundling**: `build.mjs` strips single-line `import ... from '...';` and `export ` keywords and concatenates `MODULE_ORDER` into one IIFE exposing `window.MathScene`.
   - Every top-level identifier across `src/` MUST be unique to avoid shadowing.
   - Keep `import` statements on single lines (or standard multi-line `from '...'` matched by `build.mjs`).
3. **Zero runtime dependencies & zero `eval`**: Never use `eval()`, `new Function()`, or external `<script src>` / `@import` in generated HTML pages. All output pages must work offline via `file://`.
4. **Records**: Append progress updates to `HANDOFF.md` (do not overwrite history) and keep `PLAN.md` checklist up to date.
