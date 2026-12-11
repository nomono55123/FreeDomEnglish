// 拉取雲端資料後的合併：伺服器資料＋本機狀態＋刪除黑名單 → 合併後各欄位。
import type { VocabItem } from '../data/mockData';
import { recordFetchedHistory, type FetchedHistoryEntry } from './articleDedupe.ts';
import { pruneExpiredUnstarredArticles, sortArticles, type SortableArticleLike } from './articleSort.ts';
import {
  mergeBuiltinListeningSrsMaps,
  mergeBuiltinSrsMaps,
  mergeVocabOnPull,
  type ListeningSrsRecord,
  type SrsRecord,
} from './vocabSrs.ts';

export interface SyncArticleLike extends SortableArticleLike {
  sentences?: { zh?: string }[];
  quiz?: unknown;
}

export interface SyncedPreferences {
  speechRateEn: number;
  speechRateZh: number;
  readingFontScale: string;
  voiceEngine: string;
  preferredEnVoice: string;
  preferredZhVoice: string;
  pauseGap: number;
  autoResumeAfterLookup: boolean;
  pinnedFeedUrls?: string[];
  preferencesUpdatedAt: number;
}

export interface SyncState<A extends SyncArticleLike, V extends VocabItem> {
  articles: A[];
  vocabList: V[];
  capturedIds: string[];
  userNotes: Record<string, string>;
  fetchedHistory: FetchedHistoryEntry[];
  quizAnswers: Record<string, Record<number, number>>;
  builtinSrs: Record<string, SrsRecord>;
  builtinListeningSrs?: Record<string, ListeningSrsRecord>;
  preferences?: SyncedPreferences;
  geminiKey: string;
}

export interface SyncMergeOptions {
  deletedVocab: Set<string>;
  translatingIds: Set<string>;
  now?: number;
}

// 下面每個欄位函式：伺服器沒有該欄位時原樣回傳本機值（同一個參照）。

export function mergeArticles<A extends SyncArticleLike>(
  server: A[],
  local: A[],
  translatingIds: Set<string>,
  now?: number
): A[] {
  const localById = new Map<string, A>(local.map((a) => [a.id, a]));
  const merged = new Map<string, A>();
  for (const srv of server) {
    const loc = localById.get(srv.id);
    const locDone = loc?.sentences?.some((s) => s.zh && !s.zh.startsWith('⏳'));
    const srvPending = srv.sentences?.some((s) => (s.zh || '').startsWith('⏳'));
    const base = translatingIds.has(srv.id) || locDone || srvPending ? (loc || srv) : srv;
    merged.set(srv.id, { ...base, quiz: base.quiz || srv.quiz || loc?.quiz });
  }
  for (const a of local) {
    if (!merged.has(a.id)) merged.set(a.id, a);
  }
  const { kept } = pruneExpiredUnstarredArticles(Array.from(merged.values()), now);
  return sortArticles(kept, 'newest');
}

export function mergeVocabList<V extends VocabItem>(server: V[] | undefined, local: V[], deleted: Set<string>): V[] {
  return Array.isArray(server) ? mergeVocabOnPull<V>(server, local, deleted) : local;
}

export function mergeCapturedIds(server: string[] | undefined, local: string[]): string[] {
  return Array.isArray(server) ? server : local;
}

/** userNotes、quizAnswers：本機優先。 */
export function mergeLocalFirst<T extends object>(server: T | undefined, local: T): T {
  return server && typeof server === 'object' ? { ...server, ...local } : local;
}

export function mergeFetchedHistory(
  server: FetchedHistoryEntry[] | undefined,
  local: FetchedHistoryEntry[]
): FetchedHistoryEntry[] {
  if (!Array.isArray(server)) return local;
  let next = [...server];
  for (const h of local) next = recordFetchedHistory(next, h);
  return next;
}

export function mergeBuiltinSrs(
  server: Record<string, SrsRecord> | undefined,
  local: Record<string, SrsRecord>
): Record<string, SrsRecord> {
  return server && typeof server === 'object' ? mergeBuiltinSrsMaps(local, server) : local;
}

export function mergeBuiltinListeningSrs(
  server: Record<string, ListeningSrsRecord> | undefined,
  local: Record<string, ListeningSrsRecord> | undefined
): Record<string, ListeningSrsRecord> | undefined {
  if (server && typeof server === 'object') {
    return mergeBuiltinListeningSrsMaps(local || {}, server);
  }
  return local;
}

export function mergePreferences(
  server: SyncedPreferences | undefined,
  local: SyncedPreferences | undefined
): SyncedPreferences | undefined {
  if (!server || typeof server !== 'object') return local;
  if (!local || typeof local !== 'object') return server;
  const srvTs = Number(server.preferencesUpdatedAt || 0);
  const locTs = Number(local.preferencesUpdatedAt || 0);
  if (locTs > srvTs) return local;
  return server;
}

export function mergeGeminiKey(server: string | undefined, local: string): string {
  return local || server || '';
}

/** server.articles 由呼叫端先做完 normalize；server 缺的欄位保留本機值。 */
export function mergeSyncState<A extends SyncArticleLike, V extends VocabItem>(
  server: Partial<SyncState<A, V>> & { articles: A[] },
  local: SyncState<A, V>,
  options: SyncMergeOptions
): SyncState<A, V> {
  const mergedListening = mergeBuiltinListeningSrs(
    server.builtinListeningSrs,
    local.builtinListeningSrs
  );
  const mergedPreferences = mergePreferences(server.preferences, local.preferences);
  return {
    articles: mergeArticles(server.articles, local.articles, options.translatingIds, options.now),
    vocabList: mergeVocabList(server.vocabList, local.vocabList, options.deletedVocab),
    capturedIds: mergeCapturedIds(server.capturedIds, local.capturedIds),
    userNotes: mergeLocalFirst(server.userNotes, local.userNotes),
    fetchedHistory: mergeFetchedHistory(server.fetchedHistory, local.fetchedHistory),
    quizAnswers: mergeLocalFirst(server.quizAnswers, local.quizAnswers),
    builtinSrs: mergeBuiltinSrs(server.builtinSrs, local.builtinSrs),
    ...(mergedListening !== undefined ? { builtinListeningSrs: mergedListening } : {}),
    ...(mergedPreferences !== undefined ? { preferences: mergedPreferences } : {}),
    geminiKey: mergeGeminiKey(server.geminiKey, local.geminiKey),
  };
}
