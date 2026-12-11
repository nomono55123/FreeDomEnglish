import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeSyncState, type SyncState, type SyncArticleLike } from '../src/lib/syncMerge.ts';
import { syncPayloadKey } from '../src/lib/syncDedupe.ts';
import type { VocabItem } from '../src/data/mockData.ts';

type Art = SyncArticleLike & { title: string };

const art = (id: string, title: string, extra: Partial<Art> = {}): Art => ({
  id,
  title,
  isStarred: false,
  sentences: [{ zh: '' }],
  ...extra,
});

const word = (w: string, extra: Partial<VocabItem> = {}): VocabItem =>
  ({ id: `v-${w}`, word: w, meaning: w, ...extra }) as VocabItem;

const state = (over: Partial<SyncState<Art, VocabItem>> = {}): SyncState<Art, VocabItem> => ({
  articles: [],
  vocabList: [],
  capturedIds: [],
  userNotes: {},
  fetchedHistory: [],
  quizAnswers: {},
  builtinSrs: {},
  geminiKey: '',
  ...over,
});

const opts = (deleted: string[] = [], translating: string[] = []) => ({
  deletedVocab: new Set(deleted),
  translatingIds: new Set(translating),
});

test('vocab: words only on the server show up next to local ones', () => {
  const merged = mergeSyncState(
    state({ vocabList: [word('alpha')] }),
    state({ vocabList: [word('beta')] }),
    opts()
  );
  assert.deepEqual(merged.vocabList.map((v) => v.word), ['alpha', 'beta']);
});

test('vocab: blacklisted words do not come back from either side', () => {
  const merged = mergeSyncState(
    state({ vocabList: [word('Gone'), word('alpha')] }),
    state({ vocabList: [word('gone'), word('beta')] }),
    opts(['gone'])
  );
  assert.deepEqual(merged.vocabList.map((v) => v.word), ['alpha', 'beta']);
});

test('builtinSrs: the later answer wins in both directions', () => {
  const older = { isTested: true, intervalDays: 30, nextReviewAt: 9000, srsUpdatedAt: 100 };
  const newer = { isTested: true, intervalDays: 1, nextReviewAt: 2000, srsUpdatedAt: 200 };
  const merged = mergeSyncState(
    state({ builtinSrs: { x: newer, y: older } }),
    state({ builtinSrs: { x: older, y: newer } }),
    opts()
  );
  assert.deepEqual(merged.builtinSrs, { x: newer, y: newer });
});

test('userNotes and quizAnswers: local wins, server-only keys are added', () => {
  const merged = mergeSyncState(
    state({ userNotes: { a: 'srv', b: 'srv-only' }, quizAnswers: { a: { 0: 1 }, b: { 0: 2 } } }),
    state({ userNotes: { a: 'loc', c: 'loc-only' }, quizAnswers: { a: { 0: 3 }, c: { 0: 0 } } }),
    opts()
  );
  assert.deepEqual(merged.userNotes, { a: 'loc', b: 'srv-only', c: 'loc-only' });
  assert.deepEqual(merged.quizAnswers, { a: { 0: 3 }, b: { 0: 2 }, c: { 0: 0 } });
});

test('capturedIds: server wins, even when it is empty', () => {
  assert.deepEqual(
    mergeSyncState(state({ capturedIds: ['s1'] }), state({ capturedIds: ['s2'] }), opts()).capturedIds,
    ['s1']
  );
  assert.deepEqual(
    mergeSyncState(state({ capturedIds: [] }), state({ capturedIds: ['s2'] }), opts()).capturedIds,
    []
  );
});

test('geminiKey: server value is used only when local is empty', () => {
  const server = state({ geminiKey: 'srv' });
  assert.equal(mergeSyncState(server, state({ geminiKey: 'loc' }), opts()).geminiKey, 'loc');
  assert.equal(mergeSyncState(server, state(), opts()).geminiKey, 'srv');
  assert.equal(mergeSyncState(state(), state({ geminiKey: 'loc' }), opts()).geminiKey, 'loc');
});

test('fetchedHistory: local entries are recorded on top of the server list', () => {
  const entry = (n: number) => ({ url: `https://example.com/${n}`, title: `t${n}`, fetchedAt: n });
  const merged = mergeSyncState(
    state({ fetchedHistory: [entry(1), entry(2)] }),
    state({ fetchedHistory: [entry(2), entry(3)] }),
    opts()
  );
  assert.deepEqual(merged.fetchedHistory.map((h) => h.title), ['t3', 't2', 't1']);
});

test('fields missing from the server keep the local value', () => {
  const local = state({
    vocabList: [word('beta')],
    capturedIds: ['s2'],
    userNotes: { a: 'loc' },
    fetchedHistory: [{ url: 'https://example.com/1', title: 't1', fetchedAt: 1 }],
    quizAnswers: { a: { 0: 1 } },
    builtinSrs: { x: { isTested: true, intervalDays: 1, nextReviewAt: 1 } },
    geminiKey: 'loc',
  });
  const merged = mergeSyncState({ articles: [] }, local, opts());
  assert.deepEqual(merged, local);
});

test('articles: local-only ones are kept and the list is newest first', () => {
  const merged = mergeSyncState(
    state({ articles: [art('a', 'srv', { createdAt: 1000, isStarred: true })] }),
    state({ articles: [art('b', 'loc', { createdAt: 2000, isStarred: true })] }),
    opts()
  );
  assert.deepEqual(merged.articles.map((a) => a.id), ['b', 'a']);
});

test('articles: server copy wins unless local is translating, translated, or server is pending', () => {
  const pick = (srv: Partial<Art>, loc: Partial<Art>, translating: string[] = []) =>
    mergeSyncState(
      state({ articles: [art('a', 'srv', srv)] }),
      state({ articles: [art('a', 'loc', loc)] }),
      opts([], translating)
    ).articles[0].title;
  assert.equal(pick({}, {}), 'srv');
  assert.equal(pick({}, {}, ['a']), 'loc');
  assert.equal(pick({}, { sentences: [{ zh: '完成' }] }), 'loc');
  assert.equal(pick({ sentences: [{ zh: '⏳ 翻譯中' }] }, {}), 'loc');
});

test('articles: quiz is carried over from whichever side has it', () => {
  const merged = mergeSyncState(
    state({ articles: [art('a', 'srv')] }),
    state({ articles: [art('a', 'loc', { quiz: ['q'] })] }),
    opts()
  );
  assert.deepEqual(merged.articles[0].quiz, ['q']);
});

test('same input gives the same sync payload key, so the debounced push is deduped', () => {
  const server = state({
    articles: [art('a', 'srv')],
    vocabList: [word('alpha')],
    fetchedHistory: [{ url: 'https://example.com/1', title: 't1', fetchedAt: 1 }],
  });
  const local = state({ articles: [art('b', 'loc')], vocabList: [word('beta')] });
  const key = () => syncPayloadKey({ ...mergeSyncState(server, local, opts()) });
  assert.equal(key(), key());
});

test('builtinSrs: equal srsUpdatedAt keeps the server record', () => {
  const srv = { isTested: true, intervalDays: 30, nextReviewAt: 9000, srsUpdatedAt: 100 };
  const loc = { isTested: true, intervalDays: 1, nextReviewAt: 2000, srsUpdatedAt: 100 };
  const merged = mergeSyncState(state({ builtinSrs: { x: srv } }), state({ builtinSrs: { x: loc } }), opts());
  assert.deepEqual(merged.builtinSrs, { x: srv });
});

test('articles: expired unstarred ones are pruned after the merge', () => {
  const now = 1_800_000_000_000;
  const day = 86_400_000;
  const merged = mergeSyncState(
    state({
      articles: [
        art('expired', 'srv', { createdAt: now - 30 * day }),
        art('starred', 'srv', { createdAt: now - 20 * day, isStarred: true }),
      ],
    }),
    state({ articles: [art('fresh', 'loc', { createdAt: now - day })] }),
    { ...opts(), now }
  );
  assert.deepEqual(merged.articles.map((a) => a.id), ['fresh', 'starred']);
});

test('builtinListeningSrs: the later listening answer wins independently of builtinSrs', () => {
  const lOld = { listening_stage: 2, listening_next_review_at: 9000, listening_updated_at: 100 };
  const lReset = { listening_stage: 0, listening_next_review_at: 2000, listening_updated_at: 300 };
  const merged = mergeSyncState(
    state({ builtinListeningSrs: { x: lReset, y: lOld } }),
    state({ builtinListeningSrs: { x: lOld, y: lReset } }),
    opts()
  );
  assert.deepEqual(merged.builtinListeningSrs, { x: lReset, y: lReset });
});

test('preferences: newer preferencesUpdatedAt wins across devices cleanly', () => {
  const older = {
    speechRateEn: 0.85,
    speechRateZh: 1.5,
    readingFontScale: 'standard',
    voiceEngine: 'ai',
    preferredEnVoice: 'en_us_female',
    preferredZhVoice: 'zh_tw_female',
    pauseGap: 1.2,
    autoResumeAfterLookup: true,
    preferencesUpdatedAt: 100,
  };
  const newer = {
    ...older,
    speechRateEn: 1.15,
    readingFontScale: 'xlarge',
    pinnedFeedUrls: ['https://techcrunch.com/feed/'],
    preferencesUpdatedAt: 200,
  };
  assert.deepEqual(
    mergeSyncState(state({ preferences: newer }), state({ preferences: older }), opts()).preferences,
    newer
  );
  assert.deepEqual(
    mergeSyncState(state({ preferences: older }), state({ preferences: newer }), opts()).preferences,
    newer
  );
  assert.deepEqual(
    mergeSyncState(state({ preferences: newer }), state(), opts()).preferences,
    newer
  );
});


