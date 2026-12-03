import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeArticleUrl,
  extractTitleKeywords,
  isSimilarTopicTitle,
  isAlreadySeenArticle,
  recordFetchedHistory,
} from '../src/lib/articleDedupe.ts';

test('normalizeArticleUrl strips utm params, www, trailing slash, and hash', () => {
  assert.equal(
    normalizeArticleUrl('https://www.bbc.com/news/world-123/?utm_source=rss&utm_medium=feed#top'),
    'https://bbc.com/news/world-123'
  );
  assert.equal(
    normalizeArticleUrl('https://BBC.COM/news/world-123'),
    'https://bbc.com/news/world-123'
  );
});

test('extractTitleKeywords removes stopwords and stems simple plurals', () => {
  const kws = extractTitleKeywords("Ukraine war: Russia's drones attack Kyiv overnight");
  assert.ok(kws.includes('ukraine'));
  assert.ok(kws.includes('russia'));
  assert.ok(kws.includes('drone'));
  assert.ok(kws.includes('kyiv'));
  assert.ok(!kws.includes('the'));
});

test('isSimilarTopicTitle catches same news event across outlets without blocking unrelated stories', () => {
  const existing = [
    "Russia launches overnight drone attack on Kyiv energy sites",
    "Why deep sleep clears metabolic toxins from the brain",
  ];
  assert.equal(
    isSimilarTopicTitle("Ukraine war: Russian drones attack Kyiv power grid", existing),
    true
  );
  assert.equal(
    isSimilarTopicTitle("Brain scans reveal autism differences in young children", existing),
    false
  );
});

test('isAlreadySeenArticle checks normalized URLs, titles, and deleted history', () => {
  const articles = [
    {
      title: '中文標題',
      titleEn: 'Sleep clears brain waste',
      sourceUrl: 'https://www.sciencedaily.com/releases/2026/11/123.htm',
    },
  ];
  const history = [
    {
      url: 'https://bbc.com/news/deleted-article',
      title: 'Deleted BBC Story',
      fetchedAt: Date.now(),
    },
  ];

  assert.equal(
    isAlreadySeenArticle(
      { title: 'Different title', link: 'https://sciencedaily.com/releases/2026/11/123.htm/?utm_source=rss' },
      articles,
      history
    ),
    true
  );
  assert.equal(
    isAlreadySeenArticle(
      { title: 'Deleted BBC Story', link: 'https://other.example.com/x' },
      articles,
      history
    ),
    true
  );
  assert.equal(
    isAlreadySeenArticle(
      { title: 'Brand New Story', link: 'https://bbc.com/news/fresh-story' },
      articles,
      history
    ),
    false
  );
});

test('recordFetchedHistory deduplicates and keeps newest first', () => {
  let hist = recordFetchedHistory([], { url: 'https://www.a.com/1/?utm_source=x', title: 'First', fetchedAt: 100 });
  hist = recordFetchedHistory(hist, { url: 'https://a.com/2', title: 'Second', fetchedAt: 200 });
  hist = recordFetchedHistory(hist, { url: 'https://a.com/1', title: 'First', fetchedAt: 300 });
  assert.equal(hist.length, 2);
  assert.equal(hist[0].title, 'First');
  assert.equal(hist[0].fetchedAt, 300);
});
