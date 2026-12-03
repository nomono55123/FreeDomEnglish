export interface FetchedHistoryEntry {
  url: string;
  title: string;
  fetchedAt: number;
}

export const MAX_FETCHED_HISTORY = 300;
const TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
  'ref',
  'source',
  'ocid',
  'at_medium',
  'at_campaign',
  'cmpid',
]);

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'over', 'after',
  'before', 'says', 'said', 'new', 'news', 'how', 'why', 'what', 'who', 'when',
  'where', 'will', 'could', 'would', 'should', 'about', 'more', 'most', 'some',
  'than', 'their', 'there', 'they', 'have', 'has', 'had', 'are', 'was', 'were',
  'been', 'being', 'out', 'off', 'all', 'can', 'may', 'not', 'but', 'you',
  'your', 'his', 'her', 'its', 'our', 'one', 'two', 'three', 'level', 'amid',
  'around', 'under', 'between', 'against', 'during', 'through',
]);

export function normalizeArticleUrl(rawUrl?: string): string {
  const input = (rawUrl ?? '').trim();
  if (!input) return '';
  try {
    const u = new URL(input);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const kept: [string, string][] = [];
    u.searchParams.forEach((value, key) => {
      const k = key.toLowerCase();
      if (!k.startsWith('utm_') && !TRACKING_PARAMS.has(k)) {
        kept.push([k, value]);
      }
    });
    kept.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
    const search = kept.length > 0 ? `?${new URLSearchParams(kept).toString()}` : '';
    const pathname = u.pathname === '/' ? '/' : u.pathname.replace(/\/+$/, '');
    return `${u.protocol}//${host}${pathname}${search}`;
  } catch {
    return input.toLowerCase().replace(/\/+$/, '');
  }
}

export function normalizeTitleForExactMatch(title?: string): string {
  return (title ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .join(' ');
}

function stemWord(w: string): string {
  if (w.endsWith('ies') && w.length >= 5) return `${w.slice(0, -3)}y`;
  if (w.endsWith('es') && w.length >= 5 && /(?:sh|ch|x|z|s)es$/.test(w)) {
    return w.slice(0, -2);
  }
  if (w.endsWith('s') && !w.endsWith('ss') && w.length >= 4) {
    return w.slice(0, -1);
  }
  return w;
}

export function extractTitleKeywords(title?: string): string[] {
  const words = (title ?? '')
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
    .map(stemWord)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));

  return Array.from(new Set(words));
}

export function isSimilarTopicTitle(candidateTitle: string, existingTitles: string[]): boolean {
  const candSet = new Set(extractTitleKeywords(candidateTitle));
  if (candSet.size < 2) return false;

  for (const existing of existingTitles) {
    const existSet = new Set(extractTitleKeywords(existing));
    if (existSet.size < 2) continue;

    let intersection = 0;
    for (const w of candSet) {
      if (existSet.has(w)) intersection++;
    }
    if (intersection === 0) continue;

    const union = candSet.size + existSet.size - intersection;
    const jaccard = intersection / union;
    if (intersection >= 3 || (intersection >= 2 && jaccard >= 0.4)) {
      return true;
    }
  }
  return false;
}

export function isAlreadySeenArticle(
  candidate: { title?: string; link?: string },
  existingArticles: { titleEn?: string; title?: string; sourceUrl?: string }[],
  history: FetchedHistoryEntry[]
): boolean {
  const normUrl = normalizeArticleUrl(candidate.link);
  const normTitle = normalizeTitleForExactMatch(candidate.title);

  for (const a of existingArticles) {
    if (normUrl && normalizeArticleUrl(a.sourceUrl) === normUrl) return true;
    if (normTitle) {
      if (normalizeTitleForExactMatch(a.titleEn) === normTitle) return true;
      if (normalizeTitleForExactMatch(a.title) === normTitle) return true;
    }
  }

  for (const h of history) {
    if (normUrl && normalizeArticleUrl(h.url) === normUrl) return true;
    if (normTitle && normalizeTitleForExactMatch(h.title) === normTitle) return true;
  }

  return false;
}

export function recordFetchedHistory(
  history: FetchedHistoryEntry[],
  entry: { url?: string; title?: string; fetchedAt?: number }
): FetchedHistoryEntry[] {
  const normUrl = normalizeArticleUrl(entry.url);
  const title = (entry.title ?? '').trim();
  if (!normUrl && !title) return history;

  const normTitle = normalizeTitleForExactMatch(title);
  const filtered = history.filter((h) => {
    if (normUrl && normalizeArticleUrl(h.url) === normUrl) return false;
    if (normTitle && normalizeTitleForExactMatch(h.title) === normTitle) return false;
    return true;
  });

  const next: FetchedHistoryEntry = {
    url: normUrl || entry.url || '',
    title,
    fetchedAt: entry.fetchedAt ?? Date.now(),
  };

  return [next, ...filtered].slice(0, MAX_FETCHED_HISTORY);
}
