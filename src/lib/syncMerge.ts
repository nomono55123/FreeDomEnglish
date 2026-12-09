// 拉取雲端資料後的合併：伺服器資料＋本機狀態＋刪除黑名單 → 合併後各欄位。
import type { VocabItem } from '../data/mockData';
import type { FetchedHistoryEntry } from './articleDedupe.ts';
import type { SortableArticleLike } from './articleSort.ts';
import type { SrsRecord } from './vocabSrs.ts';

export interface SyncArticleLike extends SortableArticleLike {
  sentences?: { zh?: string }[];
  quiz?: unknown;
}

export interface SyncState<A extends SyncArticleLike, V extends VocabItem> {
  articles: A[];
  vocabList: V[];
  capturedIds: string[];
  userNotes: Record<string, string>;
  fetchedHistory: FetchedHistoryEntry[];
  quizAnswers: Record<string, Record<number, number>>;
  builtinSrs: Record<string, SrsRecord>;
  geminiKey: string;
}

export interface SyncMergeOptions {
  deletedVocab: Set<string>;
  translatingIds: Set<string>;
  now?: number;
}

/** server.articles 由呼叫端先做完 normalize；server 缺的欄位保留本機值。 */
export function mergeSyncState<A extends SyncArticleLike, V extends VocabItem>(
  _server: Partial<SyncState<A, V>> & { articles: A[] },
  _local: SyncState<A, V>,
  _options: SyncMergeOptions
): SyncState<A, V> {
  throw new Error('not implemented');
}
