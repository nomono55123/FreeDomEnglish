export const MAX_PHRASE_WORDS = 6;

export function tokenizeSentence(sentenceEn: string): string[] {
  return sentenceEn.split(' ');
}

export function cleanToken(raw: string): string {
  return raw.replace(/[^a-zA-Z-]/g, '').toLowerCase();
}

export function buildPhrase(tokens: string[], start: number, end: number): string {
  return tokens
    .slice(start, end + 1)
    .map(cleanToken)
    .filter((t) => t !== '')
    .join(' ');
}

export function extendPhraseRange(
  tokens: string[],
  start: number,
  end: number,
  dir: 'prev' | 'next',
): { start: number; end: number } | null {
  let i = dir === 'prev' ? start - 1 : end + 1;
  while (i >= 0 && i < tokens.length && cleanToken(tokens[i]) === '') {
    i += dir === 'prev' ? -1 : 1;
  }
  if (i < 0 || i >= tokens.length) return null;
  const range = dir === 'prev' ? { start: i, end } : { start, end: i };
  const count = buildPhrase(tokens, range.start, range.end).split(' ').length;
  return count > MAX_PHRASE_WORDS ? null : range;
}

export function normalizeVocabWord(word: string): string {
  return word
    .toLowerCase()
    .replace(/[^a-z\s-]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .join(' ');
}
