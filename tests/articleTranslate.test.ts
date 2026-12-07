import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MODEL_COOLDOWN_MS,
  TRANSLATE_CHUNK_SIZE,
  buildTranslationBatchPrompt,
  cleanZhPrefix,
  findPendingSentenceIndices,
  formatTranslationToast,
  getOrderedModelsByHealth,
  isPendingTranslationText,
  isUsableTranslation,
  parseTranslationBatchResponse,
} from '../src/lib/articleTranslate.ts';

function makeSentences(count: number) {
  return Array.from({ length: count }, (_, idx) => ({
    id: `s-${idx + 1}`,
    en: `Researchers discovered important pattern number ${idx + 1} in the study.`,
    zh: '⏳ 翻譯準備中...',
  }));
}

test('buildTranslationBatchPrompt always uses local 1..N numbering and gates header by includeHeader', () => {
  const items = [
    { en: 'Sentence sixteen in the article.' },
    { en: 'Sentence seventeen in the article.' },
  ];
  const firstPrompt = buildTranslationBatchPrompt(items, true);
  assert.match(firstPrompt, /TITLE:/);
  assert.match(firstPrompt, /\[1\] Sentence sixteen/);
  assert.match(firstPrompt, /\[2\] Sentence seventeen/);

  const secondPrompt = buildTranslationBatchPrompt(items, false);
  assert.doesNotMatch(secondPrompt, /TITLE:/);
  assert.match(secondPrompt, /\[1\] 到 \[2\]/);
  assert.match(secondPrompt, /\[1\] Sentence sixteen/);
});

test('parseTranslationBatchResponse parses header metadata and chunk 1 cleanly', () => {
  const sentences = makeSentences(15);
  const raw = [
    '**TITLE:** 睡眠與大腦清理的秘密',
    'SUMMARY: 睡眠時腦脊髓液會清除代謝廢物。',
    'KEYWORDS: sleep, brain, waste',
    ...sentences.map((_, i) => `[${i + 1}] 第 ${i + 1} 句中文譯文。`),
  ].join('\n');

  const indices = Array.from({ length: 15 }, (_, i) => i);
  const parsed = parseTranslationBatchResponse(raw, indices, sentences, true);

  assert.equal(parsed.meta.title, '睡眠與大腦清理的秘密');
  assert.equal(parsed.meta.summary, '睡眠時腦脊髓液會清除代謝廢物。');
  assert.deepEqual(parsed.meta.keywords, ['sleep', 'brain', 'waste']);
  assert.equal(parsed.translations.size, 15);
  assert.equal(parsed.translations.get(0), '第 1 句中文譯文。');
  assert.equal(parsed.translations.get(14), '第 15 句中文譯文。');
  assert.deepEqual(parsed.missingIndices, []);
});

test('parseTranslationBatchResponse maps chunk 2 local [1]..[15] to indices 15..29 without overwriting 0..14', () => {
  const sentences = makeSentences(30);
  const chunk2Indices = Array.from({ length: TRANSLATE_CHUNK_SIZE }, (_, i) => 15 + i);
  const raw = Array.from(
    { length: 15 },
    (_, i) => `[${i + 1}] 第 ${16 + i} 句譯文`
  ).join('\n');

  const parsed = parseTranslationBatchResponse(raw, chunk2Indices, sentences, false);
  assert.equal(parsed.translations.size, 15);
  for (let i = 0; i < 15; i++) {
    assert.equal(parsed.translations.has(i), false);
  }
  assert.equal(parsed.translations.get(15), '第 16 句譯文');
  assert.equal(parsed.translations.get(29), '第 30 句譯文');
  assert.deepEqual(parsed.missingIndices, []);
});

test('parseTranslationBatchResponse also supports chunk 2 global [16]..[30] numbering and ignores out-of-range numbers', () => {
  const sentences = makeSentences(35);
  const chunk2Indices = Array.from({ length: 15 }, (_, i) => 15 + i);
  const raw = [
    '[1] 這是不小心冒出來的越界行，不應蓋掉第一句',
    ...Array.from({ length: 15 }, (_, i) => `[${16 + i}] 正確第 ${16 + i} 句`),
    '[35] 這是不屬於本批的句子',
  ].join('\n');

  const parsed = parseTranslationBatchResponse(raw, chunk2Indices, sentences, false);
  assert.equal(parsed.translations.size, 15);
  assert.equal(parsed.translations.has(0), false);
  assert.equal(parsed.translations.has(34), false);
  assert.equal(parsed.translations.get(15), '正確第 16 句');
  assert.equal(parsed.translations.get(29), '正確第 30 句');
  assert.deepEqual(parsed.missingIndices, []);
});

test('parseTranslationBatchResponse handles tight brackets, full-width brackets, bolding, negative signs, and decimals', () => {
  const sentences = makeSentences(25);
  const batchIndices = [15, 16, 17, 18, 19, 20, 21, 22, 23];
  const raw = [
    '```text',
    '[1]緊接中文沒有空白',
    '【2】全形方括號中文',
    '**[3]** 粗體括號中文',
    '4. 1.5 億研究數據顯示顯著差異',
    '5：全形冒號接中文',
    '(6)半形圓括號',
    '（7）全形圓括號',
    '[8]-10% 跌幅引發市場關注',
    '- **[9] 條列加粗的整行中文**',
    '```',
  ].join('\n');

  const parsed = parseTranslationBatchResponse(raw, batchIndices, sentences, false);
  assert.equal(parsed.translations.get(15), '緊接中文沒有空白');
  assert.equal(parsed.translations.get(16), '全形方括號中文');
  assert.equal(parsed.translations.get(17), '粗體括號中文');
  assert.equal(parsed.translations.get(18), '1.5 億研究數據顯示顯著差異');
  assert.equal(parsed.translations.get(19), '全形冒號接中文');
  assert.equal(parsed.translations.get(20), '半形圓括號');
  assert.equal(parsed.translations.get(21), '全形圓括號');
  assert.equal(parsed.translations.get(22), '-10% 跌幅引發市場關注');
  assert.equal(parsed.translations.get(23), '條列加粗的整行中文');
  assert.deepEqual(parsed.missingIndices, []);
});

test('parseTranslationBatchResponse falls back to unnumbered lines only when exact line count matches', () => {
  const sentences = makeSentences(20);
  const batchIndices = [15, 16, 17];
  const exactRaw = ['第一行譯文', '第二行譯文', '第三行譯文'].join('\n');
  const exactParsed = parseTranslationBatchResponse(exactRaw, batchIndices, sentences, false);
  assert.equal(exactParsed.translations.size, 3);
  assert.equal(exactParsed.translations.get(15), '第一行譯文');
  assert.equal(exactParsed.translations.get(17), '第三行譯文');

  const mismatchRaw = ['好的以下是翻譯：', '第一行譯文', '第二行譯文', '第三行譯文'].join('\n');
  const mismatchParsed = parseTranslationBatchResponse(mismatchRaw, batchIndices, sentences, false);
  assert.equal(mismatchParsed.translations.size, 0);
  assert.deepEqual(mismatchParsed.missingIndices, [15, 16, 17]);
});

test('parseTranslationBatchResponse detects missing indices and rejects untranslated English echo', () => {
  const sentences = makeSentences(20);
  const batchIndices = [15, 16, 17, 18];
  const raw = [
    '[1] 研究人員發現第 16 個重要模式。',
    `[2] ${sentences[16].en}`,
    '[4] NASA 宣布新階段研究計畫。',
  ].join('\n');

  const parsed = parseTranslationBatchResponse(raw, batchIndices, sentences, false);
  assert.equal(parsed.translations.get(15), '研究人員發現第 16 個重要模式。');
  assert.equal(parsed.translations.has(16), false); // 照抄英文原文被排除
  assert.equal(parsed.translations.has(17), false); // 模型跳號
  assert.equal(parsed.translations.get(18), 'NASA 宣布新階段研究計畫。');
  assert.deepEqual(parsed.missingIndices, [16, 17]);
});

test('parseTranslationBatchResponse maps sparse missing-index retry responses accurately', () => {
  const sentences = makeSentences(25);
  const sparseIndices = [16, 17, 22];
  const raw = [
    '[1] 第 17 句補翻完成',
    '[2] 第 18 句補翻完成',
    '[3] 第 23 句補翻完成',
  ].join('\n');

  const parsed = parseTranslationBatchResponse(raw, sparseIndices, sentences, false);
  assert.equal(parsed.translations.size, 3);
  assert.equal(parsed.translations.get(16), '第 17 句補翻完成');
  assert.equal(parsed.translations.get(17), '第 18 句補翻完成');
  assert.equal(parsed.translations.get(22), '第 23 句補翻完成');
  assert.deepEqual(parsed.missingIndices, []);
});

test('findPendingSentenceIndices, usability checks, and formatTranslationToast cover partial & auth cases', () => {
  assert.equal(cleanZhPrefix('翻譯：測試內容'), '測試內容');
  assert.equal(isPendingTranslationText('⏳ 翻譯準備中...'), true);
  assert.equal(isUsableTranslation('測試譯文', 'Test sentence here.'), true);
  assert.equal(isUsableTranslation('Test sentence here.', 'Test sentence here.'), false);

  const pending = findPendingSentenceIndices([
    { en: 'First sentence in English.', zh: '第一句中文。' },
    { en: 'Second sentence in English.', zh: '⏳ 翻譯準備中...' },
    { en: 'Third sentence in English.', zh: 'Third sentence in English.' },
  ]);
  assert.deepEqual(pending, [1, 2]);

  assert.match(formatTranslationToast(42, 42), /42 \/ 42/);
  assert.match(formatTranslationToast(30, 42), /30 \/ 42.*12 句/);
  assert.match(formatTranslationToast(15, 19, { serviceUnavailable: true }), /503/);
  assert.match(formatTranslationToast(0, 42, { authError: true }), /API Key/);
  assert.match(formatTranslationToast(0, 42, { serviceUnavailable: true }), /503/);
  assert.match(formatTranslationToast(0, 42, { rateLimited: true }), /429/);
});

test('getOrderedModelsByHealth deprioritizes cooled models for MODEL_COOLDOWN_MS and restores them on expiry', () => {
  const models = ['m1-lite', 'm2-lite', 'm3-flash'];
  const cooldown = new Map<string, number>([['m1-lite', 1000 + MODEL_COOLDOWN_MS]]);

  assert.deepEqual(
    getOrderedModelsByHealth(models, cooldown, 5000),
    ['m2-lite', 'm3-flash', 'm1-lite']
  );

  // 所有模型皆冷卻中仍維持可用嘗試順序
  cooldown.set('m2-lite', 1000 + MODEL_COOLDOWN_MS);
  cooldown.set('m3-flash', 1000 + MODEL_COOLDOWN_MS);
  assert.deepEqual(
    getOrderedModelsByHealth(models, cooldown, 5000),
    ['m1-lite', 'm2-lite', 'm3-flash']
  );

  // 冷卻到期後自動恢復原優先序
  assert.deepEqual(
    getOrderedModelsByHealth(models, cooldown, 1000 + MODEL_COOLDOWN_MS + 1),
    ['m1-lite', 'm2-lite', 'm3-flash']
  );
});

