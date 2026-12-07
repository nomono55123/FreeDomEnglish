import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveResumePosition } from '../src/lib/resumePosition.ts';

const articles = [
  { id: 'art-1', sentences: ['a', 'b', 'c'] },
  { id: 'art-2', sentences: ['a', 'b', 'c', 'd', 'e'] },
  { id: 'art-empty', sentences: [] },
];

test('resolveResumePosition restores a saved article and sentence', () => {
  assert.deepEqual(resolveResumePosition({ articleId: 'art-2', index: 3 }, articles), {
    articleId: 'art-2',
    index: 3,
  });
});

test('resolveResumePosition returns null when the saved article no longer exists', () => {
  assert.equal(resolveResumePosition({ articleId: 'art-deleted', index: 1 }, articles), null);
  assert.equal(resolveResumePosition({ articleId: 'art-1', index: 1 }, []), null);
});

test('resolveResumePosition clamps an index past the last sentence', () => {
  assert.equal(resolveResumePosition({ articleId: 'art-1', index: 3 }, articles)?.index, 2);
  assert.equal(resolveResumePosition({ articleId: 'art-1', index: 999 }, articles)?.index, 2);
});

test('resolveResumePosition clamps negative and non-integer indexes', () => {
  const indexFor = (index: number) =>
    resolveResumePosition({ articleId: 'art-2', index }, articles)?.index;
  assert.equal(indexFor(-1), 0);
  assert.equal(indexFor(-2.5), 0);
  assert.equal(indexFor(2.7), 2);
  assert.equal(indexFor(4.5), 4);
  assert.equal(indexFor(Number.NaN), 0);
});

test('resolveResumePosition returns null for unparsed JSON, non-objects and wrong field types', () => {
  const bad: unknown[] = [
    '{bad json',
    '{"articleId":"art-1","index":1}',
    null,
    undefined,
    42,
    true,
    [],
    {},
    { articleId: 'art-1' },
    { index: 1 },
    { articleId: 1, index: 1 },
    { articleId: 'art-1', index: '1' },
    { articleId: 'art-1', index: null },
  ];
  for (const saved of bad) {
    assert.equal(resolveResumePosition(saved, articles), null, JSON.stringify(saved));
  }
});

test('resolveResumePosition returns index 0 for an article with no sentences', () => {
  assert.deepEqual(resolveResumePosition({ articleId: 'art-empty', index: 5 }, articles), {
    articleId: 'art-empty',
    index: 0,
  });
});
