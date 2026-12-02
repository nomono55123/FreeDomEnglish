import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextArticleAnnouncement, shouldAnnounceTitle } from '../src/lib/announce.ts';

test('nextArticleAnnouncement: titleEn 有值 → 唸 titleEn', () => {
  assert.equal(nextArticleAnnouncement('The Rise of AI', '人工智慧的崛起'), 'Next article: The Rise of AI');
});

test('nextArticleAnnouncement: titleEn 空白、title 是英文 → 唸 title', () => {
  assert.equal(nextArticleAnnouncement('   ', 'Daily Briefing'), 'Next article: Daily Briefing');
  assert.equal(nextArticleAnnouncement('', 'Daily Briefing'), 'Next article: Daily Briefing');
});

test('nextArticleAnnouncement: titleEn 空白、title 含中文 → Next article.', () => {
  assert.equal(nextArticleAnnouncement('', '每日簡報'), 'Next article.');
  assert.equal(nextArticleAnnouncement('  ', 'AI 每日簡報'), 'Next article.');
});

test('nextArticleAnnouncement: 兩者都空 → Next article.', () => {
  assert.equal(nextArticleAnnouncement('', ''), 'Next article.');
  assert.equal(nextArticleAnnouncement('  ', '  '), 'Next article.');
  assert.equal(nextArticleAnnouncement(undefined, undefined), 'Next article.');
});

test('nextArticleAnnouncement: 前後空白被 trim', () => {
  assert.equal(nextArticleAnnouncement('  Hello World  ', ''), 'Next article: Hello World');
  assert.equal(nextArticleAnnouncement('', '  Hello World \n'), 'Next article: Hello World');
});

test('shouldAnnounceTitle: pendingId 為 null → false', () => {
  assert.equal(shouldAnnounceTitle(null, 'a1', 0), false);
});

test('shouldAnnounceTitle: id 不同 → false', () => {
  assert.equal(shouldAnnounceTitle('a2', 'a1', 0), false);
});

test('shouldAnnounceTitle: index 非 0 → false', () => {
  assert.equal(shouldAnnounceTitle('a1', 'a1', 3), false);
});

test('shouldAnnounceTitle: id 相同且 index 為 0 → true', () => {
  assert.equal(shouldAnnounceTitle('a1', 'a1', 0), true);
});
