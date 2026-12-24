import type { Article } from '../data/mockData.ts';

const cleanZhPrefix = (zh: string) =>
  (zh || '')
    .replace(/^(?:潤飾|EN|ZH|中文|翻譯|譯文)\s*[:：]\s*/i, '')
    .trim();

export function escapeHtml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildPdfFilename(title?: string, titleEn?: string): string {
  const base = (title || titleEn || '').trim() || 'Freedom_English_精讀講義';
  const safe = base.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 60);
  return `${safe || 'Freedom_English_精讀講義'}.pdf`;
}

export interface ExportDocumentParams {
  article: Article;
  noteText: string;
  capturedIds: string[];
  vocabWords?: string[];
  quizAnswers?: Record<number, number>;
  topic: string;
}

export function buildPdfBodyHtml(params: ExportDocumentParams): string {
  const { article, noteText, capturedIds, quizAnswers = {}, topic } = params;
  const capturedSet = new Set(capturedIds);
  const capturedSentences = article.sentences.filter((s) => capturedSet.has(s.id));
  const quizList = article.quiz || [];

  const quizHtml =
    quizList.length > 0
      ? `
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px;margin-bottom:10px;">
        <div style="font-size:12.5px;font-weight:700;color:#b45309;margin-bottom:8px;">🎯 核心理解測驗（共 ${quizList.length} 題）</div>
        ${quizList
          .map((q, qIdx) => {
            const picked = quizAnswers[qIdx];
            const hasPicked = typeof picked === 'number' && Number.isInteger(picked);
            const rightLetter = String.fromCharCode(65 + q.answerIndex);
            const pickedLetter = hasPicked ? String.fromCharCode(65 + picked) : '';
            const statusText = hasPicked
              ? picked === q.answerIndex
                ? `你的作答：${pickedLetter}（正確）`
                : `你的作答：${pickedLetter}（正解：${rightLetter}）`
              : `正解：${rightLetter}`;

            return `
              <div style="margin-bottom:8px;padding:8px 10px;background:#ffffff;border:1px solid #e4e4e7;border-radius:8px;page-break-inside:avoid;break-inside:avoid;">
                <div style="font-size:12.5px;font-weight:600;color:#18181b;line-height:1.45;margin-bottom:5px;">
                  Q${qIdx + 1}. ${escapeHtml(q.question)}
                </div>
                <div style="margin-bottom:5px;">
                  ${q.options
                    .map((opt, oIdx) => {
                      const letter = String.fromCharCode(65 + oIdx);
                      const isRight = oIdx === q.answerIndex;
                      const isPicked = hasPicked && oIdx === picked;
                      const optBg = isRight ? '#ecfdf5' : isPicked ? '#fff1f2' : '#fafafa';
                      const optBorder = isRight ? '#34d399' : isPicked ? '#fb7185' : '#e4e4e7';
                      const optColor = isRight ? '#065f46' : isPicked ? '#9f1239' : '#3f3f46';
                      return `<div style="font-size:11.5px;line-height:1.4;padding:3px 8px;margin-bottom:3px;border-radius:6px;background:${optBg};border:1px solid ${optBorder};color:${optColor};"><strong>${letter}.</strong> ${escapeHtml(opt)}</div>`;
                    })
                    .join('')}
                </div>
                <div style="font-size:11px;line-height:1.45;color:#92400e;background:#fffbeb;padding:5px 8px;border-radius:6px;">
                  <strong>${escapeHtml(statusText)}</strong> · 💡 ${escapeHtml(q.explanation)}
                </div>
              </div>
            `;
          })
          .join('')}
      </div>`
      : '';

  const sourceUrlHtml = article.sourceUrl
    ? `
      <div style="border-top:1px solid #e4e4e7;padding-top:10px;margin-top:6px;page-break-inside:avoid;break-inside:avoid;">
        <div style="font-size:11px;font-weight:700;color:#52525b;margin-bottom:3px;">🔗 原文網址</div>
        <a href="${escapeHtml(article.sourceUrl)}" style="font-size:11px;color:#b45309;word-break:break-all;text-decoration:underline;">${escapeHtml(article.sourceUrl)}</a>
      </div>`
    : '';

  return `
    <div style="border-bottom:2px solid #18181b;padding-bottom:10px;margin-bottom:12px;">
      <div style="display:inline-block;font-size:11px;background:#f4f4f5;color:#52525b;padding:2px 8px;border-radius:99px;margin-bottom:4px;">
        ${escapeHtml(topic)} · ${escapeHtml(article.level)} · ${escapeHtml(article.duration)}
      </div>
      <h1 style="font-size:19px;margin:2px 0;line-height:1.35;color:#18181b;font-weight:700;">${escapeHtml(article.title)}</h1>
      ${
        article.titleEn && article.titleEn !== article.title
          ? `<p style="font-size:12.5px;color:#71717a;margin:0;">${escapeHtml(article.titleEn)}</p>`
          : ''
      }
    </div>

    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px;margin-bottom:12px;page-break-inside:avoid;break-inside:avoid;">
      <div style="font-size:11.5px;font-weight:700;color:#b45309;margin-bottom:4px;">✨ AI 概略骨架 · 一句話核心</div>
      <p style="font-size:12px;line-height:1.55;margin:0;color:#334155;">${escapeHtml(article.summary)}</p>
      ${
        noteText.trim()
          ? `<div style="font-size:11.5px;font-weight:700;color:#b45309;margin-top:8px;margin-bottom:3px;">📝 我的重新詮釋</div><p style="font-size:12px;line-height:1.55;margin:0;color:#334155;">${escapeHtml(noteText)}</p>`
          : ''
      }
      ${
        capturedSentences.length > 0
          ? `<div style="font-size:11.5px;font-weight:700;color:#b45309;margin-top:8px;margin-bottom:3px;">💡 標記靈感金句（${capturedSentences.length} 句）</div>` +
            capturedSentences
              .map(
                (s) =>
                  `<p style="font-size:12px;line-height:1.5;margin:3px 0 0 0;color:#334155;">• ${escapeHtml(cleanZhPrefix(s.zh))}（${escapeHtml(s.en)}）</p>`
              )
              .join('')
          : ''
      }
    </div>

    ${quizHtml}
    ${sourceUrlHtml}
  `;
}

export function buildNotionMarkdown(params: Omit<ExportDocumentParams, 'vocabWords'>): string {
  const { article, noteText, capturedIds, quizAnswers = {}, topic } = params;
  const capturedSet = new Set(capturedIds);
  const capturedSentences = article.sentences.filter((s) => capturedSet.has(s.id));
  const quizList = article.quiz || [];

  const quizSection =
    quizList.length > 0
      ? `\n## 🎯 核心理解測驗（${quizList.length} 題）\n${quizList
          .map((q, qIdx) => {
            const rightLetter = String.fromCharCode(65 + q.answerIndex);
            const picked = quizAnswers[qIdx];
            const pickedStr =
              typeof picked === 'number' && Number.isInteger(picked)
                ? `（你的作答：${String.fromCharCode(65 + picked)}｜正解：${rightLetter}）`
                : `（正解：${rightLetter}）`;
            const opts = q.options
              .map((o, oIdx) => `   - ${String.fromCharCode(65 + oIdx)}. ${o}`)
              .join('\n');
            return `${qIdx + 1}. **${q.question}**\n${opts}\n   - 💡 ${pickedStr} ${q.explanation}`;
          })
          .join('\n\n')}\n`
      : '';

  return `# ${article.title} (${article.titleEn}) [${topic} · ${article.level}]

## 精華內容（AI 概略骨架）
- **一句話核心**：${article.summary}
- **標記金句**：
${capturedSentences.map((s) => `  - ${cleanZhPrefix(cleanZhPrefix(s.zh))}（${s.en}）`).join('\n') || '  - （尚未標記金句）'}
${quizSection}
## 我的重新詮釋（費曼內化）
${noteText || '（尚未填寫心得）'}${
    article.sourceUrl ? `\n\n## 原文網址\n${article.sourceUrl}\n` : '\n'
  }`;
}

export type FullTextPdfMode = 'en' | 'bilingual';

export function resolveFullTextPdfMode(
  subtitleMode: 'bilingual' | 'en' | 'blind'
): FullTextPdfMode {
  return subtitleMode === 'en' ? 'en' : 'bilingual';
}

export function buildFullTextPdfFilename(
  title?: string,
  titleEn?: string,
  mode: FullTextPdfMode = 'bilingual'
): string {
  const preferred = mode === 'en' ? (titleEn || title || '').trim() : (title || titleEn || '').trim();
  const base = preferred || 'Freedom_English';
  const safe = base.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 52);
  const suffix = mode === 'en' ? '_純英文全文.pdf' : '_中英全文.pdf';
  return `${safe || 'Freedom_English'}${suffix}`;
}

export interface FullTextPdfParams {
  article: Article;
  topic: string;
  mode: FullTextPdfMode;
}

export function buildFullTextPdfBodyHtml(params: FullTextPdfParams): string {
  const { article, topic, mode } = params;
  const isEnOnly = mode === 'en';
  const modeLabel = isEnOnly ? '純英全文' : '中英對照全文';
  const sentences = article.sentences || [];

  const bodyBlocksHtml = sentences
    .map((s, idx) => {
      const cleanEn = (s.en || '').trim();
      const cleanZh = cleanZhPrefix(cleanZhPrefix(s.zh || ''));
      if (isEnOnly) {
        return `<p data-pdf-block="1" style="font-size:13px;line-height:1.72;margin:0 0 10px 0;color:#18181b;page-break-inside:avoid;break-inside:avoid;"><span style="display:inline-block;min-width:22px;font-size:11px;font-weight:700;color:#b45309;margin-right:6px;">${idx + 1}.</span>${escapeHtml(cleanEn)}</p>`;
      }
      const zhLineHtml = cleanZh
        ? `<div style="font-size:12px;line-height:1.58;color:#52525b;margin-top:4px;">${escapeHtml(cleanZh)}</div>`
        : '';
      return `<div data-pdf-block="1" style="padding:8px 11px;margin-bottom:8px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;page-break-inside:avoid;break-inside:avoid;"><div style="font-size:13px;line-height:1.55;font-weight:600;color:#18181b;"><span style="color:#b45309;font-size:11.5px;font-weight:700;margin-right:6px;">#${idx + 1}</span>${escapeHtml(cleanEn)}</div>${zhLineHtml}</div>`;
    })
    .join('');

  const sourceUrlHtml = article.sourceUrl
    ? `
      <div data-pdf-block="1" style="border-top:1px solid #e4e4e7;padding-top:10px;margin-top:10px;page-break-inside:avoid;break-inside:avoid;">
        <div style="font-size:11px;font-weight:700;color:#52525b;margin-bottom:3px;">🔗 原文網址</div>
        <a href="${escapeHtml(article.sourceUrl)}" style="font-size:11px;color:#b45309;word-break:break-all;text-decoration:underline;">${escapeHtml(article.sourceUrl)}</a>
      </div>`
    : '';

  const mainTitle = isEnOnly ? article.titleEn || article.title : article.title || article.titleEn;
  const subTitle =
    isEnOnly && article.title && article.title !== mainTitle
      ? article.title
      : !isEnOnly && article.titleEn && article.titleEn !== mainTitle
      ? article.titleEn
      : '';

  return `
    <div data-pdf-block="1" style="border-bottom:2px solid #18181b;padding-bottom:10px;margin-bottom:14px;page-break-inside:avoid;break-inside:avoid;">
      <div style="margin-bottom:5px;">
        <span style="display:inline-block;font-size:11px;background:#f4f4f5;color:#52525b;padding:2px 8px;border-radius:99px;margin-right:6px;">
          ${escapeHtml(topic)} · ${escapeHtml(article.level)} · ${escapeHtml(article.duration)} · 共 ${sentences.length} 句
        </span>
        <span style="display:inline-block;font-size:11px;background:#fffbeb;color:#b45309;border:1px solid #fde68a;padding:2px 8px;border-radius:99px;font-weight:700;">
          ${modeLabel}
        </span>
      </div>
      <h1 style="font-size:19px;margin:2px 0;line-height:1.35;color:#18181b;font-weight:700;">${escapeHtml(mainTitle)}</h1>
      ${subTitle ? `<p style="font-size:12.5px;color:#71717a;margin:2px 0 0 0;">${escapeHtml(subTitle)}</p>` : ''}
    </div>
    ${bodyBlocksHtml}
    ${sourceUrlHtml}
  `;
}

export type SourceUrlNormalizationResult =
  | { ok: true; url?: string }
  | { ok: false };

export function normalizeSourceUrlInput(raw: string): SourceUrlNormalizationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, url: undefined };
  }
  const withProtocol = /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      (!parsed.hostname.includes('.') && parsed.hostname !== 'localhost')
    ) {
      return { ok: false };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false };
  }
}
