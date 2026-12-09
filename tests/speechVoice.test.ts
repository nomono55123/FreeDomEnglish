import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  VOICE_PREF_AUTO,
  VOICE_PREF_SYSTEM,
  filterVoicesForLang,
  formatVoiceOptionLabel,
  pickAutoPreferredVoice,
  resolveVoicePreference,
  type SpeechVoiceLike,
} from '../src/lib/speechVoice.ts';

const VOICES: SpeechVoiceLike[] = [
  { name: 'Samantha', lang: 'en-US', voiceURI: 'com.apple.voice.compact.en-US.Samantha' },
  { name: 'Ava (Enhanced)', lang: 'en-US', voiceURI: 'com.apple.voice.enhanced.en-US.Ava' },
  { name: 'Daniel (Enhanced)', lang: 'en-GB', voiceURI: 'com.apple.voice.enhanced.en-GB.Daniel' },
  { name: 'Meijia', lang: 'zh-TW', voiceURI: 'com.apple.voice.compact.zh-TW.Meijia' },
  { name: 'Tingting', lang: 'zh-CN', voiceURI: 'com.apple.voice.compact.zh-CN.Tingting' },
  { name: 'Microsoft HsiaoChen Online (Natural)', lang: 'zh-TW', voiceURI: 'ms-hsiaochen' },
];

test('filterVoicesForLang lists all English accents for en-US and prefers Taiwan/Traditional Chinese for zh-TW', () => {
  const en = filterVoicesForLang(VOICES, 'en-US');
  assert.deepEqual(
    en.map((v) => v.name),
    ['Ava (Enhanced)', 'Daniel (Enhanced)', 'Samantha']
  );

  const zh = filterVoicesForLang(VOICES, 'zh-TW');
  assert.deepEqual(
    zh.map((v) => v.name),
    ['Meijia', 'Microsoft HsiaoChen Online (Natural)']
  );

  // Fallback to generic zh-* when no zh-TW voices exist on host
  const zhFallback = filterVoicesForLang(
    [{ name: 'Tingting', lang: 'zh-CN', voiceURI: 'tingting' }],
    'zh-TW'
  );
  assert.equal(zhFallback.length, 1);
  assert.equal(zhFallback[0].name, 'Tingting');
});

test('resolveVoicePreference honors system default, custom URI/name, and auto quality mode', () => {
  // System default returns undefined so utterance leaves voice unassigned
  assert.equal(resolveVoicePreference(VOICES, 'en-US', VOICE_PREF_SYSTEM), undefined);
  assert.equal(resolveVoicePreference(VOICES, 'zh-TW', VOICE_PREF_SYSTEM), undefined);

  // Auto mode prioritizes Ava / Enhanced for English and Meijia for zh-TW
  assert.equal(
    pickAutoPreferredVoice(VOICES, 'en-US')?.voiceURI,
    'com.apple.voice.enhanced.en-US.Ava'
  );
  assert.equal(
    resolveVoicePreference(VOICES, 'en-US', VOICE_PREF_AUTO)?.name,
    'Ava (Enhanced)'
  );
  assert.equal(
    resolveVoicePreference(VOICES, 'zh-TW', '')?.name,
    'Meijia'
  );

  // Explicit voiceURI overrides Ava (fixes iOS accessibility voice switch getting overridden)
  assert.equal(
    resolveVoicePreference(VOICES, 'en-US', 'com.apple.voice.enhanced.en-GB.Daniel')?.name,
    'Daniel (Enhanced)'
  );
  assert.equal(
    resolveVoicePreference(VOICES, 'en-US', 'com.apple.voice.compact.en-US.Samantha')?.name,
    'Samantha'
  );
  assert.equal(
    resolveVoicePreference(VOICES, 'zh-TW', 'ms-hsiaochen')?.name,
    'Microsoft HsiaoChen Online (Natural)'
  );

  // Fallback by name if voiceURI shifts
  assert.equal(
    resolveVoicePreference(VOICES, 'en-US', 'Daniel (Enhanced)')?.voiceURI,
    'com.apple.voice.enhanced.en-GB.Daniel'
  );

  // Missing uninstalled voice falls back gracefully to auto preference
  assert.equal(
    resolveVoicePreference(VOICES, 'en-US', 'nonexistent-voice-uri')?.name,
    'Ava (Enhanced)'
  );
});

test('formatVoiceOptionLabel avoids duplicate language tags', () => {
  assert.equal(formatVoiceOptionLabel({ name: 'Daniel (Enhanced)', lang: 'en_GB' }), 'Daniel (Enhanced) (en-GB)');
  assert.equal(formatVoiceOptionLabel({ name: 'English (en-US)', lang: 'en-US' }), 'English (en-US)');
});
