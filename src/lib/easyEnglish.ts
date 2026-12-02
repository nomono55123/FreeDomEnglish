const EASY_HOSTS = new Set([
  'learningenglish.voanews.com',
  'breakingnewsenglish.com',
  'www.breakingnewsenglish.com',
  'newsinlevels.com',
  'www.newsinlevels.com',
]);

export function isEasyEnglishSource(url?: string): boolean {
  if (!url) return false;
  try {
    return EASY_HOSTS.has(new URL(url).hostname.toLowerCase());
  } catch {
    return false;
  }
}

const isNewsInLevelsFeed = (feedUrl: string): boolean => {
  try {
    const h = new URL(feedUrl).hostname.toLowerCase();
    return h === 'newsinlevels.com' || h === 'www.newsinlevels.com';
  } catch {
    return false;
  }
};

export function filterFeedItems<T extends { title?: string }>(feedUrl: string, items: T[]): T[] {
  if (!isNewsInLevelsFeed(feedUrl)) return items;
  return items.filter(i => /level\s*1\s*$/i.test(i.title || ''));
}
