export const VOICE_PREF_AUTO = 'auto';
export const VOICE_PREF_SYSTEM = 'system';
export const VOICE_STORAGE_KEY_EN = 'hydrogen_voice_en_v1';
export const VOICE_STORAGE_KEY_ZH = 'hydrogen_voice_zh_v1';

export type SpeechLang = 'en-US' | 'zh-TW';

export interface SpeechVoiceLike {
  name: string;
  lang: string;
  voiceURI: string;
  localService?: boolean;
  default?: boolean;
}

const normalizeLang = (lang: string): string => (lang || '').replace(/_/g, '-').trim();

export function filterVoicesForLang<T extends SpeechVoiceLike>(
  voices: readonly T[],
  lang: SpeechLang
): T[] {
  if (lang === 'en-US') {
    return voices
      .filter((v) => /^en(?:-|$)/i.test(normalizeLang(v.lang)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  const twVoices = voices.filter((v) =>
    /^zh-(?:TW|Hant|HK)\b/i.test(normalizeLang(v.lang))
  );
  if (twVoices.length > 0) {
    return [...twVoices].sort((a, b) => a.name.localeCompare(b.name));
  }
  return voices
    .filter((v) => /^zh(?:-|$)/i.test(normalizeLang(v.lang)))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function pickAutoPreferredVoice<T extends SpeechVoiceLike>(
  voices: readonly T[],
  lang: SpeechLang
): T | undefined {
  return voices.find((v) => {
    const normLang = normalizeLang(v.lang);
    const name = v.name || '';
    if (lang === 'en-US') {
      return (
        /^en(?:-|$)/i.test(normLang) &&
        (name.includes('Ava') ||
          name.includes('Enhanced') ||
          name.includes('Natural') ||
          name.includes('Aria') ||
          name.includes('Premium'))
      );
    }
    return (
      normLang.includes('zh-TW') &&
      (name.includes('Meijia') ||
        name.includes('Natural') ||
        name.includes('HsiaoChen'))
    );
  });
}

export function resolveVoicePreference<T extends SpeechVoiceLike>(
  voices: readonly T[],
  lang: SpeechLang,
  preference: string
): T | undefined {
  const pref = (preference || '').trim();

  if (pref === VOICE_PREF_SYSTEM) {
    return undefined;
  }

  if (!pref || pref === VOICE_PREF_AUTO) {
    return pickAutoPreferredVoice(voices, lang);
  }

  const exactByUri = voices.find((v) => v.voiceURI === pref);
  if (exactByUri) return exactByUri;

  const langPool = filterVoicesForLang(voices, lang);
  const byName = langPool.find((v) => v.name === pref) || voices.find((v) => v.name === pref);
  if (byName) return byName;

  return pickAutoPreferredVoice(voices, lang);
}

export function formatVoiceOptionLabel(voice: Pick<SpeechVoiceLike, 'name' | 'lang'>): string {
  const cleanName = (voice.name || '').trim();
  const cleanLang = normalizeLang(voice.lang);
  if (!cleanLang || cleanName.toLowerCase().includes(cleanLang.toLowerCase())) {
    return cleanName || cleanLang || 'Unknown Voice';
  }
  return `${cleanName} (${cleanLang})`;
}
