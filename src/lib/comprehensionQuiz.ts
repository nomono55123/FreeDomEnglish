export interface QuizQuestion {
  question: string;
  options: string[];
  answerIndex: number;
  explanation: string;
}

export function buildQuizPrompt(articleTitle: string, sentences: { en: string }[]): string {
  const body = sentences
    .slice(0, 40)
    .map((s) => s.en.trim())
    .filter(Boolean)
    .join(' ')
    .slice(0, 3500);

  return `Read the following English article and create 3 to 5 simple, clear English multiple-choice questions to check whether the reader understood the main idea and key facts (no obscure trivia or grammar nitpicks).
Each question must have 3 short options (A, B, C) in clear B1-level English, and a 1-sentence explanation in Traditional Chinese (Taiwan).

Article title: ${articleTitle}
Article content:
${body}

Return pure JSON only:
{
  "questions": [
    {
      "question": "Clear English question?",
      "options": ["Option A", "Option B", "Option C"],
      "answerIndex": 0,
      "explanation": "簡短一句台灣繁體中文解析，說明正確答案與文章重點。"
    }
  ]
}`;
}

export function parseQuizResponse(rawText: string): QuizQuestion[] {
  const match = rawText.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  if (!match) return [];

  try {
    const parsed = JSON.parse(match[0]) as unknown;
    const rawList = Array.isArray(parsed)
      ? parsed
      : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { questions?: unknown }).questions)
        ? (parsed as { questions: unknown[] }).questions
        : [];

    const valid: QuizQuestion[] = [];
    for (const item of rawList) {
      if (typeof item !== 'object' || item === null) continue;
      const q = item as Record<string, unknown>;
      const question = typeof q.question === 'string' ? q.question.trim() : '';
      const rawOptions = Array.isArray(q.options) ? q.options : [];
      const options = rawOptions
        .filter((o): o is string => typeof o === 'string' && o.trim().length > 0)
        .map((o) => {
          const trimmed = o.trim();
          return trimmed.replace(/^[A-Ca-c][.):：\s]+/, '').trim() || trimmed;
        })
        .slice(0, 3);
      const ans = typeof q.answerIndex === 'number' && Number.isInteger(q.answerIndex) ? q.answerIndex : -1;
      const explanation = typeof q.explanation === 'string' ? q.explanation.trim() : '';

      if (question && options.length === 3 && ans >= 0 && ans < 3) {
        valid.push({
          question,
          options,
          answerIndex: ans,
          explanation: explanation || '請對照原文核心段落確認重點。',
        });
      }
      if (valid.length >= 5) break;
    }
    return valid;
  } catch {
    return [];
  }
}

export function scoreQuiz(
  questions: readonly QuizQuestion[],
  answers: Record<number, number>
): { answered: number; correct: number; total: number } {
  let answered = 0;
  let correct = 0;
  for (let i = 0; i < questions.length; i++) {
    const picked = answers[i];
    if (typeof picked === 'number' && Number.isInteger(picked)) {
      answered++;
      if (picked === questions[i].answerIndex) correct++;
    }
  }
  return { answered, correct, total: questions.length };
}
