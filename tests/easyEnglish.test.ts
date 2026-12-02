import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isEasyEnglishSource, filterFeedItems } from '../src/lib/easyEnglish.ts';

test('isEasyEnglishSource: 三站文章網址（含 www. 與不含）回 true', () => {
  assert.equal(isEasyEnglishSource('https://learningenglish.voanews.com/a/some-story/123.html'), true);
  assert.equal(isEasyEnglishSource('https://breakingnewsenglish.com/2612/261201-x.html'), true);
  assert.equal(isEasyEnglishSource('https://www.breakingnewsenglish.com/2612/261201-x.html'), true);
  assert.equal(isEasyEnglishSource('https://newsinlevels.com/products/x-level-1/'), true);
  assert.equal(isEasyEnglishSource('https://www.newsinlevels.com/products/x-level-1/'), true);
});

test('isEasyEnglishSource: 其他網域、空值、非網址回 false', () => {
  assert.equal(isEasyEnglishSource('https://www.voanews.com/a/x'), false);
  assert.equal(isEasyEnglishSource(undefined), false);
  assert.equal(isEasyEnglishSource(''), false);
  assert.equal(isEasyEnglishSource('not a url'), false);
});

test('isEasyEnglishSource: 不比對 query 或路徑裡的字串', () => {
  assert.equal(isEasyEnglishSource('https://evil.com/?u=newsinlevels.com'), false);
  assert.equal(isEasyEnglishSource('https://evil.com/learningenglish.voanews.com/a'), false);
  assert.equal(isEasyEnglishSource('https://newsinlevels.com.evil.com/a'), false);
});

test('filterFeedItems: News in Levels 只留 level 1（level 10 不算）', () => {
  const items = [
    { title: 'X – level 1' },
    { title: 'Y - level 1' },
    { title: 'Z – level 2' },
    { title: 'W – level 10' },
  ];
  const out = filterFeedItems('https://www.newsinlevels.com/feed/', items);
  assert.deepEqual(out.map(i => i.title), ['X – level 1', 'Y - level 1']);
});

test('filterFeedItems: 其他 feed 原樣回傳', () => {
  const items = [{ title: 'A – level 2' }, { title: 'B' }, {}];
  assert.deepEqual(filterFeedItems('https://breakingnewsenglish.com/rss.xml', items), items);
});
