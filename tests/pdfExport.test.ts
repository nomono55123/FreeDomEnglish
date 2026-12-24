import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFullTextPdfBodyHtml,
  buildFullTextPdfFilename,
  buildPdfFilename,
  buildPdfBodyHtml,
  buildNotionMarkdown,
  normalizeSourceUrlInput,
  resolveFullTextPdfMode,
} from '../src/lib/pdfExport.ts';
import type { Article } from '../src/data/mockData.ts';

const sampleArticle: Article = {
  id: 'art-123',
  title: '為何睡眠能清理大腦毒素',
  titleEn: 'Why Sleep Clears Brain Toxins',
  duration: '2 分鐘',
  level: 'Easy',
  isStarred: false,
  sourceUrl: 'https://example.com/sleep',
  summary: '深層睡眠能沖走代謝廢物。',
  keywords: ['sleep', 'brain'],
  sentences: [
    { id: 's1', en: 'While you sleep, your brain is active.', zh: '當你睡覺時，大腦依然活躍。' },
    { id: 's2', en: 'Fluid flushes out metabolic waste.', zh: '翻譯：液體會沖走代謝廢物。' },
  ],
  quiz: [
    {
      question: 'What happens in the brain during deep sleep?',
      options: ['It stops completely.', 'It clears metabolic waste.', 'It forgets memories.'],
      answerIndex: 1,
      explanation: '深層睡眠會沖走大腦白天累積的代謝廢物。',
    },
  ],
};

test('buildPdfFilename uses article title and sanitizes illegal characters', () => {
  assert.equal(buildPdfFilename('為何睡眠能清理大腦毒素'), '為何睡眠能清理大腦毒素.pdf');
  assert.equal(buildPdfFilename('A/B:C*D?'), 'A_B_C_D_.pdf');
  assert.equal(buildPdfFilename('', 'Why Sleep Clears Brain Toxins'), 'Why Sleep Clears Brain Toxins.pdf');
  assert.equal(buildPdfFilename('', ''), 'Freedom_English_精讀講義.pdf');
});

test('buildPdfBodyHtml includes title, summary, note, quotes, quiz, and puts source URL at the bottom', () => {
  const html = buildPdfBodyHtml({
    article: sampleArticle,
    noteText: '睡飽很重要',
    capturedIds: ['s2'],
    quizAnswers: { 0: 1 },
    topic: '科學大腦',
  });

  assert.match(html, /為何睡眠能清理大腦毒素/);
  assert.doesNotMatch(html, /費曼內化筆記/);
  assert.match(html, /深層睡眠能沖走代謝廢物/);
  assert.match(html, /睡飽很重要/);
  assert.match(html, /Fluid flushes out metabolic waste\./);
  assert.match(html, /What happens in the brain during deep sleep\?/);
  assert.match(html, /你的作答：B（正確）/);
  assert.match(html, /https:\/\/example\.com\/sleep/);
  // Source URL appears after quiz, at the bottom of the PDF
  assert.ok(html.indexOf('https://example.com/sleep') > html.indexOf('What happens in the brain'));
  assert.doesNotMatch(html, /中英對照精讀全文/);
  assert.doesNotMatch(html, /oklch/i);
});

test('full-text PDF helpers support pure English and bilingual modes without notes/quiz clutter', () => {
  assert.equal(resolveFullTextPdfMode('en'), 'en');
  assert.equal(resolveFullTextPdfMode('bilingual'), 'bilingual');
  assert.equal(resolveFullTextPdfMode('blind'), 'bilingual');

  assert.equal(
    buildFullTextPdfFilename('為何睡眠能清理大腦毒素', 'Why Sleep Clears Brain Toxins', 'en'),
    'Why Sleep Clears Brain Toxins_純英文全文.pdf'
  );
  assert.equal(
    buildFullTextPdfFilename('為何睡眠能清理大腦毒素', 'Why Sleep Clears Brain Toxins', 'bilingual'),
    '為何睡眠能清理大腦毒素_中英全文.pdf'
  );

  const enHtml = buildFullTextPdfBodyHtml({
    article: sampleArticle,
    topic: '科學',
    mode: 'en',
  });
  assert.match(enHtml, /純英全文/);
  assert.match(enHtml, /While you sleep, your brain is active\./);
  assert.match(enHtml, /Fluid flushes out metabolic waste\./);
  assert.doesNotMatch(enHtml, /當你睡覺時，大腦依然活躍/);
  assert.doesNotMatch(enHtml, /液體會沖走代謝廢物/);
  assert.doesNotMatch(enHtml, /What happens in the brain during deep sleep/);
  assert.match(enHtml, /https:\/\/example\.com\/sleep/);
  assert.doesNotMatch(enHtml, /oklch/i);

  const biHtml = buildFullTextPdfBodyHtml({
    article: sampleArticle,
    topic: '科學',
    mode: 'bilingual',
  });
  assert.match(biHtml, /中英對照全文/);
  assert.match(biHtml, /當你睡覺時，大腦依然活躍/);
  assert.match(biHtml, /液體會沖走代謝廢物/);
  assert.doesNotMatch(biHtml, /翻譯：液體會沖走代謝廢物/);
  assert.match(biHtml, /break-inside:avoid/);
  assert.doesNotMatch(biHtml, /What happens in the brain during deep sleep/);
  assert.doesNotMatch(biHtml, /oklch/i);

  // 60-sentence long article renders cleanly with page-break blocks
  const longArticle: Article = {
    ...sampleArticle,
    sentences: Array.from({ length: 60 }, (_, i) => ({
      id: `long-${i}`,
      en: `Long article sentence number ${i + 1} with enough content to verify layout.`,
      zh: `長篇文章第 ${i + 1} 句測試內容。`,
    })),
  };
  const longHtml = buildFullTextPdfBodyHtml({
    article: longArticle,
    topic: '科學',
    mode: 'bilingual',
  });
  assert.match(longHtml, /共 60 句/);
  assert.match(longHtml, /#60/);
  assert.match(longHtml, /長篇文章第 60 句測試內容/);
});

test('buildNotionMarkdown includes quiz questions and source URL', () => {
  const md = buildNotionMarkdown({
    article: sampleArticle,
    noteText: '我的筆記',
    capturedIds: ['s1'],
    quizAnswers: {},
    topic: '科學大腦',
  });

  assert.match(md, /# 為何睡眠能清理大腦毒素/);
  assert.match(md, /核心理解測驗/);
  assert.match(md, /What happens in the brain during deep sleep\?/);
  assert.match(md, /正解：B/);
  assert.match(md, /https:\/\/example\.com\/sleep/);
});

test('normalizeSourceUrlInput trims, adds https when omitted, allows clearing, and rejects unsafe schemes', () => {
  assert.deepEqual(normalizeSourceUrlInput(''), { ok: true, url: undefined });
  assert.deepEqual(normalizeSourceUrlInput('   '), { ok: true, url: undefined });
  assert.deepEqual(normalizeSourceUrlInput('  https://example.com/a?x=1 '), {
    ok: true,
    url: 'https://example.com/a?x=1',
  });
  assert.deepEqual(normalizeSourceUrlInput('http://news.ycombinator.com/item?id=1'), {
    ok: true,
    url: 'http://news.ycombinator.com/item?id=1',
  });
  assert.deepEqual(normalizeSourceUrlInput('example.com/post/123'), {
    ok: true,
    url: 'https://example.com/post/123',
  });
  assert.deepEqual(normalizeSourceUrlInput('javascript:alert(1)'), { ok: false });
  assert.deepEqual(normalizeSourceUrlInput('ftp://example.com/file'), { ok: false });
  assert.deepEqual(normalizeSourceUrlInput('not a valid url'), { ok: false });
  assert.deepEqual(normalizeSourceUrlInput('justword'), { ok: false });
});
