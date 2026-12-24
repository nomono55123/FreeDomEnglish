import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TTS_COOLDOWN_MS,
  TTS_REQUEST_TIMEOUT_MS,
  TtsBlobLruCache,
  TtsCircuitBreaker,
  TtsFetchQueue,
  TtsVoicePackLruCache,
  buildMultiTtsCacheKey,
  buildTtsCacheKey,
  fetchArticleVoicePack,
  fetchEdgeTtsBlob,
  fetchMultiEdgeTtsBlob,
  getCachedArticleVoicePack,
  getSharedTtsAudioTimeMs,
  getSilentWavDataUrl,
  playArticleTrackOnSharedAudio,
  playTtsBlobOnSharedAudio,
  prefetchArticleVoicePack,
  seekSharedTtsAudioMs,
  unlockSharedTtsAudioSync,
  type AudioElementLike,
  isBackgroundAudioKeepAliveActive,
  isKeepAliveWarm,
  setBackgroundAudioKeepAlive,
} from '../src/lib/ttsPlayer.ts';
import {
  MP3_24KHZ_48KBPS_FRAME_BYTES,
  buildFullArticleMp3Track,
} from '../src/lib/mp3PreRoll.ts';
import { encodeTtsBatchPacket } from '../src/lib/edgeTts.ts';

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

test('TtsFetchQueue serializes requests and promotes high priority ahead of low priority', async () => {
  const queue = new TtsFetchQueue(1);
  const order: string[] = [];

  const p1 = queue.enqueue('low', async () => {
    order.push('low-1-start');
    await new Promise((r) => setTimeout(r, 25));
    order.push('low-1-end');
    return 1;
  });
  const p2 = queue.enqueue('low', async () => {
    order.push('low-2');
    return 2;
  });
  const p3 = queue.enqueue('high', async () => {
    order.push('high-urgent');
    return 3;
  });
  const abortCtrl = new AbortController();
  const p4 = queue.enqueue('low', async () => {
    order.push('aborted-should-not-run');
    return 4;
  }, abortCtrl.signal);
  const p4Assertion = assert.rejects(() => p4);
  abortCtrl.abort();

  assert.deepEqual(await Promise.all([p1, p2, p3]), [1, 2, 3]);
  await p4Assertion;
  assert.deepEqual(order, ['low-1-start', 'low-1-end', 'high-urgent', 'low-2']);
});

test('fetchEdgeTtsBlob caches audio, deduplicates concurrent fetches, and fast-trips on HTML/404', async () => {
  assert.ok(TTS_REQUEST_TIMEOUT_MS >= 9500);
  const cache = new TtsBlobLruCache(10);
  const breaker = new TtsCircuitBreaker(2, 60_000);
  const inFlight = new Map<string, Promise<Blob>>();
  const queue = new TtsFetchQueue(1);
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
      voice: 'en-GB-RyanNeural',
      rate: 0.75,
      fetchImpl: mockFetch,
      cache,
      breaker,
      inFlightMap: inFlight,
      queue,
    }),
    fetchEdgeTtsBlob({
      text: 'authorize',
      voice: 'en-GB-RyanNeural',
      rate: 0.75,
      fetchImpl: mockFetch,
      cache,
      breaker,
      inFlightMap: inFlight,
      queue,
    }),
  ]);
  assert.equal(fetchCalls, 1);
  assert.equal(r1.fromCache, false);
  assert.equal(r2.fromCache, false);

  // Subsequent request hits memory LRU cache with 0 network calls
  const r3 = await fetchEdgeTtsBlob({
    text: 'authorize',
    voice: 'en-GB-RyanNeural',
    rate: 0.75,
    fetchImpl: mockFetch,
    cache,
    breaker,
    inFlightMap: inFlight,
    queue,
  });
  assert.equal(fetchCalls, 1);
  assert.equal(r3.fromCache, true);

  // 404/HTML fallback fast-trips breaker in 1 attempt without retrying
  const htmlDevFetch = (async () =>
    new Response('<!doctype html>', {
      status: 404,
      headers: { 'Content-Type': 'text/html' },
    })) as unknown as typeof fetch;

  await assert.rejects(() =>
    fetchEdgeTtsBlob({
      text: 'uncached sentence',
      voice: 'en-GB-RyanNeural',
      rate: 1.0,
      fetchImpl: htmlDevFetch,
      cache,
      breaker,
      inFlightMap: inFlight,
      queue,
    })
  );
  assert.equal(breaker.isOpen(), true);
});

test('fetchEdgeTtsBlob retries transient foreground 502 once and never lets prefetch 502 trip breaker', async () => {
  const cache = new TtsBlobLruCache(10);
  const breaker = new TtsCircuitBreaker(2, 60_000);
  const inFlight = new Map<string, Promise<Blob>>();
  const queue = new TtsFetchQueue(1);

  // Prefetch 502s do not retry and never trip the circuit breaker
  let prefetchAttempts = 0;
  const prefetch502 = (async () => {
    prefetchAttempts += 1;
    return new Response('upstream busy', { status: 502 });
  }) as unknown as typeof fetch;

  for (let i = 0; i < 4; i += 1) {
    await assert.rejects(() =>
      fetchEdgeTtsBlob({
        text: `prefetch-${i}`,
        voice: 'zh-TW-YunJheNeural',
        rate: 1.5,
        fetchImpl: prefetch502,
        cache,
        breaker,
        inFlightMap: inFlight,
        queue,
        isPrefetch: true,
      })
    );
  }
  assert.equal(prefetchAttempts, 4);
  assert.equal(breaker.isOpen(), false);

  // Foreground retries transient 502 once and succeeds cleanly on attempt 2
  let fgAttempts = 0;
  const fgRecoverFetch = (async () => {
    fgAttempts += 1;
    if (fgAttempts === 1) {
      return new Response('temporary 502', { status: 502 });
    }
    return new Response(new Uint8Array(128).fill(0x22), {
      status: 200,
      headers: { 'Content-Type': 'audio/mpeg' },
    });
  }) as unknown as typeof fetch;

  const recovered = await fetchEdgeTtsBlob({
    text: 'recover test',
    voice: 'en-GB-RyanNeural',
    rate: 0.85,
    fetchImpl: fgRecoverFetch,
    cache,
    breaker,
    inFlightMap: inFlight,
    queue,
  });
  assert.equal(fgAttempts, 2);
  assert.equal(recovered.blob.size, 128);
  assert.equal(breaker.isOpen(), false);
});

test('fetchMultiEdgeTtsBlob sends single POST merge request and stitches cached singles locally', async () => {
  const cache = new TtsBlobLruCache(10);
  const breaker = new TtsCircuitBreaker(2, 60_000);
  const inFlight = new Map<string, Promise<Blob>>();
  const queue = new TtsFetchQueue(1);
  const requests: Array<{ url: string; method: string; body: string }> = [];

  const edgeChunk = new Uint8Array(MP3_24KHZ_48KBPS_FRAME_BYTES);
  edgeChunk.set([0xff, 0xf3, 0x64, 0xc4, 0x77, 0x88], 0);

  const mockFetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    requests.push({
      url: String(url),
      method: init?.method || 'GET',
      body: typeof init?.body === 'string' ? init.body : '',
    });
    return new Response(edgeChunk, {
      status: 200,
      headers: { 'Content-Type': 'audio/mpeg' },
    });
  }) as unknown as typeof fetch;

  const segments = [
    { text: 'Good morning.', voice: 'en-GB-RyanNeural', rate: 0.85 },
    { text: '早安。', voice: 'zh-TW-YunJheNeural', rate: 1.5 },
  ];

  const first = await fetchMultiEdgeTtsBlob({
    segments,
    gapMs: 450,
    fetchImpl: mockFetch,
    cache,
    breaker,
    inFlightMap: inFlight,
    queue,
  });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/api/tts');
  assert.equal(requests[0].method, 'POST');
  const parsedBody = JSON.parse(requests[0].body);
  assert.equal(parsedBody.gapMs, 450);
  assert.deepEqual(parsedBody.segments, [
    { text: 'Good morning.', voice: 'en-GB-RyanNeural', rate: '-15%' },
    { text: '早安。', voice: 'zh-TW-YunJheNeural', rate: '+50%' },
  ]);
  assert.equal(first.fromCache, false);

  // Second request hits combined LRU cache with 0 network calls
  const second = await fetchMultiEdgeTtsBlob({
    segments,
    gapMs: 450,
    fetchImpl: mockFetch,
    cache,
    breaker,
    inFlightMap: inFlight,
    queue,
  });
  assert.equal(requests.length, 1);
  assert.equal(second.fromCache, true);
  assert.equal(buildMultiTtsCacheKey(segments, 450).startsWith('multi::450::'), true);

  // If both individual segments were cached locally first (e.g. from single-language mode), stitch locally with 0 fetches
  const segA = new Uint8Array(MP3_24KHZ_48KBPS_FRAME_BYTES);
  segA.set([0xff, 0xf3, 0x64, 0xc4, 0x01, 0x02], 0);
  const segB = new Uint8Array(MP3_24KHZ_48KBPS_FRAME_BYTES);
  segB.set([0xff, 0xf3, 0x64, 0xc4, 0x03, 0x04], 0);
  cache.set(buildTtsCacheKey('Part A', 'en-GB-RyanNeural', 0.85), new Blob([segA], { type: 'audio/mpeg' }));
  cache.set(buildTtsCacheKey('Part B', 'zh-TW-YunJheNeural', 1.5), new Blob([segB], { type: 'audio/mpeg' }));

  const localStitched = await fetchMultiEdgeTtsBlob({
    segments: [
      { text: 'Part A', voice: 'en-GB-RyanNeural', rate: 0.85 },
      { text: 'Part B', voice: 'zh-TW-YunJheNeural', rate: 1.5 },
    ],
    gapMs: 450,
    fetchImpl: mockFetch,
    cache,
    breaker,
    inFlightMap: inFlight,
    queue,
  });
  assert.equal(requests.length, 1);
  assert.equal(localStitched.fromCache, true);
  assert.equal(localStitched.blob.size, 21 * MP3_24KHZ_48KBPS_FRAME_BYTES); // 1 + 19 silent + 1 frames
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

test('fetchArticleVoicePack fetches ETB1 packet once, caches pack, chunks large articles, and skips empty-only inputs', async () => {
  const packCache = new TtsVoicePackLruCache(4);
  const breaker = new TtsCircuitBreaker(2, 60_000);
  const inFlight = new Map<string, Promise<Uint8Array[]>>();
  const queue = new TtsFetchQueue(1);
  let calls = 0;

  const mockFetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    calls += 1;
    const body = JSON.parse(String(init?.body || '{}'));
    const segs = (body.sentences as string[]).map((s, idx) => {
      if (!s) return new Uint8Array(0);
      const out = new Uint8Array(MP3_24KHZ_48KBPS_FRAME_BYTES);
      out.set([0xff, 0xf3, 0x64, 0xc4, idx + 1], 0);
      return out;
    });
    const packet = encodeTtsBatchPacket(segs);
    return new Response(packet.slice().buffer, {
      status: 200,
      headers: { 'Content-Type': 'application/octet-stream' },
    });
  }) as unknown as typeof fetch;

  const emptyRes = await fetchArticleVoicePack({
    sentences: ['', '   '],
    voice: 'zh-TW-YunJheNeural',
    rate: 1.5,
    fetchImpl: mockFetch,
    packCache,
    breaker,
    inFlightMap: inFlight,
    queue,
  });
  assert.equal(calls, 0);
  assert.equal(emptyRes.fromCache, true);
  assert.equal(emptyRes.segments.length, 2);

  // Concurrent requests share 1 POST /api/tts-batch
  const [p1, p2] = await Promise.all([
    fetchArticleVoicePack({
      sentences: ['Sentence one.', '', 'Sentence three.'],
      voice: 'en-GB-RyanNeural',
      rate: 0.85,
      fetchImpl: mockFetch,
      packCache,
      breaker,
      inFlightMap: inFlight,
      queue,
    }),
    fetchArticleVoicePack({
      sentences: ['Sentence one.', '', 'Sentence three.'],
      voice: 'en-GB-RyanNeural',
      rate: 0.85,
      fetchImpl: mockFetch,
      packCache,
      breaker,
      inFlightMap: inFlight,
      queue,
    }),
  ]);
  assert.equal(calls, 1);
  assert.equal(p1.segments.length, 3);
  assert.equal(p1.segments[1].byteLength, 0);
  assert.equal(p2.segments[2][4], 3);

  // Cached hit uses 0 network calls
  const p3 = await fetchArticleVoicePack({
    sentences: ['Sentence one.', '', 'Sentence three.'],
    voice: 'en-GB-RyanNeural',
    rate: 0.85,
    fetchImpl: mockFetch,
    packCache,
    breaker,
    inFlightMap: inFlight,
    queue,
  });
  assert.equal(calls, 1);
  assert.equal(p3.fromCache, true);

  // Chunking when sentences exceed chunkSize
  const chunked = await fetchArticleVoicePack({
    sentences: ['A', 'B', 'C', 'D', 'E'],
    voice: 'en-GB-RyanNeural',
    rate: 0.85,
    fetchImpl: mockFetch,
    packCache,
    breaker,
    inFlightMap: inFlight,
    queue,
    chunkSize: 2,
  });
  assert.equal(calls, 4); // 1 prior + 3 chunks (2+2+1)
  assert.equal(chunked.segments.length, 5);
});

test('playArticleTrackOnSharedAudio handles deferred metadata seek, timeupdate filtering, and seekSharedTtsAudioMs', async () => {
  const seg = new Uint8Array(20 * MP3_24KHZ_48KBPS_FRAME_BYTES);
  for (let i = 0; i < 20; i += 1) {
    seg.set([0xff, 0xf3, 0x64, 0xc4], i * MP3_24KHZ_48KBPS_FRAME_BYTES);
  }
  const track = buildFullArticleMp3Track({
    mode: 'en_only',
    enSegments: [seg, seg],
    pauseGapMs: 900,
    preRollMs: 500,
  });

  const updates: number[] = [];
  let started = false;
  const fakeAudio: AudioElementLike = {
    src: '',
    volume: 1,
    paused: true,
    readyState: 0, // simulate iOS Safari metadata not loaded yet
    currentTime: 0,
    play: () => {
      fakeAudio.paused = false;
      return Promise.resolve();
    },
    pause: () => {
      fakeAudio.paused = true;
    },
    onended: null,
    onerror: null,
    ontimeupdate: null,
    onloadedmetadata: null,
  };

  const targetStartMs = track.sentenceTimeline[1].seekMs;
  const playPromise = playArticleTrackOnSharedAudio(track, {
    startMs: targetStartMs,
    audio: fakeAudio,
    createObjectUrl: () => 'blob:track-1',
    onPlaybackStarted: () => {
      started = true;
    },
    onTimeUpdate: (ms) => updates.push(ms),
  });

  await new Promise((r) => setTimeout(r, 15));
  assert.equal(started, true);

  // Simulate premature t=0 tick before loadedmetadata -> should be suppressed so UI doesn't flash index 0
  fakeAudio.currentTime = 0;
  fakeAudio.ontimeupdate?.();
  assert.deepEqual(updates, []);

  // Metadata loads -> applies deferred seek and accepts subsequent timeupdates
  fakeAudio.readyState = 4;
  fakeAudio.onloadedmetadata?.();
  assert.ok(Math.abs(fakeAudio.currentTime - targetStartMs / 1000) < 0.01);

  fakeAudio.ontimeupdate?.();
  assert.equal(updates.length, 1);
  assert.ok(Math.abs(updates[0] - targetStartMs) < 5);

  assert.equal(seekSharedTtsAudioMs(504), true);
  assert.ok(Math.abs(getSharedTtsAudioTimeMs() - 504) < 5);

  fakeAudio.onended?.();
  assert.equal(await playPromise, 'ended');
});

test('prefetchArticleVoicePack warms cache quietly without tripping breaker and shares in-flight request with foreground', async () => {
  const packCache = new TtsVoicePackLruCache(4);
  const breaker = new TtsCircuitBreaker(1, 60_000);
  const inFlight = new Map<string, Promise<Uint8Array[]>>();
  const queue = new TtsFetchQueue(1);

  // Failure during prefetch must return null without throwing or tripping circuit breaker
  const failingFetch = (async () => new Response('Upstream busy', { status: 502 })) as unknown as typeof fetch;
  const failedPrefetch = await prefetchArticleVoicePack({
    sentences: ['Warmup one', 'Warmup two'],
    voice: 'en-GB-RyanNeural',
    rate: 1.0,
    fetchImpl: failingFetch,
    packCache,
    breaker,
    inFlightMap: inFlight,
    queue,
  });
  assert.equal(failedPrefetch, null);
  assert.equal(breaker.canAttempt(), true);
  assert.equal(
    getCachedArticleVoicePack({
      sentences: ['Warmup one', 'Warmup two'],
      voice: 'en-GB-RyanNeural',
      rate: 1.0,
      packCache,
    }),
    undefined
  );

  // In-flight prefetch deduplicates with foreground fetchArticleVoicePack and updates cache
  let calls = 0;
  let releaseFetch: (() => void) | null = null;
  const slowSuccessFetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    calls += 1;
    await new Promise<void>((r) => {
      releaseFetch = r;
    });
    const body = JSON.parse(String(init?.body || '{}'));
    const segs = (body.sentences as string[]).map((_, idx) => {
      const out = new Uint8Array(MP3_24KHZ_48KBPS_FRAME_BYTES);
      out.set([0xff, 0xf3, 0x64, 0xc4, idx + 10], 0);
      return out;
    });
    const packet = encodeTtsBatchPacket(segs);
    return new Response(packet.slice().buffer, {
      status: 200,
      headers: { 'Content-Type': 'application/octet-stream' },
    });
  }) as unknown as typeof fetch;

  const prefetchPromise = prefetchArticleVoicePack({
    sentences: ['Line A', 'Line B'],
    voice: 'zh-TW-YunJheNeural',
    rate: 1.0,
    fetchImpl: slowSuccessFetch,
    packCache,
    breaker,
    inFlightMap: inFlight,
    queue,
  });

  const fgPromise = fetchArticleVoicePack({
    sentences: ['Line A', 'Line B'],
    voice: 'zh-TW-YunJheNeural',
    rate: 1.0,
    fetchImpl: slowSuccessFetch,
    packCache,
    breaker,
    inFlightMap: inFlight,
    queue,
  });

  await new Promise((r) => setTimeout(r, 15));
  releaseFetch?.();

  const [prefetchedSegs, fgRes] = await Promise.all([prefetchPromise, fgPromise]);
  assert.equal(calls, 1);
  assert.ok(prefetchedSegs !== null);
  assert.equal(fgRes.segments.length, 2);
  assert.equal(fgRes.segments[0][4], 10);
  assert.ok(
    getCachedArticleVoicePack({
      sentences: ['Line A', 'Line B'],
      voice: 'zh-TW-YunJheNeural',
      rate: 1.0,
      packCache,
    }) !== undefined
  );
});

