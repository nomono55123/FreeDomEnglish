import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_COLD_START_PREROLL_MS,
  AI_MID_STREAM_JUMP_PREROLL_MS,
  BILINGUAL_INTRA_GAP_MS,
  MP3_24KHZ_48KBPS_FRAME_BYTES,
  buildFullArticleMp3Track,
  buildKeepAliveWavDataUrl,
  buildSilentMp3Frames,
  computeEdgeMp3DurationMs,
  findSentenceIndexAtTimeMs,
  formatTrackTimeMmSs,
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

test('buildFullArticleMp3Track constructs single MP3 and accurate timeline for en_only, en_zh, and zh_en', () => {
  const makeEdgeFrames = (count: number, tag: number) => {
    const out = new Uint8Array(count * MP3_24KHZ_48KBPS_FRAME_BYTES);
    for (let i = 0; i < count; i += 1) {
      const off = i * MP3_24KHZ_48KBPS_FRAME_BYTES;
      out[off] = 0xff;
      out[off + 1] = 0xf3;
      out[off + 2] = 0x64;
      out[off + 3] = 0xc4;
      out[off + 5] = tag;
    }
    return out;
  };

  const en0 = makeEdgeFrames(10, 0x10); // 240ms
  const en1 = makeEdgeFrames(15, 0x11); // 360ms
  const zh0 = makeEdgeFrames(8, 0x20); // 192ms
  const zh1 = new Uint8Array(0); // empty translation fallback

  const trackEnZh = buildFullArticleMp3Track({
    mode: 'en_zh',
    enSegments: [en0, en1],
    zhSegments: [zh0, zh1],
    pauseGapMs: 900, // ceil(900/24)=38 frames = 912ms
    intraGapMs: 450, // ceil(450/24)=19 frames = 456ms
    preRollMs: 500, // ceil(500/24)=21 frames = 504ms
  });

  // Expected: 504ms preRoll + (240 + 456 + 192) speech0 + 912ms pauseGap + 360ms speech1 (no intraGap because zh1 empty)
  assert.equal(trackEnZh.preRollMs, 504);
  assert.equal(trackEnZh.sentenceTimeline.length, 2);
  assert.deepEqual(trackEnZh.sentenceTimeline[0], {
    index: 0,
    startMs: 0,
    seekMs: 504,
    speechEndMs: 504 + 240 + 456 + 192,
    endMs: 504 + 240 + 456 + 192 + 912,
  });
  assert.deepEqual(trackEnZh.sentenceTimeline[1], {
    index: 1,
    startMs: 2304,
    seekMs: 2304,
    speechEndMs: 2304 + 360,
    endMs: 2304 + 360,
  });
  assert.equal(trackEnZh.totalDurationMs, 2664);
  assert.equal(computeEdgeMp3DurationMs(trackEnZh.blob.size), 2664);

  assert.equal(findSentenceIndexAtTimeMs(trackEnZh.sentenceTimeline, 0), 0);
  assert.equal(findSentenceIndexAtTimeMs(trackEnZh.sentenceTimeline, 1600), 0);
  assert.equal(findSentenceIndexAtTimeMs(trackEnZh.sentenceTimeline, 2304), 1);
  assert.equal(findSentenceIndexAtTimeMs(trackEnZh.sentenceTimeline, 9999), 1);

  // Re-stitching in en_only mode omits zh and intraGap
  const trackEnOnly = buildFullArticleMp3Track({
    mode: 'en_only',
    enSegments: [en0, en1],
    zhSegments: [zh0, zh1],
    pauseGapMs: 900,
    preRollMs: 500,
  });
  assert.equal(trackEnOnly.totalDurationMs, 504 + 240 + 912 + 360);

  // zh_en ordering swaps sentence 0 speech length equivalently
  const trackZhEn = buildFullArticleMp3Track({
    mode: 'zh_en',
    enSegments: [en0, en1],
    zhSegments: [zh0, zh1],
    pauseGapMs: 900,
    intraGapMs: 450,
    preRollMs: 500,
  });
  assert.equal(trackZhEn.totalDurationMs, trackEnZh.totalDurationMs);

  assert.equal(formatTrackTimeMmSs(0), '00:00');
  assert.equal(formatTrackTimeMmSs(72_500), '01:12');
});
