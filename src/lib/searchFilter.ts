// 書庫與生字庫關鍵字搜尋、文章閱讀進度百分比計算與睡眠倒數格式化輔助函式

export interface SearchableArticle {
  title?: string;
  titleEn?: string;
  summary?: string;
  keywords?: string[];
  topic?: string;
}

export interface SearchableVocab {
  word?: string;
  phonetic?: string;
  meaning?: string;
  sentenceEn?: string;
  sentenceZh?: string;
}

export function normalizeSearchQuery(raw: string): string {
  return (raw || '').trim().toLowerCase();
}

export function matchesArticleSearch(article: SearchableArticle, rawQuery: string): boolean {
  const q = normalizeSearchQuery(rawQuery);
  if (!q) return true;
  const haystacks = [
    article.title || '',
    article.titleEn || '',
    article.summary || '',
    article.topic || '',
    ...(article.keywords || []),
  ];
  return haystacks.some((field) => field.toLowerCase().includes(q));
}

export function matchesVocabSearch(vocab: SearchableVocab, rawQuery: string): boolean {
  const q = normalizeSearchQuery(rawQuery);
  if (!q) return true;
  const haystacks = [
    vocab.word || '',
    vocab.phonetic || '',
    vocab.meaning || '',
    vocab.sentenceEn || '',
    vocab.sentenceZh || '',
  ];
  return haystacks.some((field) => field.toLowerCase().includes(q));
}

export function computeArticleProgressPercent(currentIndex: number, totalSentences: number): number {
  if (!Number.isFinite(totalSentences) || totalSentences <= 0) return 0;
  const clampedIdx = Math.min(Math.max(0, Math.floor(currentIndex)), totalSentences - 1);
  return Math.round(((clampedIdx + 1) / totalSentences) * 100);
}

export function formatCountdownSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
