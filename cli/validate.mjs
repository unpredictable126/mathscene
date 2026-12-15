#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { validateScene } from '../src/core/schema.mjs';

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('Usage: node cli/validate.mjs <scene.json> [...]');
  process.exit(1);
}

let hasError = false;
for (const file of files) {
  let raw;
  try {
    raw = JSON.parse(await readFile(file, 'utf8'));
  } catch (err) {
    console.error(`${file}: invalid JSON — ${err.message}`);
    hasError = true;
    continue;
  }
  const res = validateScene(raw);
  if (!res.ok) {
    hasError = true;
    console.error(`${file}: ${res.errors.length} validation error(s):`);
    for (const e of res.errors) {
      console.error(`  - ${e.path || 'root'}: ${e.message}`);
    }
  } else {
    console.log(`${file}: OK`);
  }
}

if (hasError) process.exit(1);
