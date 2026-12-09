import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_EN_VOICE_ROLE,
  DEFAULT_ZH_VOICE_ROLE,
  VOICE_PREF_AUTO,
  VOICE_PREF_SYSTEM,
  filterVoicesForLang,
  formatVoiceOptionLabel,
  getCuratedVoiceOptions,
  isNoveltyOrLowQualityVoice,
  normalizeVoicePreference,
  pickAutoPreferredVoice,
  resolveCuratedRoleVoice,
  resolveVoicePreference,
  type SpeechVoiceLike,
} from '../src/lib/speechVoice.ts';

const APPLE_RICH_VOICES: SpeechVoiceLike[] = [
  // Apple novelty & Eloquence voices (must all be filtered out!)
  { name: 'Bells', lang: 'en-US', voiceURI: 'com.apple.speech.synthesis.voice.Bells' },
  { name: 'Bubbles', lang: 'en-US', voiceURI: 'com.apple.speech.synthesis.voice.Bubbles' },
  { name: 'Zarvox', lang: 'en-US', voiceURI: 'com.apple.speech.synthesis.voice.Zarvox' },
  { name: 'Eddy (English (US))', lang: 'en-US', voiceURI: 'com.apple.eloquence.en-US.Eddy' },
  { name: 'Grandpa (English (UK))', lang: 'en-GB', voiceURI: 'com.apple.eloquence.en-GB.Grandpa' },
  { name: 'Sandy', lang: 'en-US', voiceURI: 'com.apple.eloquence.en-US.Sandy' },
  // Genuine human voices across compact vs enhanced
  { name: 'Samantha', lang: 'en-US', voiceURI: 'com.apple.voice.compact.en-US.Samantha' },
  { name: 'Ava (Enhanced)', lang: 'en-US', voiceURI: 'com.apple.voice.enhanced.en-US.Ava' },
  { name: 'Evan', lang: 'en-US', voiceURI: 'com.apple.voice.compact.en-US.Evan' },
  { name: 'Evan (Enhanced)', lang: 'en-US', voiceURI: 'com.apple.voice.enhanced.en-US.Evan' },
  { name: 'Kate', lang: 'en-GB', voiceURI: 'com.apple.voice.compact.en-GB.Kate' },
  { name: 'Serena (Premium)', lang: 'en-GB', voiceURI: 'com.apple.voice.premium.en-GB.Serena' },
  { name: 'Daniel', lang: 'en-GB', voiceURI: 'com.apple.voice.compact.en-GB.Daniel' },
  { name: 'Daniel (Enhanced)', lang: 'en-GB', voiceURI: 'com.apple.voice.enhanced.en-GB.Daniel' },
  // Chinese (plus Cantonese Sin-ji which must NOT hijack Mandarin slots)
  { name: 'Sin-ji', lang: 'zh-HK', voiceURI: 'com.apple.voice.compact.zh-HK.Sinji' },
  { name: 'Meijia', lang: 'zh-TW', voiceURI: 'com.apple.voice.compact.zh-TW.Meijia' },
  { name: 'Meijia (Enhanced)', lang: 'zh-TW', voiceURI: 'com.apple.voice.enhanced.zh-TW.Meijia' },
  { name: 'Microsoft YunJhe Online (Natural)', lang: 'zh-TW', voiceURI: 'ms-yunjhe' },
];

test('isNoveltyOrLowQualityVoice filters Bells, Bubbles, Zarvox, and Eloquence voices', () => {
  assert.equal(isNoveltyOrLowQualityVoice({ name: 'Bells', voiceURI: 'com.apple.speech.synthesis.voice.Bells' }), true);
  assert.equal(isNoveltyOrLowQualityVoice({ name: 'Eddy (English (US))', voiceURI: 'com.apple.eloquence.en-US.Eddy' }), true);
  assert.equal(isNoveltyOrLowQualityVoice({ name: 'Ava (Enhanced)', voiceURI: 'com.apple.voice.enhanced.en-US.Ava' }), false);
  assert.equal(isNoveltyOrLowQualityVoice({ name: 'Daniel', voiceURI: 'com.apple.voice.compact.en-GB.Daniel' }), false);
});

test('getCuratedVoiceOptions picks highest quality per US/UK gender and Mandarin, marking missing roles uninstalled', () => {
  const enOptions = getCuratedVoiceOptions(APPLE_RICH_VOICES, 'en-US');
  assert.deepEqual(
    enOptions.map((o) => [o.id, o.installed, o.voice?.name]),
    [
      ['en_us_female', true, 'Ava (Enhanced)'],
      ['en_us_male', true, 'Evan (Enhanced)'],
      ['en_gb_female', true, 'Serena (Premium)'],
      ['en_gb_male', true, 'Daniel (Enhanced)'],
    ]
  );

  const zhOptions = getCuratedVoiceOptions(APPLE_RICH_VOICES, 'zh-TW');
  assert.deepEqual(
    zhOptions.map((o) => [o.id, o.installed, o.voice?.name]),
    [
      ['zh_tw_female', true, 'Meijia (Enhanced)'],
      ['zh_tw_male', true, 'Microsoft YunJhe Online (Natural)'],
    ]
  );

  // Device with ONLY Bells + Ava (compact) + Meijia (compact) -> Bells never fills en_us_male; missing roles stay uninstalled!
  const sparseVoices: SpeechVoiceLike[] = [
    { name: 'Bells', lang: 'en-US', voiceURI: 'com.apple.speech.synthesis.voice.Bells' },
    { name: 'Eddy', lang: 'en-US', voiceURI: 'com.apple.eloquence.en-US.Eddy' },
    { name: 'Samantha', lang: 'en-US', voiceURI: 'com.apple.voice.compact.en-US.Samantha' },
    { name: 'Sin-ji', lang: 'zh-HK', voiceURI: 'com.apple.voice.compact.zh-HK.Sinji' },
    { name: 'Mei-Jia', lang: 'zh-TW', voiceURI: 'com.apple.voice.compact.zh-TW.Meijia' },
  ];
  const sparseEn = getCuratedVoiceOptions(sparseVoices, 'en-US');
  assert.deepEqual(
    sparseEn.map((o) => [o.id, o.installed, o.optionText]),
    [
      ['en_us_female', true, '🇺🇸 美式女聲（Samantha）'],
      ['en_us_male', false, '🇺🇸 美式男聲（本機未安裝）'],
      ['en_gb_female', false, '🇬🇧 英式女聲（本機未安裝）'],
      ['en_gb_male', false, '🇬🇧 英式男聲（本機未安裝）'],
    ]
  );
  const sparseZh = getCuratedVoiceOptions(sparseVoices, 'zh-TW');
  assert.deepEqual(
    sparseZh.map((o) => [o.id, o.installed, o.optionText]),
    [
      ['zh_tw_female', true, '🇹🇼 中文女聲（Mei-Jia）'],
      ['zh_tw_male', false, '🇹🇼 中文男聲（本機未安裝）'],
    ]
  );
});

test('supports desktop Edge/Chrome high-quality voices across US/UK and Taiwan Mandarin', () => {
  const desktopVoices: SpeechVoiceLike[] = [
    { name: 'Microsoft Aria Online (Natural) - English (United States)', lang: 'en-US', voiceURI: 'aria' },
    { name: 'Microsoft Guy Online (Natural) - English (United States)', lang: 'en-US', voiceURI: 'guy' },
    { name: 'Google UK English Female', lang: 'en-GB', voiceURI: 'g-uk-f' },
    { name: 'Microsoft Ryan Online (Natural) - English (United Kingdom)', lang: 'en-GB', voiceURI: 'ryan' },
    { name: 'Google 國語（臺灣）', lang: 'zh-TW', voiceURI: 'g-tw' },
    { name: 'Microsoft HsiaoChen Online (Natural) - Chinese (Taiwan)', lang: 'zh-TW', voiceURI: 'hsiaochen' },
  ];

  assert.equal(resolveCuratedRoleVoice(desktopVoices, 'en_us_female')?.voiceURI, 'aria');
  assert.equal(resolveCuratedRoleVoice(desktopVoices, 'en_us_male')?.voiceURI, 'guy');
  assert.equal(resolveCuratedRoleVoice(desktopVoices, 'en_gb_female')?.voiceURI, 'g-uk-f');
  assert.equal(resolveCuratedRoleVoice(desktopVoices, 'en_gb_male')?.voiceURI, 'ryan');
  assert.equal(resolveCuratedRoleVoice(desktopVoices, 'zh_tw_female')?.voiceURI, 'hsiaochen');
});

test('resolveVoicePreference & normalizeVoicePreference handle system, curated roles, and legacy prefs safely', () => {
  assert.equal(resolveVoicePreference(APPLE_RICH_VOICES, 'en-US', VOICE_PREF_SYSTEM), undefined);
  assert.equal(resolveVoicePreference(APPLE_RICH_VOICES, 'zh-TW', VOICE_PREF_SYSTEM), undefined);

  assert.equal(resolveVoicePreference(APPLE_RICH_VOICES, 'en-US', 'en_gb_male')?.voiceURI, 'com.apple.voice.enhanced.en-GB.Daniel');
  assert.equal(resolveVoicePreference(APPLE_RICH_VOICES, 'en-US', 'en_us_male')?.voiceURI, 'com.apple.voice.enhanced.en-US.Evan');
  assert.equal(resolveVoicePreference(APPLE_RICH_VOICES, 'zh-TW', 'zh_tw_male')?.voiceURI, 'ms-yunjhe');

  assert.equal(normalizeVoicePreference('en-US', VOICE_PREF_AUTO, APPLE_RICH_VOICES), DEFAULT_EN_VOICE_ROLE);
  assert.equal(normalizeVoicePreference('zh-TW', VOICE_PREF_AUTO, APPLE_RICH_VOICES), DEFAULT_ZH_VOICE_ROLE);
  assert.equal(
    normalizeVoicePreference('en-US', 'com.apple.voice.enhanced.en-GB.Daniel', APPLE_RICH_VOICES),
    'en_gb_male'
  );
  assert.equal(normalizeVoicePreference('en-US', VOICE_PREF_SYSTEM, APPLE_RICH_VOICES), VOICE_PREF_SYSTEM);

  assert.equal(pickAutoPreferredVoice(APPLE_RICH_VOICES, 'en-US')?.name, 'Ava (Enhanced)');
  assert.equal(pickAutoPreferredVoice(APPLE_RICH_VOICES, 'zh-TW')?.name, 'Meijia (Enhanced)');
  assert.equal(filterVoicesForLang(APPLE_RICH_VOICES, 'en-US').some((v) => v.name === 'Bells'), false);
  assert.equal(formatVoiceOptionLabel({ name: 'Daniel (Enhanced)', lang: 'en_GB' }), 'Daniel (Enhanced) (en-GB)');
});
