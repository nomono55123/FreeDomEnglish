export interface SessionLike {
  username: string;
  isGuest?: boolean;
}

export function accountScope(session: SessionLike | null | undefined): string {
  if (!session) return '__anon__';
  if (session.isGuest) return '__guest__';
  const clean = session.username.trim().toLowerCase();
  return clean || '__anon__';
}

export function scopedStorageKey(scope: string, name: string): string {
  return `hydrogen_u:${scope}:${name}`;
}

export function cleanPendingVocabMeaning(meaning: string): string {
  const cleaned = meaning
    .replace(/（語境對齊中\.\.\.）/g, '')
    .replace(/⚡\s*正在對齊本句語境詞義\.\.\./g, '')
    .trim();
  return cleaned || '（尚未取得釋義）';
}
