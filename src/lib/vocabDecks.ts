import type { BuiltinVocabEntry, VocabPracticeMode } from './vocabSrs';

let cachedNgsl: BuiltinVocabEntry[] | null = null;
let cachedToeic: BuiltinVocabEntry[] | null = null;
let inflightNgsl: Promise<BuiltinVocabEntry[]> | null = null;
let inflightToeic: Promise<BuiltinVocabEntry[]> | null = null;

export function getCachedBuiltinDecks(): {
  ngsl: BuiltinVocabEntry[];
  toeic: BuiltinVocabEntry[];
} {
  return {
    ngsl: cachedNgsl || [],
    toeic: cachedToeic || [],
  };
}

export async function loadNgslDeck(): Promise<BuiltinVocabEntry[]> {
  if (cachedNgsl) return cachedNgsl;
  if (!inflightNgsl) {
    inflightNgsl = fetch('/data/vocab_ngsl.json')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data: BuiltinVocabEntry[]) => {
        cachedNgsl = data;
        return data;
      })
      .finally(() => {
        inflightNgsl = null;
      });
  }
  return inflightNgsl;
}

export async function loadToeicDeck(): Promise<BuiltinVocabEntry[]> {
  if (cachedToeic) return cachedToeic;
  if (!inflightToeic) {
    inflightToeic = fetch('/data/vocab_toeic.json')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data: BuiltinVocabEntry[]) => {
        cachedToeic = data;
        return data;
      })
      .finally(() => {
        inflightToeic = null;
      });
  }
  return inflightToeic;
}

export async function loadBuiltinDecksForMode(mode: VocabPracticeMode): Promise<{
  ngsl: BuiltinVocabEntry[];
  toeic: BuiltinVocabEntry[];
}> {
  const needNgsl = mode === 'ngsl' || mode === 'mixed';
  const needToeic = mode === 'toeic' || mode === 'mixed';

  const [ngsl, toeic] = await Promise.all([
    needNgsl ? loadNgslDeck() : Promise.resolve(cachedNgsl || []),
    needToeic ? loadToeicDeck() : Promise.resolve(cachedToeic || []),
  ]);

  return { ngsl, toeic };
}
