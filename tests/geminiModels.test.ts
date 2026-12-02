import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GEMINI_MODELS } from '../src/lib/geminiModels.ts';

test('model list is non-empty and has no duplicates', () => {
  assert.ok(GEMINI_MODELS.length > 0);
  assert.equal(new Set(GEMINI_MODELS).size, GEMINI_MODELS.length);
});

test('every model name looks like a gemini model id', () => {
  for (const m of GEMINI_MODELS) assert.match(m, /^gemini-[\w.-]+$/);
});

test('flash-lite models come first, and the first model is a lite one', () => {
  assert.ok(GEMINI_MODELS[0].includes('flash-lite'));
  const firstNonLite = GEMINI_MODELS.findIndex((m) => !m.includes('flash-lite'));
  if (firstNonLite !== -1) {
    for (let i = firstNonLite; i < GEMINI_MODELS.length; i++) {
      assert.ok(!GEMINI_MODELS[i].includes('flash-lite'), `lite model after non-lite: ${GEMINI_MODELS[i]}`);
    }
  }
});

test('src/App.tsx has no inline gemini- model literals', () => {
  const src = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /['"]gemini-/);
});
