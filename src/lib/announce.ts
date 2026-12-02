const CJK = /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/;

// 自動連播換篇時要先唸的英文提示。titleEn 優先；沒有時 title 只在不含 CJK 字元時才唸
// （英文 TTS 唸中文會亂），其餘退回不帶標題的提示。
export function nextArticleAnnouncement(
  titleEn: string | null | undefined,
  title: string | null | undefined,
): string {
  const en = (titleEn ?? '').trim();
  if (en) return `Next article: ${en}`;
  const t = (title ?? '').trim();
  if (t && !CJK.test(t)) return `Next article: ${t}`;
  return 'Next article.';
}

// 只有「自動連播剛換到這篇、且從第 0 句開始」才唸標題。
export function shouldAnnounceTitle(
  pendingId: string | null | undefined,
  currentId: string,
  index: number,
): boolean {
  return !!pendingId && pendingId === currentId && index === 0;
}
