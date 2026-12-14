import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_EN_VOICE_ROLE,
  DEFAULT_VOICE_ENGINE,
  DEFAULT_ZH_VOICE_ROLE,
  VOICE_PREF_AUTO,
  VOICE_PREF_SYSTEM,
  filterVoicesForLang,
  formatVoiceOptionLabel,
  getAiVoiceOptions,
  getCuratedVoiceOptions,
  getVoiceQualityTier,
  inspectDeviceVoices,
  isNoveltyOrLowQualityVoice,
  normalizeVoiceEngineMode,
  normalizeVoicePreference,
  pickAutoPreferredVoice,
  resolveAiVoiceForRole,
  resolveCuratedRoleVoice,
  resolveVoicePreference,
  summarizeVoiceShortName,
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
  // Genuine human voices across compact vs enhanced vs premium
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

test('getCuratedVoiceOptions picks highest quality per US/UK gender and Mandarin, labeling tiers and install hints', () => {
  const enOptions = getCuratedVoiceOptions(APPLE_RICH_VOICES, 'en-US');
  assert.deepEqual(
    enOptions.map((o) => [o.id, o.installed, o.voice?.name, o.qualityLabel, o.optionText]),
    [
      ['en_us_female', true, 'Ava (Enhanced)', '增強音質', '🇺🇸 美式女聲（Ava · 增強音質）'],
      ['en_us_male', true, 'Evan (Enhanced)', '增強音質', '🇺🇸 美式男聲（Evan · 增強音質）'],
      ['en_gb_female', true, 'Serena (Premium)', '高音質', '🇬🇧 英式女聲（Serena · 高音質）'],
      ['en_gb_male', true, 'Daniel (Enhanced)', '增強音質', '🇬🇧 英式男聲（Daniel · 增強音質）'],
    ]
  );

  const zhOptions = getCuratedVoiceOptions(APPLE_RICH_VOICES, 'zh-TW');
  assert.deepEqual(
    zhOptions.map((o) => [o.id, o.installed, o.voice?.name, o.qualityLabel, o.optionText]),
    [
      ['zh_tw_female', true, 'Meijia (Enhanced)', '增強音質', '🇹🇼 中文女聲（Meijia · 增強音質）'],
      ['zh_tw_male', true, 'Microsoft YunJhe Online (Natural)', '高音質', '🇹🇼 中文男聲（YunJhe · 高音質）'],
    ]
  );

  // Device with ONLY Bells + Samantha (compact) + Meijia (compact) -> missing roles show recommended names!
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
      ['en_us_female', true, '🇺🇸 美式女聲（Samantha · 一般音質）'],
      ['en_us_male', false, '🇺🇸 美式男聲（未安裝 · 建議裝 Evan / Nathan）'],
      ['en_gb_female', false, '🇬🇧 英式女聲（未安裝 · 建議裝 Serena / Kate）'],
      ['en_gb_male', false, '🇬🇧 英式男聲（未安裝 · 建議裝 Jamie / Daniel）'],
    ]
  );
  const sparseZh = getCuratedVoiceOptions(sparseVoices, 'zh-TW');
  assert.deepEqual(
    sparseZh.map((o) => [o.id, o.installed, o.optionText]),
    [
      ['zh_tw_female', true, '🇹🇼 中文女聲（Mei-Jia · 一般音質）'],
      ['zh_tw_male', false, '🇹🇼 中文男聲（未安裝 · 建議裝 雲哲 / 志偉）'],
    ]
  );
});

test('strictly prioritizes 高音質 > 增強音質 > 一般音質 across localized iOS names and compact fallbacks', () => {
  const iosZhLocaleVoices: SpeechVoiceLike[] = [
    { name: 'Samantha', lang: 'en-US', voiceURI: 'com.apple.voice.super-compact.en-US.Samantha' },
    { name: 'Ava（增強音質）', lang: 'en-US', voiceURI: 'com.apple.voice.enhanced.en-US.Ava' },
    { name: 'Zoe（高音質）', lang: 'en-US', voiceURI: 'com.apple.voice.premium.en-US.Zoe' },
    { name: 'Mei-Jia', lang: 'zh-TW', voiceURI: 'com.apple.voice.compact.zh-TW.Meijia' },
    { name: '美佳（高音質）', lang: 'zh-TW', voiceURI: 'com.apple.voice.premium.zh-TW.Meijia' },
    { name: '雲哲（增強音質）', lang: 'zh-TW', voiceURI: 'com.apple.voice.enhanced.zh-TW.Yunjhe' },
    { name: 'Keiko', lang: 'ja-JP', voiceURI: 'com.apple.voice.compact.ja-JP.Kyoko' },
  ];

  // Zoe (高音質) must beat Ava (增強音質) despite Ava ranking earlier in fallback name order
  const bestEnFemale = resolveCuratedRoleVoice(iosZhLocaleVoices, 'en_us_female');
  assert.equal(bestEnFemale?.name, 'Zoe（高音質）');
  assert.equal(summarizeVoiceShortName('Zoe（高音質）'), 'Zoe');
  assert.equal(getVoiceQualityTier(bestEnFemale!), 'premium');

  // Even lower-ranked name Samantha as 高音質 must beat Ava as 增強音質
  const samanthaPremiumVoices: SpeechVoiceLike[] = [
    { name: 'Ava (Enhanced)', lang: 'en-US', voiceURI: 'com.apple.voice.enhanced.en-US.Ava' },
    { name: 'Samantha', lang: 'en-US', voiceURI: 'com.apple.voice.premium.en-US.Samantha' },
  ];
  assert.equal(
    resolveCuratedRoleVoice(samanthaPremiumVoices, 'en_us_female')?.voiceURI,
    'com.apple.voice.premium.en-US.Samantha'
  );

  // Older iOS "進階版" with .enhanced URI stays enhanced tier (not confused with premium)
  assert.equal(
    getVoiceQualityTier({
      name: 'Ava（進階版）',
      voiceURI: 'com.apple.voice.enhanced.en-US.Ava',
    }),
    'enhanced'
  );

  // Localized Chinese iOS names match cleanly without \b boundary failure
  assert.equal(resolveCuratedRoleVoice(iosZhLocaleVoices, 'zh_tw_female')?.name, '美佳（高音質）');
  assert.equal(resolveCuratedRoleVoice(iosZhLocaleVoices, 'zh_tw_male')?.name, '雲哲（增強音質）');

  // inspectDeviceVoices keeps only en/zh voices and excludes ja-JP
  const inspected = inspectDeviceVoices(iosZhLocaleVoices);
  assert.equal(inspected.some((v) => v.lang.startsWith('ja')), false);
  assert.equal(inspected[0].qualityLabel, '高音質');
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

test('AI Neural voice catalog provides all 6 US/UK/Mandarin roles regardless of local device voices', () => {
  assert.equal(DEFAULT_VOICE_ENGINE, 'ai');
  assert.equal(DEFAULT_EN_VOICE_ROLE, 'en_gb_male');
  assert.equal(DEFAULT_ZH_VOICE_ROLE, 'zh_tw_male');
  assert.equal(normalizeVoiceEngineMode(null), 'ai');
  assert.equal(normalizeVoiceEngineMode('local'), 'local');

  const enAi = getAiVoiceOptions('en-US');
  assert.deepEqual(
    enAi.map((o) => [o.id, o.spec.shortName, o.optionText]),
    [
      ['en_us_female', 'en-US-AvaMultilingualNeural', '🇺🇸 美式女聲（Ava · AI 高音質）'],
      ['en_us_male', 'en-US-AndrewMultilingualNeural', '🇺🇸 美式男聲（Andrew · AI 高音質）'],
      ['en_gb_female', 'en-GB-SoniaNeural', '🇬🇧 英式女聲（Sonia · AI 高音質）'],
      ['en_gb_male', 'en-GB-RyanNeural', '🇬🇧 英式男聲（Ryan · AI 高音質）'],
    ]
  );

  const zhAi = getAiVoiceOptions('zh-TW');
  assert.deepEqual(
    zhAi.map((o) => [o.id, o.spec.shortName, o.optionText]),
    [
      ['zh_tw_female', 'zh-TW-HsiaoChenNeural', '🇹🇼 中文女聲（曉臻 · AI 高音質）'],
      ['zh_tw_male', 'zh-TW-YunJheNeural', '🇹🇼 中文男聲（雲哲 · AI 高音質）'],
    ]
  );

  // Even when device only has compact Samantha, AI mode preserves selected en_us_male & en_gb_female
  const sparseVoices: SpeechVoiceLike[] = [
    { name: 'Samantha', lang: 'en-US', voiceURI: 'com.apple.voice.compact.en-US.Samantha' },
  ];
  assert.equal(normalizeVoicePreference('en-US', 'en_us_male', sparseVoices, 'ai'), 'en_us_male');
  assert.equal(normalizeVoicePreference('en-US', 'en_gb_female', sparseVoices, 'ai'), 'en_gb_female');
  assert.equal(normalizeVoicePreference('zh-TW', 'zh_tw_male', sparseVoices, 'ai'), 'zh_tw_male');

  // Explicit 'system' opt-out disables AI voice and lets speechSynthesis use OS default
  assert.equal(resolveAiVoiceForRole('en-US', VOICE_PREF_SYSTEM), null);
  assert.equal(resolveAiVoiceForRole('en-US', 'en_gb_male')?.shortName, 'en-GB-RyanNeural');
  assert.equal(resolveAiVoiceForRole('zh-TW', 'zh_tw_male')?.shortName, 'zh-TW-YunJheNeural');
});
