import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  tokenizeSentence,
  cleanToken,
  buildPhrase,
  extendPhraseRange,
  normalizeVocabWord,
  MAX_PHRASE_WORDS,
} from '../src/lib/phrase.ts';

test('tokenizeSentence: 與 split(" ") 結果相同（含連續空格）', () => {
  for (const s of ['We figure out the plan.', 'a  b   c', ' lead and trail ', '']) {
    assert.deepEqual(tokenizeSentence(s), s.split(' '));
  }
});

test('cleanToken: 去標點並轉小寫', () => {
  assert.equal(cleanToken('Out,'), 'out');
  assert.equal(cleanToken('well-being.'), 'well-being');
  assert.equal(cleanToken('—'), '');
});

test('buildPhrase: 取範圍、清字、單一空格接起來', () => {
  assert.equal(buildPhrase(['We', 'figure', 'out,', 'the', 'plan.'], 1, 2), 'figure out');
  assert.equal(buildPhrase(['We', 'figure', 'out,', 'the', 'plan.'], 0, 0), 'we');
});

test('buildPhrase: 範圍內純標點的詞被略過', () => {
  assert.equal(buildPhrase(['go', '—', 'now'], 0, 2), 'go now');
});

test('extendPhraseRange: 句首往前、句尾往後回 null', () => {
  const t = ['We', 'figure', 'out'];
  assert.equal(extendPhraseRange(t, 0, 0, 'prev'), null);
  assert.equal(extendPhraseRange(t, 2, 2, 'next'), null);
});

test('extendPhraseRange: 往前延伸 start 變小、end 不變', () => {
  const t = ['We', 'figure', 'out'];
  assert.deepEqual(extendPhraseRange(t, 2, 2, 'prev'), { start: 1, end: 2 });
  assert.deepEqual(extendPhraseRange(t, 1, 1, 'next'), { start: 1, end: 2 });
});

test('extendPhraseRange: 跳過只有標點的詞', () => {
  const t = ['go', '—', 'now'];
  assert.deepEqual(extendPhraseRange(t, 2, 2, 'prev'), { start: 0, end: 2 });
  assert.deepEqual(extendPhraseRange(t, 0, 0, 'next'), { start: 0, end: 2 });
  assert.equal(extendPhraseRange(['—', 'go'], 1, 1, 'prev'), null);
});

test('extendPhraseRange: 已達上限再延伸回 null', () => {
  assert.equal(MAX_PHRASE_WORDS, 6);
  const t = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  assert.deepEqual(extendPhraseRange(t, 1, 5, 'next'), { start: 1, end: 6 });
  assert.equal(extendPhraseRange(t, 1, 6, 'next'), null);
  assert.equal(extendPhraseRange(t, 1, 6, 'prev'), null);
});

test('normalizeVocabWord: 片語與標點', () => {
  assert.equal(normalizeVocabWord('Figure  Out!'), 'figure out');
  assert.equal(normalizeVocabWord('  figure out '), 'figure out');
  assert.equal(normalizeVocabWord('well-being,'), 'well-being');
});

test('normalizeVocabWord: 不含空白時與現行 regex 完全一樣', () => {
  for (const w of ['Hello', 'well-being,', "don't", 'résumé', 'COVID-19', '"quoted"', '—', '']) {
    assert.equal(normalizeVocabWord(w), w.replace(/[^a-zA-Z-]/g, '').toLowerCase());
  }
});
