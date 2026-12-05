import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildQuizPrompt, parseQuizResponse, scoreQuiz } from '../src/lib/comprehensionQuiz.ts';

test('buildQuizPrompt includes article title and sentences', () => {
  const prompt = buildQuizPrompt('Sleep Clears Toxins', [
    { en: 'Deep sleep helps flush metabolic waste.' },
  ]);
  assert.match(prompt, /Sleep Clears Toxins/);
  assert.match(prompt, /Deep sleep helps flush/);
  assert.match(prompt, /3 to 5/);
});

test('parseQuizResponse parses valid JSON wrapped in markdown fences, strips A)/B) prefixes, and caps at 5', () => {
  const raw = '```json\n' + JSON.stringify({
    questions: [
      { question: 'Q1?', options: ['A) A1', 'B. B1', 'C: C1'], answerIndex: 1, explanation: '解析1' },
      { question: 'Q2?', options: ['A2', 'B2'], answerIndex: 0, explanation: 'invalid 2 options' },
      { question: 'Q3?', options: ['A3', 'B3', 'C3'], answerIndex: 5, explanation: 'invalid index' },
      { question: 'Q4?', options: ['A4', 'B4', 'C4'], answerIndex: 2, explanation: '解析4' },
    ],
  }) + '\n```';

  const parsed = parseQuizResponse(raw);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].question, 'Q1?');
  assert.deepEqual(parsed[0].options, ['A1', 'B1', 'C1']);
  assert.equal(parsed[0].answerIndex, 1);
  assert.equal(parsed[1].question, 'Q4?');
});

test('scoreQuiz computes answered and correct counts', () => {
  const qs = [
    { question: 'Q1', options: ['A', 'B', 'C'], answerIndex: 0, explanation: 'E1' },
    { question: 'Q2', options: ['A', 'B', 'C'], answerIndex: 2, explanation: 'E2' },
    { question: 'Q3', options: ['A', 'B', 'C'], answerIndex: 1, explanation: 'E3' },
  ];
  assert.deepEqual(scoreQuiz(qs, { 0: 0, 2: 0 }), { answered: 2, correct: 1, total: 3 });
});
