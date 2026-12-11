import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DAY_MS,
  computeNextSrs,
  selectSrsQuizDeck,
  resolveClozePrompt,
  resolveZhMeaningMask,
  mergeVocabCandidates,
  getQuizPoolStats,
  mergeBuiltinSrsMaps,
  countDailyDueReviews,
  type QuizCandidate,
  type BuiltinVocabEntry,
} from '../src/lib/vocabSrs.ts';

test('computeNextSrs follows 7d new, doubling capped at 180d, and 1d reset on hint/error', () => {
  const now = 1_700_000_000_000;

  // Un-tested new word answered correctly -> 7 days
  const firstPass = computeNextSrs(undefined, true, now);
  assert.equal(firstPass.isTested, true);
  assert.equal(firstPass.intervalDays, 7);
  assert.equal(firstPass.nextReviewAt, now + 7 * DAY_MS);

  // Reviewed again correctly -> 14 -> 28 -> 56 -> 112 -> 180 -> 180 days
  let latest = firstPass;
  for (const days of [14, 28, 56, 112, 180, 180]) {
    latest = computeNextSrs(latest, true, now);
    assert.equal(latest.intervalDays, days);
    assert.equal(latest.nextReviewAt, now + days * DAY_MS);
  }

  // Clicked hint (wrong) -> resets to 1 day
  const reset = computeNextSrs(latest, false, now);
  assert.equal(reset.isTested, true);
  assert.equal(reset.intervalDays, 1);
  assert.equal(reset.nextReviewAt, now + DAY_MS);

  // Correct after reset -> 1 -> 2 -> 4 -> 8 days
  const afterReset1 = computeNextSrs(reset, true, now);
  assert.equal(afterReset1.intervalDays, 2);
  const afterReset2 = computeNextSrs(afterReset1, true, now);
  assert.equal(afterReset2.intervalDays, 4);
});

test('computeNextSrs caps older long intervals at 180d on a correct review', () => {
  const now = 1_700_000_000_000;

  for (const intervalDays of [120, 150, 200]) {
    const next = computeNextSrs({ isTested: true, intervalDays }, true, now);
    assert.equal(next.intervalDays, 180, `from ${intervalDays}d`);
    assert.equal(next.nextReviewAt, now + 180 * DAY_MS);
  }
});

const makeCandidate = (
  word: string,
  opts: Partial<QuizCandidate> = {}
): QuizCandidate => ({
  key: word,
  word,
  meaning: `${word} 的中文解釋`,
  wordForms: [word],
  sentenceEn: `This sentence contains ${word} clearly.`,
  sentenceZh: `這句話清楚包含 ${word}。`,
  source: 'builtin',
  tags: ['ngsl'],
  isTested: false,
  intervalDays: 0,
  nextReviewAt: 0,
  ...opts,
});

test('selectSrsQuizDeck enforces 60% due / 40% new ratio and backfills shortages', () => {
  const now = 1_700_000_000_000;
  const fixedRng = () => 0.5;

  // 8 due review words + 8 fresh words, ask for 10 -> 6 due + 4 fresh
  const pool = [
    ...Array.from({ length: 8 }, (_, i) =>
      makeCandidate(`due${String.fromCharCode(97 + i)}`, {
        isTested: true,
        intervalDays: 1,
        nextReviewAt: now - (8 - i) * 1000,
      })
    ),
    ...Array.from({ length: 8 }, (_, i) =>
      makeCandidate(`new${String.fromCharCode(97 + i)}`)
    ),
    // Scheduled in the future -> must NOT appear
    makeCandidate('futureword', {
      isTested: true,
      intervalDays: 30,
      nextReviewAt: now + 5 * DAY_MS,
    }),
    // Invalid non-alphabetic entry -> must NOT appear
    makeCandidate('12345'),
  ];

  const deck = selectSrsQuizDeck(pool, 10, now, fixedRng);
  assert.equal(deck.length, 10);
  assert.equal(deck.filter((c) => c.isTested).length, 6);
  assert.equal(deck.filter((c) => !c.isTested).length, 4);
  assert.ok(!deck.some((c) => c.word === 'futureword'));
  assert.ok(!deck.some((c) => c.word === '12345'));

  // Only 2 due words available -> fills remaining 8 slots with fresh words
  const sparseDuePool = [
    makeCandidate('dueone', { isTested: true, nextReviewAt: now - 1000 }),
    makeCandidate('duetwo', { isTested: true, nextReviewAt: now - 500 }),
    ...Array.from({ length: 10 }, (_, i) =>
      makeCandidate(`fresh${String.fromCharCode(97 + i)}`)
    ),
  ];
  const backfilled = selectSrsQuizDeck(sparseDuePool, 10, now, fixedRng);
  assert.equal(backfilled.length, 10);
  assert.equal(backfilled.filter((c) => c.isTested).length, 2);
  assert.equal(backfilled.filter((c) => !c.isTested).length, 8);

  // Empty eligible pool -> empty deck and zero stats
  const futureOnly = [
    makeCandidate('later', { isTested: true, nextReviewAt: now + DAY_MS }),
  ];
  assert.deepEqual(selectSrsQuizDeck(futureOnly, 10, now, fixedRng), []);
  const stats = getQuizPoolStats(futureOnly, now);
  assert.equal(stats.freshCount, 0);
  assert.equal(stats.dueCount, 0);
  assert.equal(stats.scheduledFutureCount, 1);
});

test('resolveClozePrompt handles exact words, regular suffix preservation, and irregular forms', () => {
  const exact = resolveClozePrompt('school', 'Students go to school every morning.');
  assert.equal(exact.expectedWord, 'school');
  assert.equal(exact.preservedSuffix, '');
  assert.equal(exact.sentenceBefore, 'Students go to ');
  assert.equal(exact.sentenceAfter, ' every morning.');

  const regularSuffix = resolveClozePrompt(
    'accumulate',
    'This burden accumulates over time.',
    ['accumulate', 'accumulates']
  );
  assert.equal(regularSuffix.expectedWord, 'accumulate');
  assert.equal(regularSuffix.preservedSuffix, 's');
  assert.equal(regularSuffix.sentenceBefore, 'This burden ');
  assert.equal(regularSuffix.sentenceAfter, ' over time.');

  const irregular = resolveClozePrompt(
    'carry',
    'She carried the heavy box upstairs.',
    ['carry', 'carries', 'carried']
  );
  assert.equal(irregular.expectedWord, 'carried');
  assert.equal(irregular.preservedSuffix, '');
  assert.equal(irregular.baseWordHint, 'carry');
});

test('mergeVocabCandidates prioritizes user vocab in mixed mode and hydrates builtin SRS', () => {
  const userVocab = [
    {
      id: 'u1',
      word: 'abandon',
      phonetic: '/əˈbændən/',
      meaning: '使用者自訂釋義',
      sentenceEn: 'Never abandon your curiosity.',
      sentenceZh: '永遠不要放棄你的好奇心。',
      seenCount: 3,
      isTested: true,
      intervalDays: 30,
      nextReviewAt: 2000,
    },
  ];
  const ngsl: BuiltinVocabEntry[] = [
    {
      word: 'abandon',
      meaning: '放棄',
      wordForms: ['abandon', 'abandoned'],
      sentence: 'They had to abandon the car.',
      sentenceZh: '他們不得不棄車。',
      tags: ['ngsl', 'toeic'],
      source: 'builtin',
    },
    {
      word: 'resilience',
      meaning: '韌性',
      wordForms: ['resilience'],
      sentence: 'Resilience helps people recover.',
      sentenceZh: '韌性幫助人們恢復。',
      tags: ['ngsl'],
      source: 'builtin',
    },
  ];
  const builtinSrs = {
    resilience: { isTested: true, intervalDays: 60, nextReviewAt: 5000 },
  };

  const mixed = mergeVocabCandidates('mixed', userVocab, ngsl, [], builtinSrs);
  assert.equal(mixed.length, 2);
  const ab = mixed.find((c) => c.word === 'abandon')!;
  assert.equal(ab.source, 'user');
  assert.equal(ab.meaning, '使用者自訂釋義');
  assert.ok(ab.tags.includes('ngsl'));

  const res = mixed.find((c) => c.word === 'resilience')!;
  assert.equal(res.isTested, true);
  assert.equal(res.intervalDays, 60);

  const mergedSrs = mergeBuiltinSrsMaps(
    { a: { isTested: true, intervalDays: 30, nextReviewAt: 100 } },
    { a: { isTested: true, intervalDays: 60, nextReviewAt: 200 } }
  );
  assert.equal(mergedSrs.a.intervalDays, 60);
});

test('built static NGSL and TOEIC vocab JSON datasets match schema and contain valid cloze sentences', () => {
  const root = path.resolve(import.meta.dirname, '..');
  for (const fname of ['vocab_ngsl.json', 'vocab_toeic.json']) {
    const raw = fs.readFileSync(path.join(root, 'public', 'data', fname), 'utf-8');
    const items = JSON.parse(raw) as BuiltinVocabEntry[];
    assert.ok(items.length > 2000, `${fname} should have >2000 words`);
    for (const item of items.slice(0, 50)) {
      assert.match(item.word, /^[a-z]+$/);
      assert.ok(item.meaning.length > 0);
      assert.ok(item.sentence.length > 0);
      assert.ok(item.sentenceZh.length > 0);
      assert.equal(item.source, 'builtin');
      const cloze = resolveClozePrompt(item.word, item.sentence, item.wordForms);
      assert.ok(cloze.matchedInSentence, `${fname}: word "${item.word}" must match sentence "${item.sentence}"`);
    }
  }
});

import { extractTypingKeyAction } from '../src/lib/vocabSrs.ts';

test('extractTypingKeyAction prioritizes physical KeyA-Z code so OS Chinese IME does not block English spelling', () => {
  // Windows/macOS Bopomofo / Chinese IME sends key="Process" or "ㄇ" with code="KeyA"
  assert.deepEqual(extractTypingKeyAction({ code: 'KeyA', key: 'Process' }), {
    type: 'char',
    char: 'a',
  });
  assert.deepEqual(extractTypingKeyAction({ code: 'KeyS', key: 'ㄋ' }), {
    type: 'char',
    char: 's',
  });
  assert.deepEqual(extractTypingKeyAction({ code: 'Backspace', key: 'Backspace' }), {
    type: 'backspace',
  });
  // Fallback when code is empty
  assert.deepEqual(extractTypingKeyAction({ code: '', key: 'Z' }), {
    type: 'char',
    char: 'z',
  });
  // Ignore modifier shortcuts (Ctrl+A, Cmd+C, etc.)
  assert.equal(extractTypingKeyAction({ code: 'KeyA', key: 'a', ctrlKey: true }), null);
  assert.equal(extractTypingKeyAction({ code: 'KeyC', key: 'c', metaKey: true }), null);
  assert.equal(extractTypingKeyAction({ code: 'Enter', key: 'Enter' }), null);
});

// ---- T023: cross-device SRS merge follows the latest answer ----

import { preferIncomingSrs, mergeVocabOnPull } from '../src/lib/vocabSrs.ts';
import type { VocabItem } from '../src/data/mockData.ts';

const NOW = 1_700_000_000_000;

const vocab = (word: string, opts: Partial<VocabItem> = {}): VocabItem => ({
  id: `id-${word}`,
  word,
  phonetic: '/.../',
  meaning: 'm',
  sentenceEn: 's',
  sentenceZh: 'z',
  seenCount: 1,
  ...opts,
});

// stale schedule left on the other side: far future, no answer timestamp
const stale = { isTested: true, intervalDays: 30, nextReviewAt: NOW + 30 * DAY_MS };
// fresh wrong answer: earlier nextReviewAt, but answered later
const wrong = { isTested: true, intervalDays: 1, nextReviewAt: NOW + DAY_MS, srsUpdatedAt: NOW };

test('preferIncomingSrs: both timestamped -> later answer wins, equal keeps existing', () => {
  const older = { isTested: true, nextReviewAt: NOW + 30 * DAY_MS, srsUpdatedAt: NOW - 1 };
  const newer = { isTested: true, nextReviewAt: NOW + DAY_MS, srsUpdatedAt: NOW };
  assert.equal(preferIncomingSrs(older, newer), true);
  assert.equal(preferIncomingSrs(newer, older), false);
  assert.equal(
    preferIncomingSrs(
      { isTested: false, nextReviewAt: 1, srsUpdatedAt: NOW },
      { isTested: true, nextReviewAt: 2, srsUpdatedAt: NOW }
    ),
    false
  );
});

test('preferIncomingSrs: only one side timestamped -> that side wins', () => {
  assert.equal(preferIncomingSrs(stale, wrong), true);
  assert.equal(preferIncomingSrs(wrong, stale), false);
  assert.equal(preferIncomingSrs({}, { srsUpdatedAt: 0 }), true);
  assert.equal(preferIncomingSrs({ srsUpdatedAt: 0 }, { isTested: true, nextReviewAt: NOW }), false);
});

test('preferIncomingSrs: no timestamps -> previous rule', () => {
  const early = { isTested: true, nextReviewAt: 100 };
  const late = { isTested: true, nextReviewAt: 200 };
  assert.equal(preferIncomingSrs(early, late), true);
  assert.equal(preferIncomingSrs(late, early), false);
  assert.equal(preferIncomingSrs(late, { ...late }), false);
  assert.equal(preferIncomingSrs({ isTested: false, nextReviewAt: 200 }, early), true);
  assert.equal(preferIncomingSrs(early, { isTested: false, nextReviewAt: 100 }), false);
  assert.equal(preferIncomingSrs({}, {}), false);
});

test('mergeVocabOnPull: a wrong-answer reset is not overwritten by a stale schedule', () => {
  const fromServer = mergeVocabOnPull(
    [vocab('apple', { id: 'srv', ...wrong })],
    [vocab('apple', { id: 'loc', ...stale })],
    new Set()
  );
  assert.deepEqual(fromServer, [vocab('apple', { id: 'srv', ...wrong })]);

  const fromLocal = mergeVocabOnPull(
    [vocab('apple', { id: 'srv', ...stale })],
    [vocab('apple', { id: 'loc', ...wrong })],
    new Set()
  );
  assert.deepEqual(fromLocal, [vocab('apple', { id: 'loc', ...wrong })]);

  const laterAnswer = mergeVocabOnPull(
    [vocab('apple', { id: 'srv', ...stale, srsUpdatedAt: NOW - 1000 })],
    [vocab('apple', { id: 'loc', ...wrong })],
    new Set()
  );
  assert.equal(laterAnswer[0].id, 'loc');
});

test('mergeVocabOnPull: blacklist, blank keys, normalized word and insertion order', () => {
  const merged = mergeVocabOnPull(
    [vocab(' Banana ', { id: 's1' }), vocab('gone', { id: 's2' }), vocab('  ', { id: 's3' }), vocab('cherry', { id: 's4' })],
    [vocab('apple', { id: 'l1' }), vocab('CHERRY', { id: 'l2', ...wrong }), vocab('Gone', { id: 'l3', ...wrong })],
    new Set(['gone'])
  );
  assert.deepEqual(
    merged.map((v) => [v.word, v.id]),
    [['banana', 's1'], ['cherry', 'l2'], ['apple', 'l1']]
  );
});

// verbatim copy of the inline merge that lived in App.tsx before T023
function legacyMergeVocab(server: VocabItem[], local: VocabItem[], deletedSet: Set<string>): VocabItem[] {
  const byKey = new Map<string, VocabItem>();
  for (const item of [...server, ...local]) {
    const key = item.word.trim().toLowerCase();
    if (!key || deletedSet.has(key)) continue;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...item, word: key });
    } else {
      const useNew =
        (item.nextReviewAt || 0) > (existing.nextReviewAt || 0) ||
        (!existing.isTested && Boolean(item.isTested));
      if (useNew) {
        byKey.set(key, { ...item, word: key });
      }
    }
  }
  return Array.from(byKey.values());
}

test('mergeVocabOnPull: identical to the previous inline logic when no timestamps exist', () => {
  let seed = 23;
  const rng = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const pick = <T>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];
  const words = ['apple', 'Apple ', ' APPLE', 'banana', 'Banana', 'cherry', 'date', 'elder', '', '   '];
  let nextId = 0;
  const randomList = () =>
    Array.from({ length: Math.floor(rng() * 9) }, () => {
      const item = vocab(pick(words), { id: `r${nextId++}` });
      const isTested = pick([undefined, false, true]);
      const nextReviewAt = pick([undefined, 0, 100, 200, 300]);
      if (isTested !== undefined) item.isTested = isTested;
      if (nextReviewAt !== undefined) item.nextReviewAt = nextReviewAt;
      return item;
    });

  for (let i = 0; i < 2000; i++) {
    const server = randomList();
    const local = randomList();
    const deleted = new Set(['apple', 'banana', 'cherry'].filter(() => rng() < 0.15));
    const expected = legacyMergeVocab(server, local, deleted);
    assert.deepEqual(mergeVocabOnPull(server, local, deleted), expected, `case ${i}`);
  }
});

test('mergeBuiltinSrsMaps: latest answer wins in both directions, ties keep server', () => {
  assert.deepEqual(mergeBuiltinSrsMaps({ a: stale }, { a: wrong }), { a: wrong });
  assert.deepEqual(mergeBuiltinSrsMaps({ a: wrong }, { a: stale }), { a: wrong });

  const older = { ...stale, srsUpdatedAt: NOW - 1000 };
  assert.deepEqual(mergeBuiltinSrsMaps({ a: wrong }, { a: older }), { a: wrong });
  assert.deepEqual(mergeBuiltinSrsMaps({ a: older }, { a: wrong }), { a: wrong });

  const tie = { ...stale, srsUpdatedAt: NOW };
  assert.deepEqual(mergeBuiltinSrsMaps({ a: tie, b: stale }, { a: wrong, c: stale }), {
    a: wrong,
    b: stale,
    c: stale,
  });
});

test('computeNextSrs stamps srsUpdatedAt on all three branches', () => {
  assert.equal(computeNextSrs(undefined, false, NOW).srsUpdatedAt, NOW);
  assert.equal(computeNextSrs(undefined, true, NOW).srsUpdatedAt, NOW);
  assert.equal(
    computeNextSrs({ isTested: true, intervalDays: 7, srsUpdatedAt: NOW - 1 }, true, NOW).srsUpdatedAt,
    NOW
  );
});

import {
  buildSpellingSegments,
  cleanTypingTarget,
  computeNextListeningSrs,
  formatInlineBlankPreview,
  getListeningPoolStats,
  isEligibleListeningCandidate,
  isEligibleQuizCandidate,
  listeningStageToDays,
  mergeBuiltinListeningSrsMaps,
  preferIncomingListeningSrs,
  selectListeningQuizDeck,
} from '../src/lib/vocabSrs.ts';

test('phrase spelling: eligibility, inflected phrase matching, segmented slots, and Option A per-word first-letter preview', () => {
  assert.equal(isEligibleQuizCandidate(makeCandidate('look up')), true);
  assert.equal(isEligibleQuizCandidate(makeCandidate('well-known')), true);
  assert.equal(isEligibleQuizCandidate(makeCandidate('in spite of')), true);
  assert.equal(isEligibleQuizCandidate(makeCandidate('123')), false);

  const exactPhrase = resolveClozePrompt('look up', 'You can look up the word in a dictionary.');
  assert.equal(exactPhrase.matchedInSentence, 'look up');
  assert.equal(exactPhrase.expectedWord, 'look up');
  assert.equal(exactPhrase.baseWordHint, undefined);
  assert.equal(exactPhrase.sentenceBefore, 'You can ');
  assert.equal(exactPhrase.sentenceAfter, ' the word in a dictionary.');

  const inflectedPhrase = resolveClozePrompt('look up', 'She looked up the route before driving.');
  assert.equal(inflectedPhrase.matchedInSentence, 'looked up');
  assert.equal(inflectedPhrase.expectedWord, 'looked up');
  assert.equal(inflectedPhrase.baseWordHint, 'look up');

  const irregularPhrase = resolveClozePrompt('give up', 'He never gave up on his dream.');
  assert.equal(irregularPhrase.matchedInSentence, 'gave up');
  assert.equal(irregularPhrase.expectedWord, 'gave up');
  assert.equal(irregularPhrase.baseWordHint, 'give up');

  // Typing skips spaces / hyphens / apostrophes cleanly
  assert.equal(cleanTypingTarget('look up'), 'lookup');
  assert.equal(cleanTypingTarget('well-known'), 'wellknown');

  const segments = buildSpellingSegments('look up');
  assert.deepEqual(segments, [
    { type: 'word', chars: ['l', 'o', 'o', 'k'], letterStartIndex: 0 },
    { type: 'separator', char: ' ' },
    { type: 'word', chars: ['u', 'p'], letterStartIndex: 4 },
  ]);

  // Option A: every word shows its first letter when unreached
  assert.equal(formatInlineBlankPreview('look up', ''), 'l___ u_');
  assert.equal(formatInlineBlankPreview('look up', 'lo'), 'lo__ u_');
  assert.equal(formatInlineBlankPreview('look up', 'looku'), 'look u_');
  assert.equal(formatInlineBlankPreview('look up', 'lookup'), 'look up');
  assert.equal(formatInlineBlankPreview('well-known', ''), 'w___-k____');
});

test('listening SRS: independent stage progression (7->14->28->56->112->180) and 1-day reset', () => {
  assert.equal(listeningStageToDays(0), 1);
  assert.equal(listeningStageToDays(1), 7);
  assert.equal(listeningStageToDays(2), 14);
  assert.equal(listeningStageToDays(3), 28);
  assert.equal(listeningStageToDays(4), 56);
  assert.equal(listeningStageToDays(5), 112);
  assert.equal(listeningStageToDays(6), 180);
  assert.equal(listeningStageToDays(7), 180);

  const s1 = computeNextListeningSrs(undefined, true, NOW);
  assert.equal(s1.listening_stage, 1);
  assert.equal(s1.listening_next_review_at, NOW + 7 * DAY_MS);
  assert.equal(s1.listening_updated_at, NOW);

  const s2 = computeNextListeningSrs(s1.listening_stage, true, NOW + 100);
  assert.equal(s2.listening_stage, 2);
  assert.equal(s2.listening_next_review_at, NOW + 100 + 14 * DAY_MS);

  const reset = computeNextListeningSrs(s2.listening_stage, false, NOW + 200);
  assert.equal(reset.listening_stage, 0);
  assert.equal(reset.listening_next_review_at, NOW + 200 + DAY_MS);
  assert.equal(reset.listening_updated_at, NOW + 200);
});

test('listening deck includes phrases and items without sentenceEn, scheduling independently from spelling', () => {
  const fixedRng = () => 0.5;
  const noSentencePhrase: QuizCandidate = {
    key: 'in spite of',
    word: 'in spite of',
    meaning: '儘管',
    wordForms: ['in spite of'],
    sentenceEn: '',
    sentenceZh: '',
    source: 'user',
    tags: ['user'],
    // Spelling already scheduled 30d in the future, but Listening never tested!
    isTested: true,
    intervalDays: 30,
    nextReviewAt: NOW + 30 * DAY_MS,
  };
  assert.equal(isEligibleQuizCandidate(noSentencePhrase), false);
  assert.equal(isEligibleListeningCandidate(noSentencePhrase), true);

  const futureListening: QuizCandidate = makeCandidate('futurelistening', {
    listening_stage: 2,
    listening_next_review_at: NOW + 10 * DAY_MS,
  });
  const dueListening: QuizCandidate = makeCandidate('duelistening', {
    listening_stage: 0,
    listening_next_review_at: NOW - 1000,
  });

  const stats = getListeningPoolStats([noSentencePhrase, futureListening, dueListening], NOW);
  assert.equal(stats.totalEligible, 3);
  assert.equal(stats.freshCount, 1);
  assert.equal(stats.dueCount, 1);
  assert.equal(stats.scheduledFutureCount, 1);

  const deck = selectListeningQuizDeck([noSentencePhrase, futureListening, dueListening], 10, NOW, fixedRng, false);
  assert.deepEqual(
    deck.map((c) => c.word).sort(),
    ['duelistening', 'in spite of']
  );

  // Free-practice override can pull future-scheduled items too
  const freeDeck = selectListeningQuizDeck([noSentencePhrase, futureListening, dueListening], 10, NOW, fixedRng, true);
  assert.equal(freeDeck.length, 3);
});

test('cross-device merge keeps spelling SRS and listening SRS independent', () => {
  // Desktop recently answered spelling (wrong -> 1d at NOW+500); Mobile answered listening (stage 2 at NOW+900)
  const desktopItem = vocab('look up', {
    id: 'srv',
    isTested: true,
    intervalDays: 1,
    nextReviewAt: NOW + DAY_MS,
    srsUpdatedAt: NOW + 500,
    listening_stage: 1,
    listening_next_review_at: NOW + 7 * DAY_MS,
    listening_updated_at: NOW + 100,
  });
  const mobileItem = vocab('look up', {
    id: 'loc',
    isTested: true,
    intervalDays: 30,
    nextReviewAt: NOW + 30 * DAY_MS,
    srsUpdatedAt: NOW + 200,
    listening_stage: 2,
    listening_next_review_at: NOW + 14 * DAY_MS,
    listening_updated_at: NOW + 900,
  });

  const merged = mergeVocabOnPull([desktopItem], [mobileItem], new Set());
  assert.equal(merged.length, 1);
  // Kept newer spelling from desktop
  assert.equal(merged[0].intervalDays, 1);
  assert.equal(merged[0].srsUpdatedAt, NOW + 500);
  // Kept newer listening from mobile
  assert.equal(merged[0].listening_stage, 2);
  assert.equal(merged[0].listening_next_review_at, NOW + 14 * DAY_MS);
  assert.equal(merged[0].listening_updated_at, NOW + 900);

  // Also test mergeBuiltinListeningSrsMaps & preferIncomingListeningSrs
  const lOld = { listening_stage: 1, listening_next_review_at: NOW + 7 * DAY_MS, listening_updated_at: 100 };
  const lReset = { listening_stage: 0, listening_next_review_at: NOW + DAY_MS, listening_updated_at: 200 };
  assert.equal(preferIncomingListeningSrs(lOld, lReset), true);
  assert.deepEqual(mergeBuiltinListeningSrsMaps({ a: lOld }, { a: lReset }), { a: lReset });
  assert.deepEqual(mergeBuiltinListeningSrsMaps({ a: lReset }, { a: lOld }), { a: lReset });
});

test('resolveZhMeaningMask masks matching meaning keywords and reports unmatched paraphrases safely', () => {
  const exact = resolveZhMeaningMask(
    '請在約定的時間範圍內授權支付給供應商。',
    '授權；批准；核准'
  );
  assert.equal(exact.matched, true);
  assert.deepEqual(exact.segments, [
    { text: '請在約定的時間範圍內', masked: false },
    { text: '授權', masked: true },
    { text: '支付給供應商。', masked: false },
  ]);

  const stripped = resolveZhMeaningMask(
    '這位員工因家裡突發狀況缺席會議。',
    'adj. 缺席的；不在場的（常考）'
  );
  assert.equal(stripped.matched, true);
  assert.equal(stripped.segments.some((s) => s.masked && s.text === '缺席'), true);

  const paraphrase = resolveZhMeaningMask(
    '公司需要將新的法規納入其營運程序。',
    '吸收；接收（資訊、知識）'
  );
  assert.equal(paraphrase.matched, false);

  const empty = resolveZhMeaningMask('', '測試');
  assert.equal(empty.matched, false);
  assert.deepEqual(empty.segments, []);
});

test('countDailyDueReviews aggregates due and fresh spelling/listening items cleanly without duplicates', () => {
  const now = 2_000_000_000_000;
  const vocabList = [
    // due spelling, due listening
    {
      id: '1',
      word: 'authorize',
      meaning: '授權',
      sentenceEn: 'Please authorize it.',
      sentenceZh: '請授權。',
      isTested: true,
      nextReviewAt: now - 1000,
      listening_stage: 1,
      listening_next_review_at: now - 500,
      seenCount: 1,
    },
    // fresh spelling, future listening
    {
      id: '2',
      word: 'absorb',
      meaning: '吸收',
      sentenceEn: 'Absorb new ideas.',
      sentenceZh: '吸收新知。',
      isTested: false,
      listening_stage: 2,
      listening_next_review_at: now + DAY_MS,
      seenCount: 1,
    },
    // no sentence (listening eligible only, fresh listening)
    {
      id: '3',
      word: 'in spite of',
      meaning: '儘管',
      sentenceEn: '',
      sentenceZh: '',
      seenCount: 1,
    },
  ];
  const builtinSrs = {
    authorize: { isTested: true, intervalDays: 1, nextReviewAt: now - 1000 }, // deduped with user vocab
    resilience: { isTested: true, intervalDays: 1, nextReviewAt: now - 100 }, // due builtin spelling
    futureword: { isTested: true, intervalDays: 7, nextReviewAt: now + DAY_MS },
  };
  const builtinListeningSrs = {
    resilience: { listening_stage: 1, listening_next_review_at: now - 100 }, // due builtin listening
    laterword: { listening_stage: 2, listening_next_review_at: now + DAY_MS },
  };

  const summary = countDailyDueReviews(vocabList as any, builtinSrs, builtinListeningSrs, now);
  assert.deepEqual(summary, {
    spellingDue: 2,
    spellingFresh: 1,
    listeningDue: 2,
    listeningFresh: 1,
    totalDue: 4,
  });
});



