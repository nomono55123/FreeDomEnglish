import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_EN_SPEECH_RATE,
  DEFAULT_PAUSE_GAP,
  DEFAULT_READING_FONT_SCALE,
  DEFAULT_ZH_SPEECH_RATE,
  EN_SPEECH_RATE_PRESETS,
  ZH_SPEECH_RATE_PRESETS,
  cycleLoopMode,
  formatRateCompact,
  getEffectiveSpeechRate,
  getLoopModeInfo,
  getLyricsTypographyClasses,
  normalizePauseGap,
  normalizeReadingFontScale,
  normalizeSpeechRate,
} from '../src/lib/speechRate.ts';

test('normalizeSpeechRate snaps to approved EN/ZH presets and defaults safely', () => {
  assert.deepEqual([...EN_SPEECH_RATE_PRESETS], [0.75, 0.85, 1, 1.15, 1.25]);
  assert.deepEqual([...ZH_SPEECH_RATE_PRESETS], [1, 1.25, 1.5, 1.75, 2]);
  assert.equal(normalizeSpeechRate('en-US', null), DEFAULT_EN_SPEECH_RATE);
  assert.equal(normalizeSpeechRate('zh-TW', 'bad'), DEFAULT_ZH_SPEECH_RATE);
  assert.equal(normalizeSpeechRate('en-US', '0.78'), 0.75);
  assert.equal(normalizeSpeechRate('en-US', '0.82'), 0.85);
  assert.equal(normalizeSpeechRate('en-US', '1.15'), 1.15);
  assert.equal(normalizeSpeechRate('zh-TW', '1.75'), 1.75);
  assert.equal(normalizeSpeechRate('zh-TW', 9.9), 2);
});

test('normalizePauseGap defaults cleanly to 0.9s and clamps bounds', () => {
  assert.equal(DEFAULT_PAUSE_GAP, 0.9);
  assert.equal(normalizePauseGap(null), 0.9);
  assert.equal(normalizePauseGap(''), 0.9);
  assert.equal(normalizePauseGap('bad'), 0.9);
  assert.equal(normalizePauseGap('0.9'), 0.9);
  assert.equal(normalizePauseGap(0), 0.2);
  assert.equal(normalizePauseGap(5.5), 4.0);
});

test('getEffectiveSpeechRate splits EN vs ZH and honors explicit override', () => {
  assert.equal(getEffectiveSpeechRate('en-US', 0.85, 1.5), 0.85);
  assert.equal(getEffectiveSpeechRate('zh-TW', 0.85, 1.5), 1.5);
  assert.equal(getEffectiveSpeechRate('en-US', 0.85, 1.5, 0.75), 0.75);
  assert.equal(getEffectiveSpeechRate('zh-TW', 0.85, 1.5, 0.75), 0.75);
  assert.equal(formatRateCompact(1), '1.0x');
  assert.equal(formatRateCompact(0.85), '0.85x');
  assert.equal(formatRateCompact(1.5), '1.5x');
});

test('cycleLoopMode transitions off -> article -> single -> off', () => {
  assert.equal(cycleLoopMode('off'), 'article');
  assert.equal(cycleLoopMode('article'), 'single');
  assert.equal(cycleLoopMode('single'), 'off');
  assert.equal(getLoopModeInfo('article').short, '整篇');
  assert.equal(getLoopModeInfo('single').short, '單句');
  assert.equal(getLoopModeInfo('off').short, '循環');
});

test('normalizeReadingFontScale and getLyricsTypographyClasses scale monotonically', () => {
  assert.equal(normalizeReadingFontScale(undefined), DEFAULT_READING_FONT_SCALE);
  assert.equal(normalizeReadingFontScale('large'), 'large');
  assert.equal(normalizeReadingFontScale('xlarge'), 'xlarge');

  const std = getLyricsTypographyClasses('standard');
  const lg = getLyricsTypographyClasses('large');
  const xl = getLyricsTypographyClasses('xlarge');
  assert.notEqual(std.activeEn, lg.activeEn);
  assert.notEqual(lg.activeEn, xl.activeEn);
});
