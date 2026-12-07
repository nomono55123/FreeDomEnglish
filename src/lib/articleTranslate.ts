export const TRANSLATE_CHUNK_SIZE = 15;
export const TRANSLATE_RETRY_BATCH_SIZE = 8;

export interface TranslationSentenceInput {
  id: string;
  en: string;
  zh: string;
}

export interface TranslationChunkMeta {
  title?: string;
  summary?: string;
  keywords?: string[];
}

export interface ParsedTranslationChunk {
  translations: Map<number, string>;
  meta: TranslationChunkMeta;
  missingIndices: number[];
}

export const cleanZhPrefix = (zh: string): string =>
  (zh || '')
    .replace(/^(?:潤飾|EN|ZH|中文|翻譯|譯文)\s*[:：]\s*/i, '')
    .trim();

export function isPendingTranslationText(zh: string): boolean {
  const trimmed = (zh || '').trim();
  return !trimmed || trimmed.startsWith('⏳') || trimmed.startsWith('❌');
}

function normalizeCompareText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

const CJK_CHAR_RE = /[\u3400-\u9fff]/;
const LATIN_WORD_RE = /[a-zA-Z]{2,}/g;

export function isUsableTranslation(zh: string, sourceEn: string): boolean {
  const clean = cleanZhPrefix(zh);
  if (!clean || isPendingTranslationText(clean)) return false;

  const trimmedEn = (sourceEn || '').trim();
  if (!trimmedEn) return true;

  if (normalizeCompareText(clean) === normalizeCompareText(trimmedEn)) {
    return false;
  }

  // 原句是正常英文句子、譯文卻完全不含中文字元，視為未翻譯（保留英文原句）
  const latinWords = trimmedEn.match(LATIN_WORD_RE) || [];
  if (latinWords.length >= 2 && !CJK_CHAR_RE.test(clean)) {
    return false;
  }

  return true;
}

export function buildTranslationBatchPrompt(
  items: readonly { en: string }[],
  includeHeader: boolean
): string {
  const numberedEn = items
    .map((s, offset) => `[${offset + 1}] ${s.en}`)
    .join('\n');

  const headerSpec = includeHeader
    ? `請在第一行先輸出：TITLE: 精準傳神的台灣繁中標題\n第二行輸出：SUMMARY: 一句話白話文點破文章核心\n第三行輸出：KEYWORDS: 關鍵英文詞1, 關鍵英文詞2, 關鍵英文詞3\n接著`
    : '';

  return `你是一位台灣資深外電編譯。請將下列英文句子直接翻譯並潤飾為自然流暢、去翻譯腔的台灣繁體中文（意譯優先，符合科普雜誌或《報導者》風格，嚴禁生硬直譯，也絕不可保留英文原句）。
${headerSpec}嚴格按編號 [1] 到 [${items.length}] 逐行輸出對應的繁體中文譯文（每句一行、不可合併或遺漏編號），不要多餘解釋：
${numberedEn}`;
}

function stripWrappingBold(text: string): string {
  return text.trim().replace(/^\*+|\*+$/g, '').trim();
}

function extractNumberedLine(rawLine: string): { num: number; text: string } | null {
  const line = rawLine.trim().replace(/^(?:[-*•]\s+)/, '');
  if (!line) return null;
  const startedWithBold = /^\*{1,2}/.test(line);
  const cleanLineText = (s: string) => {
    const trimmed = s.trim();
    return startedWithBold ? trimmed.replace(/\*+$/, '').trim() : trimmed;
  };

  // [1] 中文 / [1]中文 / 【1】中文 / (1)中文 / （1）中文 / **[1]** 中文
  const bracketMatch = line.match(
    /^(?:\*{1,2})?(?:\[(\d+)\]|【(\d+)】|\((\d+)\)|（(\d+)）)(?:\*{1,2})?(?:\s*(?:\.(?!\d)|[:：)）]|-(?=\s))?\s*)(.+)$/
  );
  if (bracketMatch) {
    const rawNum = bracketMatch[1] || bracketMatch[2] || bracketMatch[3] || bracketMatch[4];
    const num = parseInt(rawNum, 10);
    if (Number.isFinite(num) && num > 0) {
      return { num, text: cleanLineText(bracketMatch[5]) };
    }
  }

  // 1. 中文 / 1) 中文 / 1）中文 / 1: 中文 / 1：中文 / 1、中文 / 1 - 中文（排除 1.5 億等小數點開頭）
  const plainMatch = line.match(
    /^(?:\*{1,2})?(\d+)(?:\*{1,2})?(?:\s*(?:\.(?!\d)|[)）:：、]|\s+-)\s*)(.+)$/
  );
  if (plainMatch) {
    const num = parseInt(plainMatch[1], 10);
    if (Number.isFinite(num) && num > 0) {
      return { num, text: cleanLineText(plainMatch[2]) };
    }
  }

  return null;
}

function getContiguousStart(batchIndices: readonly number[]): number | null {
  if (batchIndices.length === 0) return null;
  const first = batchIndices[0];
  for (let i = 1; i < batchIndices.length; i++) {
    if (batchIndices[i] !== first + i) return null;
  }
  return first;
}

export function parseTranslationBatchResponse(
  rawText: string,
  batchIndices: readonly number[],
  sentences: readonly { en: string }[],
  includeHeader: boolean
): ParsedTranslationChunk {
  const meta: TranslationChunkMeta = {};
  const translations = new Map<number, string>();

  if (batchIndices.length === 0) {
    return { translations, meta, missingIndices: [] };
  }

  const batchSet = new Set<number>(batchIndices);
  const rawEntries: { num: number; text: string }[] = [];
  const plainBodyLines: string[] = [];

  for (const rawLine of (rawText || '').split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed || /^```/.test(trimmed)) continue;

    const cleanHeaderLine = stripWrappingBold(trimmed);
    if (includeHeader && /^TITLE\s*[:：]/i.test(cleanHeaderLine)) {
      const val = stripWrappingBold(cleanHeaderLine.replace(/^TITLE\s*[:：]\s*/i, ''));
      if (val) meta.title = val;
      continue;
    }
    if (includeHeader && /^SUMMARY\s*[:：]/i.test(cleanHeaderLine)) {
      const val = stripWrappingBold(cleanHeaderLine.replace(/^SUMMARY\s*[:：]\s*/i, ''));
      if (val) meta.summary = val;
      continue;
    }
    if (includeHeader && /^KEYWORDS\s*[:：]/i.test(cleanHeaderLine)) {
      const list = cleanHeaderLine
        .replace(/^KEYWORDS\s*[:：]\s*/i, '')
        .split(/[,，]/)
        .map((k) => stripWrappingBold(k))
        .filter(Boolean);
      if (list.length > 0) meta.keywords = list;
      continue;
    }

    const numbered = extractNumberedLine(trimmed);
    if (numbered) {
      rawEntries.push(numbered);
    } else {
      plainBodyLines.push(cleanHeaderLine);
    }
  }

  const contiguousStart = getContiguousStart(batchIndices);

  if (rawEntries.length > 0) {
    let useGlobalOffset = false;
    if (contiguousStart !== null && contiguousStart > 0) {
      let localHits = 0;
      let globalHits = 0;
      for (const entry of rawEntries) {
        if (entry.num >= 1 && entry.num <= batchIndices.length) localHits++;
        if (
          entry.num >= contiguousStart + 1 &&
          entry.num <= contiguousStart + batchIndices.length
        ) {
          globalHits++;
        }
      }
      useGlobalOffset = globalHits > localHits;
    }

    for (const entry of rawEntries) {
      let globalIdx = -1;
      if (useGlobalOffset) {
        globalIdx = entry.num - 1;
      } else {
        const localOffset = entry.num - 1;
        if (localOffset >= 0 && localOffset < batchIndices.length) {
          globalIdx = batchIndices[localOffset];
        }
      }

      if (!batchSet.has(globalIdx)) continue;

      const cleanedZh = cleanZhPrefix(entry.text);
      const sourceEn = sentences[globalIdx]?.en || '';
      if (isUsableTranslation(cleanedZh, sourceEn)) {
        translations.set(globalIdx, cleanedZh);
      }
    }
  } else if (plainBodyLines.length === batchIndices.length) {
    // 模型完全省略編號但逐行數量完全對齊的保底處理
    for (let i = 0; i < batchIndices.length; i++) {
      const globalIdx = batchIndices[i];
      const cleanedZh = cleanZhPrefix(plainBodyLines[i]);
      const sourceEn = sentences[globalIdx]?.en || '';
      if (isUsableTranslation(cleanedZh, sourceEn)) {
        translations.set(globalIdx, cleanedZh);
      }
    }
  }

  const missingIndices = batchIndices.filter((idx) => !translations.has(idx));
  return { translations, meta, missingIndices };
}

export function findPendingSentenceIndices(
  sentences: readonly { en: string; zh: string }[]
): number[] {
  const missing: number[] = [];
  for (let i = 0; i < sentences.length; i++) {
    if (!isUsableTranslation(sentences[i].zh, sentences[i].en)) {
      missing.push(i);
    }
  }
  return missing;
}

export const MODEL_COOLDOWN_MS = 2 * 60 * 1000;

export function getOrderedModelsByHealth(
  models: readonly string[],
  cooldownUntil: ReadonlyMap<string, number>,
  now = Date.now()
): string[] {
  const healthy: string[] = [];
  const cooled: string[] = [];
  for (const model of models) {
    const until = cooldownUntil.get(model) ?? 0;
    if (until > now) {
      cooled.push(model);
    } else {
      healthy.push(model);
    }
  }
  return [...healthy, ...cooled];
}

export function formatTranslationToast(
  translatedCount: number,
  totalCount: number,
  options?: { authError?: boolean; rateLimited?: boolean; serviceUnavailable?: boolean }
): string {
  if (options?.authError && translatedCount === 0) {
    return '⚠️ Gemini API Key 無效或權限不足，請檢查設定';
  }
  if (translatedCount >= totalCount && totalCount > 0) {
    return `✨ 翻譯與潤飾完成（共 ${translatedCount} / ${totalCount} 句）！`;
  }
  if (translatedCount > 0) {
    const missing = Math.max(0, totalCount - translatedCount);
    if (options?.serviceUnavailable) {
      return `⚠️ 已翻譯 ${translatedCount} / ${totalCount} 句（尚有 ${missing} 句因 Gemini 503 忙碌未完成，可點「重新翻譯」補齊）`;
    }
    return `⚠️ 已翻譯 ${translatedCount} / ${totalCount} 句（尚有 ${missing} 句未完成，可點「重新翻譯」補齊）`;
  }
  if (options?.serviceUnavailable) {
    return '⚠️ Gemini 伺服器暫時忙碌（503），請稍後再點「重新翻譯」';
  }
  if (options?.rateLimited) {
    return '⚠️ Gemini 免費額度暫時受限（429），請稍後再點「重新翻譯」';
  }
  return '⚠️ 翻譯暫時受限，請稍後再點「重新翻譯」';
}

