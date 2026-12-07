import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGeminiThrottledFetch,
  extractGeminiModelKey,
} from '../src/lib/geminiThrottle.ts';

test('extractGeminiModelKey extracts Gemini model IDs and falls back to __default__', () => {
  assert.equal(
    extractGeminiModelKey(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=abc'
    ),
    'gemini-3.5-flash-lite'
  );
  assert.equal(
    extractGeminiModelKey('https://generativelanguage.googleapis.com/chunk1'),
    '__default__'
  );
});

test('switching to a different backup model runs immediately (0ms wait) while same-model calls respect minIntervalMs', async () => {
  let fakeNow = 10_000;
  const sleeps: number[] = [];

  const throttled = createGeminiThrottledFetch({
    minIntervalMs: 2500,
    now: () => fakeNow,
    sleep: async (ms) => {
      sleeps.push(ms);
      fakeNow += ms;
    },
    origFetch: async (input) => {
      fakeNow += 100;
      if (String(input).includes('gemini-3.5-flash-lite')) {
        return new Response('overloaded', { status: 503 });
      }
      return new Response('ok', { status: 200 });
    },
  });

  // 主力模型回 503，立即切備胎模型不該多睡
  const r1 = await throttled(
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=k'
  );
  assert.equal(r1.status, 503);

  const r2 = await throttled(
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent?key=k'
  );
  assert.equal(r2.status, 200);
  assert.deepEqual(sleeps, []);

  // 同一備胎模型連續第二批才需要依 2500ms 節流
  const r3 = await throttled(
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent?key=k'
  );
  assert.equal(r3.status, 200);
  assert.deepEqual(sleeps, [2400]);
});

test('first request executes immediately even with small mock timestamps, then paces subsequent calls', async () => {
  let fakeNow = 100;
  const sleeps: number[] = [];
  const calls: string[] = [];

  const throttled = createGeminiThrottledFetch({
    minIntervalMs: 5000,
    retryDelaysMs: [12000],
    now: () => fakeNow,
    sleep: async (ms) => {
      sleeps.push(ms);
      fakeNow += ms;
    },
    origFetch: async (input) => {
      calls.push(String(input));
      fakeNow += 200;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
  });

  await throttled('https://generativelanguage.googleapis.com/chunk1');
  await throttled('https://generativelanguage.googleapis.com/chunk2');

  assert.equal(calls.length, 2);
  assert.equal(sleeps.length, 1);
  assert.equal(sleeps[0], 4800);
});

test('retries once on 429 and returns prompt 429 without hanging if still rate-limited', async () => {
  let fakeNow = 10_000;
  const sleeps: number[] = [];
  let attempt = 0;

  const throttled = createGeminiThrottledFetch({
    minIntervalMs: 5000,
    retryDelaysMs: [12000],
    now: () => fakeNow,
    sleep: async (ms) => {
      sleeps.push(ms);
      fakeNow += ms;
    },
    origFetch: async () => {
      attempt++;
      if (attempt === 1) {
        return new Response('rate limited', { status: 429 });
      }
      if (attempt === 2) {
        return new Response('recovered', { status: 200 });
      }
      return new Response('still rate limited', { status: 429 });
    },
  });

  const first = await throttled('https://generativelanguage.googleapis.com/model1');
  assert.equal(first.status, 200);
  assert.deepEqual(sleeps, [12000]);

  const second = await throttled('https://generativelanguage.googleapis.com/model2');
  assert.equal(second.status, 429);
  assert.deepEqual(sleeps, [12000, 5000, 12000]);
  assert.equal(attempt, 4);
});

test('aborting during 429 retry sleep rejects immediately with AbortError and unblocks the queue', async () => {
  const calls: string[] = [];
  let req1Attempt = 0;

  const throttled = createGeminiThrottledFetch({
    minIntervalMs: 20,
    retryDelaysMs: [30000],
    origFetch: async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('req1')) {
        req1Attempt++;
        return new Response('rate limit', { status: 429 });
      }
      return new Response('ok', { status: 200 });
    },
  });

  const c1 = new AbortController();
  const p1 = throttled('https://generativelanguage.googleapis.com/req1', { signal: c1.signal });
  setTimeout(() => c1.abort(), 25);

  const startedAt = Date.now();
  await assert.rejects(p1, (err: Error) => err.name === 'AbortError');
  const elapsedMs = Date.now() - startedAt;
  assert.ok(elapsedMs < 1000, `expected immediate abort, took ${elapsedMs}ms`);
  assert.equal(req1Attempt, 1);

  const p2 = await throttled('https://generativelanguage.googleapis.com/req2');
  assert.equal(p2.status, 200);
  assert.deepEqual(calls, [
    'https://generativelanguage.googleapis.com/req1',
    'https://generativelanguage.googleapis.com/req2',
  ]);
});

test('aborting a queued request while previous request is still in-flight rejects immediately without calling origFetch', async () => {
  let releaseFirst!: () => void;
  const calls: string[] = [];

  const throttled = createGeminiThrottledFetch({
    minIntervalMs: 0,
    retryDelaysMs: [],
    origFetch: async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('slow')) {
        await new Promise<void>((resolve) => {
          releaseFirst = resolve;
        });
      }
      return new Response('ok', { status: 200 });
    },
  });

  const p1 = throttled('https://generativelanguage.googleapis.com/slow');
  const c2 = new AbortController();
  const p2 = throttled('https://generativelanguage.googleapis.com/aborted-while-queued', {
    signal: c2.signal,
  });

  c2.abort();
  await assert.rejects(p2, (err: Error) => err.name === 'AbortError');

  releaseFirst();
  const res1 = await p1;
  assert.equal(res1.status, 200);

  const res3 = await throttled('https://generativelanguage.googleapis.com/after');
  assert.equal(res3.status, 200);
  assert.deepEqual(calls, [
    'https://generativelanguage.googleapis.com/slow',
    'https://generativelanguage.googleapis.com/after',
  ]);
});
