import type { VocabItem } from '../data/mockData';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const NEW_CORRECT_DAYS = 7;
export const MAX_INTERVAL_DAYS = 180;
export const SINGLE_WORD_REGEX = /^[a-zA-Z]+$/;

export type VocabPracticeMode = 'user' | 'ngsl' | 'toeic' | 'mixed';

export interface SrsRecord {
  isTested: boolean;
  intervalDays: number;
  nextReviewAt: number;
  srsUpdatedAt?: number;
}

export interface BuiltinVocabEntry {
  word: string;
  meaning: string;
  wordForms: string[];
  sentence: string;
  sentenceZh: string;
  starRating?: number;
  scoreRange?: string;
  tags: string[];
  source: 'builtin';
}

export interface QuizCandidate {
  key: string;
  word: string;
  meaning: string;
  phonetic?: string;
  wordForms: string[];
  sentenceEn: string;
  sentenceZh: string;
  source: 'user' | 'builtin';
  tags: string[];
  starRating?: number;
  scoreRange?: string;
  isTested: boolean;
  intervalDays: number;
  nextReviewAt: number;
}

export interface ClozePrompt {
  sentenceBefore: string;
  sentenceAfter: string;
  matchedInSentence: string | null;
  preservedSuffix: string;
  expectedWord: string;
  baseWordHint?: string;
}

export interface QuizPoolStats {
  totalEligible: number;
  freshCount: number;
  dueCount: number;
  scheduledFutureCount: number;
  earliestNextReviewAt: number | null;
}

export function computeNextSrs(
  prev: Partial<SrsRecord> | undefined,
  isCorrect: boolean,
  nowMs = Date.now()
): SrsRecord {
  if (!isCorrect) {
    return {
      isTested: true,
      intervalDays: 1,
      nextReviewAt: nowMs + DAY_MS,
      srsUpdatedAt: nowMs,
    };
  }

  if (!prev?.isTested) {
    return {
      isTested: true,
      intervalDays: NEW_CORRECT_DAYS,
      nextReviewAt: nowMs + NEW_CORRECT_DAYS * DAY_MS,
      srsUpdatedAt: nowMs,
    };
  }

  const nextDays = Math.min(MAX_INTERVAL_DAYS, Math.max(1, prev.intervalDays || 1) * 2);
  return {
    isTested: true,
    intervalDays: nextDays,
    nextReviewAt: nowMs + nextDays * DAY_MS,
    srsUpdatedAt: nowMs,
  };
}

function shuffleWithRng<T>(arr: T[], rng: () => number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function isEligibleQuizCandidate(c: Pick<QuizCandidate, 'word' | 'meaning' | 'sentenceEn'>): boolean {
  const w = (c.word || '').trim();
  return (
    SINGLE_WORD_REGEX.test(w) &&
    Boolean((c.meaning || '').trim()) &&
    Boolean((c.sentenceEn || '').trim())
  );
}

export function getQuizPoolStats(candidates: QuizCandidate[], nowMs = Date.now()): QuizPoolStats {
  const eligible = candidates.filter(isEligibleQuizCandidate);
  let freshCount = 0;
  let dueCount = 0;
  let scheduledFutureCount = 0;
  let earliestNextReviewAt: number | null = null;

  for (const c of eligible) {
    if (!c.isTested) {
      freshCount += 1;
    } else if (c.nextReviewAt <= nowMs) {
      dueCount += 1;
    } else {
      scheduledFutureCount += 1;
      if (earliestNextReviewAt === null || c.nextReviewAt < earliestNextReviewAt) {
        earliestNextReviewAt = c.nextReviewAt;
      }
    }
  }

  return {
    totalEligible: eligible.length,
    freshCount,
    dueCount,
    scheduledFutureCount,
    earliestNextReviewAt,
  };
}

/**
 * 依 SRS 規則抽取測驗題組：
 * - 目標比例：60% 到期複習字 + 40% 未測驗過的新字
 * - 若到期複習不足 60%，以新字補滿；反之亦然
 */
export function selectSrsQuizDeck(
  candidates: QuizCandidate[],
  count: number,
  nowMs = Date.now(),
  rng: () => number = Math.random
): QuizCandidate[] {
  const n = Math.max(0, Math.floor(count));
  if (n === 0) return [];

  const eligible = candidates.filter(isEligibleQuizCandidate);
  const duePool = eligible
    .filter((c) => c.isTested && c.nextReviewAt <= nowMs)
    .sort((a, b) => a.nextReviewAt - b.nextReviewAt);
  const freshPool = shuffleWithRng(
    eligible.filter((c) => !c.isTested),
    rng
  );

  const targetReview = Math.round(n * 0.6);
  const targetNew = n - targetReview;

  const pickedReview = duePool.slice(0, targetReview);
  const pickedNew = freshPool.slice(0, targetNew);

  const selected: QuizCandidate[] = [...pickedReview, ...pickedNew];

  if (selected.length < n) {
    const remainingFresh = freshPool.slice(pickedNew.length, pickedNew.length + (n - selected.length));
    selected.push(...remainingFresh);
  }

  if (selected.length < n) {
    const remainingDue = duePool.slice(pickedReview.length, pickedReview.length + (n - selected.length));
    selected.push(...remainingDue);
  }

  return shuffleWithRng(selected, rng);
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function buildFallbackForms(baseLower: string): string[] {
  const forms = new Set<string>([
    baseLower,
    `${baseLower}s`,
    `${baseLower}es`,
    `${baseLower}ed`,
    `${baseLower}d`,
    `${baseLower}ing`,
    `${baseLower}er`,
    `${baseLower}est`,
  ]);
  if (baseLower.endsWith('y') && baseLower.length > 2) {
    const stem = baseLower.slice(0, -1);
    forms.add(`${stem}ies`);
    forms.add(`${stem}ied`);
  }
  if (baseLower.endsWith('e') && baseLower.length > 2) {
    const stem = baseLower.slice(0, -1);
    forms.add(`${stem}ing`);
    forms.add(`${stem}ed`);
  }
  return Array.from(forms);
}

/**
 * 解析例句挖空位置與詞態變化：
 * - 先找原形；若無原形再找 wordForms 或常見詞尾變化形
 * - 若句子出現規則字尾（如 killed vs kill），挖空保留字尾 (____ed) 並讓目標維持原形
 * - 若為不規則或變幹詞形（如 carried vs carry / went vs go），直接以原句出現詞形為拼字目標並附原形提示
 */
export function resolveClozePrompt(
  word: string,
  sentenceEn: string,
  wordForms: string[] = []
): ClozePrompt {
  const baseLower = word.trim().toLowerCase();
  const sentence = sentenceEn || '';

  const exactRegex = new RegExp(`\\b(${escapeRegExp(baseLower)})\\b`, 'i');
  const exactMatch = sentence.match(exactRegex);

  let matchObj: RegExpMatchArray | null = exactMatch;
  if (!matchObj) {
    const candidateForms = Array.from(
      new Set([
        ...wordForms.map((f) => f.trim().toLowerCase()).filter((f) => SINGLE_WORD_REGEX.test(f)),
        ...buildFallbackForms(baseLower),
      ])
    )
      .filter((f) => f !== baseLower)
      .sort((a, b) => b.length - a.length);

    if (candidateForms.length > 0) {
      const formRegex = new RegExp(`\\b(${candidateForms.map(escapeRegExp).join('|')})\\b`, 'i');
      matchObj = sentence.match(formRegex);
    }
  }

  if (!matchObj || matchObj.index === undefined) {
    return {
      sentenceBefore: sentence,
      sentenceAfter: '',
      matchedInSentence: null,
      preservedSuffix: '',
      expectedWord: baseLower,
    };
  }

  const matched = matchObj[0];
  const idx = matchObj.index;
  const before = sentence.slice(0, idx);
  const after = sentence.slice(idx + matched.length);
  const matchedLower = matched.toLowerCase();

  if (matchedLower === baseLower) {
    return {
      sentenceBefore: before,
      sentenceAfter: after,
      matchedInSentence: matched,
      preservedSuffix: '',
      expectedWord: baseLower,
    };
  }

  if (matchedLower.startsWith(baseLower) && matched.length > baseLower.length) {
    return {
      sentenceBefore: before,
      sentenceAfter: after,
      matchedInSentence: matched,
      preservedSuffix: matched.slice(baseLower.length),
      expectedWord: baseLower,
    };
  }

  return {
    sentenceBefore: before,
    sentenceAfter: after,
    matchedInSentence: matched,
    preservedSuffix: '',
    expectedWord: matchedLower,
    baseWordHint: baseLower,
  };
}

export function mergeVocabCandidates(
  mode: VocabPracticeMode,
  userVocab: VocabItem[],
  builtinNgsl: BuiltinVocabEntry[],
  builtinToeic: BuiltinVocabEntry[],
  builtinSrs: Record<string, SrsRecord>
): QuizCandidate[] {
  const byKey = new Map<string, QuizCandidate>();

  const addUser = () => {
    for (const item of userVocab) {
      const key = item.word.trim().toLowerCase();
      if (!SINGLE_WORD_REGEX.test(key)) continue;
      byKey.set(key, {
        key,
        word: key,
        meaning: item.meaning,
        phonetic: item.phonetic,
        wordForms: [key],
        sentenceEn: item.sentenceEn,
        sentenceZh: item.sentenceZh,
        source: 'user',
        tags: ['user'],
        isTested: Boolean(item.isTested),
        intervalDays: item.intervalDays || 0,
        nextReviewAt: item.nextReviewAt || 0,
      });
    }
  };

  const addBuiltinList = (list: BuiltinVocabEntry[]) => {
    for (const entry of list) {
      const key = entry.word.trim().toLowerCase();
      if (!SINGLE_WORD_REGEX.test(key)) continue;
      if (byKey.has(key)) {
        const existing = byKey.get(key)!;
        const mergedTags = Array.from(new Set([...existing.tags, ...entry.tags]));
        byKey.set(key, {
          ...existing,
          tags: mergedTags,
          wordForms: existing.wordForms.length > 1 ? existing.wordForms : entry.wordForms,
          starRating: existing.starRating ?? entry.starRating,
          scoreRange: existing.scoreRange ?? entry.scoreRange,
        });
        continue;
      }
      const srs = builtinSrs[key];
      byKey.set(key, {
        key,
        word: key,
        meaning: entry.meaning,
        wordForms: entry.wordForms?.length ? entry.wordForms : [key],
        sentenceEn: entry.sentence,
        sentenceZh: entry.sentenceZh,
        source: 'builtin',
        tags: entry.tags || [],
        starRating: entry.starRating,
        scoreRange: entry.scoreRange,
        isTested: Boolean(srs?.isTested),
        intervalDays: srs?.intervalDays || 0,
        nextReviewAt: srs?.nextReviewAt || 0,
      });
    }
  };

  if (mode === 'user') {
    addUser();
  } else if (mode === 'ngsl') {
    addBuiltinList(builtinNgsl);
  } else if (mode === 'toeic') {
    addBuiltinList(builtinToeic);
  } else {
    addUser();
    addBuiltinList(builtinNgsl);
    addBuiltinList(builtinToeic);
  }

  return Array.from(byKey.values());
}

type SrsComparable = Pick<VocabItem, 'isTested' | 'nextReviewAt' | 'srsUpdatedAt'>;

/** 同一個字兩筆排程取捨：以最後作答為準；沒有作答時間的舊資料沿用比 nextReviewAt 的規則。 */
export function preferIncomingSrs(existing: SrsComparable, incoming: SrsComparable): boolean {
  const a = existing.srsUpdatedAt;
  const b = incoming.srsUpdatedAt;
  if (a !== undefined && b !== undefined) return b > a;
  if (a !== undefined || b !== undefined) return b !== undefined;
  return (
    (incoming.nextReviewAt || 0) > (existing.nextReviewAt || 0) ||
    (!existing.isTested && Boolean(incoming.isTested))
  );
}

export function mergeVocabOnPull<T extends VocabItem>(
  server: T[],
  local: T[],
  deleted: Set<string>
): T[] {
  const byKey = new Map<string, T>();
  for (const item of [...server, ...local]) {
    const key = item.word.trim().toLowerCase();
    if (!key || deleted.has(key)) continue;
    const existing = byKey.get(key);
    if (!existing || preferIncomingSrs(existing, item)) {
      byKey.set(key, { ...item, word: key });
    }
  }
  return Array.from(byKey.values());
}

export function mergeBuiltinSrsMaps(
  localMap: Record<string, SrsRecord>,
  serverMap: Record<string, SrsRecord>
): Record<string, SrsRecord> {
  const merged: Record<string, SrsRecord> = { ...serverMap };
  for (const [k, loc] of Object.entries(localMap)) {
    const srv = merged[k];
    if (!srv) {
      merged[k] = loc;
      continue;
    }
    if (preferIncomingSrs(srv, loc)) {
      merged[k] = loc;
    }
  }
  return merged;
}

export function formatRelativeReviewTime(nextReviewAt: number, nowMs = Date.now()): string {
  if (!nextReviewAt || nextReviewAt <= nowMs) return '今日到期';
  const diffDays = Math.max(1, Math.ceil((nextReviewAt - nowMs) / DAY_MS));
  if (diffDays === 1) return '明天複習';
  return `${diffDays} 天後複習`;
}

export type TypingKeyAction =
  | { type: 'char'; char: string }
  | { type: 'backspace' };

/**
 * 解析實體鍵盤按鍵動作，優先讀取物理鍵位 `code`（KeyA–KeyZ），
 * 讓使用者即使在作業系統開啟中文輸入法（如注音／倉頡、`key === 'Process'`）也能直接輸入英文字母。
 */
export function extractTypingKeyAction(input: {
  code?: string;
  key?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}): TypingKeyAction | null {
  if (input.ctrlKey || input.metaKey || input.altKey) return null;
  const code = input.code || '';
  const key = input.key || '';

  if (code === 'Backspace' || key === 'Backspace') {
    return { type: 'backspace' };
  }
  const codeMatch = /^Key([A-Z])$/.exec(code);
  if (codeMatch) {
    return { type: 'char', char: codeMatch[1].toLowerCase() };
  }
  if (/^[a-zA-Z]$/.test(key)) {
    return { type: 'char', char: key.toLowerCase() };
  }
  return null;
}
