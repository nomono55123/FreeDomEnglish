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
  const base = (title || titleEn || '').trim() || 'Hydrogen_精讀講義';
  const safe = base.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 60);
  return `${safe || 'Hydrogen_精讀講義'}.pdf`;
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
  const { article, noteText, capturedIds, vocabWords = [], quizAnswers = {}, topic } = params;
  const vocabWordsSet = new Set(vocabWords.map((w) => w.trim().toLowerCase()).filter(Boolean));
  const capturedSet = new Set(capturedIds);
  const capturedSentences = article.sentences.filter((s) => capturedSet.has(s.id));
  const quizList = article.quiz || [];

  const highlightVocab = (enText: string) =>
    enText
      .split(' ')
      .map((w) => {
        const clean = w.replace(/[^a-zA-Z-]/g, '').toLowerCase();
        return vocabWordsSet.has(clean)
          ? `<mark style="background:#fef3c7;color:#18181b;padding:0 3px;border-radius:3px;">${escapeHtml(w)}</mark>`
          : escapeHtml(w);
      })
      .join(' ');

  const quizHtml =
    quizList.length > 0
      ? `
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:16px;">
        <div style="font-size:13px;font-weight:700;color:#b45309;margin-bottom:10px;">🎯 核心理解測驗（共 ${quizList.length} 題）</div>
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
              <div style="margin-bottom:12px;padding:10px 12px;background:#ffffff;border:1px solid #e4e4e7;border-radius:8px;page-break-inside:avoid;break-inside:avoid;">
                <div style="font-size:13px;font-weight:600;color:#18181b;line-height:1.5;margin-bottom:6px;">
                  Q${qIdx + 1}. ${escapeHtml(q.question)}
                </div>
                <div style="margin-bottom:6px;">
                  ${q.options
                    .map((opt, oIdx) => {
                      const letter = String.fromCharCode(65 + oIdx);
                      const isRight = oIdx === q.answerIndex;
                      const isPicked = hasPicked && oIdx === picked;
                      const optBg = isRight ? '#ecfdf5' : isPicked ? '#fff1f2' : '#fafafa';
                      const optBorder = isRight ? '#34d399' : isPicked ? '#fb7185' : '#e4e4e7';
                      const optColor = isRight ? '#065f46' : isPicked ? '#9f1239' : '#3f3f46';
                      return `<div style="font-size:12px;line-height:1.5;padding:4px 8px;margin-bottom:4px;border-radius:6px;background:${optBg};border:1px solid ${optBorder};color:${optColor};"><strong>${letter}.</strong> ${escapeHtml(opt)}</div>`;
                    })
                    .join('')}
                </div>
                <div style="font-size:11.5px;line-height:1.55;color:#92400e;background:#fffbeb;padding:6px 8px;border-radius:6px;">
                  <strong>${escapeHtml(statusText)}</strong> · 💡 ${escapeHtml(q.explanation)}
                </div>
              </div>
            `;
          })
          .join('')}
      </div>`
      : '';

  const sentencesHtml = article.sentences
    .map((s, idx) => {
      const isStar = capturedSet.has(s.id);
      return `
        <div style="margin-bottom:12px;padding:10px 12px;border-left:3px solid ${
          isStar ? '#f59e0b' : '#e4e4e7'
        };background:${isStar ? '#fffbeb' : '#fafafa'};page-break-inside:avoid;break-inside:avoid;">
          <div style="font-size:13.5px;line-height:1.65;color:#18181b;font-weight:500;">
            <span style="color:#71717a;font-size:11px;margin-right:6px;">${idx + 1}.</span>
            ${isStar ? '<span style="margin-right:4px;">💡</span>' : ''}${highlightVocab(s.en)}
          </div>
          <div style="font-size:12.5px;line-height:1.6;color:#52525b;margin-top:4px;">
            ${escapeHtml(cleanZhPrefix(s.zh))}
          </div>
        </div>`;
    })
    .join('');

  return `
    <div style="border-bottom:2px solid #18181b;padding-bottom:12px;margin-bottom:16px;">
      <div style="display:inline-block;font-size:11px;background:#f4f4f5;color:#52525b;padding:2px 8px;border-radius:99px;margin-bottom:6px;">
        ${escapeHtml(topic)} · ${escapeHtml(article.level)} · ${escapeHtml(article.duration)}
      </div>
      <h1 style="font-size:20px;margin:4px 0;line-height:1.4;color:#18181b;font-weight:700;">${escapeHtml(article.title)}</h1>
      ${
        article.titleEn && article.titleEn !== article.title
          ? `<p style="font-size:13px;color:#71717a;margin:0 0 6px 0;">${escapeHtml(article.titleEn)}</p>`
          : ''
      }
      ${
        article.sourceUrl
          ? `<div style="font-size:11px;color:#b45309;word-break:break-all;">原文出處：${escapeHtml(article.sourceUrl)}</div>`
          : ''
      }
    </div>

    <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px;margin-bottom:16px;page-break-inside:avoid;break-inside:avoid;">
      <div style="font-size:12px;font-weight:700;color:#b45309;margin-bottom:6px;">✨ AI 概略骨架 · 一句話核心</div>
      <p style="font-size:12.5px;line-height:1.65;margin:0;color:#334155;">${escapeHtml(article.summary)}</p>
      ${
        noteText.trim()
          ? `<div style="font-size:12px;font-weight:700;color:#b45309;margin-top:10px;margin-bottom:4px;">📝 我的費曼重新詮釋</div><p style="font-size:12.5px;line-height:1.65;margin:0;color:#334155;">${escapeHtml(noteText)}</p>`
          : ''
      }
      ${
        capturedSentences.length > 0
          ? `<div style="font-size:12px;font-weight:700;color:#b45309;margin-top:10px;margin-bottom:4px;">💡 標記靈感金句（${capturedSentences.length} 句）</div>` +
            capturedSentences
              .map(
                (s) =>
                  `<p style="font-size:12.5px;line-height:1.6;margin:4px 0 0 0;color:#334155;">• ${escapeHtml(cleanZhPrefix(s.zh))}（${escapeHtml(s.en)}）</p>`
              )
              .join('')
          : ''
      }
    </div>

    ${quizHtml}

    <div style="font-size:14px;font-weight:700;margin:16px 0 10px 0;color:#18181b;">中英對照精讀全文（螢光標記為生字庫單字）</div>
    ${sentencesHtml}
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

  return `# ${article.title} (${article.titleEn}) [${topic} · ${article.level}]${
    article.sourceUrl ? `\n來源網址：${article.sourceUrl}` : ''
  }

## 精華內容（AI 概略骨架）
- **一句話核心**：${article.summary}
- **標記金句**：
${capturedSentences.map((s) => `  - ${cleanZhPrefix(cleanZhPrefix(s.zh))}（${s.en}）`).join('\n') || '  - （尚未標記金句）'}
${quizSection}
## 我的重新詮釋（費曼內化）
${noteText || '（尚未填寫心得）'}
`;
}
