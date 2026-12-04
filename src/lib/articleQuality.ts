export const MIN_PARAGRAPH_CHARS = 45;
export const MIN_ARTICLE_SENTENCES = 4;
export const MAX_ARTICLE_SENTENCES = 80;
export const MIN_ARTICLE_WORDS = 60;
export const MAX_NOISE_RATIO = 0.1;

const CLOZE_BLANK_RE = /_{3,}|[([（]\s*\d+\s*[)\]）]\s*_{2,}|\b\d+[.)]\s*_{2,}/;
const MULTI_NUMBERED_BLANKS_RE = /\(\d+\)[^()]{0,80}\(\d+\)/;
const EXERCISE_INSTRUCTION_RE =
  /\b(fill in the blanks?|gap[\s-]?fill|true\s*\/\s*false|true or false|match the (?:words|following|phrases)|put the (?:words|correct|text back)|choose the correct|circle the correct|unscramble|spelling test|discussion questions?|role[\s-]?play|listening quiz|vocab(?:ulary)? quiz|answer the questions?|put the scrambled)\b/i;
const EXERCISE_LABEL_RE = /^\s*(?:exercise|activity|quiz|task|part)\s*\d+\b/i;

const EXERCISE_SECTION_HEADING_RE =
  /^(?:try the same news story|gap[\s-]?fill|listening gap[\s-]?fill|true\s*\/\s*false|synonym match|phrase match|put the words in the gaps|put the text back together|multiple choice|spelling|put the scrambled|comprehension questions?|vocabulary matching|after reading|before reading|while reading|discussion|homework|free writing|role[\s-]?play)\b/i;

// 簡易英文站的非正文段：NIL 生字表／影片提示、BNE 課堂活動、VOA 署名行（錨定開頭或固定句型，避免誤殺一般新聞）
const EASY_SITE_NOISE_RE =
  /^Difficult words:|^You can watch the original video\b|^\d+\.\s+[A-Z][A-Z' &-]*:\s+Students\b|^[A-Z][A-Za-z.'’-]*(?:\s+(?:and\s+)?[A-Z][A-Za-z.'’-]*){0,3}\s+(?:wrote|reported) this story for (?:VOA Learning English|the Associated Press|Reuters|AP)\b/;

// 容器路徑與 JSON-LD 路徑共用的簡易英文站雜訊／署名過濾
function isEasySiteNoise(text: string): boolean {
  return /^Additional reporting by\b/i.test(text) || EASY_SITE_NOISE_RE.test(text);
}

const BOILERPLATE_RE =
  /cookie|subscribe|sign up|advertisement|all rights reserved|privacy policy|terms of use|follow us|copyright/i;

export function isClozeOrExerciseText(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (CLOZE_BLANK_RE.test(clean)) return true;
  if (MULTI_NUMBERED_BLANKS_RE.test(clean)) return true;
  if (EXERCISE_INSTRUCTION_RE.test(clean)) return true;
  if (EXERCISE_LABEL_RE.test(clean)) return true;
  return false;
}

export function isExerciseSectionHeading(text: string): boolean {
  const clean = text.replace(/^[\d.\s\-–—•*]+/, '').trim();
  if (!clean || clean.length > 90) return false;
  return EXERCISE_SECTION_HEADING_RE.test(clean);
}

export function isValidStoryParagraph(text: string): boolean {
  const p = text.trim();
  if (p.length < MIN_PARAGRAPH_CHARS) return false;
  if (!/[.!?]["”']?$/.test(p)) return false;
  if (BOILERPLATE_RE.test(p)) return false;
  if (isEasySiteNoise(p)) return false;
  if (isClozeOrExerciseText(p)) return false;
  return true;
}

function extractBalancedTagBlock(html: string, openMatchIndex: number, tagName: string): string | null {
  const openTagEnd = html.indexOf('>', openMatchIndex);
  if (openTagEnd === -1) return null;

  const openRe = new RegExp(`<${tagName}\\b`, 'gi');
  const closeRe = new RegExp(`</${tagName}>`, 'gi');
  const tokenRe = new RegExp(`</?${tagName}\\b[^>]*>`, 'gi');
  tokenRe.lastIndex = openTagEnd + 1;

  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(html)) !== null) {
    const tok = m[0];
    if (openRe.test(tok)) {
      depth++;
    } else if (closeRe.test(tok)) {
      depth--;
      if (depth === 0) {
        return html.slice(openMatchIndex, m.index + tok.length);
      }
    }
    openRe.lastIndex = 0;
    closeRe.lastIndex = 0;
  }
  return null;
}

function extractContainerBlocks(cleanedHtml: string): string[] {
  const blocks: string[] = [];

  // 1. <article> tags (longest first)
  const articleMatches = cleanedHtml.match(/<article\b[\s\S]*?<\/article>/gi) || [];
  for (const b of articleMatches) blocks.push(b);

  // 2. Semantic body <div> containers (including VOA .wsw)
  const divMarkerRe =
    /<div\b[^>]*(?:itemprop=["']articleBody["']|class=["'][^"']*\b(?:wsw|article-body|story-body|entry-content|post-content)\b[^"']*["'])[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = divMarkerRe.exec(cleanedHtml)) !== null) {
    const block = extractBalancedTagBlock(cleanedHtml, m.index, 'div');
    if (block) blocks.push(block);
  }

  // 3. <main> tag as fallback container
  const mainMatches = cleanedHtml.match(/<main\b[\s\S]*?<\/main>/gi) || [];
  for (const b of mainMatches) blocks.push(b);

  return blocks.sort((a, b) => b.length - a.length);
}

function collectParagraphsFromHtmlChunk(
  htmlChunk: string,
  decodeEntities: (s: string) => string
): string[] {
  const paragraphs: string[] = [];
  const blockRe = /(<h[1-4]\b[^>]*>[\s\S]*?<\/h[1-4]>|<p\b[^>]*>[\s\S]*?<\/p>)/gi;
  let m: RegExpExecArray | null;

  while ((m = blockRe.exec(htmlChunk)) !== null) {
    const rawBlock = m[1];
    const text = decodeEntities(rawBlock);
    if (!text) continue;

    if (paragraphs.length >= 2 && isExerciseSectionHeading(text)) {
      break;
    }

    if (/^<p\b/i.test(rawBlock)) {
      // BNE 等站把多段正文放在同一個 <p>，以 <br><br> 分段
      for (const part of rawBlock.split(/<br\s*\/?>\s*<br\s*\/?>/i)) {
        const partText = decodeEntities(part);
        if (partText && isValidStoryParagraph(partText)) paragraphs.push(partText);
      }
    }
  }

  return paragraphs;
}

export function extractArticleParagraphsFromHtml(
  rawHtml: string,
  decodeEntities: (s: string) => string
): string[] {
  // 1. Prefer JSON-LD articleBody when available
  const jsonLdMatches =
    rawHtml.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const tag of jsonLdMatches) {
    const bodyMatch = tag.match(/"articleBody"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    if (bodyMatch && bodyMatch[1]) {
      try {
        const fullBody = JSON.parse(`"${bodyMatch[1]}"`) as string;
        const splitParas: string[] = [];
        for (const rawPara of fullBody.split(/\n+/)) {
          const p = decodeEntities(rawPara);
          if (!p) continue;
          if (splitParas.length >= 2 && isExerciseSectionHeading(p)) break;
          if (p.length >= MIN_PARAGRAPH_CHARS && !isClozeOrExerciseText(p) && !BOILERPLATE_RE.test(p) && !isEasySiteNoise(p)) {
            splitParas.push(p);
          }
        }
        if (splitParas.length >= 2) {
          return splitParas;
        }
      } catch {
        // 忽略格式異常的 JSON-LD
      }
    }
  }

  // 2. Strip non-article chrome and try main article containers first
  const cleanedHtml = rawHtml.replace(
    /<(script|style|nav|header|footer|aside|form|svg|noscript)\b[\s\S]*?<\/\1>/gi,
    ' '
  );

  for (const container of extractContainerBlocks(cleanedHtml)) {
    const paras = collectParagraphsFromHtmlChunk(container, decodeEntities);
    if (paras.length >= 2) {
      return paras;
    }
  }

  // 3. Fallback to scanning the full cleaned page
  return collectParagraphsFromHtmlChunk(cleanedHtml, decodeEntities);
}

export interface ArticleQualityResult {
  ok: boolean;
  reason?: 'too_short' | 'cloze_or_exercise';
  clippedSentences: string[];
  wasClipped: boolean;
}

export function validateArticleQuality(sentences: string[]): ArticleQualityResult {
  const cleaned = sentences.map((s) => s.trim()).filter(Boolean);
  if (cleaned.length === 0) {
    return { ok: false, reason: 'too_short', clippedSentences: [], wasClipped: false };
  }

  const noisyCount = cleaned.filter((s) => isClozeOrExerciseText(s)).length;
  if (noisyCount / cleaned.length > MAX_NOISE_RATIO) {
    return { ok: false, reason: 'cloze_or_exercise', clippedSentences: [], wasClipped: false };
  }

  const wasClipped = cleaned.length > MAX_ARTICLE_SENTENCES;
  const clippedSentences = wasClipped ? cleaned.slice(0, MAX_ARTICLE_SENTENCES) : cleaned;

  const wordCount = clippedSentences
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;

  if (clippedSentences.length < MIN_ARTICLE_SENTENCES || wordCount < MIN_ARTICLE_WORDS) {
    return { ok: false, reason: 'too_short', clippedSentences: [], wasClipped: false };
  }

  return { ok: true, clippedSentences, wasClipped };
}
