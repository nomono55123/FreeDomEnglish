// 前端 Edge Neural TTS 播放控制器：
// - 單一共享 HTMLAudioElement + iOS Safari 手勢同步解鎖
// - 冷啟動 MP3 前導靜音幀無損拼接（防止藍牙／喇叭還沒醒就把短句吃掉）
// - 連播句間極微弱保活音訊（防止鎖屏背景中斷與藍牙休眠）
// - 80 筆 LRU 記憶體 MP3 Blob 快取 + 進行中請求去重 + 背景預載下一句
// - 單次請求 4.5s 超時 + 連續失敗 2 次開啟 60s 熔斷冷卻（自動無痛切換本機語音）

import { formatEdgeRatePercent, sanitizeTtsText } from './edgeTts.ts';
import {
  BILINGUAL_INTRA_GAP_MS,
  buildKeepAliveWavDataUrl,
  prependMp3SilenceToBlob,
  stitchEdgeMp3BlobsWithSilence,
} from './mp3PreRoll.ts';
import { registerAudioChannelPrimer } from './speechWarmup.ts';

export const TTS_REQUEST_TIMEOUT_MS = 10_000;
export const TTS_FAILURE_THRESHOLD = 2;
export const TTS_COOLDOWN_MS = 60_000;
export const TTS_CLIENT_CACHE_MAX = 80;

export type TtsFetchPriority = 'high' | 'low';

export class TtsFetchQueue {
  private readonly maxConcurrent: number;
  private activeCount = 0;
  private readonly highQueue: Array<() => void> = [];
  private readonly lowQueue: Array<() => void> = [];

  constructor(maxConcurrent = 1) {
    this.maxConcurrent = Math.max(1, maxConcurrent);
  }

  enqueue<T>(
    priority: TtsFetchPriority,
    task: () => Promise<T>,
    signal?: AbortSignal
  ): Promise<T> {
    if (signal?.aborted) {
      return Promise.reject(new DOMException('Aborted', 'AbortError'));
    }
    if (this.activeCount < this.maxConcurrent) {
      this.activeCount += 1;
      return Promise.resolve()
        .then(task)
        .finally(() => {
          this.activeCount -= 1;
          this.drain();
        });
    }

    return new Promise<T>((resolve, reject) => {
      let started = false;
      const entry = () => {
        if (started) return;
        started = true;
        signal?.removeEventListener('abort', onAbort);
        if (signal?.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          this.drain();
          return;
        }
        this.activeCount += 1;
        Promise.resolve()
          .then(task)
          .then(
            (val) => {
              this.activeCount -= 1;
              this.drain();
              resolve(val);
            },
            (err) => {
              this.activeCount -= 1;
              this.drain();
              reject(err);
            }
          );
      };

      const onAbort = () => {
        if (started) return;
        started = true;
        const removeFrom = (q: Array<() => void>) => {
          const idx = q.indexOf(entry);
          if (idx >= 0) q.splice(idx, 1);
        };
        removeFrom(this.highQueue);
        removeFrom(this.lowQueue);
        reject(new DOMException('Aborted', 'AbortError'));
      };

      signal?.addEventListener('abort', onAbort, { once: true });
      if (priority === 'high') {
        this.highQueue.push(entry);
      } else {
        this.lowQueue.push(entry);
      }
    });
  }

  private drain(): void {
    while (this.activeCount < this.maxConcurrent) {
      const next = this.highQueue.shift() ?? this.lowQueue.shift();
      if (!next) break;
      next();
    }
  }
}

export class TtsCircuitBreaker {
  private consecutiveFailures = 0;
  private openUntil = 0;
  private readonly threshold: number;
  private readonly cooldownMs: number;

  constructor(threshold = TTS_FAILURE_THRESHOLD, cooldownMs = TTS_COOLDOWN_MS) {
    this.threshold = threshold;
    this.cooldownMs = cooldownMs;
  }

  canAttempt(nowMs = Date.now()): boolean {
    return this.openUntil === 0 || nowMs >= this.openUntil;
  }

  isOpen(nowMs = Date.now()): boolean {
    return !this.canAttempt(nowMs);
  }

  recordSuccess(): void {
    this.consecutiveFailures = 0;
    this.openUntil = 0;
  }

  recordFailure(nowMs = Date.now(), tripImmediately = false): boolean {
    this.consecutiveFailures += 1;
    if (tripImmediately || this.consecutiveFailures >= this.threshold) {
      this.openUntil = nowMs + this.cooldownMs;
      return true;
    }
    return false;
  }

  reset(): void {
    this.consecutiveFailures = 0;
    this.openUntil = 0;
  }
}

export class TtsBlobLruCache {
  private readonly maxEntries: number;
  private readonly map = new Map<string, Blob>();

  constructor(maxEntries = TTS_CLIENT_CACHE_MAX) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  get(key: string): Blob | undefined {
    const val = this.map.get(key);
    if (!val) return undefined;
    this.map.delete(key);
    this.map.set(key, val);
    return val;
  }

  set(key: string, blob: Blob): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) {
        this.map.delete(oldestKey);
      }
    }
    this.map.set(key, blob);
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }
}

export interface AudioElementLike {
  src: string;
  volume: number;
  paused: boolean;
  currentTime: number;
  loop?: boolean;
  playsInline?: boolean;
  preload?: string;
  setAttribute?: (name: string, value: string) => void;
  play: () => Promise<void> | void;
  pause: () => void;
  onended: (() => void) | null;
  onerror: (() => void) | null;
}

let cachedSilentWavUrl: string | null = null;

export function getSilentWavDataUrl(): string {
  if (cachedSilentWavUrl) return cachedSilentWavUrl;
  const sampleCount = 80;
  const totalBytes = 44 + sampleCount;
  const buf = new Uint8Array(totalBytes);
  const view = new DataView(buf.buffer);
  const writeAscii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) {
      buf[offset + i] = s.charCodeAt(i);
    }
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + sampleCount, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // 1 channel
  view.setUint32(24, 8000, true); // 8kHz
  view.setUint32(28, 8000, true); // byte rate
  view.setUint16(32, 1, true); // block align
  view.setUint16(34, 8, true); // 8 bits/sample
  writeAscii(36, 'data');
  view.setUint32(40, sampleCount, true);
  buf.fill(0x80, 44); // 8-bit unsigned digital silence midpoint

  let binary = '';
  for (let i = 0; i < buf.length; i += 1) {
    binary += String.fromCharCode(buf[i]);
  }
  const base64 = typeof btoa === 'function' ? btoa(binary) : '';
  cachedSilentWavUrl = `data:audio/wav;base64,${base64}`;
  return cachedSilentWavUrl;
}

export function buildTtsRequestUrl(text: string, voice: string, rate: number): string {
  const cleanText = sanitizeTtsText(text);
  const ratePercent = formatEdgeRatePercent(rate);
  const params = new URLSearchParams({
    voice,
    rate: ratePercent,
    text: cleanText,
  });
  return `/api/tts?${params.toString()}`;
}

export function buildTtsCacheKey(text: string, voice: string, rate: number): string {
  const cleanText = sanitizeTtsText(text);
  const ratePercent = formatEdgeRatePercent(rate);
  return `${voice}::${ratePercent}::${cleanText}`;
}

const clientCache = new TtsBlobLruCache(TTS_CLIENT_CACHE_MAX);
const inFlightFetches = new Map<string, Promise<Blob>>();
const defaultBreaker = new TtsCircuitBreaker();
const defaultFetchQueue = new TtsFetchQueue(1);

let sharedAudioEl: AudioElementLike | null = null;
let sharedAudioUnlocked = false;
let keepAliveAudioEl: AudioElementLike | null = null;
let keepAliveAudioUnlocked = false;
let keepAliveAudioActive = false;
let keepAliveStartedAt = 0;
let isPlayingRealTtsAudio = false;
let activePlayStopper: ((stoppedByCaller: boolean) => void) | null = null;
let activeObjectUrl: string | null = null;
let activeFetchAbort: AbortController | null = null;
let activePlaybackToken = 0;

function revokeActiveObjectUrl(): void {
  if (activeObjectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(activeObjectUrl);
    } catch {
      // 忽略釋放失敗
    }
  }
  activeObjectUrl = null;
}

function getSharedAudioElement(): AudioElementLike | null {
  if (sharedAudioEl) return sharedAudioEl;
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  const el = new Audio() as unknown as AudioElementLike;
  el.playsInline = true;
  el.preload = 'auto';
  el.setAttribute?.('playsinline', '');
  el.setAttribute?.('webkit-playsinline', '');
  sharedAudioEl = el;
  return el;
}

function getKeepAliveAudioElement(): AudioElementLike | null {
  if (keepAliveAudioEl) return keepAliveAudioEl;
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  const el = new Audio() as unknown as AudioElementLike;
  el.playsInline = true;
  el.preload = 'auto';
  el.loop = true;
  el.setAttribute?.('playsinline', '');
  el.setAttribute?.('webkit-playsinline', '');
  keepAliveAudioEl = el;
  return el;
}

/**
 * 必須在使用者點擊／按鍵同步堆疊內呼叫，
 * 讓 iOS Safari 授權共享 HTMLAudioElement 後續在非同步 /api/tts 回傳時也能順利播放。
 */
export function unlockSharedTtsAudioSync(customAudio?: AudioElementLike | null): boolean {
  const el = customAudio ?? getSharedAudioElement();
  if (!el) return false;
  if (sharedAudioUnlocked || isPlayingRealTtsAudio || !el.paused) {
    return true;
  }
  try {
    el.src = getSilentWavDataUrl();
    el.volume = 0;
    const result = el.play();
    sharedAudioUnlocked = true;
    if (result && typeof (result as Promise<void>).then === 'function') {
      void (result as Promise<void>).catch((err) => {
        if (err && typeof err === 'object' && 'name' in err && err.name === 'NotAllowedError') {
          sharedAudioUnlocked = false;
        }
      });
    }
    return true;
  } catch {
    sharedAudioUnlocked = false;
    return false;
  }
}

export function unlockKeepAliveAudioSync(customAudio?: AudioElementLike | null): boolean {
  const el = customAudio ?? getKeepAliveAudioElement();
  if (!el) return false;
  if (keepAliveAudioUnlocked || keepAliveAudioActive || !el.paused) {
    return true;
  }
  try {
    el.loop = false;
    el.src = getSilentWavDataUrl();
    el.volume = 0;
    const result = el.play();
    keepAliveAudioUnlocked = true;
    if (result && typeof (result as Promise<void>).then === 'function') {
      void (result as Promise<void>).catch((err) => {
        if (err && typeof err === 'object' && 'name' in err && err.name === 'NotAllowedError') {
          keepAliveAudioUnlocked = false;
        }
      });
    }
    return true;
  } catch {
    keepAliveAudioUnlocked = false;
    return false;
  }
}

export function isBackgroundAudioKeepAliveActive(): boolean {
  return keepAliveAudioActive;
}

export function isKeepAliveWarm(minWarmMs = 600, nowMs = Date.now()): boolean {
  return keepAliveAudioActive && keepAliveStartedAt > 0 && nowMs - keepAliveStartedAt >= minWarmMs;
}

/**
 * 控制背景保活音軌（-75dB 極微弱循環 WAV）：
 * - 文章／免看螢幕連播期間保持開啟，使句與句之間不斷電、不讓藍牙耳機與 iOS 鎖屏睡著
 * - 暫停／停止／切離時立刻關閉
 */
export function setBackgroundAudioKeepAlive(
  active: boolean,
  customAudio?: AudioElementLike | null
): boolean {
  const el = customAudio ?? getKeepAliveAudioElement();
  if (!active) {
    keepAliveAudioActive = false;
    keepAliveStartedAt = 0;
    if (el) {
      try {
        el.loop = false;
        el.pause();
        el.currentTime = 0;
      } catch {
        // ignore
      }
    }
    return false;
  }
  if (!el) return false;
  if (keepAliveAudioActive && !el.paused) {
    return true;
  }
  try {
    const keepAliveUrl = buildKeepAliveWavDataUrl();
    if (el.src !== keepAliveUrl) {
      el.src = keepAliveUrl;
    }
    el.loop = true;
    el.volume = 1;
    keepAliveAudioActive = true;
    keepAliveStartedAt = Date.now();
    keepAliveAudioUnlocked = true;
    const res = el.play();
    if (res && typeof (res as Promise<void>).then === 'function') {
      void (res as Promise<void>).catch((err) => {
        if (!(err && typeof err === 'object' && 'name' in err && err.name === 'AbortError')) {
          keepAliveAudioActive = false;
          keepAliveStartedAt = 0;
        }
      });
    }
    return true;
  } catch {
    keepAliveAudioActive = false;
    keepAliveStartedAt = 0;
    return false;
  }
}

registerAudioChannelPrimer(() => {
  unlockSharedTtsAudioSync();
  unlockKeepAliveAudioSync();
});

export function canAttemptAiTts(nowMs = Date.now()): boolean {
  return defaultBreaker.canAttempt(nowMs);
}

export function resetAiTtsCircuitBreaker(): void {
  defaultBreaker.reset();
}

export function stopSharedTtsAudio(): boolean {
  let interrupted = false;
  activePlaybackToken += 1;
  if (activeFetchAbort) {
    interrupted = true;
    try {
      activeFetchAbort.abort();
    } catch {
      // ignore
    }
    activeFetchAbort = null;
  }
  if (activePlayStopper) {
    interrupted = true;
    activePlayStopper(true);
    activePlayStopper = null;
  }
  return interrupted;
}

export class TtsFetchError extends Error {
  readonly shouldTripImmediately: boolean;

  constructor(message: string, shouldTripImmediately = false) {
    super(message);
    this.shouldTripImmediately = shouldTripImmediately;
  }
}

export interface MultiTtsSegmentSpec {
  text: string;
  voice: string;
  rate: number;
}

function clampMultiGapMs(rawGapMs?: number): number {
  if (typeof rawGapMs !== 'number' || !Number.isFinite(rawGapMs)) {
    return BILINGUAL_INTRA_GAP_MS;
  }
  return Math.max(0, Math.min(2000, Math.round(rawGapMs)));
}

export function buildMultiTtsCacheKey(
  segments: readonly MultiTtsSegmentSpec[],
  gapMs = BILINGUAL_INTRA_GAP_MS
): string {
  const valid = segments
    .map((s) => ({
      text: sanitizeTtsText(s.text),
      voice: s.voice,
      rate: s.rate,
    }))
    .filter((s) => s.text.length > 0);
  if (valid.length === 0) return '';
  if (valid.length === 1) {
    return buildTtsCacheKey(valid[0].text, valid[0].voice, valid[0].rate);
  }
  const cleanGap = clampMultiGapMs(gapMs);
  return `multi::${cleanGap}::${valid
    .map((s) => buildTtsCacheKey(s.text, s.voice, s.rate))
    .join('||')}`;
}

async function runQueuedTtsNetworkFetch(options: {
  cacheKey: string;
  requestUrl: string;
  requestInit: RequestInit;
  cache: TtsBlobLruCache;
  breaker: TtsCircuitBreaker;
  inFlight: Map<string, Promise<Blob>>;
  queue: TtsFetchQueue;
  fetchFn: typeof fetch;
  timeoutMs: number;
  nowMs: number;
  signal?: AbortSignal;
  isPrefetch?: boolean;
}): Promise<{ blob: Blob; fromCache: boolean }> {
  const cached = options.cache.get(options.cacheKey);
  if (cached) {
    return { blob: cached, fromCache: true };
  }

  if (!options.breaker.canAttempt(options.nowMs)) {
    throw new TtsFetchError('AI TTS circuit breaker cooldown active', false);
  }

  let sharedPromise = options.inFlight.get(options.cacheKey);
  if (!sharedPromise) {
    const priority: TtsFetchPriority = options.isPrefetch ? 'low' : 'high';
    const maxAttempts = options.isPrefetch ? 1 : 2;

    sharedPromise = (async () => {
      try {
        return await options.queue.enqueue(
          priority,
          async () => {
            // 若在排隊期間已有前景/其他請求先快取完成，直接沿用快取
            const alreadyCached = options.cache.get(options.cacheKey);
            if (alreadyCached) {
              return alreadyCached;
            }

            let lastErr: Error | null = null;
            for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
              const controller = new AbortController();
              const timer = setTimeout(() => controller.abort(), options.timeoutMs);
              try {
                const res = await options.fetchFn(options.requestUrl, {
                  ...options.requestInit,
                  signal: controller.signal,
                });
                const contentType = (res.headers.get('content-type') || '').toLowerCase();
                if (!res.ok) {
                  // 404（例如本機 Vite 未開 Functions）或回傳 HTML 代表此環境無 /api/tts，直接進冷卻
                  const tripFast = res.status === 404 || contentType.includes('text/html');
                  if (tripFast) {
                    options.breaker.recordFailure(Date.now(), true);
                  } else if (!options.isPrefetch && attempt === maxAttempts) {
                    options.breaker.recordFailure(Date.now(), false);
                  }
                  const err = new TtsFetchError(`TTS HTTP ${res.status}`, tripFast);
                  if (tripFast || attempt >= maxAttempts) {
                    throw err;
                  }
                  lastErr = err;
                  await new Promise((r) => setTimeout(r, 120));
                  continue;
                }
                if (!contentType.includes('audio') && !contentType.includes('octet-stream')) {
                  options.breaker.recordFailure(Date.now(), true);
                  throw new TtsFetchError(`Unexpected TTS content-type: ${contentType}`, true);
                }
                const blob = await res.blob();
                if (!blob || blob.size < 64) {
                  const err = new TtsFetchError('TTS returned empty audio payload', false);
                  if (!options.isPrefetch && attempt === maxAttempts) {
                    options.breaker.recordFailure(Date.now(), false);
                  }
                  if (attempt >= maxAttempts) throw err;
                  lastErr = err;
                  await new Promise((r) => setTimeout(r, 120));
                  continue;
                }
                options.cache.set(options.cacheKey, blob);
                options.breaker.recordSuccess();
                return blob;
              } catch (err) {
                if (err instanceof TtsFetchError) {
                  if (err.shouldTripImmediately || attempt >= maxAttempts) {
                    throw err;
                  }
                  lastErr = err;
                } else {
                  if (!options.isPrefetch && attempt === maxAttempts) {
                    options.breaker.recordFailure(Date.now(), false);
                  }
                  const wrapped = new TtsFetchError(
                    err instanceof Error ? err.message : 'TTS fetch failed',
                    false
                  );
                  if (attempt >= maxAttempts) {
                    throw wrapped;
                  }
                  lastErr = wrapped;
                }
                await new Promise((r) => setTimeout(r, 120));
              } finally {
                clearTimeout(timer);
              }
            }
            throw lastErr ?? new TtsFetchError('TTS fetch failed', false);
          },
          options.signal
        );
      } finally {
        options.inFlight.delete(options.cacheKey);
      }
    })();

    options.inFlight.set(options.cacheKey, sharedPromise);
  }

  if (!options.signal) {
    const blob = await sharedPromise;
    return { blob, fromCache: false };
  }

  if (options.signal.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    const onAbort = () => {
      reject(new DOMException('Aborted', 'AbortError'));
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });
    sharedPromise.then(
      (b) => {
        options.signal?.removeEventListener('abort', onAbort);
        resolve(b);
      },
      (err) => {
        options.signal?.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });

  return { blob, fromCache: false };
}

export async function fetchEdgeTtsBlob(options: {
  text: string;
  voice: string;
  rate: number;
  fetchImpl?: typeof fetch;
  cache?: TtsBlobLruCache;
  breaker?: TtsCircuitBreaker;
  inFlightMap?: Map<string, Promise<Blob>>;
  queue?: TtsFetchQueue;
  timeoutMs?: number;
  nowMs?: number;
  signal?: AbortSignal;
  isPrefetch?: boolean;
}): Promise<{ blob: Blob; fromCache: boolean }> {
  const cleanText = sanitizeTtsText(options.text);
  if (!cleanText) {
    throw new TtsFetchError('Empty TTS text', false);
  }

  const cache = options.cache ?? clientCache;
  const breaker = options.breaker ?? defaultBreaker;
  const inFlight = options.inFlightMap ?? inFlightFetches;
  const queue = options.queue ?? defaultFetchQueue;
  const nowMs = options.nowMs ?? Date.now();
  const key = buildTtsCacheKey(cleanText, options.voice, options.rate);

  const fetchFn = options.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : null);
  if (!fetchFn) {
    throw new TtsFetchError('Fetch unavailable', true);
  }

  const runnerOpts = {
    cacheKey: key,
    requestUrl: buildTtsRequestUrl(cleanText, options.voice, options.rate),
    requestInit: { method: 'GET' } as RequestInit,
    cache,
    breaker,
    inFlight,
    queue,
    timeoutMs: options.timeoutMs ?? TTS_REQUEST_TIMEOUT_MS,
    nowMs,
    signal: options.signal,
    isPrefetch: options.isPrefetch,
    fetchFn,
  };
  return runQueuedTtsNetworkFetch(runnerOpts);
}

export async function fetchMultiEdgeTtsBlob(options: {
  segments: readonly MultiTtsSegmentSpec[];
  gapMs?: number;
  fetchImpl?: typeof fetch;
  cache?: TtsBlobLruCache;
  breaker?: TtsCircuitBreaker;
  inFlightMap?: Map<string, Promise<Blob>>;
  queue?: TtsFetchQueue;
  timeoutMs?: number;
  nowMs?: number;
  signal?: AbortSignal;
  isPrefetch?: boolean;
}): Promise<{ blob: Blob; fromCache: boolean }> {
  const cleanSegments = options.segments
    .map((s) => ({
      text: sanitizeTtsText(s.text),
      voice: s.voice,
      rate: s.rate,
    }))
    .filter((s) => s.text.length > 0);

  if (cleanSegments.length === 0) {
    throw new TtsFetchError('Empty TTS text', false);
  }

  if (cleanSegments.length === 1) {
    return fetchEdgeTtsBlob({
      text: cleanSegments[0].text,
      voice: cleanSegments[0].voice,
      rate: cleanSegments[0].rate,
      fetchImpl: options.fetchImpl,
      cache: options.cache,
      breaker: options.breaker,
      inFlightMap: options.inFlightMap,
      queue: options.queue,
      timeoutMs: options.timeoutMs,
      nowMs: options.nowMs,
      signal: options.signal,
      isPrefetch: options.isPrefetch,
    });
  }

  const cache = options.cache ?? clientCache;
  const breaker = options.breaker ?? defaultBreaker;
  const inFlight = options.inFlightMap ?? inFlightFetches;
  const queue = options.queue ?? defaultFetchQueue;
  const nowMs = options.nowMs ?? Date.now();
  const cleanGapMs = clampMultiGapMs(options.gapMs);
  const combinedKey = buildMultiTtsCacheKey(cleanSegments, cleanGapMs);

  const cachedCombined = cache.get(combinedKey);
  if (cachedCombined) {
    return { blob: cachedCombined, fromCache: true };
  }

  // 若先前單語模式已在本地快取過所有分片，0ms 本機直接無損縫合，不發網路請求
  const singleBlobs = cleanSegments.map((s) =>
    cache.get(buildTtsCacheKey(s.text, s.voice, s.rate))
  );
  if (singleBlobs.every((b): b is Blob => Boolean(b))) {
    const stitched = await stitchEdgeMp3BlobsWithSilence(singleBlobs, cleanGapMs);
    cache.set(combinedKey, stitched);
    return { blob: stitched, fromCache: true };
  }

  const fetchFn = options.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : null);
  if (!fetchFn) {
    throw new TtsFetchError('Fetch unavailable', true);
  }

  const payload = JSON.stringify({
    segments: cleanSegments.map((s) => ({
      text: s.text,
      voice: s.voice,
      rate: formatEdgeRatePercent(s.rate),
    })),
    gapMs: cleanGapMs,
  });

  const runnerOpts = {
    cacheKey: combinedKey,
    requestUrl: '/api/tts',
    requestInit: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    } as RequestInit,
    cache,
    breaker,
    inFlight,
    queue,
    timeoutMs: options.timeoutMs ?? TTS_REQUEST_TIMEOUT_MS,
    nowMs,
    signal: options.signal,
    isPrefetch: options.isPrefetch,
    fetchFn,
  };
  return runQueuedTtsNetworkFetch(runnerOpts);
}

export function prefetchEdgeTtsAudio(options: {
  text: string;
  voice: string;
  rate: number;
}): void {
  if (!canAttemptAiTts()) return;
  const cleanText = sanitizeTtsText(options.text);
  if (!cleanText) return;
  const key = buildTtsCacheKey(cleanText, options.voice, options.rate);
  if (clientCache.has(key) || inFlightFetches.has(key)) return;
  void fetchEdgeTtsBlob({
    text: cleanText,
    voice: options.voice,
    rate: options.rate,
    isPrefetch: true,
  }).catch(() => {
    // 預載失敗靜默忽略，絕不影響前景與熔斷計數
  });
}

export function prefetchMultiEdgeTtsAudio(options: {
  segments: readonly MultiTtsSegmentSpec[];
  gapMs?: number;
}): void {
  if (!canAttemptAiTts()) return;
  const key = buildMultiTtsCacheKey(options.segments, options.gapMs);
  if (!key || clientCache.has(key) || inFlightFetches.has(key)) return;
  void fetchMultiEdgeTtsBlob({
    segments: options.segments,
    gapMs: options.gapMs,
    isPrefetch: true,
  }).catch(() => {
    // 預載失敗靜默忽略，絕不影響前景與熔斷計數
  });
}

export async function playTtsBlobOnSharedAudio(
  blob: Blob,
  options?: {
    audio?: AudioElementLike | null;
    signal?: AbortSignal;
    createObjectUrl?: (b: Blob) => string;
    preRollMs?: number;
  }
): Promise<'ended' | 'stopped'> {
  const el = options?.audio ?? getSharedAudioElement();
  if (!el) {
    throw new Error('HTMLAudioElement unavailable');
  }

  if (options?.signal?.aborted) {
    return 'stopped';
  }

  if (activePlayStopper) {
    activePlayStopper(true);
    activePlayStopper = null;
  }

  const preRollMs = options?.preRollMs ?? 0;
  const playableBlob = preRollMs > 0 ? await prependMp3SilenceToBlob(blob, preRollMs) : blob;

  if (options?.signal?.aborted) {
    return 'stopped';
  }

  const myToken = ++activePlaybackToken;

  // 先清除舊事件再停舊音檔、換新 src，避免前一個靜音解鎖檔在換源同刻觸發殘留 onended 誤跳下一句
  el.onended = null;
  el.onerror = null;

  const makeUrl =
    options?.createObjectUrl ??
    ((b: Blob) => {
      if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
        throw new Error('URL.createObjectURL unavailable');
      }
      return URL.createObjectURL(b);
    });

  const objUrl = makeUrl(playableBlob);
  activeObjectUrl = objUrl;

  return await new Promise<'ended' | 'stopped'>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      if (activePlaybackToken === myToken) {
        el.onended = null;
        el.onerror = null;
        isPlayingRealTtsAudio = false;
      }
      options?.signal?.removeEventListener('abort', onAbort);
      if (activePlayStopper === stopPlayback) {
        activePlayStopper = null;
      }
    };

    const stopPlayback = (stoppedByCaller: boolean) => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        el.pause();
        el.currentTime = 0;
      } catch {
        // ignore
      }
      if (!options?.createObjectUrl) {
        revokeActiveObjectUrl();
      }
      if (stoppedByCaller) {
        resolve('stopped');
      } else {
        reject(new Error('Audio playback failed'));
      }
    };

    const onAbort = () => stopPlayback(true);
    options?.signal?.addEventListener('abort', onAbort, { once: true });

    activePlayStopper = stopPlayback;
    isPlayingRealTtsAudio = true;

    try {
      el.src = objUrl;
      el.volume = 1;
      el.currentTime = 0;

      el.onended = () => {
        if (settled || activePlaybackToken !== myToken) return;
        settled = true;
        cleanup();
        if (!options?.createObjectUrl) {
          revokeActiveObjectUrl();
        }
        resolve('ended');
      };

      el.onerror = () => {
        if (settled || activePlaybackToken !== myToken) return;
        stopPlayback(false);
      };

      const playRes = el.play();
      if (playRes && typeof (playRes as Promise<void>).then === 'function') {
        void (playRes as Promise<void>).catch((err) => {
          if (settled) return;
          if (activePlaybackToken !== myToken) {
            settled = true;
            cleanup();
            resolve('stopped');
            return;
          }
          settled = true;
          cleanup();
          try {
            el.pause();
          } catch {
            // ignore
          }
          if (!options?.createObjectUrl) {
            revokeActiveObjectUrl();
          }
          reject(err instanceof Error ? err : new Error(String(err)));
        });
      }
    } catch (err) {
      if (!settled) {
        settled = true;
        cleanup();
        if (!options?.createObjectUrl) {
          revokeActiveObjectUrl();
        }
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    }
  });
}

export function createActiveFetchAbort(): AbortController {
  if (activeFetchAbort) {
    try {
      activeFetchAbort.abort();
    } catch {
      // ignore
    }
  }
  const controller = new AbortController();
  activeFetchAbort = controller;
  return controller;
}

export function clearActiveFetchAbort(controller: AbortController): void {
  if (activeFetchAbort === controller) {
    activeFetchAbort = null;
  }
}
