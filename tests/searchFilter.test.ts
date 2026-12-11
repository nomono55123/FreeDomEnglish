import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeArticleProgressPercent,
  formatCountdownSeconds,
  matchesArticleSearch,
  matchesVocabSearch,
} from '../src/lib/searchFilter.ts';

test('matchesArticleSearch matches title, titleEn, summary, keywords, and topic case-insensitively', () => {
  const art = {
    title: '為何睡眠能清理大腦毒素',
    titleEn: 'Why Sleep Clears Brain Toxins',
    summary: '深層睡眠時大腦會啟動類淋巴系統。',
    keywords: ['glymphatic', 'metabolic waste'],
    topic: '科學大腦',
  };
  assert.equal(matchesArticleSearch(art, ''), true);
  assert.equal(matchesArticleSearch(art, '   '), true);
  assert.equal(matchesArticleSearch(art, '毒素'), true);
  assert.equal(matchesArticleSearch(art, 'BRAIN'), true);
  assert.equal(matchesArticleSearch(art, '類淋巴'), true);
  assert.equal(matchesArticleSearch(art, 'GLYMPHATIC'), true);
  assert.equal(matchesArticleSearch(art, '金融'), false);
});

test('matchesVocabSearch matches word, phonetic, meaning, and bilingual sentences', () => {
  const item = {
    word: 'resilience',
    phonetic: '/rɪˈzɪliəns/',
    meaning: '心理韌性；恢復力',
    sentenceEn: 'Building mental resilience takes time.',
    sentenceZh: '建立心理韌性需要時間。',
  };
  assert.equal(matchesVocabSearch(item, ''), true);
  assert.equal(matchesVocabSearch(item, 'RESIL'), true);
  assert.equal(matchesVocabSearch(item, '恢復力'), true);
  assert.equal(matchesVocabSearch(item, 'mental'), true);
  assert.equal(matchesVocabSearch(item, '需要時間'), true);
  assert.equal(matchesVocabSearch(item, 'cryptocurrency'), false);
});

test('computeArticleProgressPercent clamps bounds cleanly', () => {
  assert.equal(computeArticleProgressPercent(0, 0), 0);
  assert.equal(computeArticleProgressPercent(0, 10), 10);
  assert.equal(computeArticleProgressPercent(4, 10), 50);
  assert.equal(computeArticleProgressPercent(9, 10), 100);
  assert.equal(computeArticleProgressPercent(99, 10), 100);
});

test('formatCountdownSeconds formats mm:ss with zero padding', () => {
  assert.equal(formatCountdownSeconds(0), '00:00');
  assert.equal(formatCountdownSeconds(5), '00:05');
  assert.equal(formatCountdownSeconds(90), '01:30');
  assert.equal(formatCountdownSeconds(1800), '30:00');
});
