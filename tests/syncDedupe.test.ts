import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncPayloadKey } from '../src/lib/syncDedupe.ts';

const base = () => ({
  articles: [{ id: 'a1', title: 'A' }],
  vocabList: [{ word: 'apple' }],
  capturedIds: ['c1'],
  userNotes: { a1: 'note' },
  geminiKey: 'k',
  lastDeletedAt: 100,
  updatedAt: 1,
});

test('identical payloads give the same key', () => {
  assert.equal(syncPayloadKey(base()), syncPayloadKey(base()));
});

test('payloads differing only in updatedAt give the same key', () => {
  assert.equal(syncPayloadKey(base()), syncPayloadKey({ ...base(), updatedAt: 999999 }));
});

test('payload without updatedAt equals the one with it', () => {
  const { updatedAt: _u, ...rest } = base();
  assert.equal(syncPayloadKey(rest), syncPayloadKey(base()));
});

const changes: Array<[string, Record<string, unknown>]> = [
  ['articles', { articles: [{ id: 'a1', title: 'B' }] }],
  ['vocabList', { vocabList: [{ word: 'banana' }] }],
  ['capturedIds', { capturedIds: ['c1', 'c2'] }],
  ['userNotes', { userNotes: { a1: 'changed' } }],
  ['geminiKey', { geminiKey: 'other' }],
  ['lastDeletedAt', { lastDeletedAt: 101 }],
];
for (const [field, patch] of changes) {
  test(`changing ${field} gives a different key`, () => {
    assert.notEqual(syncPayloadKey(base()), syncPayloadKey({ ...base(), ...patch }));
  });
}
