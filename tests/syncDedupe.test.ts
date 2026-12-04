import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncPayloadKey, pushedKeyFor, isPushAccepted, isUnchangedSyncWrite } from '../src/lib/syncDedupe.ts';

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

test('pushedKeyFor: same payload, different user gives different key', () => {
  const k = syncPayloadKey(base());
  assert.notEqual(pushedKeyFor('alice', k), pushedKeyFor('bob', k));
});

test('pushedKeyFor: same user and payload gives the same key', () => {
  const k = syncPayloadKey(base());
  assert.equal(pushedKeyFor('alice', k), pushedKeyFor('alice', k));
});

test('isPushAccepted: res.ok false is rejected', () => {
  assert.equal(isPushAccepted(false, { ok: true }), false);
});

test('isPushAccepted: localOnly true is rejected', () => {
  assert.equal(isPushAccepted(true, { ok: true, localOnly: true }), false);
});

test('isPushAccepted: null or non-object body is rejected', () => {
  assert.equal(isPushAccepted(true, null), false);
  assert.equal(isPushAccepted(true, 'ok'), false);
  assert.equal(isPushAccepted(true, 1), false);
});

test('isPushAccepted: { ok: true } is accepted', () => {
  assert.equal(isPushAccepted(true, { ok: true }), true);
});

test('isPushAccepted: { ok: true, unchanged: true } is accepted', () => {
  assert.equal(isPushAccepted(true, { ok: true, unchanged: true }), true);
});

test('isUnchangedSyncWrite: only updatedAt differs -> true', () => {
  assert.equal(isUnchangedSyncWrite(base(), { ...base(), updatedAt: 999 }), true);
});

test('isUnchangedSyncWrite: top-level key order differs -> true', () => {
  const b = base();
  const reordered = {
    updatedAt: 5,
    lastDeletedAt: b.lastDeletedAt,
    geminiKey: b.geminiKey,
    userNotes: b.userNotes,
    capturedIds: b.capturedIds,
    vocabList: b.vocabList,
    articles: b.articles,
  };
  assert.equal(isUnchangedSyncWrite(b, reordered), true);
});

test('isUnchangedSyncWrite: any field content differs -> false', () => {
  assert.equal(isUnchangedSyncWrite(base(), { ...base(), geminiKey: 'other' }), false);
  assert.equal(isUnchangedSyncWrite(base(), { ...base(), vocabList: [{ word: 'pear' }] }), false);
  assert.equal(isUnchangedSyncWrite(base(), { ...base(), lastDeletedAt: 101 }), false);
});

test('isUnchangedSyncWrite: added or removed field -> false', () => {
  const { geminiKey: _g, ...without } = base();
  assert.equal(isUnchangedSyncWrite(base(), without), false);
  assert.equal(isUnchangedSyncWrite(without, base()), false);
});

test('isUnchangedSyncWrite: stored undefined / null / non-object -> false', () => {
  assert.equal(isUnchangedSyncWrite(undefined, base()), false);
  assert.equal(isUnchangedSyncWrite(null, base()), false);
  assert.equal(isUnchangedSyncWrite('x', base()), false);
});

test('isUnchangedSyncWrite: incoming non-object -> false', () => {
  assert.equal(isUnchangedSyncWrite(base(), null), false);
  assert.equal(isUnchangedSyncWrite(base(), undefined), false);
});
