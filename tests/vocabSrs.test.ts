import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DAY_MS,
  computeNextSrs,
  selectSrsQuizDeck,
  resolveClozePrompt,
  mergeVocabCandidates,
  getQuizPoolStats,
  mergeBuiltinSrsMaps,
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
    // Multi-word phrase -> must NOT appear in single-word quiz
    makeCandidate('look up'),
  ];

  const deck = selectSrsQuizDeck(pool, 10, now, fixedRng);
  assert.equal(deck.length, 10);
  assert.equal(deck.filter((c) => c.isTested).length, 6);
  assert.equal(deck.filter((c) => !c.isTested).length, 4);
  assert.ok(!deck.some((c) => c.word === 'futureword'));
  assert.ok(!deck.some((c) => c.word === 'look up'));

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
