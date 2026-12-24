import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_EDGE_VOICES,
  EDGE_DEFAULT_VOICE,
  EDGE_MAX_TEXT_LENGTH,
  EDGE_TRUSTED_CLIENT_TOKEN,
  buildEdgeEndpointConfigs,
  buildMultiTtsCacheInput,
  buildSpeechConfigFrame,
  buildSsmlFrame,
  computeClockSkewSeconds,
  computeEdgeBatchShardCount,
  computeEdgeBatchTimeouts,
  concatAudioChunks,
  decodeTtsBatchPacket,
  encodeTtsBatchPacket,
  formatEdgeRatePercent,
  generateSecMsGecV2,
  normalizeBatchTtsRequest,
  normalizeTtsGapMs,
  normalizeTtsSegments,
  orderEdgeEndpointsForLang,
  parseEdgeBinaryAudioFrame,
  parseEdgeTextHeaders,
  sanitizeAllowedEdgeVoice,
  sanitizeTtsText,
  splitBatchItemsIntoShards,
} from '../src/lib/edgeTts.ts';

test('generateSecMsGecV2 produces valid <16hex>-<64hex> tokens consistent within 5-minute window', () => {
  const baseSec = 1_765_260_010; // arbitrary epoch inside a 5-min window
  const t1 = generateSecMsGecV2(EDGE_TRUSTED_CLIENT_TOKEN, baseSec, 0);
  const t2 = generateSecMsGecV2(EDGE_TRUSTED_CLIENT_TOKEN, baseSec + 30, 0);
  const tNextWindow = generateSecMsGecV2(EDGE_TRUSTED_CLIENT_TOKEN, baseSec + 300, 0);

  assert.match(t1, /^[0-9A-F]{16}-[0-9A-F]{64}$/);
  assert.equal(t1, t2);
  assert.notEqual(t1, tNextWindow);

  // Clock skew moves calculation into the target window identically
  const tWithSkew = generateSecMsGecV2(EDGE_TRUSTED_CLIENT_TOKEN, baseSec, 300);
  assert.equal(tWithSkew, tNextWindow);
});

test('computeClockSkewSeconds parses HTTP Date header and ignores invalid input', () => {
  const nowMs = Date.UTC(2026, 11, 9, 12, 0, 0);
  const skewed = computeClockSkewSeconds('Wed, 09 Dec 2026 12:06:00 GMT', nowMs);
  assert.equal(skewed, 360);
  assert.equal(computeClockSkewSeconds(null, nowMs), null);
  assert.equal(computeClockSkewSeconds('not-a-date', nowMs), null);
});

test('sanitizeAllowedEdgeVoice whitelists only curated AI neural voices', () => {
  assert.equal(Object.keys(ALLOWED_EDGE_VOICES).length, 6);
  assert.deepEqual(sanitizeAllowedEdgeVoice('en-GB-RyanNeural'), {
    shortName: 'en-GB-RyanNeural',
    xmlLang: 'en-GB',
  });
  assert.deepEqual(sanitizeAllowedEdgeVoice('zh-TW-YunJheNeural'), {
    shortName: 'zh-TW-YunJheNeural',
    xmlLang: 'zh-TW',
  });
  assert.deepEqual(sanitizeAllowedEdgeVoice('evil-ArbitraryVoice'), {
    shortName: EDGE_DEFAULT_VOICE,
    xmlLang: 'en-US',
  });
});

test('formatEdgeRatePercent converts multipliers and percentage strings with safe clamps', () => {
  assert.equal(formatEdgeRatePercent(0.75), '-25%');
  assert.equal(formatEdgeRatePercent(0.8), '-20%');
  assert.equal(formatEdgeRatePercent(1.0), '+0%');
  assert.equal(formatEdgeRatePercent(1.2), '+20%');
  assert.equal(formatEdgeRatePercent(0.2), '-50%');
  assert.equal(formatEdgeRatePercent(5.0), '+100%');
  assert.equal(formatEdgeRatePercent('-25%'), '-25%');
  assert.equal(formatEdgeRatePercent('invalid'), '+0%');
});

test('sanitizeTtsText & SSML builders escape XML and strip control characters', () => {
  const dirty = `A & B <test>\u0000\u0007 "quote" 'single'\nnext`;
  assert.equal(sanitizeTtsText(dirty), `A & B <test> "quote" 'single' next`);

  const longText = 'x'.repeat(EDGE_MAX_TEXT_LENGTH + 200);
  assert.equal(sanitizeTtsText(longText).length, EDGE_MAX_TEXT_LENGTH);

  const configFrame = buildSpeechConfigFrame();
  assert.ok(configFrame.includes('Path:speech.config'));
  assert.ok(configFrame.includes('audio-24khz-48kbitrate-mono-mp3'));

  const ssmlFrame = buildSsmlFrame({
    requestId: 'req123',
    voiceShortName: 'en-GB-SoniaNeural',
    xmlLang: 'en-GB',
    ratePercent: '-25%',
    text: 'Tom & Jerry <3',
  });
  assert.ok(ssmlFrame.includes("xml:lang='en-GB'"));
  assert.ok(
    ssmlFrame.includes("name='Microsoft Server Speech Text to Speech Voice (en-GB, SoniaNeural)'")
  );
  assert.ok(ssmlFrame.includes("rate='-25%'"));
  assert.ok(ssmlFrame.includes('Tom &amp; Jerry &lt;3'));
});

test('binary Edge WebSocket frame parser and chunk concatenation extract MP3 audio bytes', () => {
  const hdr = new TextEncoder().encode('X-RequestId:abc\r\nContent-Type:audio/mpeg\r\nPath:audio\r\n');
  const body1 = new Uint8Array([0xff, 0xfb, 0x90, 0x00]);
  const frame = new Uint8Array(2 + hdr.length + body1.length);
  frame[0] = (hdr.length >> 8) & 0xff;
  frame[1] = hdr.length & 0xff;
  frame.set(hdr, 2);
  frame.set(body1, 2 + hdr.length);

  const parsed = parseEdgeBinaryAudioFrame(frame);
  assert.equal(parsed.headers.Path, 'audio');
  assert.equal(parsed.headers['Content-Type'], 'audio/mpeg');
  assert.deepEqual(Array.from(parsed.body), [0xff, 0xfb, 0x90, 0x00]);

  const body2 = new Uint8Array([0x01, 0x02]);
  assert.deepEqual(Array.from(concatAudioChunks([parsed.body, body2])), [0xff, 0xfb, 0x90, 0x00, 0x01, 0x02]);

  const textHdrs = parseEdgeTextHeaders('X-RequestId:r1\r\nPath:turn.end\r\n\r\n{}');
  assert.equal(textHdrs.Path, 'turn.end');
});

test('buildEdgeEndpointConfigs & orderEdgeEndpointsForLang optimize zh-TW routing', () => {
  const configs = buildEdgeEndpointConfigs({
    secMsGec: 'DEAD-BEEF',
    connectionId: 'CONN1',
    muid: 'MUID1',
  });
  assert.equal(configs.length, 2);
  assert.ok(configs[0].fetchUrl.startsWith('https://speech.platform.bing.com/'));
  assert.ok(configs[0].fetchUrl.includes('Sec-MS-GEC-Version=2-143.0.3650.75'));
  assert.ok(configs[1].fetchUrl.startsWith('https://api.msedgeservices.com/'));
  assert.ok(configs[1].fetchUrl.includes('Ocp-Apim-Subscription-Key='));
  assert.ok(configs[1].fetchUrl.includes('Sec-MS-GEC-Version=2-155.0.4283.45'));
  assert.equal(configs[0].headers.Cookie, 'muid=MUID1;');

  const zhOrder = orderEdgeEndpointsForLang(configs, 'zh-TW');
  assert.deepEqual(
    zhOrder.map((c) => c.id),
    ['secondary_msedgeservices', 'primary_readaloud']
  );

  const enOrder = orderEdgeEndpointsForLang(configs, 'en-GB');
  assert.deepEqual(
    enOrder.map((c) => c.id),
    ['secondary_msedgeservices', 'primary_readaloud']
  );
});

test('normalizeTtsSegments & buildMultiTtsCacheInput sanitize and canonicalize bilingual pairs', () => {
  assert.equal(normalizeTtsGapMs(undefined), 450);
  assert.equal(normalizeTtsGapMs(9000), 2000);
  assert.equal(normalizeTtsGapMs(-50), 0);

  const segs = normalizeTtsSegments([
    { text: '  Hello world  ', voice: 'en-GB-RyanNeural', rate: 0.85 },
    { text: '', voice: 'zh-TW-YunJheNeural', rate: 1.5 },
    { text: '你好世界', voice: 'zh-TW-YunJheNeural', rate: 1.5 },
    { text: 'ignored third', voice: 'en-US-AvaMultilingualNeural', rate: 1.0 },
  ]);
  assert.equal(segs.length, 2);
  assert.equal(segs[0].singleCacheInput, 'en-GB-RyanNeural::-15%::Hello world');
  assert.equal(segs[1].singleCacheInput, 'zh-TW-YunJheNeural::+50%::你好世界');

  assert.equal(
    buildMultiTtsCacheInput(segs, 450),
    'multi::450::en-GB-RyanNeural::-15%::Hello world||zh-TW-YunJheNeural::+50%::你好世界'
  );
  assert.equal(buildMultiTtsCacheInput([segs[0]], 450), 'en-GB-RyanNeural::-15%::Hello world');
});

test('encodeTtsBatchPacket & decodeTtsBatchPacket round-trip segments including empty slots', () => {
  const s1 = new Uint8Array([0xff, 0xf3, 0x64, 0xc4, 0x11]);
  const s2 = new Uint8Array(0);
  const s3 = new Uint8Array([0xff, 0xf3, 0x64, 0xc4, 0x22, 0x33]);

  const packed = encodeTtsBatchPacket([s1, s2, s3]);
  assert.equal(String.fromCharCode(packed[0], packed[1], packed[2], packed[3]), 'ETB1');

  const unpacked = decodeTtsBatchPacket(packed);
  assert.equal(unpacked.length, 3);
  assert.deepEqual(Array.from(unpacked[0]), Array.from(s1));
  assert.equal(unpacked[1].byteLength, 0);
  assert.deepEqual(Array.from(unpacked[2]), Array.from(s3));

  assert.throws(() => decodeTtsBatchPacket(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])));
});

test('normalizeBatchTtsRequest & computeEdgeBatchTimeouts preserve indices and scale timeouts', () => {
  assert.equal(normalizeBatchTtsRequest(null), null);
  assert.equal(normalizeBatchTtsRequest({ sentences: ['', '   '] }), null);

  const longSentence = 'a'.repeat(2000);
  const req = normalizeBatchTtsRequest({
    sentences: ['First sentence.', '', longSentence],
    voice: 'zh-TW-YunJheNeural',
    rate: 1.5,
  });
  assert.ok(req !== null);
  assert.equal(req.shortName, 'zh-TW-YunJheNeural');
  assert.equal(req.xmlLang, 'zh-TW');
  assert.equal(req.ratePercent, '+50%');
  assert.equal(req.sentences.length, 3);
  assert.equal(req.sentences[1], '');
  assert.equal(req.sentences[2].length, 2000);

  const tShort = computeEdgeBatchTimeouts(3, 120);
  const tLong = computeEdgeBatchTimeouts(40, 4000);
  assert.ok(tShort.totalMs >= 10_000);
  assert.ok(tLong.totalMs > tShort.totalMs);
  assert.ok(tLong.totalMs <= 26_000);
});

test('computeEdgeBatchShardCount & splitBatchItemsIntoShards balance parallel WebSocket shards', () => {
  assert.equal(computeEdgeBatchShardCount(1), 1);
  assert.equal(computeEdgeBatchShardCount(7), 1);
  assert.equal(computeEdgeBatchShardCount(8), 2);
  assert.equal(computeEdgeBatchShardCount(21), 2);
  assert.equal(computeEdgeBatchShardCount(22), 3);
  assert.equal(computeEdgeBatchShardCount(40), 3);

  const items = Array.from({ length: 10 }, (_, idx) => ({ index: idx, text: `item-${idx}` }));
  const shards = splitBatchItemsIntoShards(items, 3);
  assert.equal(shards.length, 3);
  assert.deepEqual(
    shards.map((s) => s.length),
    [4, 3, 3]
  );
  const flatIndices = shards.flatMap((s) => s.map((item) => item.index)).sort((a, b) => a - b);
  assert.deepEqual(
    flatIndices,
    items.map((i) => i.index)
  );

  const longSsml = buildSsmlFrame({
    requestId: 'r-long',
    voiceShortName: 'en-GB-RyanNeural',
    xmlLang: 'en-GB',
    ratePercent: '+0%',
    text: 'a'.repeat(2200),
    maxLength: 4000,
  });
  assert.ok(longSsml.includes('a'.repeat(2200)));
});

