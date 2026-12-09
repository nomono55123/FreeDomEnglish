export const SPEECH_WARMUP_DELAY_MS = 200;
export const SPEECH_WARMUP_IDLE_MS = 2000;
export const SPEECH_CANCEL_SETTLE_MS = 60;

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
 * - 若尚未發聲過或距離上次發聲已閒置超過 2 秒 → 預留 200ms（搭配純靜音通道暖機）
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

/**
 * 透過 Web Audio API 送出極短（預設 200ms）數值全 0 的純靜音緩衝，
 * 讓手機喇叭／藍牙音訊通道提前進入穩態，避免 TTS 剛開口那瞬間聲音糊在一起。
 * 全程非阻塞（若瀏覽器尚未解鎖也不會卡住後續 Promise）。
 */
export function triggerSilentAudioWarmup(durationMs = SPEECH_WARMUP_DELAY_MS): boolean {
  const ctx = getSharedAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const frameCount = Math.max(1, Math.round(ctx.sampleRate * (durationMs / 1000)));
    const buffer = ctx.createBuffer(1, frameCount, ctx.sampleRate);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.onended = () => {
      try {
        source.disconnect();
      } catch {}
    };
    source.start(0);
    return true;
  } catch {
    return false;
  }
}
