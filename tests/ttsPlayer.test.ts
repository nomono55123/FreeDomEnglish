import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TTS_COOLDOWN_MS,
  TtsBlobLruCache,
  TtsCircuitBreaker,
  fetchEdgeTtsBlob,
  getSilentWavDataUrl,
  playTtsBlobOnSharedAudio,
  unlockSharedTtsAudioSync,
  type AudioElementLike,
  isBackgroundAudioKeepAliveActive,
  isKeepAliveWarm,
  setBackgroundAudioKeepAlive,
} from '../src/lib/ttsPlayer.ts';

test('TtsCircuitBreaker trips after consecutive failures, cools down, and resets on success', () => {
  const breaker = new TtsCircuitBreaker(2, 60_000);
  assert.equal(breaker.canAttempt(1000), true);

  // Single non-fatal failure does not trip immediately
  assert.equal(breaker.recordFailure(1000, false), false);
  assert.equal(breaker.canAttempt(1001), true);

  // Second consecutive failure opens 60s cooldown
  assert.equal(breaker.recordFailure(1100, false), true);
  assert.equal(breaker.canAttempt(2000), false);
  assert.equal(breaker.canAttempt(1100 + TTS_COOLDOWN_MS - 1), false);

  // Half-open allowed once cooldown expires
  assert.equal(breaker.canAttempt(1100 + 60_000), true);
  breaker.recordSuccess();
  assert.equal(breaker.isOpen(1100 + 60_001), false);

  // Fast-trip mode (e.g., 404 in local dev without backend) trips in 1 call
  assert.equal(breaker.recordFailure(2000, true), true);
  assert.equal(breaker.canAttempt(2001), false);
});

test('TtsBlobLruCache maintains capacity and promotes recently accessed items', () => {
  const cache = new TtsBlobLruCache(2);
  const b1 = new Blob(['one'], { type: 'audio/mpeg' });
  const b2 = new Blob(['two'], { type: 'audio/mpeg' });
  const b3 = new Blob(['three'], { type: 'audio/mpeg' });

  cache.set('k1', b1);
  cache.set('k2', b2);
  assert.equal(cache.get('k1'), b1); // promotes k1 -> k2 is now LRU

  cache.set('k3', b3); // evicts k2
  assert.equal(cache.has('k1'), true);
  assert.equal(cache.has('k2'), false);
  assert.equal(cache.has('k3'), true);
});

test('fetchEdgeTtsBlob caches audio, deduplicates concurrent fetches, and fast-trips on HTML/404', async () => {
  const cache = new TtsBlobLruCache(10);
  const breaker = new TtsCircuitBreaker(2, 60_000);
  const inFlight = new Map<string, Promise<Blob>>();
  let fetchCalls = 0;

  const mp3Payload = new Uint8Array(128).fill(0x55);
  const mockFetch = (async () => {
    fetchCalls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return new Response(mp3Payload, {
      status: 200,
      headers: { 'Content-Type': 'audio/mpeg' },
    });
  }) as unknown as typeof fetch;

  // Concurrent calls for the exact same text/voice/rate share ONE network fetch
  const [r1, r2] = await Promise.all([
    fetchEdgeTtsBlob({
      text: 'authorize',
      voice: 'en-US-AvaMultilingualNeural',
      rate: 0.75,
      fetchImpl: mockFetch,
      cache,
      breaker,
      inFlightMap: inFlight,
    }),
    fetchEdgeTtsBlob({
      text: 'authorize',
      voice: 'en-US-AvaMultilingualNeural',
      rate: 0.75,
      fetchImpl: mockFetch,
      cache,
      breaker,
      inFlightMap: inFlight,
    }),
  ]);
  assert.equal(fetchCalls, 1);
  assert.equal(r1.fromCache, false);
  assert.equal(r2.fromCache, false);

  // Subsequent request hits memory LRU cache with 0 network calls
  const r3 = await fetchEdgeTtsBlob({
    text: 'authorize',
    voice: 'en-US-AvaMultilingualNeural',
    rate: 0.75,
    fetchImpl: mockFetch,
    cache,
    breaker,
    inFlightMap: inFlight,
  });
  assert.equal(fetchCalls, 1);
  assert.equal(r3.fromCache, true);

  // 404/HTML fallback fast-trips breaker in 1 attempt
  const htmlDevFetch = (async () =>
    new Response('<!doctype html>', {
      status: 404,
      headers: { 'Content-Type': 'text/html' },
    })) as unknown as typeof fetch;

  await assert.rejects(() =>
    fetchEdgeTtsBlob({
      text: 'uncached sentence',
      voice: 'en-US-AvaMultilingualNeural',
      rate: 1.0,
      fetchImpl: htmlDevFetch,
      cache,
      breaker,
      inFlightMap: inFlight,
    })
  );
  assert.equal(breaker.isOpen(), true);
});

test('getSilentWavDataUrl, unlockSharedTtsAudioSync, playTtsBlobOnSharedAudio (preRollMs + stale onended guard), and keep-alive work cleanly', async () => {
  const wavUrl = getSilentWavDataUrl();
  assert.ok(wavUrl.startsWith('data:audio/wav;base64,UklGR'));

  let playCalls = 0;
  let pauseCalls = 0;
  const fakeAudio: AudioElementLike = {
    src: '',
    volume: 1,
    paused: true,
    currentTime: 0,
    play: () => {
      playCalls += 1;
      fakeAudio.paused = false;
      return Promise.resolve();
    },
    pause: () => {
      pauseCalls += 1;
      fakeAudio.paused = true;
    },
    onended: null,
    onerror: null,
  };

  assert.equal(unlockSharedTtsAudioSync(fakeAudio), true);
  assert.equal(playCalls, 1);
  assert.equal(fakeAudio.volume, 0);

  // Already playing -> unlock must not interrupt
  assert.equal(unlockSharedTtsAudioSync(fakeAudio), true);
  assert.equal(playCalls, 1);

  // Edge MP3 blob gets padded when preRollMs is set without modifying caller's Blob
  const edgeFrame = new Uint8Array(144);
  edgeFrame.set([0xff, 0xf3, 0x64, 0xc4, 0x10, 0x20], 0);
  const edgeBlob = new Blob([edgeFrame], { type: 'audio/mpeg' });
  let playedBlobSize = 0;

  const endPromise = playTtsBlobOnSharedAudio(edgeBlob, {
    audio: fakeAudio,
    preRollMs: 500,
    createObjectUrl: (b) => {
      playedBlobSize = b.size;
      return 'blob:mock-1';
    },
  });
  // Wait microtask for prependMp3SilenceToBlob slice check
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(fakeAudio.src, 'blob:mock-1');
  assert.equal(fakeAudio.volume, 1);
  assert.equal(edgeBlob.size, 144);
  assert.equal(playedBlobSize, 21 * 144 + 144);
  fakeAudio.onended?.();
  assert.equal(await endPromise, 'ended');

  // Caller abort stops playback gracefully with 'stopped'
  const abortCtrl = new AbortController();
  const abortPromise = playTtsBlobOnSharedAudio(edgeBlob, {
    audio: fakeAudio,
    signal: abortCtrl.signal,
    createObjectUrl: () => 'blob:mock-2',
  });
  abortCtrl.abort();
  assert.equal(await abortPromise, 'stopped');
  assert.ok(pauseCalls >= 1);

  // Keep-alive audio tracks active loop & warmup duration
  let kaPlays = 0;
  let kaPauses = 0;
  const fakeKeepAlive: AudioElementLike = {
    src: '',
    volume: 1,
    paused: true,
    loop: false,
    currentTime: 0,
    play: () => {
      kaPlays += 1;
      fakeKeepAlive.paused = false;
      return Promise.resolve();
    },
    pause: () => {
      kaPauses += 1;
      fakeKeepAlive.paused = true;
    },
    onended: null,
    onerror: null,
  };

  assert.equal(isBackgroundAudioKeepAliveActive(), false);
  assert.equal(setBackgroundAudioKeepAlive(true, fakeKeepAlive), true);
  assert.equal(kaPlays, 1);
  assert.equal(fakeKeepAlive.loop, true);
  assert.equal(isBackgroundAudioKeepAliveActive(), true);
  assert.equal(isKeepAliveWarm(600, Date.now()), false);
  assert.equal(isKeepAliveWarm(600, Date.now() + 700), true);
  assert.equal(setBackgroundAudioKeepAlive(false, fakeKeepAlive), false);
  assert.equal(kaPauses, 1);
  assert.equal(isBackgroundAudioKeepAliveActive(), false);
  assert.equal(isKeepAliveWarm(600, Date.now() + 700), false);
});
