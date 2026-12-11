import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEECH_CANCEL_SETTLE_MS,
  SPEECH_PRIME_DEBOUNCE_MS,
  SPEECH_UNLOCK_GUARD_MS,
  SPEECH_WARMUP_DELAY_MS,
  SPEECH_WARMUP_IDLE_MS,
  WARMUP_TONE_AMPLITUDE,
  buildSoftWarmupSamples,
  cancelSpeechIfBusy,
  computePreSpeakDelayMs,
  ensureAudioChannelWarm,
  markRealSpeechStarted,
  primeAudioContextSync,
  primeSpeechChannelsSync,
  primeSpeechSynthesisSync,
  registerAudioChannelPrimer,
  type SpeechPrimeState,
  type SpeechSynthPrimeLike,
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

  const origCreateBuffer = mockCtx.createBuffer;
  mockCtx.createBuffer = (ch, len, sr) => {
    const buf = origCreateBuffer(ch, len, sr);
    return {
      getChannelData: (c: number) => {
        const data = buf.getChannelData(c);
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

  const stalledCtx: WarmupAudioContextLike = {
    ...mockCtx,
    state: 'suspended',
    resume: () => new Promise<void>(() => {}),
  };
  const stalledPlayed = await ensureAudioChannelWarm(5, 15, stalledCtx);
  assert.equal(stalledPlayed, true);
});

test('primeSpeechSynthesisSync sends silent gesture unlock once per debounce window and skips when busy', () => {
  const spoken: { text: string; volume: number; rate: number }[] = [];
  const state = { lastPrimedAt: 0 };
  const makeUtt = (text: string) =>
    ({ text, lang: '', volume: 1, rate: 1 } as unknown as SpeechSynthesisUtterance);

  const synth: SpeechSynthPrimeLike = {
    speaking: false,
    pending: false,
    cancel: () => {},
    speak: (u) => {
      spoken.push({ text: u.text, volume: u.volume, rate: u.rate });
    },
  };

  // First click -> synchronously speaks muted single-space unlock
  assert.equal(
    primeSpeechSynthesisSync({ synth, utteranceFactory: makeUtt, nowMs: 1000, primeState: state }),
    true
  );
  assert.equal(spoken.length, 1);
  assert.deepEqual(spoken[0], { text: ' ', volume: 0, rate: 10 });

  // Second call within debounce window (e.g. React useEffect right after onClick) -> skipped
  assert.equal(
    primeSpeechSynthesisSync({ synth, utteranceFactory: makeUtt, nowMs: 1010, primeState: state }),
    false
  );
  assert.equal(spoken.length, 1);

  // If engine is busy, skip priming even after debounce window expires
  synth.speaking = true;
  assert.equal(
    primeSpeechSynthesisSync({
      synth,
      utteranceFactory: makeUtt,
      nowMs: 1000 + SPEECH_PRIME_DEBOUNCE_MS + 100,
      primeState: state,
    }),
    false
  );
  assert.equal(spoken.length, 1);

  // Idle again after debounce window -> allows fresh unlock
  synth.speaking = false;
  assert.equal(
    primeSpeechSynthesisSync({
      synth,
      utteranceFactory: makeUtt,
      nowMs: 1000 + SPEECH_PRIME_DEBOUNCE_MS + 200,
      primeState: state,
    }),
    true
  );
  assert.equal(spoken.length, 2);
});

test('cancelSpeechIfBusy skips canceling fresh silent unlock until real speech starts or unlock ends/expires', () => {
  let cancels = 0;
  let lastUtt: SpeechSynthesisUtterance | null = null;
  const state: SpeechPrimeState = { lastPrimedAt: 0, activeUnlockAt: 0 };
  const makeUtt = (text: string) =>
    ({ text, lang: '', volume: 1, rate: 1, onend: null, onerror: null } as unknown as SpeechSynthesisUtterance);

  const synth: SpeechSynthPrimeLike = {
    speaking: false,
    pending: false,
    cancel: () => {
      cancels += 1;
      synth.speaking = false;
    },
    speak: (u) => {
      lastUtt = u;
      synth.speaking = true;
    },
  };

  assert.equal(
    primeSpeechSynthesisSync({ synth, utteranceFactory: makeUtt, nowMs: 5000, primeState: state }),
    true
  );
  assert.equal(synth.speaking, true);

  // React cleanup / speakText runs 5ms later while silent unlock is in flight -> must NOT cancel
  assert.equal(cancelSpeechIfBusy(synth, { nowMs: 5005, primeState: state }), false);
  assert.equal(cancels, 0);
  assert.equal(synth.speaking, true);

  // Once real speech starts, subsequent cancel (e.g. Pause/Next) works immediately
  markRealSpeechStarted(state);
  assert.equal(cancelSpeechIfBusy(synth, { nowMs: 5010, primeState: state }), true);
  assert.equal(cancels, 1);

  // Also test silent unlock natural completion via onend
  assert.equal(
    primeSpeechSynthesisSync({
      synth,
      utteranceFactory: makeUtt,
      nowMs: 5000 + SPEECH_PRIME_DEBOUNCE_MS + 10,
      primeState: state,
    }),
    true
  );
  lastUtt?.onend?.(new Event('end') as SpeechSynthesisEvent);
  synth.speaking = true;
  assert.equal(
    cancelSpeechIfBusy(synth, { nowMs: 5000 + SPEECH_PRIME_DEBOUNCE_MS + 15, primeState: state }),
    true
  );
  assert.equal(cancels, 2);

  // Guard timeout fallback if onend never fired
  assert.equal(
    primeSpeechSynthesisSync({
      synth,
      utteranceFactory: makeUtt,
      nowMs: 10000,
      primeState: state,
    }),
    true
  );
  assert.equal(
    cancelSpeechIfBusy(synth, { nowMs: 10000 + SPEECH_UNLOCK_GUARD_MS, primeState: state }),
    true
  );
  assert.equal(cancels, 3);
});

test('primeSpeechChannelsSync skips local SpeechSynthesis/AudioContext when includeLocalSpeech is false', () => {
  let primerCalls = 0;
  const unregister = registerAudioChannelPrimer(() => {
    primerCalls += 1;
  });

  const g = globalThis as unknown as {
    window?: unknown;
    SpeechSynthesisUtterance?: unknown;
  };
  const prevWindow = g.window;
  const prevUtt = g.SpeechSynthesisUtterance;
  let localSpeakCalls = 0;

  try {
    g.SpeechSynthesisUtterance = class {
      text: string;
      lang = 'en-US';
      volume = 1;
      rate = 1;
      onend = null;
      onerror = null;
      constructor(t: string) {
        this.text = t;
      }
    };
    g.window = {
      speechSynthesis: {
        speaking: false,
        pending: false,
        cancel: () => {},
        speak: () => {
          localSpeakCalls += 1;
        },
      },
    };

    primeSpeechChannelsSync({ includeLocalSpeech: false });
    assert.equal(primerCalls, 1);
    assert.equal(localSpeakCalls, 0);
  } finally {
    unregister();
    if (prevWindow === undefined) {
      delete g.window;
    } else {
      g.window = prevWindow;
    }
    if (prevUtt === undefined) {
      delete g.SpeechSynthesisUtterance;
    } else {
      g.SpeechSynthesisUtterance = prevUtt;
    }
  }
});
