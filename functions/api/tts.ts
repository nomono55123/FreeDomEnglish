export const onRequestGet: PagesFunction = async (context) => {
  const url = new URL(context.request.url);
  const text = (url.searchParams.get('text') || '').trim().slice(0, 800);
  const lang = url.searchParams.get('lang') || 'en-US';
  const rateParam = parseFloat(url.searchParams.get('rate') || '1.0');

  if (!text) {
    return new Response('Missing text', { status: 400 });
  }

  // 先檢查 Cloudflare Edge Cache，同一句重聽秒出聲
  const cache = caches.default;
  const cachedRes = await cache.match(context.request);
  if (cachedRes) return cachedRes;

  const voice = lang.startsWith('zh') ? 'zh-TW-HsiaoChenNeural' : 'en-US-AndrewNeural';
  const ratePct = Math.round((Math.max(0.5, Math.min(2.0, rateParam)) - 1) * 100);
  const rateStr = `${ratePct >= 0 ? '+' : ''}${ratePct}%`;

  const escapeXml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const ssml = `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${lang}'><voice name='${voice}'><prosody rate='${rateStr}'>${escapeXml(text)}</prosody></voice></speak>`;

  try {
    // 透過 Edge ReadAloud WebSocket / HTTP 合成自然神經語音 MP3
    const token = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
    const wsUrl = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${token}`;
    const reqId = crypto.randomUUID().replace(/-/g, '');

    const mp3Buffer = await new Promise<Uint8Array>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const chunks: Uint8Array[] = [];
      const timer = setTimeout(() => {
        try { ws.close(); } catch {}
        reject(new Error('TTS timeout'));
      }, 12000);

      ws.addEventListener('open', () => {
        const configMsg =
          `X-Timestamp:${new Date().toISOString()}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
          JSON.stringify({
            context: {
              synthesis: {
                audio: {
                  metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'false' },
                  outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
                },
              },
            },
          });
        ws.send(configMsg);

        const ssmlMsg =
          `X-RequestId:${reqId}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${new Date().toISOString()}\r\nPath:ssml\r\n\r\n` +
          ssml;
        ws.send(ssmlMsg);
      });

      ws.addEventListener('message', async (ev) => {
        if (typeof ev.data === 'string') {
          if (ev.data.includes('Path:turn.end')) {
            clearTimeout(timer);
            try { ws.close(); } catch {}
            const totalLen = chunks.reduce((acc, c) => acc + c.byteLength, 0);
            const merged = new Uint8Array(totalLen);
            let offset = 0;
            for (const c of chunks) {
              merged.set(c, offset);
              offset += c.byteLength;
            }
            resolve(merged);
          }
        } else {
          const buf = ev.data instanceof ArrayBuffer ? new Uint8Array(ev.data) : new Uint8Array(await (ev.data as Blob).arrayBuffer());
          // 跳過二進位標頭（前 2 bytes 為 header 長度）
          if (buf.byteLength > 2) {
            const headerLen = (buf[0] << 8) | buf[1];
            const audioStart = 2 + headerLen;
            if (audioStart < buf.byteLength) {
              chunks.push(buf.slice(audioStart));
            }
          }
        }
      });

      ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('TTS WS error'));
      });
    });

    if (mp3Buffer.byteLength === 0) {
      return new Response('Empty audio', { status: 502 });
    }

    const response = new Response(mp3Buffer, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'public, max-age=86400',
      },
    });
    context.waitUntil(cache.put(context.request, response.clone()));
    return response;
  } catch {
    return new Response('TTS unavailable', { status: 502 });
  }
};
