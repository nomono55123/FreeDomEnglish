import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  accountScope,
  scopedStorageKey,
  cleanPendingVocabMeaning,
} from '../src/lib/accountStorage.ts';

test('accountScope isolates distinct users, guest, and anonymous sessions', () => {
  assert.equal(accountScope({ username: 'Test' }), 'test');
  assert.equal(accountScope({ username: 'best ' }), 'best');
  assert.equal(accountScope({ username: '訪客模式', isGuest: true }), '__guest__');
  assert.equal(accountScope(null), '__anon__');
  assert.notEqual(
    scopedStorageKey(accountScope({ username: 'test' }), 'articles'),
    scopedStorageKey(accountScope({ username: 'best' }), 'articles')
  );
});

test('cleanPendingVocabMeaning strips alignment placeholder text', () => {
  assert.equal(
    cleanPendingVocabMeaning('(adverb) 顯著地（語境對齊中...）'),
    '(adverb) 顯著地'
  );
  assert.equal(
    cleanPendingVocabMeaning('⚡ 正在對齊本句語境詞義...'),
    '（尚未取得釋義）'
  );
});
