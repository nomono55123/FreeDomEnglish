// 鎖屏／藍牙耳機媒體控制 (MediaSession API) 封裝：
// - 顯示當前播放文章與句數進度
// - 支援鎖屏與藍牙耳機上的 播放 / 暫停 / 上一句 / 下一句 / 停止 按鍵

export type MediaSessionActionName = 'play' | 'pause' | 'previoustrack' | 'nexttrack' | 'stop';

export interface MediaMetadataInitLike {
  title: string;
  artist?: string;
  album?: string;
}

export interface MediaSessionLike {
  metadata: unknown;
  playbackState?: 'none' | 'paused' | 'playing';
  setActionHandler: (action: MediaSessionActionName, handler: (() => void) | null) => void;
}

export interface MediaSessionHandlers {
  onPlay: () => void;
  onPause: () => void;
  onPrev: () => void;
  onNext: () => void;
}

const TRACKED_ACTIONS: MediaSessionActionName[] = [
  'play',
  'pause',
  'previoustrack',
  'nexttrack',
  'stop',
];

function safeSetActionHandler(
  ms: MediaSessionLike,
  action: MediaSessionActionName,
  handler: (() => void) | null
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
  } catch {
    // ignore
  }
  for (const action of TRACKED_ACTIONS) {
    safeSetActionHandler(ms, action, null);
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

  return true;
}
