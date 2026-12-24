// 鎖屏／藍牙耳機媒體控制 (MediaSession API) 封裝：
// - 顯示當前播放文章與句數進度
// - 支援鎖屏與藍牙耳機上的 播放 / 暫停 / 上一句 / 下一句 / 停止 按鍵

export type MediaSessionActionName =
  | 'play'
  | 'pause'
  | 'previoustrack'
  | 'nexttrack'
  | 'stop'
  | 'seekto';

export interface MediaMetadataInitLike {
  title: string;
  artist?: string;
  album?: string;
}

export interface MediaPositionStateLike {
  duration: number;
  position: number;
  playbackRate?: number;
}

export interface MediaSessionLike {
  metadata: unknown;
  playbackState?: 'none' | 'paused' | 'playing';
  setActionHandler: (
    action: MediaSessionActionName,
    handler: ((details?: { seekTime?: number }) => void) | null
  ) => void;
  setPositionState?: (state?: MediaPositionStateLike) => void;
}

export interface MediaSessionHandlers {
  onPlay: () => void;
  onPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeekTo?: (seekTimeSec: number) => void;
}

const TRACKED_ACTIONS: MediaSessionActionName[] = [
  'play',
  'pause',
  'previoustrack',
  'nexttrack',
  'stop',
  'seekto',
];

function safeSetActionHandler(
  ms: MediaSessionLike,
  action: MediaSessionActionName,
  handler: ((details?: { seekTime?: number }) => void) | null
): void {
  try {
    ms.setActionHandler(action, handler);
  } catch {
    // 忽略部分舊版瀏覽器不支援特定 action 的例外
  }
}

export function clearMediaSession(customSession?: MediaSessionLike | null): void {
  const ms =
    customSession !== undefined
      ? customSession
      : typeof navigator !== 'undefined' && 'mediaSession' in navigator
      ? (navigator.mediaSession as unknown as MediaSessionLike)
      : null;
  if (!ms) return;
  try {
    ms.playbackState = 'none';
    ms.metadata = null;
    ms.setPositionState?.();
  } catch {
    // ignore
  }
  for (const action of TRACKED_ACTIONS) {
    safeSetActionHandler(ms, action, null);
  }
}

export function syncMediaSessionPosition(options: {
  durationSec: number;
  positionSec: number;
  playbackRate?: number;
  mediaSession?: MediaSessionLike | null;
}): boolean {
  const ms =
    options.mediaSession !== undefined
      ? options.mediaSession
      : typeof navigator !== 'undefined' && 'mediaSession' in navigator
      ? (navigator.mediaSession as unknown as MediaSessionLike)
      : null;
  if (!ms || typeof ms.setPositionState !== 'function') {
    return false;
  }
  const duration = Number.isFinite(options.durationSec) ? Math.max(0, options.durationSec) : 0;
  if (duration <= 0) return false;
  const position = Number.isFinite(options.positionSec)
    ? Math.min(duration, Math.max(0, options.positionSec))
    : 0;
  try {
    ms.setPositionState({
      duration,
      position,
      playbackRate: options.playbackRate ?? 1,
    });
    return true;
  } catch {
    return false;
  }
}

export function syncMediaSession(options: {
  isActive: boolean;
  isPlaying: boolean;
  title: string;
  artist?: string;
  album?: string;
  handlers: MediaSessionHandlers;
  mediaSession?: MediaSessionLike | null;
  createMetadata?: (init: MediaMetadataInitLike) => unknown;
}): boolean {
  const ms =
    options.mediaSession !== undefined
      ? options.mediaSession
      : typeof navigator !== 'undefined' && 'mediaSession' in navigator
      ? (navigator.mediaSession as unknown as MediaSessionLike)
      : null;

  if (!ms || typeof ms.setActionHandler !== 'function') {
    return false;
  }

  if (!options.isActive) {
    clearMediaSession(ms);
    return true;
  }

  const metaInit: MediaMetadataInitLike = {
    title: options.title || 'Freedom English',
    artist: options.artist || 'Freedom English',
    album: options.album || 'Freedom English 雙語有聲書',
  };

  try {
    if (options.createMetadata) {
      ms.metadata = options.createMetadata(metaInit);
    } else if (typeof MediaMetadata !== 'undefined') {
      ms.metadata = new MediaMetadata(metaInit);
    } else {
      ms.metadata = metaInit;
    }
  } catch {
    // ignore metadata assignment failures
  }

  try {
    ms.playbackState = options.isPlaying ? 'playing' : 'paused';
  } catch {
    // ignore
  }

  safeSetActionHandler(ms, 'play', options.handlers.onPlay);
  safeSetActionHandler(ms, 'pause', options.handlers.onPause);
  safeSetActionHandler(ms, 'previoustrack', options.handlers.onPrev);
  safeSetActionHandler(ms, 'nexttrack', options.handlers.onNext);
  safeSetActionHandler(ms, 'stop', options.handlers.onPause);
  safeSetActionHandler(
    ms,
    'seekto',
    options.handlers.onSeekTo
      ? (details) => {
          if (details && typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
            options.handlers.onSeekTo?.(details.seekTime);
          }
        }
      : null
  );

  return true;
}
