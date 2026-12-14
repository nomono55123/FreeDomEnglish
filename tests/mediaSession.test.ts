import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearMediaSession,
  syncMediaSession,
  type MediaSessionActionName,
  type MediaSessionLike,
} from '../src/lib/mediaSession.ts';

test('syncMediaSession registers lock-screen handlers, metadata, and playbackState and clears on deactivate', () => {
  const handlers = new Map<MediaSessionActionName, (() => void) | null>();
  const mockSession: MediaSessionLike = {
    metadata: null,
    playbackState: 'none',
    setActionHandler: (action, handler) => {
      handlers.set(action, handler);
    },
  };

  let plays = 0;
  let pauses = 0;
  let prevs = 0;
  let nexts = 0;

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

  assert.equal(plays, 1);
  assert.equal(pauses, 2); // pause + stop
  assert.equal(prevs, 1);
  assert.equal(nexts, 1);

  clearMediaSession(mockSession);
  assert.equal(mockSession.playbackState, 'none');
  assert.equal(mockSession.metadata, null);
  assert.equal(handlers.get('play'), null);
  assert.equal(handlers.get('nexttrack'), null);
});
