import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEECH_CANCEL_SETTLE_MS,
  SPEECH_WARMUP_DELAY_MS,
  SPEECH_WARMUP_IDLE_MS,
  cancelSpeechIfBusy,
  computePreSpeakDelayMs,
  triggerSilentAudioWarmup,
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

test('computePreSpeakDelayMs gives 200ms warmup on cold/idle start, 60ms after cancel, 0ms mid-stream', () => {
  const now = 100_000;

  // First playback in session (cold start) -> 200ms warmup
  assert.equal(
    computePreSpeakDelayMs({ lastActiveAt: 0, nowMs: now, didCancelBusySpeech: false }),
    SPEECH_WARMUP_DELAY_MS
  );

  // Idle >= 2 seconds after pause -> 200ms warmup
  assert.equal(
    computePreSpeakDelayMs({
      lastActiveAt: now - SPEECH_WARMUP_IDLE_MS,
      nowMs: now,
      didCancelBusySpeech: false,
    }),
    SPEECH_WARMUP_DELAY_MS
  );

  // Mid-stream sequential sentence (< 2s idle, nothing cancelled) -> 0ms immediate
  assert.equal(
    computePreSpeakDelayMs({
      lastActiveAt: now - 500,
      nowMs: now,
      didCancelBusySpeech: false,
    }),
    0
  );

  // Interrupted active speech mid-stream (< 2s idle, cancelled) -> 60ms settle
  assert.equal(
    computePreSpeakDelayMs({
      lastActiveAt: now - 500,
      nowMs: now,
      didCancelBusySpeech: true,
    }),
    SPEECH_CANCEL_SETTLE_MS
  );
});

test('triggerSilentAudioWarmup gracefully no-ops outside browser Web Audio environments', () => {
  assert.equal(triggerSilentAudioWarmup(), false);
});
