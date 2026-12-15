import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { validateScene, COMPONENT_TYPES } from '../src/core/schema.mjs';

test('schema: rejects unknown keys, bad expressions, out-of-range params with path', () => {
  const bad = {
    mathscene: 1,
    title: 'Test',
    extraKey: 123,
    params: { a: { min: 1, max: -1, value: 0 } },
    component: { type: 'tangent', fn: 'sinn(x)', at: 'missingParam' }
  };
  const res = validateScene(bad);
  assert.equal(res.ok, false);
  const paths = res.errors.map(e => e.path);
  assert.ok(paths.includes('extraKey'));
  assert.ok(paths.includes('params.a.max'));
  assert.ok(paths.includes('component.fn'));
  assert.ok(paths.includes('component.at'));
  const fnErr = res.errors.find(e => e.path === 'component.fn');
  assert.ok(fnErr.message.includes('sin'));
});

test('schema: validates minimal tangent scene', () => {
  const good = {
    mathscene: 1,
    title: { en: 'Parabola', zh: '抛物线' },
    params: { a: { min: -2, max: 2, step: 0.1, value: 1 } },
    component: { type: 'tangent', fn: 'x^2', at: 'a' }
  };
  const res = validateScene(good);
  assert.equal(res.ok, true, JSON.stringify(res.errors));
  assert.equal(res.scene.lang, 'en');
  assert.equal(res.scene.component.fns.length, 1);
});

test('schema: all 8 examples are valid and schema.json enum is in sync', async () => {
  const files = (await readdir('examples')).filter(f => f.endsWith('.json'));
  assert.equal(files.length, 8);
  for (const f of files) {
    const raw = JSON.parse(await readFile(`examples/${f}`, 'utf8'));
    const res = validateScene(raw);
    assert.equal(res.ok, true, `${f}: ${JSON.stringify(res.errors)}`);
  }
  const jsonSchema = JSON.parse(await readFile('schema/scene.schema.json', 'utf8'));
  assert.deepEqual(jsonSchema.properties.component.properties.type.enum, [...COMPONENT_TYPES]);
});
