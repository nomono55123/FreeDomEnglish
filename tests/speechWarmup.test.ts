import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEECH_CANCEL_SETTLE_MS,
  SPEECH_WARMUP_DELAY_MS,
  SPEECH_WARMUP_IDLE_MS,
  WARMUP_TONE_AMPLITUDE,
  buildSoftWarmupSamples,
  cancelSpeechIfBusy,
  computePreSpeakDelayMs,
  ensureAudioChannelWarm,
  primeAudioContextSync,
  type WarmupAudioContextLike,
} from '../src/lib/speechWarmup.ts';

test('cancelSpeechIfBusy avoids redundant cancel() when speechSynthesis is idle', () => {
  let cancelCount = 0;
  const idleSynth = {
    speaking: false,
    pending: false,
    cancel: () => {
      cancelCount += 1;
    },
  };
  assert.equal(cancelSpeechIfBusy(idleSynth), false);
  assert.equal(cancelCount, 0);

  const busySpeaking = {
    speaking: true,
    pending: false,
    cancel: () => {
      cancelCount += 1;
    },
  };
  assert.equal(cancelSpeechIfBusy(busySpeaking), true);
  assert.equal(cancelCount, 1);

  const busyPending = {
    speaking: false,
    pending: true,
    cancel: () => {
      cancelCount += 1;
    },
  };
  assert.equal(cancelSpeechIfBusy(busyPending), true);
  assert.equal(cancelCount, 2);

  assert.equal(cancelSpeechIfBusy(null), false);
});

test('computePreSpeakDelayMs gives 250ms warmup on cold/idle start, 60ms after cancel, 0ms mid-stream', () => {
  const now = 100_000;

  assert.equal(
    computePreSpeakDelayMs({ lastActiveAt: 0, nowMs: now, didCancelBusySpeech: false }),
    SPEECH_WARMUP_DELAY_MS
  );
  assert.equal(SPEECH_WARMUP_DELAY_MS, 250);

  assert.equal(
    computePreSpeakDelayMs({
      lastActiveAt: now - SPEECH_WARMUP_IDLE_MS,
      nowMs: now,
      didCancelBusySpeech: false,
    }),
    SPEECH_WARMUP_DELAY_MS
  );

  assert.equal(
    computePreSpeakDelayMs({
      lastActiveAt: now - 500,
      nowMs: now,
      didCancelBusySpeech: false,
    }),
    0
  );

  assert.equal(
    computePreSpeakDelayMs({
      lastActiveAt: now - 500,
      nowMs: now,
      didCancelBusySpeech: true,
    }),
    SPEECH_CANCEL_SETTLE_MS
  );
});

test('buildSoftWarmupSamples creates sub-audible non-zero wave with exact zero endpoints', () => {
  const sampleRate = 48000;
  const frameCount = Math.round(sampleRate * 0.25);
  const samples = buildSoftWarmupSamples(frameCount, sampleRate);

  assert.equal(samples.length, frameCount);
  // Zero endpoints prevent any start/stop click transient
  assert.equal(samples[0], 0);
  assert.equal(samples[samples.length - 1], 0);

  let maxAbs = 0;
  let nonZeroCount = 0;
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]);
    if (abs > maxAbs) maxAbs = abs;
    if (abs > 0) nonZeroCount += 1;
  }

  assert.ok(nonZeroCount > frameCount * 0.9, 'Mid-section samples must remain non-zero so hardware wakes');
  assert.ok(maxAbs > 0 && maxAbs <= WARMUP_TONE_AMPLITUDE + 1e-7);
});

test('primeAudioContextSync and ensureAudioChannelWarm resume suspended contexts and never stall', async () => {
  let resumed = 0;
  let started = 0;
  let writtenMax = 0;

  const mockCtx: WarmupAudioContextLike = {
    state: 'suspended',
    sampleRate: 44100,
    destination: {} as AudioDestinationNode,
    resume: async () => {
      resumed += 1;
      mockCtx.state = 'running';
    },
    createBuffer: (_ch, len) => {
      const arr = new Float32Array(len);
      return {
        getChannelData: () => arr,
      };
    },
    createBufferSource: () => ({
      buffer: null,
      connect: () => {},
      disconnect: () => {},
      start: () => {
        started += 1;
      },
      onended: null,
    }),
  };

  // Capture non-zero buffer content written through channelData
  const origCreateBuffer = mockCtx.createBuffer;
  mockCtx.createBuffer = (ch, len, sr) => {
    const buf = origCreateBuffer(ch, len, sr);
    return {
      getChannelData: (c: number) => {
        const data = buf.getChannelData(c);
        // Track written max right before microtask returns
        queueMicrotask(() => {
          for (let i = 0; i < data.length; i++) {
            const v = Math.abs(data[i]);
            if (v > writtenMax) writtenMax = v;
          }
        });
        return data;
      },
    };
  };

  assert.equal(primeAudioContextSync(mockCtx), true);
  assert.equal(resumed, 1);
  assert.equal(mockCtx.state, 'running');

  const played = await ensureAudioChannelWarm(10, 20, mockCtx);
  assert.equal(played, true);
  assert.equal(started, 1);
  assert.ok(writtenMax > 0 && writtenMax <= WARMUP_TONE_AMPLITUDE + 1e-7);

  // Even if resume() hangs indefinitely, timeout guarantees ensureAudioChannelWarm still resolves
  const stalledCtx: WarmupAudioContextLike = {
    ...mockCtx,
    state: 'suspended',
    resume: () => new Promise<void>(() => {}),
  };
  const stalledPlayed = await ensureAudioChannelWarm(5, 15, stalledCtx);
  assert.equal(stalledPlayed, true);
});
