export const SPEECH_WARMUP_DELAY_MS = 250;
export const SPEECH_WARMUP_IDLE_MS = 2000;
export const SPEECH_CANCEL_SETTLE_MS = 60;
export const WARMUP_TONE_AMPLITUDE = 0.0003; // 約 -70dB：人耳幾乎不可聞，但能喚醒 iOS 喇叭 DAC/AMP
export const AUDIO_RESUME_TIMEOUT_MS = 150;

export interface SpeechCancelLike {
  speaking?: boolean;
  pending?: boolean;
  cancel: () => void;
}

/**
 * 只在語音合成器確實正在朗讀或排隊中時才呼叫 cancel()，
 * 避免閒置狀態下無謂重置手機 TTS 音訊緩衝，造成開頭聲音糊成一團。
 */
export function cancelSpeechIfBusy(synth: SpeechCancelLike | null | undefined): boolean {
  if (!synth) return false;
  if (!synth.speaking && !synth.pending) {
    return false;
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
