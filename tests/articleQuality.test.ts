import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_PARAGRAPH_CHARS,
  MAX_ARTICLE_SENTENCES,
  isClozeOrExerciseText,
  isExerciseSectionHeading,
  isValidStoryParagraph,
  extractArticleParagraphsFromHtml,
  validateArticleQuality,
} from '../src/lib/articleQuality.ts';

const decode = (s: string) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

test('MIN_PARAGRAPH_CHARS remains 45', () => {
  assert.equal(MIN_PARAGRAPH_CHARS, 45);
});

test('isClozeOrExerciseText detects cloze blanks and worksheet prompts', () => {
  assert.equal(isClozeOrExerciseText('Kate hopes the film will encourage people to support others (5) ___________ illness.'), true);
  assert.equal(isClozeOrExerciseText('In the documentary, Kate spoke (9) _______ about cancer.'), true);
  assert.equal(isClozeOrExerciseText('Fill in the blanks using the words in the box below.'), true);
  assert.equal(isClozeOrExerciseText('True / False: Decide if the sentences are true or false.'), true);
  assert.equal(isClozeOrExerciseText('Normal journalism sentence about science and sleep habits.'), false);
});

test('isValidStoryParagraph enforces >= 45 chars and rejects cloze', () => {
  assert.equal(isValidStoryParagraph('Short sentence under 45 chars.'), false);
  assert.equal(
    isValidStoryParagraph('This is a clean news paragraph that has more than forty-five characters.'),
    true
  );
  assert.equal(
    isValidStoryParagraph('A royal official said people navigate (6) ______________, recovery and life.'),
    false
  );
});

test('extractArticleParagraphsFromHtml truncates at exercise section heading and extracts VOA .wsw', () => {
  const html = `
    <html>
      <body>
        <nav><p>Subscribe to our newsletter for daily breaking news updates now.</p></nav>
        <div class="wsw">
          <div class="inner">
            <p>Scientists have discovered a new way to measure how deep sleep clears waste from the brain.</p>
          </div>
          <p>The research team studied more than two hundred volunteers across three different clinics.</p>
          <h3>Try the same news story</h3>
          <p>Kate hopes the film will encourage people to support others (5) _________________ illness.</p>
          <p>This extra paragraph after the exercise heading should never be included even if clean.</p>
        </div>
      </body>
    </html>
  `;
  const paras = extractArticleParagraphsFromHtml(html, decode);
  assert.equal(paras.length, 2);
  assert.match(paras[0], /Scientists have discovered/);
  assert.match(paras[1], /research team studied/);
});

test('extractArticleParagraphsFromHtml stops when heading is inside <p> like Breaking News English', () => {
  const html = `
    <article>
      <p>Princess Kate spoke openly about her experience with cancer treatment in a new documentary film.</p>
      <p>She thanked doctors and families who supported patients through difficult periods of recovery.</p>
      <p><strong>Gap fill</strong></p>
      <p>Put the words in the gaps: Princess Kate spoke (1) _________ about her cancer treatment.</p>
    </article>
  `;
  const paras = extractArticleParagraphsFromHtml(html, decode);
  assert.equal(paras.length, 2);
  assert.equal(isExerciseSectionHeading('Gap fill'), true);
});

test('validateArticleQuality rejects too-short and cloze-heavy articles, clips > 80 sentences', () => {
  const shortRes = validateArticleQuality(['One short sentence.', 'Two short sentence.']);
  assert.equal(shortRes.ok, false);
  assert.equal(shortRes.reason, 'too_short');

  const clozeSentences = [
    'This is the first real sentence of the article with plenty of words inside.',
    'This is the second real sentence of the article with plenty of words inside.',
    'This is the third real sentence of the article with plenty of words inside.',
    'This is the fourth real sentence of the article with plenty of words inside.',
    'Fill in the blank (5) _________ for the fifth sentence.',
  ];
  const clozeRes = validateArticleQuality(clozeSentences);
  assert.equal(clozeRes.ok, false);
  assert.equal(clozeRes.reason, 'cloze_or_exercise');

  const many = Array.from({ length: 95 }, (_, i) =>
    `Sentence number ${i + 1} explains how sleep and regular habits help human health over time.`
  );
  const longRes = validateArticleQuality(many);
  assert.equal(longRes.ok, true);
  assert.equal(longRes.wasClipped, true);
  assert.equal(longRes.clippedSentences.length, MAX_ARTICLE_SENTENCES);
});
