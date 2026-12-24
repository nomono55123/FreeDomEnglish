// Microsoft Edge Neural TTS 協議與 Sec-MS-GEC v2 權杖實作（支援 Cloudflare Workers 與 Node.js）

export const EDGE_TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
export const EDGE_ORIGIN = 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold';
export const EDGE_AUDIO_FORMAT = 'audio-24khz-48kbitrate-mono-mp3';
export const EDGE_DEFAULT_VOICE = 'en-US-AvaMultilingualNeural';
export const EDGE_MAX_TEXT_LENGTH = 1500;

export const EDGE_CHROMIUM_V143 = '143.0.3650.75';
export const EDGE_CHROMIUM_V155 = '155.0.4283.45';

const WIN_EPOCH_SECONDS = 11644473600;
const TOKEN_WINDOW_SECONDS = 300;

// FIPS 180-4 SHA-256 初始值
const SHA256_INITIAL = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

// 第一個 57-byte 固定前綴在經過第 0-13 輪壓縮後的狀態與訊息排程貢獻
const SHA256_PREFIX_STATE = [
  0xfd9fbea2, 0x91243ce7, 0xbe499094, 0xcd2e1e0a,
  0x6c006f49, 0x04bd35ab, 0xfeb0a7e4, 0x03effbd2,
];
const SHA256_PREFIX_SCHEDULE = [
  0xeb24bf9e, 0x1558691f, 0xa0c09ee2, 0x0cfa32ba,
  0xa622ee8c, 0xd1dd9491, 0xc0dd25a0, 0xf9e70ab6,
  0xf0c31573, 0x7058ce4e, 0x7188e606, 0x00e5ab33,
  0xd258b060, 0x72766564,
];
const SHA256_ROUND_CONSTANTS = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
const SHA256_ROUND_14_ADJUSTMENT = 0xc9dc06a7;
const SHA256_PREFIX_BLOCK_CONSTANTS = SHA256_ROUND_CONSTANTS.map((constant, index) =>
  index === 14 ? SHA256_ROUND_14_ADJUSTMENT : constant
);
const SHA256_SIGMA0_ADJUSTMENT = 0x059c0b80;
const SHA256_SIGMA1_ADJUSTMENT = 0x000b92c0;

const CS64_COEFFICIENTS: ReadonlyArray<readonly [number, number]> = [
  [0xe82e91b1, 0xb32700d0],
  [0x44de24c6, 0x88dff51d],
  [0x3beb65bc, 0x29514038],
  [0xc89c5933, 0xb328cbdf],
  [0x8d1ec211, 0xd405b4d5],
  [0x314ef5d5, 0x26e55f3c],
  [0xe92491b1, 0x607801c6],
  [0xf0a5b9d5, 0x82b2c1fb],
  [0x06064cf3, 0xfa51a3da],
  [0xda79fa60, 0x207cc464],
  [0xbed20560, 0x3c3c74f3],
  [0x89f9c9f8, 0xd2d14b61],
  [0x35fa38c6, 0xbb04a2c1],
  [0xcb49e3c6, 0xc5626167],
];
const CS64_FACTOR = 0x82893933;
const CS64_ADJUSTMENT0 = 0xf2f90b1a;
const CS64_ADJUSTMENT1 = 0x0b1a0000;

function rotr(value: number, bits: number): number {
  return ((value >>> bits) | (value << (32 - bits))) >>> 0;
}

function rol16(value: number): number {
  return ((value << 16) | (value >>> 16)) >>> 0;
}

function sigma0(value: number): number {
  return (rotr(value, 7) ^ rotr(value, 18) ^ (value >>> 3)) >>> 0;
}

function sigma1(value: number): number {
  return (rotr(value, 17) ^ rotr(value, 19) ^ (value >>> 10)) >>> 0;
}

function expandSchedule(words: number[], firstWord = 16): void {
  for (let index = firstWord; index < 64; index += 1) {
    words[index] =
      (sigma1(words[index - 2]) +
        words[index - 7] +
        sigma0(words[index - 15]) +
        words[index - 16]) >>>
      0;
  }
}

function compress(state: readonly number[], words: readonly number[], firstRound = 0): number[] {
  const constants = firstRound === 14 ? SHA256_PREFIX_BLOCK_CONSTANTS : SHA256_ROUND_CONSTANTS;
  let [a, b, c, d, e, f, g, h] = state;

  for (let index = firstRound; index < 64; index += 1) {
    const t1 =
      (h +
        (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) +
        (g ^ (e & (f ^ g))) +
        constants[index] +
        words[index]) >>>
      0;
    const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) | (c & (a | b)))) >>> 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) >>> 0;
  }

  return [a, b, c, d, e, f, g, h];
}

function prefixBlockState(payload: Uint8Array): number[] {
  const words = new Array<number>(14).fill(0);
  words.push((payload[0] << 16) | (payload[1] << 8) | payload[2]);
  words.push(((payload[3] << 24) | (payload[4] << 16) | (payload[5] << 8) | payload[6]) >>> 0);

  for (let index = 16; index < 30; index += 1) {
    let value =
      SHA256_PREFIX_SCHEDULE[index - 16] +
      (index === 16
        ? (sigma1(words[14]) ^ SHA256_SIGMA1_ADJUSTMENT) >>> 0
        : sigma1(words[index - 2]));
    if (index >= 21) {
      value += words[index - 7];
    }
    if (index === 29) {
      value += (sigma0(words[14]) ^ SHA256_SIGMA0_ADJUSTMENT) >>> 0;
    }
    words.push(value >>> 0);
  }

  words.push(
    (sigma1(words[28]) +
      words[23] +
      sigma0(words[15]) +
      words[14] +
      SHA256_ROUND_14_ADJUSTMENT -
      SHA256_ROUND_CONSTANTS[14]) >>>
      0
  );
  expandSchedule(words, 31);

  const working = compress(SHA256_PREFIX_STATE, words, 14);
  return SHA256_INITIAL.map((value, index) => (value + working[index]) >>> 0);
}

function sha256Digest(payload: Uint8Array): Uint8Array {
  if (payload.length < 7) {
    throw new Error('Sec-MS-GEC payload must contain at least seven bytes');
  }

  const messageLength = 57 + payload.length;
  const zeroPadding = (((55 - messageLength) % 64) + 64) % 64;
  const tail = new Uint8Array(payload.length - 7 + 1 + zeroPadding + 8);
  tail.set(payload.subarray(7));
  tail[payload.length - 7] = 0x80;

  const tailView = new DataView(tail.buffer);
  const bitLength = messageLength * 8;
  tailView.setUint32(tail.length - 8, Math.floor(bitLength / 2 ** 32));
  tailView.setUint32(tail.length - 4, bitLength >>> 0);

  let state = prefixBlockState(payload);
  for (let offset = 0; offset < tail.length; offset += 64) {
    const words: number[] = [];
    for (let index = 0; index < 16; index += 1) {
      words.push(tailView.getUint32(offset + index * 4));
    }
    expandSchedule(words);

    const working = compress(state, words);
    state = state.map((value, index) => (value + working[index]) >>> 0);
  }

  const digest = new Uint8Array(32);
  const digestView = new DataView(digest.buffer);
  state.forEach((value, index) => digestView.setUint32(index * 4, value));
  return digest;
}

function cs64Words(payload: Uint8Array): number[] {
  const byteLength = Math.ceil((payload.length + 1) / 8) * 8;
  const bytes = new Uint8Array(byteLength);
  bytes.set(payload, 1);

  const view = new DataView(bytes.buffer);
  const words: number[] = [];
  for (let offset = 0; offset < byteLength; offset += 4) {
    words.push(view.getUint32(offset, true));
  }
  return words;
}

function cs64Digest(payload: Uint8Array, digest: Uint8Array): [number, number] {
  const digestView = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
  const keyA = (digestView.getUint32(0, true) | 1) >>> 0;
  const keyB = (digestView.getUint32(4, true) | 1) >>> 0;
  const factors = [Math.imul(keyA, CS64_FACTOR) >>> 0, Math.imul(keyB, CS64_FACTOR) >>> 0];

  const terms = CS64_COEFFICIENTS.map(
    ([coefficient], index) => Math.imul(coefficient, factors[index % 2]) >>> 0
  );
  const offsets = CS64_COEFFICIENTS.map(([, offset]) => offset);
  cs64Words(payload).forEach((word, index) => {
    const even = index % 2 === 0;
    let term = Math.imul(word, even ? keyA : keyB);
    let offset = Math.imul(rol16(word), even ? 0xef0569fb : 0xc31713db);
    if (index === 0) {
      term += Math.imul(CS64_ADJUSTMENT0, factors[0]);
      offset += CS64_ADJUSTMENT1;
    }
    terms.push(term >>> 0);
    offsets.push(offset >>> 0);
  });

  let swapAcc = 0;
  let swapLast = 0;
  let state = 0;
  let acc = 0;
  for (let index = 0; index < terms.length; index += 2) {
    const x = terms[index];
    const y = terms[index + 1];

    let q = Math.imul(rol16((offsets[index] + x) >>> 0), 0x76f50f34) >>> 0;
    swapAcc = (swapAcc + Math.imul(rol16(q), 0xc3efea97) + q) >>> 0;
    q = Math.imul(rol16((offsets[index + 1] + y) >>> 0), 0x1881ce3c) >>> 0;
    swapLast = (Math.imul(rol16(q), 0x35bd1ec9) + q) >>> 0;
    swapAcc = (swapAcc + swapLast) >>> 0;

    state = (Math.imul(state, keyA) + x) >>> 0;
    state = Math.imul(rol16(state), 0xcf98b111) >>> 0;
    state = Math.imul(rol16(state), 0x87085b9f) >>> 0;
    state = Math.imul(rol16(state), 0x12ceb96d) >>> 0;
    state = Math.imul(rol16(state), 0x257e1d83) >>> 0;
    acc = (acc + state) >>> 0;

    let t = (Math.imul(state, keyB) + y) >>> 0;
    t = Math.imul(rol16(t), 0xa27416f5) >>> 0;
    t = Math.imul(rol16(t), 0xd38396ff) >>> 0;
    t = Math.imul(rol16(t), 0x7c932b89) >>> 0;
    state = Math.imul(rol16(t), 0xbfa49f69) >>> 0;
    acc = (acc + state) >>> 0;
  }

  return [(swapLast ^ state) >>> 0, (swapAcc ^ acc) >>> 0];
}

function toUpperHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

export function hashSecMsGecPayload(payload: string): string {
  const bytes = new TextEncoder().encode(payload);
  const digest = sha256Digest(bytes);
  const checksum = new Uint8Array(8);
  const checksumView = new DataView(checksum.buffer);
  cs64Digest(bytes, digest).forEach((word, index) =>
    checksumView.setUint32(index * 4, word, true)
  );
  return `${toUpperHex(checksum)}-${toUpperHex(digest)}`;
}

export function generateSecMsGecV2(
  trustedClientToken = EDGE_TRUSTED_CLIENT_TOKEN,
  unixSeconds = Date.now() / 1000,
  clockSkewSeconds = 0
): string {
  let ticks = unixSeconds + clockSkewSeconds + WIN_EPOCH_SECONDS;
  ticks -= ticks % TOKEN_WINDOW_SECONDS;
  ticks *= 1e7;
  return hashSecMsGecPayload(`${ticks.toFixed(0)}${trustedClientToken}`);
}

export function computeClockSkewSeconds(serverDateHeader: string | null, nowMs = Date.now()): number | null {
  if (!serverDateHeader) return null;
  const parsedMs = Date.parse(serverDateHeader);
  if (!Number.isFinite(parsedMs)) return null;
  return (parsedMs - nowMs) / 1000;
}

export const ALLOWED_EDGE_VOICES: Readonly<Record<string, string>> = {
  'en-US-AvaMultilingualNeural': 'en-US',
  'en-US-AndrewMultilingualNeural': 'en-US',
  'en-GB-SoniaNeural': 'en-GB',
  'en-GB-RyanNeural': 'en-GB',
  'zh-TW-HsiaoChenNeural': 'zh-TW',
  'zh-TW-YunJheNeural': 'zh-TW',
};

export function sanitizeAllowedEdgeVoice(rawVoice: string | null | undefined): {
  shortName: string;
  xmlLang: string;
} {
  const candidate = (rawVoice || '').trim();
  if (candidate && candidate in ALLOWED_EDGE_VOICES) {
    return { shortName: candidate, xmlLang: ALLOWED_EDGE_VOICES[candidate] };
  }
  return { shortName: EDGE_DEFAULT_VOICE, xmlLang: 'en-US' };
}

export function formatEdgeRatePercent(rawRate: string | number | null | undefined): string {
  if (typeof rawRate === 'string') {
    const trimmed = rawRate.trim();
    const pctMatch = /^([+-]?\d{1,3})%$/.exec(trimmed);
    if (pctMatch) {
      const clampedPct = Math.max(-50, Math.min(100, Number(pctMatch[1])));
      return `${clampedPct >= 0 ? '+' : ''}${clampedPct}%`;
    }
    const num = Number(trimmed);
    if (Number.isFinite(num) && num > 0) {
      return formatEdgeRatePercent(num);
    }
    return '+0%';
  }

  if (typeof rawRate === 'number' && Number.isFinite(rawRate) && rawRate > 0) {
    const clampedRate = Math.max(0.5, Math.min(2.0, rawRate));
    const pct = Math.round((clampedRate - 1) * 100);
    return `${pct >= 0 ? '+' : ''}${pct}%`;
  }

  return '+0%';
}

export function sanitizeTtsText(rawText: string, maxLength = EDGE_MAX_TEXT_LENGTH): string {
  let cleaned = '';
  for (let i = 0; i < rawText.length; i += 1) {
    const code = rawText.charCodeAt(i);
    if (
      (code >= 0 && code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      (code >= 0x7f && code <= 0x9f)
    ) {
      cleaned += ' ';
    } else {
      cleaned += rawText[i];
    }
  }
  return cleaned.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

export function escapeXmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function normalizeMicrosoftVoiceName(shortName: string): string {
  const shortMatch = /^([a-z]{2,})-([A-Z]{2,})-(.+Neural)$/.exec(shortName.trim());
  if (!shortMatch) return shortName.trim();
  const [, lang, region, name] = shortMatch;
  return `Microsoft Server Speech Text to Speech Voice (${lang}-${region}, ${name})`;
}

export function edgeTimestamp(): string {
  return new Date().toISOString().replace(/[-:.]/g, '').slice(0, -1);
}

export function buildSpeechConfigFrame(): string {
  return (
    `X-Timestamp:${edgeTimestamp()}\r\n` +
    'Content-Type:application/json; charset=utf-8\r\n' +
    'Path:speech.config\r\n\r\n' +
    `{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"${EDGE_AUDIO_FORMAT}"}}}}\r\n`
  );
}

export function buildSsmlFrame(options: {
  requestId: string;
  voiceShortName: string;
  xmlLang: string;
  ratePercent: string;
  text: string;
  maxLength?: number;
}): string {
  const fullVoice = normalizeMicrosoftVoiceName(options.voiceShortName);
  const safeText = escapeXmlText(sanitizeTtsText(options.text, options.maxLength ?? EDGE_MAX_TEXT_LENGTH));
  const ssml =
    `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${options.xmlLang}'>` +
    `<voice name='${fullVoice}'><prosody pitch='+0Hz' rate='${options.ratePercent}' volume='+0%'>${safeText}</prosody></voice></speak>`;

  return (
    `X-RequestId:${options.requestId}\r\n` +
    'Content-Type:application/ssml+xml\r\n' +
    `X-Timestamp:${edgeTimestamp()}Z\r\n` +
    'Path:ssml\r\n\r\n' +
    ssml
  );
}

export function parseEdgeTextHeaders(message: string): Record<string, string> {
  const separator = message.indexOf('\r\n\r\n');
  const headerText = separator >= 0 ? message.slice(0, separator) : message;
  const headers: Record<string, string> = {};
  for (const line of headerText.split('\r\n')) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    headers[line.slice(0, colon)] = line.slice(colon + 1).trim();
  }
  return headers;
}

export function parseEdgeBinaryAudioFrame(data: Uint8Array): {
  headers: Record<string, string>;
  body: Uint8Array;
} {
  if (data.length < 2) {
    throw new Error('Binary websocket frame missing header length');
  }
  const headerLength = (data[0] << 8) | data[1];
  if (data.length < 2 + headerLength) {
    throw new Error('Binary websocket frame truncated');
  }
  const headerText = new TextDecoder().decode(data.slice(2, 2 + headerLength));
  const headers: Record<string, string> = {};
  for (const line of headerText.split('\r\n')) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    headers[line.slice(0, colon)] = line.slice(colon + 1).trim();
  }
  return {
    headers,
    body: data.slice(2 + headerLength),
  };
}

export function concatAudioChunks(chunks: readonly Uint8Array[]): Uint8Array {
  let totalLength = 0;
  for (const c of chunks) totalLength += c.byteLength;
  const merged = new Uint8Array(totalLength);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return merged;
}

export interface EdgeEndpointConfig {
  id: 'primary_readaloud' | 'secondary_msedgeservices';
  fetchUrl: string;
  headers: Record<string, string>;
}

export function buildEdgeEndpointConfigs(options: {
  secMsGec: string;
  connectionId: string;
  muid: string;
}): EdgeEndpointConfig[] {
  const primaryUrl = new URL('https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1');
  primaryUrl.searchParams.set('TrustedClientToken', EDGE_TRUSTED_CLIENT_TOKEN);
  primaryUrl.searchParams.set('Sec-MS-GEC', options.secMsGec);
  primaryUrl.searchParams.set('Sec-MS-GEC-Version', `2-${EDGE_CHROMIUM_V143}`);
  primaryUrl.searchParams.set('ConnectionId', options.connectionId);

  const secondaryUrl = new URL('https://api.msedgeservices.com/tts/cognitiveservices/websocket/v1');
  secondaryUrl.searchParams.set('Ocp-Apim-Subscription-Key', EDGE_TRUSTED_CLIENT_TOKEN);
  secondaryUrl.searchParams.set('Sec-MS-GEC', options.secMsGec);
  secondaryUrl.searchParams.set('Sec-MS-GEC-Version', `2-${EDGE_CHROMIUM_V155}`);
  secondaryUrl.searchParams.set('ConnectionId', options.connectionId);

  const makeHeaders = (chromiumFull: string): Record<string, string> => {
    const major = chromiumFull.split('.')[0];
    return {
      'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36 Edg/${major}.0.0.0`,
      Origin: EDGE_ORIGIN,
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept-Encoding': 'gzip, deflate, br, zstd',
      Pragma: 'no-cache',
      'Cache-Control': 'no-cache',
      'Sec-WebSocket-Version': '13',
      Upgrade: 'websocket',
      Cookie: `muid=${options.muid};`,
    };
  };

  return [
    {
      id: 'primary_readaloud',
      fetchUrl: primaryUrl.toString(),
      headers: makeHeaders(EDGE_CHROMIUM_V143),
    },
    {
      id: 'secondary_msedgeservices',
      fetchUrl: secondaryUrl.toString(),
      headers: makeHeaders(EDGE_CHROMIUM_V155),
    },
  ];
}

export const EDGE_MULTI_GAP_DEFAULT_MS = 450;
export const EDGE_MULTI_GAP_MAX_MS = 2000;
export const EDGE_MAX_SEGMENTS = 2;

export interface TtsSegmentInput {
  text?: unknown;
  voice?: unknown;
  rate?: unknown;
}

export interface NormalizedTtsSegment {
  cleanText: string;
  shortName: string;
  xmlLang: string;
  ratePercent: string;
  singleCacheInput: string;
}

export function normalizeTtsGapMs(rawGap: unknown): number {
  const num =
    typeof rawGap === 'number'
      ? rawGap
      : typeof rawGap === 'string' && rawGap.trim().length > 0
      ? Number(rawGap)
      : NaN;
  if (!Number.isFinite(num)) return EDGE_MULTI_GAP_DEFAULT_MS;
  return Math.max(0, Math.min(EDGE_MULTI_GAP_MAX_MS, Math.round(num)));
}

export function normalizeTtsSegments(rawSegments: unknown): NormalizedTtsSegment[] {
  if (!Array.isArray(rawSegments)) return [];
  const out: NormalizedTtsSegment[] = [];
  for (const item of rawSegments) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as TtsSegmentInput;
    const rawText = typeof raw.text === 'string' ? raw.text : '';
    const cleanText = sanitizeTtsText(rawText);
    if (!cleanText) continue;
    const rawVoice = typeof raw.voice === 'string' ? raw.voice : '';
    const { shortName, xmlLang } = sanitizeAllowedEdgeVoice(rawVoice);
    const rawRate =
      typeof raw.rate === 'string' || typeof raw.rate === 'number' ? raw.rate : '+0%';
    const ratePercent = formatEdgeRatePercent(rawRate);
    out.push({
      cleanText,
      shortName,
      xmlLang,
      ratePercent,
      singleCacheInput: `${shortName}::${ratePercent}::${cleanText}`,
    });
    if (out.length >= EDGE_MAX_SEGMENTS) break;
  }
  return out;
}

export function buildMultiTtsCacheInput(
  segments: readonly NormalizedTtsSegment[],
  gapMs: number
): string {
  const cleanGap = normalizeTtsGapMs(gapMs);
  if (segments.length === 1) return segments[0].singleCacheInput;
  return `multi::${cleanGap}::${segments.map((s) => s.singleCacheInput).join('||')}`;
}

export function orderEdgeEndpointsForLang(
  endpoints: readonly EdgeEndpointConfig[],
  xmlLang: string
): EdgeEndpointConfig[] {
  if (xmlLang.toLowerCase().startsWith('zh')) {
    const secondary = endpoints.filter((e) => e.id === 'secondary_msedgeservices');
    const rest = endpoints.filter((e) => e.id !== 'secondary_msedgeservices');
    return [...secondary, ...rest];
  }
  return [...endpoints];
}

export const EDGE_BATCH_MAX_ITEMS = 80;
export const EDGE_BATCH_SENTENCE_MAX_LENGTH = 4000;
export const EDGE_BATCH_WINDOW_SIZE = 8;
export const EDGE_BATCH_SHARD_THRESHOLD = 8;
export const EDGE_BATCH_MAX_SHARDS = 3;

export function computeEdgeBatchShardCount(itemCount: number): number {
  if (!Number.isFinite(itemCount) || itemCount < EDGE_BATCH_SHARD_THRESHOLD) {
    return 1;
  }
  if (itemCount >= 22) {
    return Math.min(EDGE_BATCH_MAX_SHARDS, itemCount);
  }
  return Math.min(2, itemCount);
}

export function splitBatchItemsIntoShards<T>(
  items: readonly T[],
  maxShards = EDGE_BATCH_MAX_SHARDS
): T[][] {
  if (items.length === 0) return [];
  const shardCount = Math.max(1, Math.min(maxShards, items.length));
  if (shardCount === 1) return [[...items]];
  const shards: T[][] = Array.from({ length: shardCount }, () => []);
  for (let i = 0; i < items.length; i += 1) {
    shards[i % shardCount].push(items[i]);
  }
  return shards.filter((s) => s.length > 0);
}

const ETB1_MAGIC_0 = 0x45; // 'E'
const ETB1_MAGIC_1 = 0x54; // 'T'
const ETB1_MAGIC_2 = 0x42; // 'B'
const ETB1_MAGIC_3 = 0x31; // '1'

/**
 * 編碼單語全文批次封包：[4B 'ETB1'][4B count][count * 4B byteLengths][concatenated MP3 bytes]
 */
export function encodeTtsBatchPacket(segments: readonly Uint8Array[]): Uint8Array {
  const count = segments.length;
  const headerBytes = 8 + count * 4;
  let audioBytes = 0;
  for (const seg of segments) {
    audioBytes += seg.byteLength;
  }
  const out = new Uint8Array(headerBytes + audioBytes);
  out[0] = ETB1_MAGIC_0;
  out[1] = ETB1_MAGIC_1;
  out[2] = ETB1_MAGIC_2;
  out[3] = ETB1_MAGIC_3;
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(4, count, true);

  let dataOffset = headerBytes;
  for (let i = 0; i < count; i += 1) {
    const seg = segments[i];
    view.setUint32(8 + i * 4, seg.byteLength, true);
    if (seg.byteLength > 0) {
      out.set(seg, dataOffset);
      dataOffset += seg.byteLength;
    }
  }
  return out;
}

export function decodeTtsBatchPacket(packet: Uint8Array): Uint8Array[] {
  if (packet.byteLength < 8) {
    throw new Error('TTS batch packet too short');
  }
  if (
    packet[0] !== ETB1_MAGIC_0 ||
    packet[1] !== ETB1_MAGIC_1 ||
    packet[2] !== ETB1_MAGIC_2 ||
    packet[3] !== ETB1_MAGIC_3
  ) {
    throw new Error('Invalid TTS batch packet header');
  }
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  const count = view.getUint32(4, true);
  if (count > EDGE_BATCH_MAX_ITEMS) {
    throw new Error(`TTS batch count exceeds limit: ${count}`);
  }
  const headerBytes = 8 + count * 4;
  if (packet.byteLength < headerBytes) {
    throw new Error('TTS batch packet header truncated');
  }
  const segments: Uint8Array[] = [];
  let dataOffset = headerBytes;
  for (let i = 0; i < count; i += 1) {
    const len = view.getUint32(8 + i * 4, true);
    if (dataOffset + len > packet.byteLength) {
      throw new Error('TTS batch segment truncated');
    }
    segments.push(packet.slice(dataOffset, dataOffset + len));
    dataOffset += len;
  }
  return segments;
}

export interface NormalizedBatchTtsRequest {
  shortName: string;
  xmlLang: string;
  ratePercent: string;
  sentences: string[];
  totalChars: number;
  cacheInput: string;
}

export function normalizeBatchTtsRequest(raw: unknown): NormalizedBatchTtsRequest | null {
  if (!raw || typeof raw !== 'object') return null;
  const body = raw as {
    sentences?: unknown;
    voice?: unknown;
    rate?: unknown;
  };
  if (!Array.isArray(body.sentences) || body.sentences.length === 0) {
    return null;
  }
  const limited = body.sentences.slice(0, EDGE_BATCH_MAX_ITEMS);
  const sentences = limited.map((item) =>
    typeof item === 'string' ? sanitizeTtsText(item, EDGE_BATCH_SENTENCE_MAX_LENGTH) : ''
  );
  const nonEmptyCount = sentences.filter((s) => s.length > 0).length;
  if (nonEmptyCount === 0) return null;

  const rawVoice = typeof body.voice === 'string' ? body.voice : '';
  const { shortName, xmlLang } = sanitizeAllowedEdgeVoice(rawVoice);
  const rawRate =
    typeof body.rate === 'string' || typeof body.rate === 'number' ? body.rate : '+0%';
  const ratePercent = formatEdgeRatePercent(rawRate);
  const totalChars = sentences.reduce((sum, s) => sum + s.length, 0);
  const cacheInput = `batch::v1::${shortName}::${ratePercent}::${sentences.length}::${sentences.join('\u001f')}`;

  return {
    shortName,
    xmlLang,
    ratePercent,
    sentences,
    totalChars,
    cacheInput,
  };
}

export function computeEdgeBatchTimeouts(
  itemCount: number,
  totalChars: number
): { handshakeMs: number; idleMs: number; totalMs: number } {
  const safeCount = Math.max(1, itemCount);
  const safeChars = Math.max(0, totalChars);
  return {
    handshakeMs: 4500,
    idleMs: 7000,
    totalMs: Math.min(26_000, Math.max(10_000, 5000 + safeCount * 450 + Math.round(safeChars * 2))),
  };
}
