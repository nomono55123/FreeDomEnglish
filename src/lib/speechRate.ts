// 獨立中英文朗讀語速、三段式循環模式與全站閱讀字級設定輔助函式

export const EN_SPEECH_RATE_PRESETS = [0.75, 0.85, 1, 1.15, 1.25] as const;
export const ZH_SPEECH_RATE_PRESETS = [1, 1.25, 1.5, 1.75, 2] as const;

export const DEFAULT_EN_SPEECH_RATE = 0.85;
export const DEFAULT_ZH_SPEECH_RATE = 1.5;

export const EN_SPEECH_RATE_STORAGE_KEY = 'hydrogen_rate_en_v1';
export const ZH_SPEECH_RATE_STORAGE_KEY = 'hydrogen_rate_zh_v1';
export const PAUSE_GAP_STORAGE_KEY = 'hydrogen_pause_gap_v1';
export const DEFAULT_PAUSE_GAP = 0.9;

export function normalizePauseGap(val: unknown): number {
  const num =
    typeof val === 'number'
      ? val
      : typeof val === 'string' && val.trim().length > 0
      ? Number(val)
      : NaN;
  if (!Number.isFinite(num)) return DEFAULT_PAUSE_GAP;
  return Math.min(4.0, Math.max(0.2, Math.round(num * 10) / 10));
}

export type LoopMode = 'off' | 'article' | 'single';

export type ReadingFontScale = 'standard' | 'large' | 'xlarge';
export const READING_FONT_SCALE_STORAGE_KEY = 'hydrogen_font_scale_v1';
export const DEFAULT_READING_FONT_SCALE: ReadingFontScale = 'standard';

export function normalizeSpeechRate(lang: 'en-US' | 'zh-TW', raw: unknown): number {
  const presets = lang === 'zh-TW' ? ZH_SPEECH_RATE_PRESETS : EN_SPEECH_RATE_PRESETS;
  const fallback = lang === 'zh-TW' ? DEFAULT_ZH_SPEECH_RATE : DEFAULT_EN_SPEECH_RATE;
  const parsed = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;

  // 貼合最接近的預設檔位，避免舊版或手調浮點數造成選中狀態遺失
  let closest: number = presets[0];
  let bestDiff = Math.abs(parsed - closest);
  for (const preset of presets) {
    const diff = Math.abs(parsed - preset);
    if (diff < bestDiff) {
      bestDiff = diff;
      closest = preset;
    }
  }
  return closest;
}

export function getEffectiveSpeechRate(
  lang: 'en-US' | 'zh-TW',
  rateEn: number,
  rateZh: number,
  rateOverride?: number
): number {
  if (typeof rateOverride === 'number' && Number.isFinite(rateOverride) && rateOverride > 0) {
    return rateOverride;
  }
  return lang === 'zh-TW' ? rateZh : rateEn;
}

export function formatRateCompact(rate: number): string {
  const rounded = Math.round(rate * 100) / 100;
  if (Math.round(rounded * 10) === rounded * 10) {
    return `${rounded.toFixed(1)}x`;
  }
  return `${rounded.toFixed(2)}x`;
}

export function cycleLoopMode(current: LoopMode): LoopMode {
  if (current === 'off') return 'article';
  if (current === 'article') return 'single';
  return 'off';
}

export function getLoopModeInfo(mode: LoopMode): {
  short: string;
  full: string;
  toast: string;
} {
  if (mode === 'article') {
    return {
      short: '整篇',
      full: '整篇循環',
      toast: '🔁 已開啟整篇無限循環',
    };
  }
  if (mode === 'single') {
    return {
      short: '單句',
      full: '單句循環',
      toast: '🔂 已開啟單句無限循環',
    };
  }
  return {
    short: '循環',
    full: '循環：關閉',
    toast: '▶ 已關閉循環播放',
  };
}

export function normalizeReadingFontScale(raw: unknown): ReadingFontScale {
  if (raw === 'standard' || raw === 'large' || raw === 'xlarge') {
    return raw;
  }
  return DEFAULT_READING_FONT_SCALE;
}

export function getLyricsTypographyClasses(scale: ReadingFontScale): {
  activeEn: string;
  inactiveEn: string;
  activeZh: string;
  inactiveZh: string;
} {
  if (scale === 'xlarge') {
    return {
      activeEn: 'text-[28px] sm:text-[34px]',
      inactiveEn: 'text-[21px] sm:text-[23px]',
      activeZh: 'text-[20px] sm:text-[23px]',
      inactiveZh: 'text-[17px] sm:text-[18px]',
    };
  }
  if (scale === 'large') {
    return {
      activeEn: 'text-[25px] sm:text-[29px]',
      inactiveEn: 'text-[19px] sm:text-[21px]',
      activeZh: 'text-[18px] sm:text-[20px]',
      inactiveZh: 'text-[15px] sm:text-[17px]',
    };
  }
  return {
    activeEn: 'text-[22px] sm:text-[25px]',
    inactiveEn: 'text-[17px] sm:text-[18px]',
    activeZh: 'text-[16px] sm:text-[18px]',
    inactiveZh: 'text-[14px] sm:text-[15px]',
  };
}
