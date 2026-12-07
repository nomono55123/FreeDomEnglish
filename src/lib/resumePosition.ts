export interface ResumePosition {
  articleId: string;
  index: number;
}

export function resolveResumePosition(
  saved: unknown,
  articles: { id: string; sentences: unknown[] }[]
): ResumePosition | null {
  if (!saved || typeof saved !== 'object') return null;
  const { articleId, index } = saved as Partial<ResumePosition>;
  if (typeof articleId !== 'string' || typeof index !== 'number') return null;
  const article = articles.find((a) => a.id === articleId);
  if (!article) return null;
  const last = Math.max(article.sentences.length - 1, 0);
  return { articleId, index: Math.min(Math.max(Math.trunc(index) || 0, 0), last) };
}
