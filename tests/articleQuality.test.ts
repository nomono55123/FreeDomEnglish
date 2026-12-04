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

// ---- T009：簡易英文三站正文抽取（用真實 HTML fixture）----
import { readFileSync } from 'node:fs';

const workerDecode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const extractFixture = (name: string) => extractArticleParagraphsFromHtml(fixture(name), workerDecode);

const NOISE_RE =
  /^Difficult words:|You can watch the original video|\bStudents (?:walk|write|role|spend|make|rank)|Buy my 1,000 Ideas|Current events provide authentic|wrote this story for VOA Learning English|adapted it\.?$/i;

test('VOA text article (Wright brothers): >=4 paragraphs, story first, no byline noise', () => {
  const paras = extractFixture('voa-wright-brothers.html');
  assert.ok(paras.length >= 4, `got ${paras.length}`);
  assert.match(paras[0], /^Wilbur and Orville Wright are the American inventors/);
  assert.ok(paras.every((p) => !NOISE_RE.test(p)), paras.filter((p) => NOISE_RE.test(p)).join(' | '));
  assert.match(paras[paras.length - 1], /one hundred years ago\.$/);
});

test('VOA text article (Lincoln cottage): >=4 paragraphs, story first, no byline noise', () => {
  const paras = extractFixture('voa-lincoln-cottage.html');
  assert.ok(paras.length >= 4, `got ${paras.length}`);
  assert.match(paras[0], /^About five kilometers from the White House/);
  assert.ok(paras.every((p) => !NOISE_RE.test(p)), paras.filter((p) => NOISE_RE.test(p)).join(' | '));
});

test('News in Levels level 1: >=4 paragraphs, no "Difficult words" or video hint', () => {
  const paras = extractFixture('nil-level1-clothes.html');
  assert.ok(paras.length >= 4, `got ${paras.length}`);
  assert.match(paras[0], /^Clothing companies make too many clothes\./);
  assert.ok(paras.every((p) => !NOISE_RE.test(p)), paras.filter((p) => NOISE_RE.test(p)).join(' | '));
  assert.match(paras[paras.length - 1], /^Some companies want to change the situation\./);
});

// BNE 主頁的正文只有「兩段」（<article> 內一個 <p>，以 <br><br> 分段，各約 110–130 字），
// 所以這裡斷言 =2；CEO 裁決維持 2 段，品質門檻在句層級過關。
test('Breaking News English (Kate Middleton): story split on <br><br>, no teacher ad / quote / activity', () => {
  const paras = extractFixture('bne-kate-middleton.html');
  assert.ok(paras.length >= 2, `got ${paras.length}`);
  assert.match(paras[0], /^Britain's Kate Middleton, Princess of Wales/);
  assert.match(paras[1], /^In the documentary, Kate spoke candidly/);
  assert.ok(paras.every((p) => !NOISE_RE.test(p)), paras.filter((p) => NOISE_RE.test(p)).join(' | '));
  assert.equal(paras.length, 2);
  // App 用 splitEnglishSentences 切句後才 validateArticleQuality；這裡用簡單斷句近似
  assert.equal(validateArticleQuality(paras.flatMap((p) => p.split(/(?<=[.!?])\s+/))).ok, true);
});

test('Breaking News English (penny coin): last paragraph is story, not classroom activity', () => {
  const paras = extractFixture('bne-penny-coin.html');
  assert.match(paras[0], /^The United States has officially brought an end/);
  assert.equal(paras.length, 2);
  assert.ok(paras.every((p) => !NOISE_RE.test(p)), paras.filter((p) => NOISE_RE.test(p)).join(' | '));
  // App 用 splitEnglishSentences 切句後才 validateArticleQuality；這裡用簡單斷句近似
  assert.equal(validateArticleQuality(paras.flatMap((p) => p.split(/(?<=[.!?])\s+/))).ok, true);
});

test('isValidStoryParagraph rejects NIL difficult-words line and video hint', () => {
  assert.equal(
    isValidStoryParagraph('Difficult words: waste (things and materials which people throw away), quality (how good something is).'),
    false
  );
  assert.equal(isValidStoryParagraph('You can watch the original video in the Level 3 section.'), false);
});

test('isValidStoryParagraph rejects BNE classroom activity paragraph', () => {
  assert.equal(
    isValidStoryParagraph('1. HEALING: Students walk around the class and talk to other students about healing. Change partners often.'),
    false
  );
});

test('isValidStoryParagraph rejects VOA byline', () => {
  assert.equal(isValidStoryParagraph('Marilyn Rice Christiano wrote this story for VOA Learning English. John Russell adapted it.'), false);
});

test('normal news paragraphs mentioning Students / words / video are kept', () => {
  assert.equal(
    isValidStoryParagraph('Students at the university said the new rules will change how they live and study this year.'),
    true
  );
  assert.equal(
    isValidStoryParagraph('The dictionary added several new words this year, and editors said the video game industry drove many of them.'),
    true
  );
  assert.equal(
    isValidStoryParagraph('Some students walk around the campus each morning to talk about their classes and plans for the semester.'),
    true
  );
  assert.equal(
    isValidStoryParagraph('Officials said you can watch the original video of the rescue on the agency website, which was posted on Monday.'),
    true
  );
});

test('isValidStoryParagraph rejects VOA bylines anchored at paragraph start', () => {
  assert.equal(isValidStoryParagraph('Nancy Steinbach wrote this story for VOA Learning English. John Russell adapted it.'), false);
  assert.equal(isValidStoryParagraph('Marilyn Rice Christiano wrote this story for VOA Learning English. John Russell adapted it.'), false);
  assert.equal(isValidStoryParagraph('Hai Do and Anna Matteo reported this story for VOA Learning English.'), false);
});

test('isValidStoryParagraph keeps body text that mentions "reported this story for" mid-paragraph', () => {
  assert.equal(
    isValidStoryParagraph(
      'The journalist, who reported this story for Reuters in 2019, said the government had not responded to repeated requests for comment.'
    ),
    true
  );
});

test('extractArticleParagraphsFromHtml JSON-LD path drops byline, vocabulary list and additional reporting', () => {
  const body = [
    'The city council voted on Tuesday to expand the bus network across the northern districts of the city.',
    'Officials said the new routes would cut average commuting times by nearly twenty minutes for thousands of riders.',
    'Nancy Steinbach wrote this story for VOA Learning English. John Russell adapted it.',
    'Difficult words: council (n) a group of people who govern a city or town',
    'Additional reporting by Jane Smith and Tom Brown in the capital.',
  ].join('\n');
  const html = `<html><head><script type="application/ld+json">${JSON.stringify({ '@type': 'NewsArticle', articleBody: body })}</script></head><body></body></html>`;
  const paras = extractArticleParagraphsFromHtml(html, decode);
  assert.deepEqual(paras, [
    'The city council voted on Tuesday to expand the bus network across the northern districts of the city.',
    'Officials said the new routes would cut average commuting times by nearly twenty minutes for thousands of riders.',
  ]);
});
