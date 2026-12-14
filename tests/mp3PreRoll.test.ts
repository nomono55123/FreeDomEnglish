import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_COLD_START_PREROLL_MS,
  AI_MID_STREAM_JUMP_PREROLL_MS,
  BILINGUAL_INTRA_GAP_MS,
  MP3_24KHZ_48KBPS_FRAME_BYTES,
  buildKeepAliveWavDataUrl,
  buildSilentMp3Frames,
  isEdge24k48kMonoMp3,
  prependMp3SilenceFrames,
  prependMp3SilenceToBlob,
  stitchEdgeMp3BlobsWithSilence,
  stitchEdgeMp3BuffersWithSilence,
} from '../src/lib/mp3PreRoll.ts';

test('isEdge24k48kMonoMp3 detects Edge 24kHz 48kbps mono frames and rejects WAV', () => {
  const edgeFrame = new Uint8Array([0xff, 0xf3, 0x64, 0xc4, 0x00, 0x19]);
  assert.equal(isEdge24k48kMonoMp3(edgeFrame), true);

  const wavBytes = new TextEncoder().encode('RIFF....WAVE');
  assert.equal(isEdge24k48kMonoMp3(wavBytes), false);
});

test('buildSilentMp3Frames and prependMp3SilenceFrames build >= 500ms aligned 144-byte MPEG-2 frames', () => {
  const silent = buildSilentMp3Frames(AI_COLD_START_PREROLL_MS);
  assert.equal(silent.length, 21 * MP3_24KHZ_48KBPS_FRAME_BYTES); // 21 * 24ms = 504ms >= 500ms
  assert.equal(silent[0], 0xff);
  assert.equal(silent[1], 0xf3);
  assert.equal(silent[2], 0x64);
  assert.equal(silent[3], 0xc4);
  assert.equal(silent[MP3_24KHZ_48KBPS_FRAME_BYTES], 0xff);

  const sampleEdge = new Uint8Array(2 * MP3_24KHZ_48KBPS_FRAME_BYTES);
  sampleEdge.set([0xff, 0xf3, 0x64, 0xc4, 0xaa, 0xbb], 0);
  sampleEdge.set([0xff, 0xf3, 0x64, 0xc4, 0xcc, 0xdd], MP3_24KHZ_48KBPS_FRAME_BYTES);

  const merged = prependMp3SilenceFrames(sampleEdge, AI_MID_STREAM_JUMP_PREROLL_MS);
  assert.equal(merged.length, 4 * MP3_24KHZ_48KBPS_FRAME_BYTES + sampleEdge.length);
  assert.equal(merged[4 * MP3_24KHZ_48KBPS_FRAME_BYTES + 4], 0xaa);

  // Non-Edge binary (e.g. mock WAV) stays untouched
  const wavPayload = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x01, 0x02]);
  assert.equal(prependMp3SilenceFrames(wavPayload, AI_COLD_START_PREROLL_MS), wavPayload);
});

test('prependMp3SilenceToBlob prepends silent prefix to Edge MP3 Blob without mutating original', async () => {
  const payload = new Uint8Array(MP3_24KHZ_48KBPS_FRAME_BYTES);
  payload.set([0xff, 0xf3, 0x64, 0xc4, 0x11, 0x22], 0);
  const origBlob = new Blob([payload], { type: 'audio/mpeg' });

  const padded = await prependMp3SilenceToBlob(origBlob, AI_COLD_START_PREROLL_MS);
  assert.equal(origBlob.size, MP3_24KHZ_48KBPS_FRAME_BYTES);
  assert.equal(padded.size, 21 * MP3_24KHZ_48KBPS_FRAME_BYTES + MP3_24KHZ_48KBPS_FRAME_BYTES);
  assert.equal(padded.type, 'audio/mpeg');

  const wavBlob = new Blob([new TextEncoder().encode('RIFFxxxxWAVE')], { type: 'audio/wav' });
  const unchanged = await prependMp3SilenceToBlob(wavBlob, AI_COLD_START_PREROLL_MS);
  assert.equal(unchanged, wavBlob);
});

test('stitchEdgeMp3BuffersWithSilence & Blobs losslessly insert 450ms silent MP3 frames between parts', async () => {
  const part1 = new Uint8Array(MP3_24KHZ_48KBPS_FRAME_BYTES);
  part1.set([0xff, 0xf3, 0x64, 0xc4, 0x21, 0x22], 0);
  const part2 = new Uint8Array(MP3_24KHZ_48KBPS_FRAME_BYTES);
  part2.set([0xff, 0xf3, 0x64, 0xc4, 0x31, 0x32], 0);

  // 450ms / 24ms = ceil(18.75) = 19 frames
  const gapFrames = Math.ceil(BILINGUAL_INTRA_GAP_MS / 24);
  assert.equal(gapFrames, 19);

  const stitchedBuf = stitchEdgeMp3BuffersWithSilence([part1, part2], BILINGUAL_INTRA_GAP_MS);
  assert.equal(
    stitchedBuf.byteLength,
    part1.byteLength + gapFrames * MP3_24KHZ_48KBPS_FRAME_BYTES + part2.byteLength
  );
  assert.equal(stitchedBuf[4], 0x21);
  assert.equal(stitchedBuf[MP3_24KHZ_48KBPS_FRAME_BYTES + gapFrames * MP3_24KHZ_48KBPS_FRAME_BYTES + 4], 0x31);

  const blob1 = new Blob([part1], { type: 'audio/mpeg' });
  const blob2 = new Blob([part2], { type: 'audio/mpeg' });
  const stitchedBlob = await stitchEdgeMp3BlobsWithSilence([blob1, blob2], BILINGUAL_INTRA_GAP_MS);
  assert.equal(stitchedBlob.size, stitchedBuf.byteLength);
  assert.equal(stitchedBlob.type, 'audio/mpeg');

  // Single non-empty part returns unchanged without silent padding
  assert.equal(stitchEdgeMp3BuffersWithSilence([part1, new Uint8Array(0)]), part1);
  assert.equal(await stitchEdgeMp3BlobsWithSilence([blob1]), blob1);
});

test('buildKeepAliveWavDataUrl produces a 1s 8kHz 16-bit PCM WAV with continuous -75dB sine wave', () => {
  const uri = buildKeepAliveWavDataUrl();
  assert.ok(uri.startsWith('data:audio/wav;base64,'));
  const raw = Buffer.from(uri.slice('data:audio/wav;base64,'.length), 'base64');
  assert.equal(raw.toString('ascii', 0, 4), 'RIFF');
  assert.equal(raw.toString('ascii', 8, 12), 'WAVE');
  assert.equal(raw.length, 44 + 8000 * 2);
  // Zero start & smooth end-of-cycle so looping has zero boundary pop, with non-zero mid samples
  assert.equal(raw.readInt16LE(44), 0);
  assert.ok(Math.abs(raw.readInt16LE(44 + 50 * 2)) > 0);
  assert.ok(Math.abs(raw.readInt16LE(44 + 50 * 2)) <= 10);
});
