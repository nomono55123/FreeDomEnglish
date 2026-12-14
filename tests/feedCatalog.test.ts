import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RSS_FEEDS,
  TOPIC_LIST,
  filterFeedCatalog,
  getAvailableLibraryTopics,
  inferTopicFromArticle,
  normalizePinnedFeedUrls,
  normalizeTopicCategory,
  pickShuffledFeeds,
} from '../src/lib/feedCatalog.ts';

test('RSS_FEEDS covers all 8 concise 2-char topics without duplicate URLs', () => {
  assert.deepEqual(TOPIC_LIST, ['入門', '國際', '財經', '科技', '科學', '健康', '影視', '人文']);
  const urls = RSS_FEEDS.map((f) => f.url);
  assert.equal(new Set(urls).size, urls.length);
  for (const topic of TOPIC_LIST) {
    assert.ok(
      RSS_FEEDS.some((f) => f.topic === topic),
      `Expected at least one feed for topic ${topic}`
    );
  }
});

test('normalizeTopicCategory maps new and legacy topic names seamlessly', () => {
  assert.equal(normalizeTopicCategory('科技'), '科技');
  assert.equal(normalizeTopicCategory('簡易英文'), '入門');
  assert.equal(normalizeTopicCategory('國際物語'), '國際');
  assert.equal(normalizeTopicCategory('國際時事'), '國際');
  assert.equal(normalizeTopicCategory('金融經濟'), '財經');
  assert.equal(normalizeTopicCategory('科學大腦'), '科學');
  assert.equal(normalizeTopicCategory('心理人性'), '健康');
  assert.equal(normalizeTopicCategory('不存在'), null);
});

test('inferTopicFromArticle respects fallback, sourceUrl hints, and legacy topics', () => {
  assert.equal(
    inferTopicFromArticle({ title: 'Anything', sourceUrl: 'https://aeon.co/essays/foo', topic: '心理人性' }),
    '科學'
  );
  assert.equal(
    inferTopicFromArticle({ title: 'AI boom', sourceUrl: 'https://techcrunch.com/2026/12/ai' }),
    '科技'
  );
  assert.equal(
    inferTopicFromArticle({ title: 'VOA story', sourceUrl: 'https://learningenglish.voanews.com/a/123.html' }),
    '入門'
  );
  assert.equal(
    inferTopicFromArticle({ title: 'Old article', topic: '金融經濟' }),
    '財經'
  );
  assert.equal(
    inferTopicFromArticle({ title: 'Sleep clears brain', summary: '大腦在睡眠中清理代謝廢物' }),
    '科學'
  );
  assert.equal(
    inferTopicFromArticle({ title: 'Anything' }, '影視'),
    '影視'
  );
});

test('normalizePinnedFeedUrls keeps only valid unique known feed URLs', () => {
  const validA = RSS_FEEDS[0].url;
  const validB = RSS_FEEDS[5].url;
  assert.deepEqual(
    normalizePinnedFeedUrls([validA, 'https://invalid.example.com/rss', validA, validB, 123]),
    [validA, validB]
  );
  assert.deepEqual(normalizePinnedFeedUrls(null), []);
});

test('filterFeedCatalog filters by topicTab (favorites/all/specific) and hintLevel', () => {
  const techCrunch = RSS_FEEDS.find((f) => f.name === 'TechCrunch')!;
  const theVerge = RSS_FEEDS.find((f) => f.name === 'The Verge')!;

  const favOnly = filterFeedCatalog(RSS_FEEDS, {
    topicTab: 'favorites',
    levelFilter: 'all',
    pinnedUrls: [techCrunch.url, theVerge.url],
  });
  assert.equal(favOnly.length, 2);

  const favEasy = filterFeedCatalog(RSS_FEEDS, {
    topicTab: 'favorites',
    levelFilter: 'Easy',
    pinnedUrls: [techCrunch.url, theVerge.url],
  });
  assert.deepEqual(favEasy.map((f) => f.name), ['The Verge']);

  const techHard = filterFeedCatalog(RSS_FEEDS, {
    topicTab: '科技',
    levelFilter: 'Hard',
    pinnedUrls: [],
  });
  assert.deepEqual(techHard.map((f) => f.name), ['Ars Technica']);
});

test('pickShuffledFeeds preserves all elements without mutating input', () => {
  const subset = RSS_FEEDS.slice(0, 5);
  const shuffled = pickShuffledFeeds(subset, () => 0.2);
  assert.equal(shuffled.length, subset.length);
  assert.deepEqual(
    [...shuffled.map((f) => f.url)].sort(),
    [...subset.map((f) => f.url)].sort()
  );
});

test('getAvailableLibraryTopics returns only topics present in articles preserving TOPIC_LIST order', () => {
  const arts = [
    { title: 'A', topic: '科技' },
    { title: 'B', topic: '簡易英文' },
    { title: 'C', topic: '科技' },
  ];
  assert.deepEqual(getAvailableLibraryTopics(arts), ['入門', '科技']);
});
