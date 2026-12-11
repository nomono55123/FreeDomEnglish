export const SPEECH_WARMUP_DELAY_MS = 250;
export const SPEECH_WARMUP_IDLE_MS = 2000;
export const SPEECH_CANCEL_SETTLE_MS = 60;
export const SPEECH_PRIME_DEBOUNCE_MS = 1200;
export const SPEECH_UNLOCK_GUARD_MS = 250;
export const WARMUP_TONE_AMPLITUDE = 0.0003; // 約 -70dB：人耳幾乎不可聞，但能喚醒 iOS 喇叭 DAC/AMP
export const AUDIO_RESUME_TIMEOUT_MS = 150;

export interface SpeechCancelLike {
  speaking?: boolean;
  pending?: boolean;
  cancel: () => void;
}

export interface SpeechSynthPrimeLike extends SpeechCancelLike {
  speak: (utterance: SpeechSynthesisUtterance) => void;
}

export interface SpeechPrimeState {
  lastPrimedAt: number;
  activeUnlockAt?: number;
}

/**
 * 只在語音合成器確實正在朗讀或排隊中時才呼叫 cancel()，
 * 避免閒置狀態下無謂重置手機 TTS 音訊緩衝，造成開頭聲音糊成一團；
 * 若目前僅是剛送出的無聲解鎖單空格正在暖機（尚未開始真正念句），亦不提前 cancel 毀掉解鎖。
 */
export function cancelSpeechIfBusy(
  synth: SpeechCancelLike | null | undefined,
  options?: {
    nowMs?: number;
    primeState?: SpeechPrimeState;
    unlockGuardMs?: number;
  }
): boolean {
  if (!synth) return false;
  if (!synth.speaking && !synth.pending) {
    return false;
  }
  const unlockAt =
    options?.primeState !== undefined ? options.primeState.activeUnlockAt ?? 0 : activePrimeUnlockAt;
  const now = options?.nowMs ?? Date.now();
  const guardMs = options?.unlockGuardMs ?? SPEECH_UNLOCK_GUARD_MS;
  if (unlockAt > 0 && now - unlockAt < guardMs) {
    return false;
  }
  if (options?.primeState) {
    options.primeState.activeUnlockAt = 0;
  } else {
    activePrimeUnlockAt = 0;
  }
  try {
    synth.cancel();
  } catch {
    // 忽略部分瀏覽器 cancel 例外
  }
  return true;
}

/**
 * 決定本次發聲前需要預留幾毫秒緩衝：
 * - 若尚未發聲過或距離上次發聲已閒置超過 2 秒 → 預留 250ms（搭配非零平滑通道暖機）
 * - 若剛打斷上一句正在朗讀的語音 → 至少預留 60ms 讓緩衝清空再開口
 * - 否則（連播下一句且音訊通道仍醒著）→ 0ms 立即接續
 */
export function computePreSpeakDelayMs(options: {
  lastActiveAt: number;
  nowMs: number;
  didCancelBusySpeech: boolean;
  warmupDelayMs?: number;
  idleThresholdMs?: number;
  cancelSettleMs?: number;
}): number {
  const warmupMs = options.warmupDelayMs ?? SPEECH_WARMUP_DELAY_MS;
  const idleMs = options.idleThresholdMs ?? SPEECH_WARMUP_IDLE_MS;
  const settleMs = options.cancelSettleMs ?? SPEECH_CANCEL_SETTLE_MS;

  const isColdOrIdle =
    options.lastActiveAt <= 0 || options.nowMs - options.lastActiveAt >= idleMs;

  if (isColdOrIdle) {
    return warmupMs;
  }
  if (options.didCancelBusySpeech) {
    return settleMs;
  }
  return 0;
}

/**
 * 產生頭尾嚴格為 0、中段帶柔和低頻正弦（55Hz）與平滑淡入淡出包絡線的極微弱樣本。
 * - 首尾歸零：避免階躍突波本身造成「啪」的爆音。
 * - 非全零（峰值約 -70dB）：避免 iOS / 手機喇叭把數位全 0 跳過省電而不預先通電。
 */
export function buildSoftWarmupSamples(
  frameCount: number,
  sampleRate: number,
  amplitude = WARMUP_TONE_AMPLITUDE
): Float32Array {
  const safeFrames = Math.max(1, Math.floor(frameCount));
  const samples = new Float32Array(safeFrames);
  if (safeFrames < 4 || sampleRate <= 0 || amplitude <= 0) {
    return samples;
  }

  const fadeFrames = Math.max(1, Math.min(Math.floor(safeFrames / 3), Math.round(sampleRate * 0.02)));
  const freqHz = 55;

  for (let i = 1; i < safeFrames - 1; i++) {
    let env = 1;
    if (i < fadeFrames) {
      env = i / fadeFrames;
    } else if (i >= safeFrames - fadeFrames) {
      env = (safeFrames - 1 - i) / fadeFrames;
    }
    samples[i] = Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * amplitude * env;
  }
  return samples;
}

export interface WarmupAudioContextLike {
  state: AudioContextState | string;
  sampleRate: number;
  destination: AudioDestinationNode;
  resume: () => Promise<void>;
  createBuffer: (channels: number, length: number, sampleRate: number) => {
    getChannelData: (channel: number) => Float32Array;
  };
  createBufferSource: () => {
    buffer: unknown;
    connect: (dest: AudioDestinationNode) => void;
    disconnect: () => void;
    start: (when?: number) => void;
    onended: (() => void) | null;
  };
}

let sharedAudioContext: AudioContext | null = null;
let lastSpeechPrimeAt = 0;
let activePrimeUnlockAt = 0;

/**
 * 在真正要念出句子／單字時呼叫，解除無聲預解鎖單空格的保護視窗，
 * 讓之後的 Pause / 切句仍能正常 cancel 正在朗讀的語音。
 */
export function markRealSpeechStarted(primeState?: SpeechPrimeState): void {
  if (primeState) {
    primeState.activeUnlockAt = 0;
  } else {
    activePrimeUnlockAt = 0;
  }
}

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioContext && sharedAudioContext.state !== 'closed') {
    return sharedAudioContext;
  }
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioCtx = win.AudioContext || win.webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    sharedAudioContext = new AudioCtx();
    return sharedAudioContext;
  } catch {
    return null;
  }
}

const sleepMs = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, Math.max(0, ms));
  });

/**
 * 必須在使用者點擊事件（onClick / keydown）同步堆疊內呼叫，
 * 讓 iOS Safari 第一時間授權並啟動 AudioContext。
 */
export function primeAudioContextSync(customCtx?: WarmupAudioContextLike | null): boolean {
  const ctx = customCtx ?? getSharedAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * 在使用者點擊事件同步堆疊內同步送出一個無聲單空格 utterance（volume=0），
 * 讓 iOS Safari 在進入 250ms 音訊暖機等待前就能立刻通過 speechSynthesis 手勢授權鎖。
 * - 只在閒置（!speaking && !pending）且超過節流視窗時觸發。
 */
export function primeSpeechSynthesisSync(options?: {
  synth?: SpeechSynthPrimeLike | null;
  utteranceFactory?: (text: string) => SpeechSynthesisUtterance;
  nowMs?: number;
  primeState?: SpeechPrimeState;
  debounceMs?: number;
}): boolean {
  const synth =
    options?.synth !== undefined
      ? options.synth
      : typeof window !== 'undefined' && 'speechSynthesis' in window
      ? (window.speechSynthesis as unknown as SpeechSynthPrimeLike)
      : null;

  if (!synth || typeof synth.speak !== 'function') return false;
  if (synth.speaking || synth.pending) return false;

  const now = options?.nowMs ?? Date.now();
  const state: SpeechPrimeState = options?.primeState ?? {
    get lastPrimedAt() {
      return lastSpeechPrimeAt;
    },
    set lastPrimedAt(v: number) {
      lastSpeechPrimeAt = v;
    },
    get activeUnlockAt() {
      return activePrimeUnlockAt;
    },
    set activeUnlockAt(v: number | undefined) {
      activePrimeUnlockAt = v ?? 0;
    },
  };
  const debounceMs = options?.debounceMs ?? SPEECH_PRIME_DEBOUNCE_MS;

  if (state.lastPrimedAt > 0 && now - state.lastPrimedAt < debounceMs) {
    return false;
  }

  try {
    const createUtterance =
      options?.utteranceFactory ??
      (typeof SpeechSynthesisUtterance !== 'undefined'
        ? (t: string) => new SpeechSynthesisUtterance(t)
        : null);
    if (!createUtterance) return false;

    const silentUnlock = createUtterance(' ');
    silentUnlock.lang = 'en-US';
    silentUnlock.volume = 0;
    silentUnlock.rate = 10;
    const clearUnlockFlag = () => {
      if (state.activeUnlockAt === now) {
        state.activeUnlockAt = 0;
      }
    };
    silentUnlock.onend = clearUnlockFlag;
    silentUnlock.onerror = clearUnlockFlag;
    state.lastPrimedAt = now;
    state.activeUnlockAt = now;
    synth.speak(silentUnlock);
    return true;
  } catch {
    state.activeUnlockAt = 0;
    return false;
  }
}

const extraChannelPrimers = new Set<() => void>();

/**
 * 註冊額外的手勢同步解鎖函式（例如共享 HTMLAudioElement 的靜音解鎖），
 * 會在使用者點擊同步堆疊內與 AudioContext / SpeechSynthesis 一併觸發。
 */
export function registerAudioChannelPrimer(primer: () => void): () => void {
  extraChannelPrimers.add(primer);
  return () => {
    extraChannelPrimers.delete(primer);
  };
}

/**
 * 同步點擊通道解鎖：
 * - includeLocalSpeech = true（本機語音／降級保底）：同時解鎖 AudioContext、SpeechSynthesis 與 <audio>
 * - includeLocalSpeech = false（純 AI 語音模式）：只解鎖共享 <audio> 媒體管線，絕不送 speechSynthesis(' ') 搶音軌
 */
export function primeSpeechChannelsSync(options?: { includeLocalSpeech?: boolean }): void {
  const includeLocalSpeech = options?.includeLocalSpeech ?? true;
  if (includeLocalSpeech) {
    primeAudioContextSync();
    primeSpeechSynthesisSync();
  }
  for (const primer of extraChannelPrimers) {
    try {
      primer();
    } catch {
      // 忽略部分瀏覽器解鎖例外
    }
  }
}

/**
 * 確保 AudioContext 進入 running 狀態後，送出帶柔和包絡線的極微弱非零暖機訊號，
 * 並等足 durationMs 讓手機喇叭硬體完成通電穩態（附帶超時保護避免永不 resolve）。
 */
export async function ensureAudioChannelWarm(
  durationMs = SPEECH_WARMUP_DELAY_MS,
  resumeTimeoutMs = AUDIO_RESUME_TIMEOUT_MS,
  customCtx?: WarmupAudioContextLike | null
): Promise<boolean> {
  const ctx = customCtx !== undefined ? customCtx : getSharedAudioContext();
  if (!ctx) {
    if (durationMs > 0) await sleepMs(durationMs);
    return false;
  }

  if (ctx.state === 'suspended') {
    try {
      await Promise.race([ctx.resume().catch(() => {}), sleepMs(resumeTimeoutMs)]);
    } catch {
      // 保底繼續往下執行，不卡死播音
    }
  }

  let played = false;
  try {
    const safeRate = ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
    const frameCount = Math.max(1, Math.round(safeRate * (durationMs / 1000)));
    const buffer = ctx.createBuffer(1, frameCount, safeRate);
    const channelData = buffer.getChannelData(0);
    const samples = buildSoftWarmupSamples(frameCount, safeRate);
    channelData.set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.onended = () => {
      try {
        source.disconnect();
      } catch {}
    };
    source.start(0);
    played = true;
  } catch {
    played = false;
  }

  if (durationMs > 0) {
    await sleepMs(durationMs);
  }
  return played;
}
