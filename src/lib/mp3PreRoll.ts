// MP3 前導靜音幀無損拼接與背景保活 WAV 產生器：
// - 針對 Edge Neural TTS 固定輸出 (MPEG-2 Layer 3, 24kHz, 48kbps, Mono, 每幀 144 bytes = 24ms)
// - 冷啟動首句在 MP3 二進位前端無損加上 500ms（21 幀 = 504ms）靜音幀，
//   讓藍牙耳機與手機喇叭完成喚醒後才出現第一個字，徹底杜絕「首句太短還沒出聲就跳下一句」。
// - 連播句間提供極微弱（-75dB）1 秒循環保活 WAV，維持背景音訊通道不斷電。

export const MP3_24KHZ_48KBPS_FRAME_BYTES = 144;
export const MP3_24KHZ_48KBPS_FRAME_MS = 24;
export const AI_COLD_START_PREROLL_MS = 500;
export const AI_MID_STREAM_JUMP_PREROLL_MS = 96;
export const BILINGUAL_INTRA_GAP_MS = 450;

// 0xFF 0xF3 0x64 0xC4 = MPEG-2 (0b10), Layer 3 (0b01), No CRC (1), 48kbps (0x6), 24kHz (0b01 -> MPEG-2 24kHz), No pad (0), Mono (0b11)
const EDGE_MP3_HEADER = [0xff, 0xf3, 0x64, 0xc4] as const;

let cachedKeepAliveWavUrl: string | null = null;

/**
 * 檢查是否為 Edge Neural TTS 預設輸出的 MPEG-2 Layer 3 24kHz 48kbps Mono 音訊流。
 * （容忍 bit[0] crc/private/padding 細微差異，但嚴格確保 MPEG-2 L3 24kHz 48kbps 單聲道結構）
 */
export function isEdge24k48kMonoMp3(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  const b0 = bytes[0];
  const b1 = bytes[1];
  const b2 = bytes[2];
  const b3 = bytes[3];
  const hasSyncAndMpeg2L3 = b0 === 0xff && (b1 & 0xfe) === 0xf2;
  const is48kbps24khz = (b2 & 0xfc) === 0x64;
  const isMono = (b3 & 0xc0) === 0xc0;
  return hasSyncAndMpeg2L3 && is48kbps24khz && isMono;
}

/**
 * 產生指定毫秒數以上的 MPEG-2 L3 24kHz 48kbps Mono 純靜音幀。
 * 每幀 144 bytes = 24ms；全零 side-info + main-data 經由任何標準 MP3 解碼器皆輸出 0.0 靜音且無接縫爆音。
 */
export function buildSilentMp3Frames(durationMs: number): Uint8Array {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return new Uint8Array(0);
  }
  const frameCount = Math.ceil(durationMs / MP3_24KHZ_48KBPS_FRAME_MS);
  const output = new Uint8Array(frameCount * MP3_24KHZ_48KBPS_FRAME_BYTES);
  for (let i = 0; i < frameCount; i += 1) {
    const offset = i * MP3_24KHZ_48KBPS_FRAME_BYTES;
    output[offset] = EDGE_MP3_HEADER[0];
    output[offset + 1] = EDGE_MP3_HEADER[1];
    output[offset + 2] = EDGE_MP3_HEADER[2];
    output[offset + 3] = EDGE_MP3_HEADER[3];
  }
  return output;
}

export function prependMp3SilenceFrames(bytes: Uint8Array, durationMs: number): Uint8Array {
  if (!Number.isFinite(durationMs) || durationMs <= 0 || !isEdge24k48kMonoMp3(bytes)) {
    return bytes;
  }
  const prefix = buildSilentMp3Frames(durationMs);
  if (prefix.length === 0) return bytes;
  const out = new Uint8Array(prefix.length + bytes.length);
  out.set(prefix, 0);
  out.set(bytes, prefix.length);
  return out;
}

/**
 * 零複製前導靜音拼接：只讀取 Blob 前 16 bytes 驗證是否為 Edge 24kHz/48kbps Mono MP3，
 * 符合時直接以 Blob 切片組合回傳新 Blob，不重讀整段音訊、不污染 LRU 快取原始檔。
 */
export async function prependMp3SilenceToBlob(blob: Blob, durationMs: number): Promise<Blob> {
  if (!Number.isFinite(durationMs) || durationMs <= 0 || blob.size < 4) {
    return blob;
  }
  try {
    const headerBuf = await blob.slice(0, 16).arrayBuffer();
    const head = new Uint8Array(headerBuf);
    if (!isEdge24k48kMonoMp3(head)) {
      return blob;
    }
    const prefix = buildSilentMp3Frames(durationMs);
    if (prefix.length === 0) return blob;
    const prefixCopy = prefix.slice().buffer;
    return new Blob([prefixCopy, blob], { type: blob.type || 'audio/mpeg' });
  } catch {
    return blob;
  }
}

export function stitchEdgeMp3BuffersWithSilence(
  parts: readonly Uint8Array[],
  gapMs = BILINGUAL_INTRA_GAP_MS
): Uint8Array {
  const nonEmpty = parts.filter((p) => p.byteLength > 0);
  if (nonEmpty.length === 0) return new Uint8Array(0);
  if (nonEmpty.length === 1) return nonEmpty[0];

  const useSilenceGap =
    Number.isFinite(gapMs) &&
    gapMs > 0 &&
    nonEmpty.every((p) => isEdge24k48kMonoMp3(p));
  const silentGap = useSilenceGap ? buildSilentMp3Frames(gapMs) : new Uint8Array(0);

  let totalLength = silentGap.byteLength * (nonEmpty.length - 1);
  for (const part of nonEmpty) {
    totalLength += part.byteLength;
  }

  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (let i = 0; i < nonEmpty.length; i += 1) {
    if (i > 0 && silentGap.byteLength > 0) {
      out.set(silentGap, offset);
      offset += silentGap.byteLength;
    }
    out.set(nonEmpty[i], offset);
    offset += nonEmpty[i].byteLength;
  }
  return out;
}

export async function stitchEdgeMp3BlobsWithSilence(
  blobs: readonly Blob[],
  gapMs = BILINGUAL_INTRA_GAP_MS
): Promise<Blob> {
  const nonEmpty = blobs.filter((b) => b.size > 0);
  if (nonEmpty.length === 0) {
    return new Blob([], { type: 'audio/mpeg' });
  }
  if (nonEmpty.length === 1) return nonEmpty[0];

  let allEdgeMp3 = Number.isFinite(gapMs) && gapMs > 0;
  if (allEdgeMp3) {
    try {
      const headers = await Promise.all(
        nonEmpty.map(async (b) => new Uint8Array(await b.slice(0, 16).arrayBuffer()))
      );
      allEdgeMp3 = headers.every((h) => isEdge24k48kMonoMp3(h));
    } catch {
      allEdgeMp3 = false;
    }
  }

  const silentGap = allEdgeMp3 ? buildSilentMp3Frames(gapMs) : new Uint8Array(0);
  const blobParts: BlobPart[] = [];
  for (let i = 0; i < nonEmpty.length; i += 1) {
    if (i > 0 && silentGap.byteLength > 0) {
      blobParts.push(silentGap.slice().buffer);
    }
    blobParts.push(nonEmpty[i]);
  }
  return new Blob(blobParts, { type: nonEmpty[0].type || 'audio/mpeg' });
}

/**
 * 產生 1 秒 8kHz 16-bit PCM 單聲道極微弱（40Hz，振幅 ±6 ≈ -75dB）循環保活 WAV：
 * - 首尾精準落在正弦零點（40 個完整週期），無限循環接縫零爆音
 * - 人耳幾乎完全聽不見，卻能避免 iOS 鎖屏暫停與藍牙耳機休眠斷線
 */
export function buildKeepAliveWavDataUrl(): string {
  if (cachedKeepAliveWavUrl) return cachedKeepAliveWavUrl;

  const sampleRate = 8000;
  const sampleCount = sampleRate; // 1 秒，40Hz 正好 40 個整數週期
  const dataBytes = sampleCount * 2;
  const totalBytes = 44 + dataBytes;
  const buf = new Uint8Array(totalBytes);
  const view = new DataView(buf.buffer);

  const writeAscii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) {
      buf[offset + i] = s.charCodeAt(i);
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // 16-bit
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  const freqHz = 40;
  const amplitude = 6; // 約 -75dB
  for (let i = 0; i < sampleCount; i += 1) {
    const sample = Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * amplitude);
    view.setInt16(44 + i * 2, sample, true);
  }

  let binary = '';
  for (let i = 0; i < buf.length; i += 1) {
    binary += String.fromCharCode(buf[i]);
  }
  const base64 = typeof btoa === 'function' ? btoa(binary) : '';
  cachedKeepAliveWavUrl = `data:audio/wav;base64,${base64}`;
  return cachedKeepAliveWavUrl;
}
