import type { VocabItem } from '../data/mockData';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const NEW_CORRECT_DAYS = 7;
export const MAX_INTERVAL_DAYS = 180;
export const SINGLE_WORD_REGEX = /^[a-zA-Z]+$/;
export const VOCAB_TERM_REGEX = /^[a-zA-Z]+(?:[\s'-][a-zA-Z]+)*$/;

export type VocabPracticeMode = 'user' | 'ngsl' | 'toeic' | 'mixed';

export interface SrsRecord {
  isTested: boolean;
  intervalDays: number;
  nextReviewAt: number;
  srsUpdatedAt?: number;
}

export interface ListeningSrsRecord {
  listening_stage: number;
  listening_next_review_at: number;
  listening_updated_at?: number;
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
  listening_stage?: number;
  listening_next_review_at?: number;
  listening_updated_at?: number;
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

export type SpellingSegment =
  | { type: 'word'; chars: string[]; letterStartIndex: number }
  | { type: 'separator'; char: string };

export function normalizeVocabTermKey(raw: string): string {
  return (raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function cleanTypingTarget(expectedText: string): string {
  return (expectedText || '').replace(/[^a-zA-Z]/g, '').toLowerCase();
}

export function buildSpellingSegments(expectedText: string): SpellingSegment[] {
  const clean = (expectedText || '').trim().replace(/\s+/g, ' ');
  const segments: SpellingSegment[] = [];
  let currentChars: string[] = [];
  let currentStart = 0;
  let letterIdx = 0;

  const flushWord = () => {
    if (currentChars.length > 0) {
      segments.push({
        type: 'word',
        chars: currentChars,
        letterStartIndex: currentStart,
      });
      currentChars = [];
    }
  };

  for (const ch of clean) {
    if (/[a-zA-Z]/.test(ch)) {
      if (currentChars.length === 0) currentStart = letterIdx;
      currentChars.push(ch);
      letterIdx++;
    } else {
      flushWord();
      segments.push({ type: 'separator', char: ch });
    }
  }
  flushWord();
  return segments;
}

export function formatInlineBlankPreview(
  expectedText: string,
  typedLetters: string
): string {
  const segments = buildSpellingSegments(expectedText);
  return segments
    .map((seg) => {
      if (seg.type === 'separator') return seg.char;
      return seg.chars
        .map((targetCh, idxInWord) => {
          const typedCh = typedLetters[seg.letterStartIndex + idxInWord];
          if (typedCh !== undefined) return typedCh;
          return idxInWord === 0 ? targetCh : '_';
        })
        .join('');
    })
    .join('');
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

export function listeningStageToDays(stage: number): number {
  if (stage <= 0) return 1;
  return Math.min(MAX_INTERVAL_DAYS, NEW_CORRECT_DAYS * 2 ** (stage - 1));
}

export function computeNextListeningSrs(
  prevStage: number | undefined,
  isKnown: boolean,
  nowMs = Date.now()
): ListeningSrsRecord {
  if (!isKnown) {
    return {
      listening_stage: 0,
      listening_next_review_at: nowMs + DAY_MS,
      listening_updated_at: nowMs,
    };
  }

  const nextStage = Math.max(0, Math.floor(prevStage || 0)) + 1;
  const days = listeningStageToDays(nextStage);
  return {
    listening_stage: nextStage,
    listening_next_review_at: nowMs + days * DAY_MS,
    listening_updated_at: nowMs,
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
  const w = normalizeVocabTermKey(c.word);
  return (
    VOCAB_TERM_REGEX.test(w) &&
    Boolean((c.meaning || '').trim()) &&
    Boolean((c.sentenceEn || '').trim())
  );
}

export function isEligibleListeningCandidate(c: Pick<QuizCandidate, 'word' | 'meaning'>): boolean {
  const w = normalizeVocabTermKey(c.word);
  return VOCAB_TERM_REGEX.test(w) && Boolean((c.meaning || '').trim());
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

function isListeningTested(c: Pick<QuizCandidate, 'listening_stage' | 'listening_next_review_at'>): boolean {
  return typeof c.listening_stage === 'number' || (c.listening_next_review_at || 0) > 0;
}

export function getListeningPoolStats(candidates: QuizCandidate[], nowMs = Date.now()): QuizPoolStats {
  const eligible = candidates.filter(isEligibleListeningCandidate);
  let freshCount = 0;
  let dueCount = 0;
  let scheduledFutureCount = 0;
  let earliestNextReviewAt: number | null = null;

  for (const c of eligible) {
    if (!isListeningTested(c)) {
      freshCount += 1;
    } else {
      const dueAt = c.listening_next_review_at || 0;
      if (dueAt <= nowMs) {
        dueCount += 1;
      } else {
        scheduledFutureCount += 1;
        if (earliestNextReviewAt === null || dueAt < earliestNextReviewAt) {
          earliestNextReviewAt = dueAt;
        }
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

export function selectListeningQuizDeck(
  candidates: QuizCandidate[],
  count: number,
  nowMs = Date.now(),
  rng: () => number = Math.random,
  includeScheduledFuture = false
): QuizCandidate[] {
  const n = Math.max(0, Math.floor(count));
  if (n === 0) return [];

  const eligible = candidates.filter(isEligibleListeningCandidate);
  const duePool = eligible
    .filter((c) => isListeningTested(c) && (c.listening_next_review_at || 0) <= nowMs)
    .sort((a, b) => (a.listening_next_review_at || 0) - (b.listening_next_review_at || 0));
  const freshPool = shuffleWithRng(
    eligible.filter((c) => !isListeningTested(c)),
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

  if (includeScheduledFuture && selected.length < n) {
    const futurePool = eligible
      .filter((c) => isListeningTested(c) && (c.listening_next_review_at || 0) > nowMs)
      .sort((a, b) => (a.listening_next_review_at || 0) - (b.listening_next_review_at || 0));
    selected.push(...futurePool.slice(0, n - selected.length));
  }

  return shuffleWithRng(selected, rng);
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const COMMON_IRREGULAR_FORMS: Record<string, string[]> = {
  be: ['am', 'is', 'are', 'was', 'were', 'been', 'being'],
  break: ['breaks', 'broke', 'broken', 'breaking'],
  bring: ['brings', 'brought', 'bringing'],
  come: ['comes', 'came', 'coming'],
  do: ['does', 'did', 'done', 'doing'],
  fall: ['falls', 'fell', 'fallen', 'falling'],
  find: ['finds', 'found', 'finding'],
  get: ['gets', 'got', 'gotten', 'getting'],
  give: ['gives', 'gave', 'given', 'giving'],
  go: ['goes', 'went', 'gone', 'going'],
  hold: ['holds', 'held', 'holding'],
  keep: ['keeps', 'kept', 'keeping'],
  make: ['makes', 'made', 'making'],
  put: ['puts', 'putting'],
  run: ['runs', 'ran', 'running'],
  set: ['sets', 'setting'],
  take: ['takes', 'took', 'taken', 'taking'],
};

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
  for (const irr of COMMON_IRREGULAR_FORMS[baseLower] || []) {
    forms.add(irr);
  }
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
 * 解析例句挖空位置與詞態變化（支援單字與多字片語）：
 * - 先找原形；若無原形再找 wordForms 或常見詞尾／動詞片語首詞變化形
 * - 若單字出現規則字尾（如 killed vs kill），挖空保留字尾 (____ed) 並讓目標維持原形
 * - 若為不規則／片語詞態變化（如 carried vs carry / looked up vs look up），以句中詞形作答並附原形提示
 */
export function resolveClozePrompt(
  word: string,
  sentenceEn: string,
  wordForms: string[] = []
): ClozePrompt {
  const baseLower = normalizeVocabTermKey(word);
  const sentence = sentenceEn || '';
  const isPhraseOrCompound = /[\s'-]/.test(baseLower);

  if (isPhraseOrCompound) {
    const parts = baseLower.split(/\s+/).filter(Boolean);
    const joinPattern = (tokens: string[]) =>
      tokens.map((t) => t.split('-').map(escapeRegExp).join('[-\\s]+')).join('\\s+');

    let matchObj = sentence.match(new RegExp(`\\b(${joinPattern(parts)})\\b`, 'i'));
    if (!matchObj && parts.length >= 2) {
      const firstHead = parts[0];
      const tailTokens = parts.slice(1);
      const headVariants = Array.from(
        new Set([
          ...buildFallbackForms(firstHead),
          ...wordForms
            .map((f) => normalizeVocabTermKey(f))
            .filter(Boolean),
        ])
      ).sort((a, b) => b.length - a.length);

      for (const variant of headVariants) {
        const candidateTokens = variant.includes(' ')
          ? variant.split(/\s+/)
          : [variant, ...tailTokens];
        const re = new RegExp(`\\b(${joinPattern(candidateTokens)})\\b`, 'i');
        const m = sentence.match(re);
        if (m) {
          matchObj = m;
          break;
        }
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
    const matchedNormalized = normalizeVocabTermKey(matched);
    const isExact = matchedNormalized === baseLower;

    return {
      sentenceBefore: sentence.slice(0, idx),
      sentenceAfter: sentence.slice(idx + matched.length),
      matchedInSentence: matched,
      preservedSuffix: '',
      expectedWord: matchedNormalized,
      ...(isExact ? {} : { baseWordHint: baseLower }),
    };
  }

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

export interface ZhClozeSegment {
  text: string;
  masked: boolean;
}

export interface ZhClozeMask {
  matched: boolean;
  segments: ZhClozeSegment[];
}

/**
 * 嘗試從釋義 meaning 中抽取 2 字以上中文關鍵詞，並在中文例句 sentenceZh 內遮罩對應片段。
 * - 若有對應子字串，回傳 matched=true 與分段（供盲聽階段顯示 [＿＿] 遮罩、揭曉階段高亮）。
 * - 若屬於意譯句子（字面完全比對不到），回傳 matched=false（由 UI 決定整句遮蓋避免爆雷）。
 */
export function resolveZhMeaningMask(sentenceZh: string, meaning: string): ZhClozeMask {
  const sent = (sentenceZh || '').trim();
  if (!sent) {
    return { matched: false, segments: [] };
  }

  const rawParts = (meaning || '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\b(?:n|v|adj|adv|prep|conj|pron|int|vt|vi)\.\s*/gi, '')
    .split(/[;；、,，/／\s。…]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const termSet = new Set<string>();
  for (const part of rawParts) {
    if (/^[\u4e00-\u9fff]+$/.test(part) && part.length >= 2) {
      termSet.add(part);
      const stripped = part.replace(/(?:性的|的|地|了|著|過|起來|下去)$/g, '');
      if (stripped.length >= 2) termSet.add(stripped);
    } else if (part.length >= 2 && /[\u4e00-\u9fff]/.test(part)) {
      const zhChunks = part.match(/[\u4e00-\u9fff]{2,}/g) || [];
      for (const chunk of zhChunks) {
        termSet.add(chunk);
        const stripped = chunk.replace(/(?:性的|的|地|了|著|過|起來|下去)$/g, '');
        if (stripped.length >= 2) termSet.add(stripped);
      }
    }
  }

  const terms = Array.from(termSet).sort((a, b) => b.length - a.length);
  if (terms.length === 0) {
    return { matched: false, segments: [{ text: sent, masked: false }] };
  }

  const occupied = new Array<boolean>(sent.length).fill(false);
  const ranges: { start: number; end: number }[] = [];

  for (const term of terms) {
    let searchFrom = 0;
    while (searchFrom < sent.length) {
      const idx = sent.indexOf(term, searchFrom);
      if (idx === -1) break;
      const end = idx + term.length;
      let overlaps = false;
      for (let i = idx; i < end; i++) {
        if (occupied[i]) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) {
        for (let i = idx; i < end; i++) occupied[i] = true;
        ranges.push({ start: idx, end });
      }
      searchFrom = idx + Math.max(1, term.length);
    }
  }

  if (ranges.length === 0) {
    return { matched: false, segments: [{ text: sent, masked: false }] };
  }

  ranges.sort((a, b) => a.start - b.start);
  const segments: ZhClozeSegment[] = [];
  let cursor = 0;
  for (const r of ranges) {
    if (r.start > cursor) {
      segments.push({ text: sent.slice(cursor, r.start), masked: false });
    }
    segments.push({ text: sent.slice(r.start, r.end), masked: true });
    cursor = r.end;
  }
  if (cursor < sent.length) {
    segments.push({ text: sent.slice(cursor), masked: false });
  }

  return { matched: true, segments };
}

export function mergeVocabCandidates(
  mode: VocabPracticeMode,
  userVocab: VocabItem[],
  builtinNgsl: BuiltinVocabEntry[],
  builtinToeic: BuiltinVocabEntry[],
  builtinSrs: Record<string, SrsRecord>,
  builtinListeningSrs: Record<string, ListeningSrsRecord> = {}
): QuizCandidate[] {
  const byKey = new Map<string, QuizCandidate>();

  const addUser = () => {
    for (const item of userVocab) {
      const key = normalizeVocabTermKey(item.word);
      if (!VOCAB_TERM_REGEX.test(key)) continue;
      const ls = builtinListeningSrs[key];
      const hasItemListening =
        typeof item.listening_stage === 'number' || (item.listening_next_review_at || 0) > 0;
      const listeningStage = hasItemListening ? item.listening_stage : ls?.listening_stage;
      const listeningNext = hasItemListening
        ? item.listening_next_review_at
        : ls?.listening_next_review_at;
      const listeningUpdated = hasItemListening
        ? item.listening_updated_at
        : ls?.listening_updated_at;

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
        ...(listeningStage !== undefined ? { listening_stage: listeningStage } : {}),
        ...(listeningNext !== undefined ? { listening_next_review_at: listeningNext } : {}),
        ...(listeningUpdated !== undefined ? { listening_updated_at: listeningUpdated } : {}),
      });
    }
  };

  const addBuiltinList = (list: BuiltinVocabEntry[]) => {
    for (const entry of list) {
      const key = normalizeVocabTermKey(entry.word);
      if (!VOCAB_TERM_REGEX.test(key)) continue;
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
      const ls = builtinListeningSrs[key];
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
        ...(ls?.listening_stage !== undefined ? { listening_stage: ls.listening_stage } : {}),
        ...(ls?.listening_next_review_at !== undefined
          ? { listening_next_review_at: ls.listening_next_review_at }
          : {}),
        ...(ls?.listening_updated_at !== undefined
          ? { listening_updated_at: ls.listening_updated_at }
          : {}),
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
type ListeningSrsComparable = Pick<
  VocabItem,
  'listening_stage' | 'listening_next_review_at' | 'listening_updated_at'
>;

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

/** 聽力排程兩筆比較：依最後作答時間為準，與拼字排程完全獨立。 */
export function preferIncomingListeningSrs(
  existing: ListeningSrsComparable,
  incoming: ListeningSrsComparable
): boolean {
  const a = existing.listening_updated_at;
  const b = incoming.listening_updated_at;
  if (a !== undefined && b !== undefined) return b > a;
  if (a !== undefined || b !== undefined) return b !== undefined;

  const existingTested =
    typeof existing.listening_stage === 'number' || (existing.listening_next_review_at || 0) > 0;
  const incomingTested =
    typeof incoming.listening_stage === 'number' || (incoming.listening_next_review_at || 0) > 0;

  return (
    (incoming.listening_next_review_at || 0) > (existing.listening_next_review_at || 0) ||
    (!existingTested && incomingTested)
  );
}

export function mergeVocabOnPull<T extends VocabItem>(
  server: T[],
  local: T[],
  deleted: Set<string>
): T[] {
  const byKey = new Map<string, T>();
  for (const item of [...server, ...local]) {
    const key = normalizeVocabTermKey(item.word);
    if (!key || deleted.has(key)) continue;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...item, word: key });
      continue;
    }

    const pickSpelling = preferIncomingSrs(existing, item);
    const pickListening = preferIncomingListeningSrs(existing, item);
    const base = pickSpelling ? item : existing;
    const listeningSrc = pickListening ? item : existing;

    const hasListening =
      listeningSrc.listening_stage !== undefined ||
      listeningSrc.listening_next_review_at !== undefined ||
      listeningSrc.listening_updated_at !== undefined;

    if (!hasListening) {
      if (pickSpelling) {
        byKey.set(key, { ...item, word: key });
      }
      continue;
    }

    const merged: T = { ...base, word: key };
    if (listeningSrc.listening_stage !== undefined) {
      merged.listening_stage = listeningSrc.listening_stage;
    } else {
      delete merged.listening_stage;
    }
    if (listeningSrc.listening_next_review_at !== undefined) {
      merged.listening_next_review_at = listeningSrc.listening_next_review_at;
    } else {
      delete merged.listening_next_review_at;
    }
    if (listeningSrc.listening_updated_at !== undefined) {
      merged.listening_updated_at = listeningSrc.listening_updated_at;
    } else {
      delete merged.listening_updated_at;
    }
    byKey.set(key, merged);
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

export function mergeBuiltinListeningSrsMaps(
  localMap: Record<string, ListeningSrsRecord>,
  serverMap: Record<string, ListeningSrsRecord>
): Record<string, ListeningSrsRecord> {
  const merged: Record<string, ListeningSrsRecord> = { ...serverMap };
  for (const [k, loc] of Object.entries(localMap)) {
    const srv = merged[k];
    if (!srv) {
      merged[k] = loc;
      continue;
    }
    if (preferIncomingListeningSrs(srv, loc)) {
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

export interface DailyDueSummary {
  spellingDue: number;
  spellingFresh: number;
  listeningDue: number;
  listeningFresh: number;
  totalDue: number;
}

/**
 * 統計「今日到期複習」與「尚未測驗的新收藏」數量（涵蓋自建生字 + 已排程之內建詞庫），
 * 無需載入大型靜態 JSON 詞庫即可於書庫／練習分頁即時顯示今日學習進度。
 */
export function countDailyDueReviews(
  vocabList: VocabItem[],
  builtinSrs: Record<string, SrsRecord>,
  builtinListeningSrs: Record<string, ListeningSrsRecord>,
  nowMs = Date.now()
): DailyDueSummary {
  let spellingDue = 0;
  let spellingFresh = 0;
  let listeningDue = 0;
  let listeningFresh = 0;

  const userKeys = new Set<string>();
  for (const v of vocabList) {
    const key = normalizeVocabTermKey(v.word);
    if (!key) continue;
    userKeys.add(key);

    if (isEligibleQuizCandidate(v)) {
      if (!v.isTested) {
        spellingFresh += 1;
      } else if ((v.nextReviewAt || 0) <= nowMs) {
        spellingDue += 1;
      }
    }

    if (isEligibleListeningCandidate(v)) {
      if (!isListeningTested(v)) {
        listeningFresh += 1;
      } else if ((v.listening_next_review_at || 0) <= nowMs) {
        listeningDue += 1;
      }
    }
  }

  for (const [rawKey, rec] of Object.entries(builtinSrs || {})) {
    const key = normalizeVocabTermKey(rawKey);
    if (!key || userKeys.has(key)) continue;
    if (rec?.isTested && (rec.nextReviewAt || 0) <= nowMs) {
      spellingDue += 1;
    }
  }

  for (const [rawKey, rec] of Object.entries(builtinListeningSrs || {})) {
    const key = normalizeVocabTermKey(rawKey);
    if (!key || userKeys.has(key)) continue;
    if (rec && (typeof rec.listening_stage === 'number' || (rec.listening_next_review_at || 0) > 0)) {
      if ((rec.listening_next_review_at || 0) <= nowMs) {
        listeningDue += 1;
      }
    }
  }

  return {
    spellingDue,
    spellingFresh,
    listeningDue,
    listeningFresh,
    totalDue: spellingDue + listeningDue,
  };
}

