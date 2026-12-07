export interface ResumePosition {
  articleId: string;
  index: number;
}

export function resolveResumePosition(
  _saved: unknown,
  _articles: { id: string; sentences: unknown[] }[]
): ResumePosition | null {
  throw new Error('not implemented');
}
