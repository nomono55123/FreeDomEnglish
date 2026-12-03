import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sortArticles,
  pruneExpiredUnstarredArticles,
  getRemainingDays,
} from '../src/lib/articleSort.ts';

const DAY = 86_400_000;

test('sortArticles sorts newest first and oldest first reliably', () => {
  const items = [
    { id: 'art-1', isStarred: true },
    { id: 'art-1700000001000', isStarred: false },
    { id: 'art-1700000005000', isStarred: false, createdAt: 1700000005000 },
  ];
  assert.deepEqual(
    sortArticles(items, 'newest').map((a) => a.id),
    ['art-1700000005000', 'art-1700000001000', 'art-1']
  );
  assert.deepEqual(
    sortArticles(items, 'oldest').map((a) => a.id),
    ['art-1', 'art-1700000001000', 'art-1700000005000']
  );
});

test('pruneExpiredUnstarredArticles removes unstarred > 7 days old and keeps starred + demo', () => {
  const now = 1_800_000_000_000;
  const items = [
    { id: 'art-1', isStarred: true },
    { id: 'art-2', isStarred: false }, // built-in starter without timestamp -> kept
    { id: 'art-old-unstarred', isStarred: false, createdAt: now - 8 * DAY },
    { id: 'art-old-starred', isStarred: true, createdAt: now - 30 * DAY },
    { id: 'art-fresh-unstarred', isStarred: false, createdAt: now - 2 * DAY },
  ];
  const { kept, removed } = pruneExpiredUnstarredArticles(items, now);
  assert.deepEqual(kept.map((a) => a.id), ['art-1', 'art-2', 'art-old-starred', 'art-fresh-unstarred']);
  assert.deepEqual(removed.map((a) => a.id), ['art-old-unstarred']);
});

test('pruneExpiredUnstarredArticles keeps at least 1 newest article if all expire', () => {
  const now = 1_800_000_000_000;
  const items = [
    { id: 'art-older', isStarred: false, createdAt: now - 20 * DAY },
    { id: 'art-newer', isStarred: false, createdAt: now - 10 * DAY },
  ];
  const { kept, removed } = pruneExpiredUnstarredArticles(items, now);
  assert.deepEqual(kept.map((a) => a.id), ['art-newer']);
  assert.deepEqual(removed.map((a) => a.id), ['art-older']);
});

test('getRemainingDays returns null for starred/demo and remaining days for unstarred', () => {
  const now = 1_800_000_000_000;
  assert.equal(getRemainingDays({ id: 'art-x', isStarred: true, createdAt: now - 2 * DAY }, now), null);
  assert.equal(getRemainingDays({ id: 'art-2', isStarred: false }, now), null);
  assert.equal(getRemainingDays({ id: 'art-x', isStarred: false, createdAt: now - 2 * DAY }, now), 5);
});
