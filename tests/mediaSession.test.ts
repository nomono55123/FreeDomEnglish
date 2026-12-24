import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearMediaSession,
  syncMediaSession,
  syncMediaSessionPosition,
  type MediaPositionStateLike,
  type MediaSessionActionName,
  type MediaSessionLike,
} from '../src/lib/mediaSession.ts';

test('syncMediaSession registers lock-screen handlers, metadata, and playbackState and clears on deactivate', () => {
  const handlers = new Map<MediaSessionActionName, ((details?: { seekTime?: number }) => void) | null>();
  let lastPositionState: MediaPositionStateLike | undefined;
  const mockSession: MediaSessionLike = {
    metadata: null,
    playbackState: 'none',
    setActionHandler: (action, handler) => {
      handlers.set(action, handler);
    },
    setPositionState: (state) => {
      lastPositionState = state;
    },
  };

  let plays = 0;
  let pauses = 0;
  let prevs = 0;
  let nexts = 0;
  let seekTarget = -1;

  const ok = syncMediaSession({
    isActive: true,
    isPlaying: true,
    title: 'Sample Article',
    artist: '第 1 / 5 句',
    album: 'Hydrogen',
    mediaSession: mockSession,
    createMetadata: (init) => init,
    handlers: {
      onPlay: () => {
        plays += 1;
      },
      onPause: () => {
        pauses += 1;
      },
      onPrev: () => {
        prevs += 1;
      },
      onNext: () => {
        nexts += 1;
      },
      onSeekTo: (sec) => {
        seekTarget = sec;
      },
    },
  });

  assert.equal(ok, true);
  assert.equal(mockSession.playbackState, 'playing');
  assert.deepEqual(mockSession.metadata, {
    title: 'Sample Article',
    artist: '第 1 / 5 句',
    album: 'Hydrogen',
  });

  handlers.get('play')?.();
  handlers.get('pause')?.();
  handlers.get('previoustrack')?.();
  handlers.get('nexttrack')?.();
  handlers.get('stop')?.();
  handlers.get('seekto')?.({ seekTime: 42.5 });

  assert.equal(plays, 1);
  assert.equal(pauses, 2); // pause + stop
  assert.equal(prevs, 1);
  assert.equal(nexts, 1);
  assert.equal(seekTarget, 42.5);

  assert.equal(
    syncMediaSessionPosition({ durationSec: 120, positionSec: 42.5, mediaSession: mockSession }),
    true
  );
  assert.deepEqual(lastPositionState, { duration: 120, position: 42.5, playbackRate: 1 });

  clearMediaSession(mockSession);
  assert.equal(mockSession.playbackState, 'none');
  assert.equal(mockSession.metadata, null);
  assert.equal(handlers.get('play'), null);
  assert.equal(handlers.get('nexttrack'), null);
  assert.equal(handlers.get('seekto'), null);
});
