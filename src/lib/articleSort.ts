export const UNSTARRED_TTL_DAYS = 7;
const DAY_MS = 86_400_000;

export interface SortableArticleLike {
  id: string;
  isStarred: boolean;
  createdAt?: number;
  publishedAt?: number;
}

export function getArticleTimestamp(article: Pick<SortableArticleLike, 'id' | 'createdAt'>): number {
  if (typeof article.createdAt === 'number' && Number.isFinite(article.createdAt) && article.createdAt > 0) {
    return article.createdAt;
  }
  const m = article.id.match(/^art-(\d{10,})$/);
  if (m) {
    const parsed = Number(m[1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  // Built-in starter articles keep stable relative order below user articles
  if (article.id === 'art-1') return 2;
  if (article.id === 'art-2') return 1;
  return 0;
}

export function getUserCreationTimestamp(article: Pick<SortableArticleLike, 'id' | 'createdAt'>): number | null {
  if (typeof article.createdAt === 'number' && Number.isFinite(article.createdAt) && article.createdAt > 0) {
    return article.createdAt;
  }
  const m = article.id.match(/^art-(\d{10,})$/);
  if (m) {
    const parsed = Number(m[1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

export function sortArticles<T extends SortableArticleLike>(
  articles: readonly T[],
  order: 'newest' | 'oldest'
): T[] {
  return [...articles].sort((a, b) => {
    const diff = getArticleTimestamp(b) - getArticleTimestamp(a);
    return order === 'newest' ? diff : -diff;
  });
}

export function pruneExpiredUnstarredArticles<T extends SortableArticleLike>(
  articles: readonly T[],
  now = Date.now(),
  ttlDays = UNSTARRED_TTL_DAYS
): { kept: T[]; removed: T[] } {
  const maxAgeMs = ttlDays * DAY_MS;
  const kept: T[] = [];
  const removed: T[] = [];

  for (const a of articles) {
    if (a.isStarred) {
      kept.push(a);
      continue;
    }
    const createdTs = getUserCreationTimestamp(a);
    if (createdTs !== null && now - createdTs > maxAgeMs) {
      removed.push(a);
    } else {
      kept.push(a);
    }
  }

  // Always retain at least 1 article so the player never becomes empty
  if (kept.length === 0 && removed.length > 0) {
    const sortedRemoved = sortArticles(removed, 'newest');
    kept.push(sortedRemoved[0]);
    return { kept, removed: sortedRemoved.slice(1) };
  }

  return { kept, removed };
}

export function getRemainingDays(
  article: Pick<SortableArticleLike, 'id' | 'isStarred' | 'createdAt'>,
  now = Date.now(),
  ttlDays = UNSTARRED_TTL_DAYS
): number | null {
  if (article.isStarred) return null;
  const createdTs = getUserCreationTimestamp(article);
  if (createdTs === null) return null;
  const remainingMs = createdTs + ttlDays * DAY_MS - now;
  return Math.max(0, Math.ceil(remainingMs / DAY_MS));
}
