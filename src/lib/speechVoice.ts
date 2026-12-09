export const VOICE_PREF_AUTO = 'auto';
export const VOICE_PREF_SYSTEM = 'system';
export const DEFAULT_EN_VOICE_ROLE = 'en_us_female';
export const DEFAULT_ZH_VOICE_ROLE = 'zh_tw_female';
export const VOICE_STORAGE_KEY_EN = 'hydrogen_voice_en_v1';
export const VOICE_STORAGE_KEY_ZH = 'hydrogen_voice_zh_v1';
export const VOICE_ENGINE_STORAGE_KEY = 'hydrogen_voice_engine_v1';
export const DEFAULT_VOICE_ENGINE: VoiceEngineMode = 'ai';

export type VoiceEngineMode = 'ai' | 'local';
export type SpeechLang = 'en-US' | 'zh-TW';

export type EnVoiceRoleId = 'en_us_female' | 'en_us_male' | 'en_gb_female' | 'en_gb_male';
export type ZhVoiceRoleId = 'zh_tw_female' | 'zh_tw_male';
export type VoiceRoleId = EnVoiceRoleId | ZhVoiceRoleId;
export type VoiceQualityTier = 'premium' | 'enhanced' | 'standard';

export interface SpeechVoiceLike {
  name: string;
  lang: string;
  voiceURI: string;
  localService?: boolean;
  default?: boolean;
}

export interface CuratedVoiceRoleMeta<T extends VoiceRoleId = VoiceRoleId> {
  id: T;
  label: string;
  lang: SpeechLang;
  recommendedHint: string;
}

export interface CuratedVoiceOption<T extends SpeechVoiceLike = SpeechVoiceLike> {
  id: VoiceRoleId;
  label: string;
  recommendedHint: string;
  qualityTier: VoiceQualityTier | null;
  qualityLabel: string | null;
  installed: boolean;
  voice: T | undefined;
  optionText: string;
}

export interface AiVoiceSpec {
  roleId: VoiceRoleId;
  shortName: string;
  displayName: string;
  xmlLang: 'en-US' | 'en-GB' | 'zh-TW';
  appLang: SpeechLang;
}

export interface AiVoiceOption {
  id: VoiceRoleId;
  label: string;
  spec: AiVoiceSpec;
  optionText: string;
}

export interface InspectedVoiceItem {
  name: string;
  lang: string;
  voiceURI: string;
  qualityTier: VoiceQualityTier;
  qualityLabel: string;
  filteredOut: boolean;
  filterReason?: string;
}

export const AI_NEURAL_VOICES: Readonly<Record<VoiceRoleId, AiVoiceSpec>> = {
  en_us_female: {
    roleId: 'en_us_female',
    shortName: 'en-US-AvaMultilingualNeural',
    displayName: 'Ava',
    xmlLang: 'en-US',
    appLang: 'en-US',
  },
  en_us_male: {
    roleId: 'en_us_male',
    shortName: 'en-US-AndrewMultilingualNeural',
    displayName: 'Andrew',
    xmlLang: 'en-US',
    appLang: 'en-US',
  },
  en_gb_female: {
    roleId: 'en_gb_female',
    shortName: 'en-GB-SoniaNeural',
    displayName: 'Sonia',
    xmlLang: 'en-GB',
    appLang: 'en-US',
  },
  en_gb_male: {
    roleId: 'en_gb_male',
    shortName: 'en-GB-RyanNeural',
    displayName: 'Ryan',
    xmlLang: 'en-GB',
    appLang: 'en-US',
  },
  zh_tw_female: {
    roleId: 'zh_tw_female',
    shortName: 'zh-TW-HsiaoChenNeural',
    displayName: '曉臻',
    xmlLang: 'zh-TW',
    appLang: 'zh-TW',
  },
  zh_tw_male: {
    roleId: 'zh_tw_male',
    shortName: 'zh-TW-YunJheNeural',
    displayName: '雲哲',
    xmlLang: 'zh-TW',
    appLang: 'zh-TW',
  },
};

export function normalizeVoiceEngineMode(raw: string | null | undefined): VoiceEngineMode {
  return raw === 'local' ? 'local' : 'ai';
}

export const CURATED_EN_ROLES: readonly CuratedVoiceRoleMeta<EnVoiceRoleId>[] = [
  { id: 'en_us_female', label: '🇺🇸 美式女聲', lang: 'en-US', recommendedHint: 'Ava / Zoe' },
  { id: 'en_us_male', label: '🇺🇸 美式男聲', lang: 'en-US', recommendedHint: 'Evan / Nathan' },
  { id: 'en_gb_female', label: '🇬🇧 英式女聲', lang: 'en-US', recommendedHint: 'Serena / Kate' },
  { id: 'en_gb_male', label: '🇬🇧 英式男聲', lang: 'en-US', recommendedHint: 'Jamie / Daniel' },
];

export const CURATED_ZH_ROLES: readonly CuratedVoiceRoleMeta<ZhVoiceRoleId>[] = [
  { id: 'zh_tw_female', label: '🇹🇼 中文女聲', lang: 'zh-TW', recommendedHint: '美佳' },
  { id: 'zh_tw_male', label: '🇹🇼 中文男聲', lang: 'zh-TW', recommendedHint: '雲哲 / 志偉' },
];

const normalizeLang = (lang: string): string => (lang || '').replace(/_/g, '-').trim();

// Apple Eloquence 早期機械音與趣味特效音清單（避免 Bells 等音調把英文唸成奇怪的音色）
const NOVELTY_OR_ELOQUENCE_WORDS = new Set([
  'albert',
  'bad news',
  'bahh',
  'bells',
  'boing',
  'bubbles',
  'cellos',
  'deranged',
  'eddy',
  'flo',
  'fred',
  'good news',
  'grandma',
  'grandpa',
  'hysterical',
  'jester',
  'junior',
  'kathy',
  'organ',
  'princess',
  'ralph',
  'reed',
  'rocko',
  'sandy',
  'shelley',
  'superstar',
  'trinoids',
  'whisper',
  'wobble',
  'zarvox',
]);

export function isNoveltyOrLowQualityVoice(voice: Pick<SpeechVoiceLike, 'name' | 'voiceURI'>): boolean {
  const uri = (voice.voiceURI || '').toLowerCase();
  if (uri.includes('eloquence') || uri.includes('speech.synthesis')) {
    return true;
  }
  const cleanName = (voice.name || '')
    .toLowerCase()
    .replace(/[(（][^）)]*[)）]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (NOVELTY_OR_ELOQUENCE_WORDS.has(cleanName)) {
    return true;
  }
  for (const word of NOVELTY_OR_ELOQUENCE_WORDS) {
    if (word.includes(' ') || /[^ -~]/.test(word)) {
      if (cleanName.includes(word)) return true;
    } else if (new RegExp(`\\b${word}\\b`).test(cleanName)) {
      return true;
    }
  }
  return false;
}

export function getVoiceQualityTier(
  voice: Pick<SpeechVoiceLike, 'name' | 'voiceURI'>
): VoiceQualityTier {
  const lowerName = (voice.name || '').toLowerCase();
  const lowerUri = (voice.voiceURI || '').toLowerCase();

  if (
    lowerUri.includes('.premium') ||
    lowerName.includes('premium') ||
    lowerName.includes('natural') ||
    lowerName.includes('neural') ||
    lowerName.includes('高音質')
  ) {
    return 'premium';
  }

  if (
    lowerUri.includes('.enhanced') ||
    lowerUri.includes('siri') ||
    /\bsiri\b/.test(lowerName) ||
    lowerName.includes('enhanced') ||
    lowerName.includes('增強') ||
    lowerName.includes('進階') ||
    lowerName.startsWith('google ')
  ) {
    return 'enhanced';
  }

  return 'standard';
}

export function getVoiceQualityLabel(tier: VoiceQualityTier): string {
  if (tier === 'premium') return '高音質';
  if (tier === 'enhanced') return '增強音質';
  return '一般音質';
}

// 嚴格拉開音質層級權重：高音質 (+400) > 增強音質 (+250) > 一般 (0) > compact (-40) > super-compact (-80)
// 確保只要同語系角色裝有更高音質，必定壓過較低音質（不受人名基礎分差異 40..100 干擾）
const scoreQuality = (voice: Pick<SpeechVoiceLike, 'name' | 'voiceURI'>): number => {
  const tier = getVoiceQualityTier(voice);
  if (tier === 'premium') return 400;
  if (tier === 'enhanced') return 250;

  const lowerName = (voice.name || '').toLowerCase();
  const lowerUri = (voice.voiceURI || '').toLowerCase();
  if (lowerUri.includes('super-compact') || lowerName.includes('super-compact')) {
    return -80;
  }
  if (
    lowerName.includes('compact') ||
    lowerUri.includes('.compact') ||
    lowerUri.includes('-compact')
  ) {
    return -40;
  }
  return 0;
};

const matchNamedScore = (
  lowerName: string,
  rankedKeywords: readonly [string, number][]
): number | null => {
  for (const [kw, baseScore] of rankedKeywords) {
    // 含空格或非 ASCII（例如中文人名 美佳／雲哲）避免受 \b 邊界限制失準
    if (kw.includes(' ') || /[^ -~]/.test(kw)) {
      if (lowerName.includes(kw)) return baseScore;
    } else if (new RegExp(`\\b${kw}\\b`).test(lowerName)) {
      return baseScore;
    }
  }
  return null;
};

const EN_US_FEMALE_KEYWORDS: readonly [string, number][] = [
  ['ava', 100],
  ['zoe', 96],
  ['allison', 92],
  ['aria', 90],
  ['jenny', 88],
  ['samantha', 86],
  ['google us english', 84],
  ['emma', 82],
  ['joelle', 80],
  ['michelle', 80],
  ['susan', 78],
  ['victoria', 76],
  ['nicky', 74],
  ['zira', 72],
  ['vicki', 72],
  ['joanna', 70],
  ['salli', 68],
  ['ivy', 66],
  ['female', 60],
  ['english united states', 40],
];

const EN_US_MALE_KEYWORDS: readonly [string, number][] = [
  ['evan', 100],
  ['nathan', 96],
  ['aaron', 94],
  ['alex', 90],
  ['guy', 88],
  ['andrew', 86],
  ['brian', 84],
  ['steffan', 82],
  ['christopher', 80],
  ['eric', 78],
  ['tom', 76],
  ['david', 72],
  ['mark', 70],
  ['matthew', 68],
  ['tony', 66],
  ['male', 60],
];

const EN_GB_FEMALE_KEYWORDS: readonly [string, number][] = [
  ['serena', 100],
  ['kate', 96],
  ['martha', 92],
  ['stephanie', 90],
  ['sonia', 88],
  ['libby', 86],
  ['google uk english female', 85],
  ['maisie', 82],
  ['hazel', 78],
  ['susan', 74],
  ['amy', 72],
  ['female', 60],
  ['english united kingdom', 40],
];

const EN_GB_MALE_KEYWORDS: readonly [string, number][] = [
  ['jamie', 100],
  ['arthur', 96],
  ['daniel', 94],
  ['oliver', 90],
  ['ryan', 88],
  ['thomas', 86],
  ['google uk english male', 85],
  ['george', 78],
  ['alfie', 74],
  ['malcolm', 72],
  ['male', 60],
];

const ZH_TW_FEMALE_KEYWORDS: readonly [string, number][] = [
  ['hsiaochen', 100],
  ['meijia', 98],
  ['mei-jia', 98],
  ['美佳', 98],
  ['hsiaoyu', 94],
  ['yating', 92],
  ['雅婷', 92],
  ['google 國語', 90],
  ['hanhan', 84],
  ['女聲', 75],
  ['female', 70],
];

const ZH_MANDARIN_FEMALE_FALLBACK_KEYWORDS: readonly [string, number][] = [
  ['xiaoxiao', 88],
  ['xiaoyi', 86],
  ['tingting', 82],
  ['ting-ting', 82],
  ['yaoyao', 76],
  ['huihui', 74],
  ['google 普通話', 72],
];

const ZH_TW_MALE_KEYWORDS: readonly [string, number][] = [
  ['yunjhe', 100],
  ['雲哲', 100],
  ['zhiwei', 92],
  ['志偉', 92],
  ['li-wei', 90],
  ['男聲', 75],
  ['male', 70],
];

const ZH_MANDARIN_MALE_FALLBACK_KEYWORDS: readonly [string, number][] = [
  ['yunxi', 88],
  ['yunyang', 86],
  ['limu', 82],
  ['li-mu', 82],
  ['kangkang', 76],
];

const isCantoneseVoice = (voice: Pick<SpeechVoiceLike, 'name' | 'lang'>): boolean => {
  const normLang = normalizeLang(voice.lang);
  const lower = (voice.name || '').toLowerCase();
  return (
    /^zh-hk\b/i.test(normLang) ||
    lower.includes('sinji') ||
    lower.includes('sin-ji') ||
    lower.includes('wanlung') ||
    lower.includes('hiugaa') ||
    lower.includes('cantonese') ||
    lower.includes('粵') ||
    lower.includes('廣東')
  );
};

function scoreRoleCandidate(voice: SpeechVoiceLike, role: VoiceRoleId): number | null {
  if (isNoveltyOrLowQualityVoice(voice)) return null;

  const normLang = normalizeLang(voice.lang);
  const lowerName = (voice.name || '').toLowerCase();
  const quality = scoreQuality(voice);

  if (role === 'en_us_female') {
    if (!/^en-us\b/i.test(normLang)) return null;
    if (matchNamedScore(lowerName, EN_US_MALE_KEYWORDS) !== null && !lowerName.includes('female')) {
      return null;
    }
    const base = matchNamedScore(lowerName, EN_US_FEMALE_KEYWORDS);
    return base !== null ? base + quality : null;
  }

  if (role === 'en_us_male') {
    if (!/^en-us\b/i.test(normLang)) return null;
    if (matchNamedScore(lowerName, EN_US_FEMALE_KEYWORDS) !== null && !lowerName.includes('male')) {
      return null;
    }
    const base = matchNamedScore(lowerName, EN_US_MALE_KEYWORDS);
    return base !== null ? base + quality : null;
  }

  if (role === 'en_gb_female') {
    if (!/^en-gb\b/i.test(normLang)) return null;
    if (matchNamedScore(lowerName, EN_GB_MALE_KEYWORDS) !== null && !lowerName.includes('female')) {
      return null;
    }
    const base = matchNamedScore(lowerName, EN_GB_FEMALE_KEYWORDS);
    return base !== null ? base + quality : null;
  }

  if (role === 'en_gb_male') {
    if (!/^en-gb\b/i.test(normLang)) return null;
    if (matchNamedScore(lowerName, EN_GB_FEMALE_KEYWORDS) !== null && !lowerName.includes('male')) {
      return null;
    }
    const base = matchNamedScore(lowerName, EN_GB_MALE_KEYWORDS);
    return base !== null ? base + quality : null;
  }

  if (role === 'zh_tw_female') {
    if (isCantoneseVoice(voice)) return null;
    if (/^zh-(?:tw|hant)\b/i.test(normLang)) {
      if (matchNamedScore(lowerName, ZH_TW_MALE_KEYWORDS) !== null && !lowerName.includes('female')) {
        return null;
      }
      const base = matchNamedScore(lowerName, ZH_TW_FEMALE_KEYWORDS);
      if (base !== null) return base + 200 + quality;
      // 其他台灣繁中非已知男聲的系統語音當作候選（如 Chrome/Android 的國語預設女聲）
      return 50 + 200 + quality;
    }
    if (/^zh(?:-cn|-hans)?\b/i.test(normLang)) {
      const base = matchNamedScore(lowerName, ZH_MANDARIN_FEMALE_FALLBACK_KEYWORDS);
      return base !== null ? base + quality : null;
    }
    return null;
  }

  if (role === 'zh_tw_male') {
    if (isCantoneseVoice(voice)) return null;
    if (/^zh-(?:tw|hant)\b/i.test(normLang)) {
      const base = matchNamedScore(lowerName, ZH_TW_MALE_KEYWORDS);
      return base !== null ? base + 200 + quality : null;
    }
    if (/^zh(?:-cn|-hans)?\b/i.test(normLang)) {
      const base = matchNamedScore(lowerName, ZH_MANDARIN_MALE_FALLBACK_KEYWORDS);
      return base !== null ? base + quality : null;
    }
    return null;
  }

  return null;
}

export function resolveCuratedRoleVoice<T extends SpeechVoiceLike>(
  voices: readonly T[],
  role: VoiceRoleId
): T | undefined {
  let bestVoice: T | undefined;
  let bestScore = -Infinity;

  for (const voice of voices) {
    const s = scoreRoleCandidate(voice, role);
    if (s !== null && s > bestScore) {
      bestScore = s;
      bestVoice = voice;
    }
  }
  return bestVoice;
}

export function summarizeVoiceShortName(name: string): string {
  const cleaned = (name || '')
    .replace(/^Microsoft\s+/i, '')
    .replace(/\s*-\s*(?:English|Chinese)\s*[(（][^）)]+[)）]$/i, '')
    .replace(/\s*Online\s*[(（]\s*Natural\s*[)）]/gi, '')
    .replace(
      /\s*[(（]\s*(?:Premium|Enhanced|Compact|Super[-\s]?Compact|Natural|Neural|高音質|增強音質|增強版|進階版|一般音質|一般)\s*[)）]/gi,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || (name || '').trim();
}

export function getCuratedVoiceOptions<T extends SpeechVoiceLike>(
  voices: readonly T[],
  lang: SpeechLang
): CuratedVoiceOption<T>[] {
  const metas = lang === 'en-US' ? CURATED_EN_ROLES : CURATED_ZH_ROLES;
  return metas.map((meta) => {
    const voice = resolveCuratedRoleVoice(voices, meta.id);
    if (!voice) {
      return {
        id: meta.id,
        label: meta.label,
        recommendedHint: meta.recommendedHint,
        qualityTier: null,
        qualityLabel: null,
        installed: false,
        voice: undefined,
        optionText: `${meta.label}（未安裝 · 建議裝 ${meta.recommendedHint}）`,
      };
    }

    const shortName = summarizeVoiceShortName(voice.name);
    const qualityTier = getVoiceQualityTier(voice);
    const qualityLabel = getVoiceQualityLabel(qualityTier);
    return {
      id: meta.id,
      label: meta.label,
      recommendedHint: meta.recommendedHint,
      qualityTier,
      qualityLabel,
      installed: true,
      voice,
      optionText: `${meta.label}（${shortName} · ${qualityLabel}）`,
    };
  });
}

export function inspectDeviceVoices<T extends SpeechVoiceLike>(
  voices: readonly T[]
): InspectedVoiceItem[] {
  return voices
    .filter((v) => /^(?:en|zh)(?:-|$)/i.test(normalizeLang(v.lang)))
    .map((v) => {
      const novelty = isNoveltyOrLowQualityVoice(v);
      const cantonese = isCantoneseVoice(v);
      const qualityTier = getVoiceQualityTier(v);
      const filterReason = novelty
        ? '已過濾（搞怪／機械音）'
        : cantonese
        ? '已排除（粵語）'
        : undefined;
      return {
        item: {
          name: (v.name || '').trim() || 'Unknown Voice',
          lang: normalizeLang(v.lang) || v.lang,
          voiceURI: v.voiceURI || '',
          qualityTier,
          qualityLabel: getVoiceQualityLabel(qualityTier),
          filteredOut: novelty || cantonese,
          filterReason,
        } satisfies InspectedVoiceItem,
        score: scoreQuality(v),
      };
    })
    .sort((a, b) => {
      if (a.item.filteredOut !== b.item.filteredOut) return a.item.filteredOut ? 1 : -1;
      if (b.score !== a.score) return b.score - a.score;
      const langCmp = a.item.lang.localeCompare(b.item.lang);
      if (langCmp !== 0) return langCmp;
      return a.item.name.localeCompare(b.item.name);
    })
    .map(({ item }) => item);
}

export function filterVoicesForLang<T extends SpeechVoiceLike>(
  voices: readonly T[],
  lang: SpeechLang
): T[] {
  if (lang === 'en-US') {
    return voices
      .filter((v) => !isNoveltyOrLowQualityVoice(v) && /^en(?:-|$)/i.test(normalizeLang(v.lang)))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  const twVoices = voices.filter(
    (v) => !isNoveltyOrLowQualityVoice(v) && !isCantoneseVoice(v) && /^zh-(?:TW|Hant)\b/i.test(normalizeLang(v.lang))
  );
  if (twVoices.length > 0) {
    return [...twVoices].sort((a, b) => a.name.localeCompare(b.name));
  }
  return voices
    .filter((v) => !isNoveltyOrLowQualityVoice(v) && !isCantoneseVoice(v) && /^zh(?:-|$)/i.test(normalizeLang(v.lang)))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function pickAutoPreferredVoice<T extends SpeechVoiceLike>(
  voices: readonly T[],
  lang: SpeechLang
): T | undefined {
  if (lang === 'en-US') {
    for (const role of ['en_us_female', 'en_gb_female', 'en_us_male', 'en_gb_male'] as const) {
      const hit = resolveCuratedRoleVoice(voices, role);
      if (hit) return hit;
    }
    const enPool = filterVoicesForLang(voices, 'en-US');
    return enPool.sort((a, b) => scoreQuality(b) - scoreQuality(a))[0];
  }

  for (const role of ['zh_tw_female', 'zh_tw_male'] as const) {
    const hit = resolveCuratedRoleVoice(voices, role);
    if (hit) return hit;
  }
  const zhPool = filterVoicesForLang(voices, 'zh-TW');
  return zhPool.sort((a, b) => scoreQuality(b) - scoreQuality(a))[0];
}

const VALID_EN_ROLE_IDS = new Set<string>(CURATED_EN_ROLES.map((r) => r.id));
const VALID_ZH_ROLE_IDS = new Set<string>(CURATED_ZH_ROLES.map((r) => r.id));

/**
 * 將設定偏好正規化為新版精簡選項 ID（或 'system'）：
 * - 舊版 'auto' 或空值 → 'en_us_female' / 'zh_tw_female'
 * - 舊版存下來的 voiceURI/name → 盡量對應到對應角色，否則回到預設角色
 * - 若指定的角色在本機未安裝（且清單已載入），UI 下拉選單可安全退回已安裝角色或 'system'
 */
export function normalizeVoicePreference(
  lang: SpeechLang,
  preference: string,
  voices?: readonly SpeechVoiceLike[],
  engineMode: VoiceEngineMode = 'local'
): string {
  const pref = (preference || '').trim();
  const validIds = lang === 'en-US' ? VALID_EN_ROLE_IDS : VALID_ZH_ROLE_IDS;
  const fallbackDefault = lang === 'en-US' ? DEFAULT_EN_VOICE_ROLE : DEFAULT_ZH_VOICE_ROLE;

  if (pref === VOICE_PREF_SYSTEM) return VOICE_PREF_SYSTEM;
  if (!pref || pref === VOICE_PREF_AUTO) {
    if (engineMode === 'ai' || !voices || voices.length === 0) return fallbackDefault;
    const options = getCuratedVoiceOptions(voices, lang);
    const defaultOpt = options.find((o) => o.id === fallbackDefault);
    if (defaultOpt?.installed) return fallbackDefault;
    return options.find((o) => o.installed)?.id || VOICE_PREF_SYSTEM;
  }

  if (validIds.has(pref)) {
    if (engineMode === 'ai' || !voices || voices.length === 0) return pref;
    const options = getCuratedVoiceOptions(voices, lang);
    const matched = options.find((o) => o.id === pref);
    if (matched?.installed) return pref;
    const defaultOpt = options.find((o) => o.id === fallbackDefault);
    if (defaultOpt?.installed) return fallbackDefault;
    return options.find((o) => o.installed)?.id || VOICE_PREF_SYSTEM;
  }

  // 相容舊版存放 voiceURI / name：嘗試對應到所屬精選角色
  if (voices && voices.length > 0) {
    const found = voices.find((v) => v.voiceURI === pref || v.name === pref);
    if (found) {
      const roleList = lang === 'en-US' ? CURATED_EN_ROLES : CURATED_ZH_ROLES;
      let bestRole: VoiceRoleId | null = null;
      let bestScore = -Infinity;
      for (const r of roleList) {
        const s = scoreRoleCandidate(found, r.id);
        if (s !== null && s > bestScore) {
          bestScore = s;
          bestRole = r.id;
        }
      }
      if (bestRole) return bestRole;
    }
    if (engineMode === 'ai') return fallbackDefault;
    const options = getCuratedVoiceOptions(voices, lang);
    const defaultOpt = options.find((o) => o.id === fallbackDefault);
    if (defaultOpt?.installed) return fallbackDefault;
    return options.find((o) => o.installed)?.id || VOICE_PREF_SYSTEM;
  }

  return fallbackDefault;
}

export function getAiVoiceOptions(lang: SpeechLang): AiVoiceOption[] {
  const metas = lang === 'en-US' ? CURATED_EN_ROLES : CURATED_ZH_ROLES;
  return metas.map((meta) => {
    const spec = AI_NEURAL_VOICES[meta.id];
    return {
      id: meta.id,
      label: meta.label,
      spec,
      optionText: `${meta.label}（${spec.displayName} · AI 高音質）`,
    };
  });
}

export function resolveAiVoiceForRole(
  lang: SpeechLang,
  preference: string
): AiVoiceSpec | null {
  const pref = (preference || '').trim();
  if (pref === VOICE_PREF_SYSTEM) return null;

  const validIds = lang === 'en-US' ? VALID_EN_ROLE_IDS : VALID_ZH_ROLE_IDS;
  if (validIds.has(pref)) {
    return AI_NEURAL_VOICES[pref as VoiceRoleId];
  }
  const defaultRole: VoiceRoleId =
    lang === 'en-US' ? DEFAULT_EN_VOICE_ROLE : DEFAULT_ZH_VOICE_ROLE;
  return AI_NEURAL_VOICES[defaultRole];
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

  if (
    (lang === 'en-US' && VALID_EN_ROLE_IDS.has(pref)) ||
    (lang === 'zh-TW' && VALID_ZH_ROLE_IDS.has(pref))
  ) {
    const matchedRoleVoice = resolveCuratedRoleVoice(voices, pref as VoiceRoleId);
    if (matchedRoleVoice) return matchedRoleVoice;
    return pickAutoPreferredVoice(voices, lang);
  }

  // 相容直接傳入舊版 voiceURI / name（僅限非搞怪音）
  const exactByUri = voices.find((v) => v.voiceURI === pref && !isNoveltyOrLowQualityVoice(v));
  if (exactByUri) return exactByUri;

  const langPool = filterVoicesForLang(voices, lang);
  const byName = langPool.find((v) => v.name === pref);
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
