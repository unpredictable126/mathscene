# Contributing to MathScene

Thank you for your interest in contributing to MathScene!

## Development Setup

MathScene has **zero runtime or build dependencies** and requires only Node.js >= 20.

```bash
# Build dist/ and docs/
node build.mjs

# Run unit tests
node --test tests/*.test.mjs

# Run Playwright browser tests (requires Playwright + Chrome/Edge)
node tests/browser.cjs
```

## Adding a New Example

1. Create `examples/<slug>.json` following `skills/mathscene/references/scene-format.md`.
2. Include bilingual `en` and `zh` text, `steps`, and a `quiz`.
3. Validate it: `node cli/validate.mjs examples/<slug>.json`.
4. Run `node build.mjs` and `node tests/thumbs.cjs` to rebuild `docs/` and generate its thumbnail.

## Adding a New Component

1. Create `src/components/<name>.mjs` and register it on `MS_COMPONENTS.<name>`.
   - Ensure all top-level identifiers across `src/` are unique (the bundler concatenates modules into a single IIFE).
   - Never use `eval` or `new Function` at runtime.
   - Cache static backdrop/curve SVG layers keyed only on dimensions, view, language, and parameters actually referenced by `fn` (`astParams`).
2. Add the module path to `MODULE_ORDER` in `build.mjs`.
3. Add validation rules in `src/core/schema.mjs` and update `schema/scene.schema.json`.
4. Add unit tests in `tests/` and an example in `examples/`.
5. Run `node build.mjs && node --test tests/*.test.mjs && node tests/browser.cjs`.
