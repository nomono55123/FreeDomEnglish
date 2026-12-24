import { extractArticleParagraphsFromHtml } from '../../src/lib/articleQuality';
import {
  EDGE_BATCH_SENTENCE_MAX_LENGTH,
  EDGE_BATCH_WINDOW_SIZE,
  EDGE_MULTI_GAP_DEFAULT_MS,
  EDGE_TRUSTED_CLIENT_TOKEN,
  buildEdgeEndpointConfigs,
  buildMultiTtsCacheInput,
  buildSpeechConfigFrame,
  buildSsmlFrame,
  computeClockSkewSeconds,
  computeEdgeBatchShardCount,
  computeEdgeBatchTimeouts,
  concatAudioChunks,
  encodeTtsBatchPacket,
  generateSecMsGecV2,
  normalizeBatchTtsRequest,
  normalizeTtsGapMs,
  normalizeTtsSegments,
  orderEdgeEndpointsForLang,
  parseEdgeBinaryAudioFrame,
  parseEdgeTextHeaders,
  splitBatchItemsIntoShards,
  type EdgeEndpointConfig,
} from '../../src/lib/edgeTts';
import { stitchEdgeMp3BuffersWithSilence } from '../../src/lib/mp3PreRoll';

interface Env {
  HYDROGEN_KV?: {
    get: (key: string) => Promise<string | null>;
    put: (key: string, value: string) => Promise<void>;
  };
}

let edgeClockSkewSeconds = 0;

const EDGE_PRIMARY_TIMEOUT_MS = 3500;
const EDGE_FALLBACK_TIMEOUT_MS = 4500;

const toUint8 = async (data: unknown): Promise<Uint8Array | null> => {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    return new Uint8Array(await data.arrayBuffer());
  }
  return null;
};

const runEdgeWsSynthesis = async (
  endpoint: EdgeEndpointConfig,
  params: {
    requestId: string;
    voiceShortName: string;
    xmlLang: string;
    ratePercent: string;
    text: string;
  },
  timeoutMs = EDGE_PRIMARY_TIMEOUT_MS
): Promise<
  | { ok: true; audio: Uint8Array }
  | { ok: false; status: number; dateHeader: string | null; reason: string }
> => {
  const fetchCtrl = new AbortController();
  const fetchTimer = setTimeout(() => fetchCtrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(endpoint.fetchUrl, {
      headers: endpoint.headers,
      signal: fetchCtrl.signal,
    });
  } catch (err) {
    clearTimeout(fetchTimer);
    return {
      ok: false,
      status: 0,
      dateHeader: null,
      reason: err instanceof Error ? err.message : 'Handshake fetch failed',
    };
  }
  clearTimeout(fetchTimer);

  const ws = (res as Response & { webSocket?: WebSocket }).webSocket;
  if (res.status !== 101 || !ws) {
    return {
      ok: false,
      status: res.status,
      dateHeader: res.headers.get('date'),
      reason: `HTTP ${res.status}`,
    };
  }

  return await new Promise((resolve) => {
    const chunks: Uint8Array[] = [];
    let settled = false;
    let queue: Promise<void> = Promise.resolve();

    const finishOk = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      try {
        ws.close();
      } catch {
        // ignore
      }
      if (chunks.length === 0) {
        resolve({ ok: false, status: 502, dateHeader: null, reason: 'Empty audio stream' });
        return;
      }
      resolve({ ok: true, audio: concatAudioChunks(chunks) });
    };

    const finishErr = (reason: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      try {
        ws.close();
      } catch {
        // ignore
      }
      resolve({ ok: false, status: 502, dateHeader: null, reason });
    };

    const onMessage = (event: Event) => {
      const payload = (event as MessageEvent).data;
      if (typeof payload === 'string') {
        const hdrs = parseEdgeTextHeaders(payload);
        if (hdrs.Path === 'turn.end') {
          void queue.then(() => finishOk());
        }
        return;
      }
      queue = queue.then(async () => {
        if (settled) return;
        const bin = await toUint8(payload);
        if (!bin) return;
        const { headers, body } = parseEdgeBinaryAudioFrame(bin);
        if (headers.Path === 'audio' && body.byteLength > 0) {
          chunks.push(body);
        }
      }).catch((err) => {
        finishErr(err instanceof Error ? err.message : 'Frame parse error');
      });
    };

    const onClose = () => {
      void queue.then(() => {
        if (chunks.length > 0) finishOk();
        else finishErr('WebSocket closed before audio received');
      });
    };

    const onError = () => {
      finishErr('WebSocket error');
    };

    const cleanup = () => {
      ws.removeEventListener('message', onMessage);
      ws.removeEventListener('close', onClose);
      ws.removeEventListener('error', onError);
    };

    const timer = setTimeout(() => {
      finishErr('WebSocket synthesis timeout');
    }, timeoutMs);

    ws.addEventListener('message', onMessage);
    ws.addEventListener('close', onClose);
    ws.addEventListener('error', onError);

    try {
      ws.accept();
      ws.send(buildSpeechConfigFrame());
      ws.send(
        buildSsmlFrame({
          requestId: params.requestId,
          voiceShortName: params.voiceShortName,
          xmlLang: params.xmlLang,
          ratePercent: params.ratePercent,
          text: params.text,
        })
      );
    } catch (err) {
      finishErr(err instanceof Error ? err.message : 'WebSocket send error');
    }
  });
};

const synthesizeEdgeSpeech = async (params: {
  text: string;
  voiceShortName: string;
  xmlLang: string;
  ratePercent: string;
}): Promise<{ ok: true; audio: Uint8Array; upstream: string } | { ok: false; error: string }> => {
  const makeIds = () => {
    const connId = crypto.randomUUID().replace(/-/g, '');
    const muidBytes = new Uint8Array(16);
    crypto.getRandomValues(muidBytes);
    const muid = Array.from(muidBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
    return { connId, muid };
  };

  const nowSec = Date.now() / 1000;
  let token = generateSecMsGecV2(EDGE_TRUSTED_CLIENT_TOKEN, nowSec, edgeClockSkewSeconds);
  const { connId, muid } = makeIds();
  const ordered = orderEdgeEndpointsForLang(
    buildEdgeEndpointConfigs({ secMsGec: token, connectionId: connId, muid }),
    params.xmlLang
  );
  let lastReason = 'Synthesis failed';

  const first = ordered[0];
  const reqId1 = crypto.randomUUID().replace(/-/g, '');
  const attempt1 = await runEdgeWsSynthesis(
    first,
    { ...params, requestId: reqId1 },
    EDGE_PRIMARY_TIMEOUT_MS
  );
  if (attempt1.ok) {
    return { ok: true, audio: attempt1.audio, upstream: first.id };
  }
  lastReason = `${first.id}: ${attempt1.reason}`;

  // 遇到 403 且伺服器 Date header 跨過 5 分鐘時間窗時，對齊時鐘後才重試首選端點
  if (attempt1.status === 403 && attempt1.dateHeader) {
    const skew = computeClockSkewSeconds(attempt1.dateHeader);
    if (skew !== null) {
      edgeClockSkewSeconds = skew;
      const adjustedToken = generateSecMsGecV2(EDGE_TRUSTED_CLIENT_TOKEN, Date.now() / 1000, skew);
      if (adjustedToken !== token) {
        token = adjustedToken;
        const { connId: c2, muid: m2 } = makeIds();
        const retryFirst = orderEdgeEndpointsForLang(
          buildEdgeEndpointConfigs({ secMsGec: token, connectionId: c2, muid: m2 }),
          params.xmlLang
        )[0];
        const retryRes = await runEdgeWsSynthesis(
          retryFirst,
          {
            ...params,
            requestId: crypto.randomUUID().replace(/-/g, ''),
          },
          EDGE_FALLBACK_TIMEOUT_MS
        );
        if (retryRes.ok) {
          return { ok: true, audio: retryRes.audio, upstream: `${retryFirst.id}_skew_retry` };
        }
        lastReason = `${retryFirst.id}_retry: ${retryRes.reason}`;
      }
    }
  }

  // 自動降級切換備援端點
  const second = ordered[1];
  const attempt2 = await runEdgeWsSynthesis(
    second,
    {
      ...params,
      requestId: crypto.randomUUID().replace(/-/g, ''),
    },
    EDGE_FALLBACK_TIMEOUT_MS
  );
  if (attempt2.ok) {
    return { ok: true, audio: attempt2.audio, upstream: second.id };
  }

  return { ok: false, error: `${lastReason} | ${second.id}: ${attempt2.reason}` };
};

interface BatchSynthesisItem {
  index: number;
  text: string;
}

const runEdgeWsBatchSynthesis = async (
  endpoint: EdgeEndpointConfig,
  params: {
    items: readonly BatchSynthesisItem[];
    voiceShortName: string;
    xmlLang: string;
    ratePercent: string;
  }
): Promise<{
  completed: Map<number, Uint8Array>;
  status: number;
  dateHeader: string | null;
  reason: string;
}> => {
  const completed = new Map<number, Uint8Array>();
  if (params.items.length === 0) {
    return { completed, status: 200, dateHeader: null, reason: 'ok' };
  }

  const totalChars = params.items.reduce((sum, item) => sum + item.text.length, 0);
  const timeouts = computeEdgeBatchTimeouts(params.items.length, totalChars);

  const fetchCtrl = new AbortController();
  const fetchTimer = setTimeout(() => fetchCtrl.abort(), timeouts.handshakeMs);
  let res: Response;
  try {
    res = await fetch(endpoint.fetchUrl, {
      headers: endpoint.headers,
      signal: fetchCtrl.signal,
    });
  } catch (err) {
    clearTimeout(fetchTimer);
    return {
      completed,
      status: 0,
      dateHeader: null,
      reason: err instanceof Error ? err.message : 'Handshake fetch failed',
    };
  }
  clearTimeout(fetchTimer);

  const ws = (res as Response & { webSocket?: WebSocket }).webSocket;
  if (res.status !== 101 || !ws) {
    return {
      completed,
      status: res.status,
      dateHeader: res.headers.get('date'),
      reason: `HTTP ${res.status}`,
    };
  }

  return await new Promise((resolve) => {
    const reqIds = params.items.map(() => crypto.randomUUID().replace(/-/g, ''));
    const reqIdToPos = new Map<string, number>();
    reqIds.forEach((rid, pos) => reqIdToPos.set(rid, pos));
    const perPosChunks: Uint8Array[][] = params.items.map(() => []);
    const posDone = new Array<boolean>(params.items.length).fill(false);

    let nextToSend = 0;
    let inFlight = 0;
    let settled = false;
    let queue: Promise<void> = Promise.resolve();
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    let totalTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (idleTimer !== null) clearTimeout(idleTimer);
      if (totalTimer !== null) clearTimeout(totalTimer);
      ws.removeEventListener('message', onMessage);
      ws.removeEventListener('close', onClose);
      ws.removeEventListener('error', onError);
    };

    const finish = (reason: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        ws.close();
      } catch {
        // ignore
      }
      resolve({
        completed,
        status: completed.size === params.items.length ? 200 : 502,
        dateHeader: null,
        reason,
      });
    };

    const resetIdleTimer = () => {
      if (idleTimer !== null) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        finish('WebSocket batch idle timeout');
      }, timeouts.idleMs);
    };

    const pump = () => {
      if (settled) return;
      while (inFlight < EDGE_BATCH_WINDOW_SIZE && nextToSend < params.items.length) {
        const pos = nextToSend;
        nextToSend += 1;
        inFlight += 1;
        try {
          ws.send(
            buildSsmlFrame({
              requestId: reqIds[pos],
              voiceShortName: params.voiceShortName,
              xmlLang: params.xmlLang,
              ratePercent: params.ratePercent,
              text: params.items[pos].text,
              maxLength: EDGE_BATCH_SENTENCE_MAX_LENGTH,
            })
          );
        } catch (err) {
          finish(err instanceof Error ? err.message : 'WebSocket send error');
          return;
        }
      }
    };

    const onMessage = (event: Event) => {
      if (settled) return;
      resetIdleTimer();
      const payload = (event as MessageEvent).data;
      queue = queue
        .then(async () => {
          if (settled) return;
          if (typeof payload === 'string') {
            const hdrs = parseEdgeTextHeaders(payload);
            if (hdrs.Path === 'turn.end') {
              const pos = reqIdToPos.get(hdrs['X-RequestId'] || '');
              if (pos !== undefined && !posDone[pos]) {
                posDone[pos] = true;
                inFlight = Math.max(0, inFlight - 1);
                const audio = concatAudioChunks(perPosChunks[pos]);
                perPosChunks[pos] = [];
                if (audio.byteLength > 0) {
                  completed.set(params.items[pos].index, audio);
                }
                if (completed.size === params.items.length) {
                  finish('ok');
                } else if (posDone.every(Boolean)) {
                  finish('Empty audio turn');
                } else {
                  pump();
                }
              }
            }
            return;
          }

          const bin = await toUint8(payload);
          if (!bin) return;
          const { headers, body } = parseEdgeBinaryAudioFrame(bin);
          const pos = reqIdToPos.get(headers['X-RequestId'] || '');
          if (headers.Path === 'audio' && pos !== undefined && body.byteLength > 0) {
            perPosChunks[pos].push(body);
          }
        })
        .catch((err) => {
          finish(err instanceof Error ? err.message : 'Batch frame parse error');
        });
    };

    const onClose = () => {
      void queue.then(() => {
        finish(
          completed.size === params.items.length
            ? 'ok'
            : `WebSocket closed (${completed.size}/${params.items.length})`
        );
      });
    };

    const onError = () => {
      finish(`WebSocket error (${completed.size}/${params.items.length})`);
    };

    totalTimer = setTimeout(() => {
      finish(`WebSocket batch timeout (${completed.size}/${params.items.length})`);
    }, timeouts.totalMs);
    resetIdleTimer();

    ws.addEventListener('message', onMessage);
    ws.addEventListener('close', onClose);
    ws.addEventListener('error', onError);

    try {
      ws.accept();
      ws.send(buildSpeechConfigFrame());
      pump();
    } catch (err) {
      finish(err instanceof Error ? err.message : 'WebSocket send error');
    }
  });
};

const synthesizeEdgeSpeechBatch = async (params: {
  sentences: readonly string[];
  voiceShortName: string;
  xmlLang: string;
  ratePercent: string;
}): Promise<
  | { ok: true; segments: Uint8Array[]; upstream: string }
  | { ok: false; error: string }
> => {
  const uniqueTexts: string[] = [];
  const textToUniqueIdx = new Map<string, number>();
  const sentenceToUniqueIdx: number[] = [];

  for (const text of params.sentences) {
    if (!text) {
      sentenceToUniqueIdx.push(-1);
      continue;
    }
    let uIdx = textToUniqueIdx.get(text);
    if (uIdx === undefined) {
      uIdx = uniqueTexts.length;
      uniqueTexts.push(text);
      textToUniqueIdx.set(text, uIdx);
    }
    sentenceToUniqueIdx.push(uIdx);
  }

  const completedUnique = new Map<number, Uint8Array>();
  const upstreams: string[] = [];
  let lastReason = 'Batch synthesis failed';

  const makeIds = () => {
    const connId = crypto.randomUUID().replace(/-/g, '');
    const muidBytes = new Uint8Array(16);
    crypto.getRandomValues(muidBytes);
    const muid = Array.from(muidBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
    return { connId, muid };
  };

  const remainingItems = (): BatchSynthesisItem[] => {
    const out: BatchSynthesisItem[] = [];
    for (let i = 0; i < uniqueTexts.length; i += 1) {
      if (!completedUnique.has(i)) {
        out.push({ index: i, text: uniqueTexts[i] });
      }
    }
    return out;
  };

  const runOnEndpointIndex = async (endpointPos: 0 | 1): Promise<{ status: number; dateHeader: string | null }> => {
    const items = remainingItems();
    if (items.length === 0) return { status: 200, dateHeader: null };

    const token = generateSecMsGecV2(EDGE_TRUSTED_CLIENT_TOKEN, Date.now() / 1000, edgeClockSkewSeconds);
    const shardCount = computeEdgeBatchShardCount(items.length);
    const shards = splitBatchItemsIntoShards(items, shardCount);

    const shardResults = await Promise.all(
      shards.map(async (shardItems) => {
        const { connId, muid } = makeIds();
        const ordered = orderEdgeEndpointsForLang(
          buildEdgeEndpointConfigs({ secMsGec: token, connectionId: connId, muid }),
          params.xmlLang
        );
        const ep = ordered[endpointPos];
        const res = await runEdgeWsBatchSynthesis(ep, {
          items: shardItems,
          voiceShortName: params.voiceShortName,
          xmlLang: params.xmlLang,
          ratePercent: params.ratePercent,
        });
        return { ep, res };
      })
    );

    let worstStatus = 200;
    let firstDateHeader: string | null = null;
    for (const { ep, res } of shardResults) {
      if (res.completed.size > 0) {
        for (const [idx, audio] of res.completed.entries()) {
          completedUnique.set(idx, audio);
        }
        if (!upstreams.includes(ep.id)) upstreams.push(ep.id);
      }
      if (res.status !== 200) {
        if (worstStatus === 200 || res.status === 403) {
          worstStatus = res.status;
        }
        if (!firstDateHeader && res.dateHeader) {
          firstDateHeader = res.dateHeader;
        }
        lastReason = `${ep.id}: ${res.reason}`;
      }
    }

    if (completedUnique.size < uniqueTexts.length && worstStatus === 200) {
      const epId = shardResults[0]?.ep.id || 'batch';
      lastReason = `${epId}: Incomplete shard (${completedUnique.size}/${uniqueTexts.length})`;
    }
    return { status: worstStatus, dateHeader: firstDateHeader };
  };

  const firstAttempt = await runOnEndpointIndex(0);
  if (completedUnique.size < uniqueTexts.length && firstAttempt.status === 403 && firstAttempt.dateHeader) {
    const skew = computeClockSkewSeconds(firstAttempt.dateHeader);
    if (skew !== null) {
      edgeClockSkewSeconds = skew;
      await runOnEndpointIndex(0);
    }
  }

  if (completedUnique.size < uniqueTexts.length) {
    await runOnEndpointIndex(1);
  }

  if (completedUnique.size < uniqueTexts.length && completedUnique.size > 0) {
    await runOnEndpointIndex(0);
  }

  if (completedUnique.size < uniqueTexts.length) {
    return { ok: false, error: lastReason };
  }

  const segments = sentenceToUniqueIdx.map((uIdx) =>
    uIdx >= 0 ? completedUnique.get(uIdx)! : new Uint8Array(0)
  );
  return {
    ok: true,
    segments,
    upstream: upstreams.join('+') || 'batch',
  };
};

const corsHeaders = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const jsonRes = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: corsHeaders });

const hashPassword = async (pwd: string): Promise<string> => {
  const data = new TextEncoder().encode(`hydrogen_salt_${pwd}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
};

const decodeEntities = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();

const fetchWithFallback = async (targetUrl: string): Promise<string> => {
  const routes = [
    targetUrl,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`,
    `https://corsproxy.io/?${encodeURIComponent(targetUrl)}`,
  ];
  let lastStatus = 0;
  for (const route of routes) {
    try {
      const res = await fetch(route, {
        redirect: 'follow',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36',
          Accept: 'application/rss+xml, application/xml, text/xml, text/html, */*',
        },
      });
      if (res.ok) {
        const text = await res.text();
        if (text && text.length > 200) return text;
      }
      lastStatus = res.status;
    } catch {
      // 換下一條路線
    }
  }
  throw new Error(`HTTP ${lastStatus || 'Blocked'}`);
};

export const onRequest = async (context: {
  request: Request;
  env: Env;
  waitUntil?: (promise: Promise<unknown>) => void;
}) => {
  const { request, env } = context;
  const url = new URL(request.url);
  const pathname = url.pathname;

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  // 1. 帳號驗證與自動註冊 (/api/auth)
  if (pathname.startsWith('/api/auth') && request.method === 'POST') {
    try {
      if (!env.HYDROGEN_KV) {
        return jsonRes({ ok: false, error: '尚未綁定 Cloudflare KV（HYDROGEN_KV），請至 Cloudflare 後台綁定 KV 命名空間' }, 500);
      }
      const { username, password, initialPayload } = (await request.json()) as any;
      const cleanUser = String(username || '').trim().toLowerCase();
      const cleanPwd = String(password || '').trim();

      if (!cleanUser || cleanUser.length < 2 || !cleanPwd || cleanPwd.length < 3) {
        return jsonRes({ ok: false, error: '帳號至少需 2 個字元，密碼至少需 3 個字元' }, 400);
      }

      const pwdHash = await hashPassword(cleanPwd);
      const kvKey = `user:${cleanUser}`;
      const existingRaw = await env.HYDROGEN_KV.get(kvKey);

      if (!existingRaw) {
        const seedData = initialPayload || {};
        const newRecord = {
          username: cleanUser,
          passwordHash: pwdHash,
          data: {
            articles: seedData.articles || [],
            vocabList: seedData.vocabList || [],
            capturedIds: seedData.capturedIds || [],
            userNotes: seedData.userNotes || {},
            fetchedHistory: seedData.fetchedHistory || [],
            quizAnswers: seedData.quizAnswers || {},
            builtinSrs: seedData.builtinSrs || {},
            builtinListeningSrs: seedData.builtinListeningSrs || {},
            ...(seedData.preferences ? { preferences: seedData.preferences } : {}),
            geminiKey: seedData.geminiKey || '',
            lastDeletedAt: seedData.lastDeletedAt || 0,
            updatedAt: Date.now(),
          },
        };
        await env.HYDROGEN_KV.put(kvKey, JSON.stringify(newRecord));
        return jsonRes({ ok: true, isNew: true, token: pwdHash, data: newRecord.data });
      }

      const existing = JSON.parse(existingRaw);
      if (existing.passwordHash !== pwdHash) {
        return jsonRes({ ok: false, error: '密碼錯誤（若要註冊新帳號請換一個帳號 ID）' }, 401);
      }

      return jsonRes({ ok: true, isNew: false, token: pwdHash, data: existing.data || {} });
    } catch (err: any) {
      return jsonRes({ ok: false, error: err?.message || 'Auth error' }, 500);
    }
  }

  // 2. 跨裝置雲端同步 (/api/sync)
  if (pathname.startsWith('/api/sync')) {
    const username = (url.searchParams.get('user') || '').trim().toLowerCase();
    const token = (url.searchParams.get('token') || '').trim();
    if (!username || !token || !env.HYDROGEN_KV) {
      return jsonRes({ empty: true });
    }

    const kvKey = `user:${username}`;
    const existingRaw = await env.HYDROGEN_KV.get(kvKey);
    if (!existingRaw) return jsonRes({ ok: false, error: 'Unauthorized' }, 401);

    const record = JSON.parse(existingRaw);
    if (record.passwordHash !== token) {
      return jsonRes({ ok: false, error: 'Unauthorized' }, 401);
    }

    if (request.method === 'GET') {
      return jsonRes(record.data || { empty: true });
    }

    if (request.method === 'POST') {
      try {
        const incoming = await request.json();
        const strip = (d: any) => {
          const { updatedAt: _u, ...rest } = d || {};
          return JSON.stringify(rest);
        };
        if (record.data && strip(record.data) === strip(incoming)) {
          return jsonRes({ ok: true, unchanged: true });
        }
        record.data = incoming;
        await env.HYDROGEN_KV.put(kvKey, JSON.stringify(record));
        return jsonRes({ ok: true });
      } catch (err: any) {
        return jsonRes({ ok: true, localOnly: true, reason: err?.message || 'KV daily limit reached' }, 200);
      }
    }
  }

    // 3. 整篇繁中快速翻譯 (/api/translate) — Edge 官方驗證通道 + Google 行動版 + MyMemory 三重備援
  if (pathname.startsWith('/api/translate') && request.method === 'POST') {
    try {
      const { sentences } = (await request.json()) as { sentences?: string[] };
      if (!Array.isArray(sentences) || sentences.length === 0) {
        return jsonRes({ ok: false, error: 'Empty sentences' }, 400);
      }

      const normalizeTw = (txt: string) =>
        txt
          .replace(/厄爾尼諾現象|厄爾尼諾/g, '聖嬰現象')
          .replace(/拉尼娜現象|拉尼娜/g, '反聖嬰現象')
          .replace(/特朗普/g, '川普')
          .replace(/奧巴馬/g, '歐巴馬')
          .replace(/普京/g, '普丁')
          .replace(/澤連斯基/g, '澤倫斯基')
          .replace(/人工智能/g, 'AI 人工智慧')
          .replace(/信息/g, '資訊')
          .replace(/視頻/g, '影片')
          .replace(/軟件/g, '軟體')
          .replace(/硬件/g, '硬體')
          .replace(/網絡/g, '網路');

      // 取得 Microsoft Edge 免費翻譯 Token（不受機房 IP 限制）
      let edgeToken = '';
      try {
        const authRes = await fetch('https://edge.microsoft.com/translate/auth', {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36 Edg/128.0.0.0',
          },
        });
        if (authRes.ok) {
          edgeToken = (await authRes.text()).trim();
        }
      } catch {
        // 若無法取得則自動走後續備援
      }

      // 路線 1：優先使用 Edge 批次翻譯（整批送出，速度快且不限機房 IP）
      if (edgeToken) {
        try {
          const edgePayload = sentences.map((s) => ({ Text: (s || '').trim() }));
          const edgeRes = await fetch(
            'https://api-edge.cognitive.microsofttranslator.com/translate?from=en&to=zh-Hant&api-version=3.0&includeSentenceLength=true',
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${edgeToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(edgePayload),
            }
          );
          if (edgeRes.ok) {
            const edgeData = (await edgeRes.json()) as any[];
            if (Array.isArray(edgeData) && edgeData.length === sentences.length) {
              const translations = edgeData.map((item) =>
                normalizeTw((item?.translations?.[0]?.text || '').trim())
              );
              if (translations.some((t) => t.length > 0)) {
                return jsonRes({ ok: true, translations });
              }
            }
          }
        } catch {
          // 切換備援路線
        }
      }

      // 路線 2 & 3：逐句備援（Google Translate m 端點 + MyMemory）
      const translateFallback = async (sentence: string): Promise<string> => {
        const clean = (sentence || '').trim();
        if (!clean) return '';

        try {
          const gtUrl = `https://translate.google.com/m?sl=en&tl=zh-TW&q=${encodeURIComponent(clean)}`;
          const gtRes = await fetch(gtUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36',
            },
          });
          if (gtRes.ok) {
            const html = await gtRes.text();
            const m = html.match(/class="result-container"[^>]*>([\s\S]*?)<\/div>/i);
            if (m && m[1]) {
              const decoded = m[1]
                .replace(/&amp;/g, '&')
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'")
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>')
                .trim();
              if (decoded) return normalizeTw(decoded);
            }
          }
        } catch {
          // 忽略
        }

        try {
          const mmUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean.slice(0, 480))}&langpair=en|zh-TW`;
          const mmRes = await fetch(mmUrl);
          if (mmRes.ok) {
            const mmData = (await mmRes.json()) as any;
            const mmZh = (mmData?.responseData?.translatedText || '').trim();
            if (mmZh && !/MYMEMORY WARNING/i.test(mmZh)) return normalizeTw(mmZh);
          }
        } catch {
          // 忽略
        }

        return '';
      };

      const results: string[] = [];
      for (let i = 0; i < sentences.length; i += 5) {
        const batch = sentences.slice(i, i + 5);
        const batchRes = await Promise.all(batch.map((s) => translateFallback(s)));
        results.push(...batchRes);
      }

      return jsonRes({ ok: true, translations: results });
    } catch (err: any) {
      return jsonRes({ ok: false, error: err?.message || 'Translate failed' }, 500);
    }
  }

  // 3.4. 全文單語批次 Edge Neural TTS (/api/tts-batch) — 單一 WebSocket 管線化多 Turn 複用 + ETB1 二進位封包
  if (pathname === '/api/tts-batch' || pathname.startsWith('/api/tts-batch/')) {
    if (request.method !== 'POST') {
      return jsonRes({ ok: false, error: 'Method not allowed' }, 405);
    }
    try {
      const body = await request.json().catch(() => null);
      const batchReq = normalizeBatchTtsRequest(body);
      if (!batchReq) {
        return jsonRes({ ok: false, error: 'Empty sentences' }, 400);
      }

      const edgeCache =
        typeof caches !== 'undefined'
          ? (caches as unknown as { default?: Cache }).default
          : undefined;

      const buildBatchCacheReq = async (cacheInput: string): Promise<Request> => {
        const digestBuf = await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(cacheInput)
        );
        const hash = Array.from(new Uint8Array(digestBuf))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        return new Request(`https://hydrogen-tts-cache.local/v1/batch-${hash}.etb1`, {
          method: 'GET',
        });
      };

      const cacheReq = await buildBatchCacheReq(batchReq.cacheInput);
      if (edgeCache) {
        const cached = await edgeCache.match(cacheReq);
        if (cached) {
          const hitHeaders = new Headers(cached.headers);
          hitHeaders.set('Access-Control-Allow-Origin', '*');
          hitHeaders.set('X-Hydrogen-TTS-Cache', 'HIT');
          hitHeaders.set('X-Hydrogen-TTS-Items', String(batchReq.sentences.length));
          return new Response(cached.body, {
            status: 200,
            headers: hitHeaders,
          });
        }
      }

      const synthResult = await synthesizeEdgeSpeechBatch({
        sentences: batchReq.sentences,
        voiceShortName: batchReq.shortName,
        xmlLang: batchReq.xmlLang,
        ratePercent: batchReq.ratePercent,
      });

      if (!synthResult.ok) {
        return jsonRes({ ok: false, error: synthResult.error }, 502);
      }

      const packet = encodeTtsBatchPacket(synthResult.segments);
      const headers = {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(packet.byteLength),
        'Cache-Control': 'public, max-age=86400, s-maxage=604800',
        'Access-Control-Allow-Origin': '*',
        'X-Hydrogen-TTS-Cache': 'MISS',
        'X-Hydrogen-TTS-Upstream': synthResult.upstream,
        'X-Hydrogen-TTS-Items': String(batchReq.sentences.length),
      };

      if (edgeCache) {
        const cacheRes = new Response(packet.slice().buffer, { status: 200, headers });
        if (context.waitUntil) {
          context.waitUntil(edgeCache.put(cacheReq, cacheRes).catch(() => {}));
        } else {
          await edgeCache.put(cacheReq, cacheRes).catch(() => {});
        }
      }

      return new Response(packet.slice().buffer, {
        status: 200,
        headers,
      });
    } catch (err: any) {
      return jsonRes({ ok: false, error: err?.message || 'TTS batch proxy error' }, 502);
    }
  }

  // 3.5. 高音質 Edge Neural TTS 語音代理 (/api/tts) — Cloudflare 邊緣快取 + 雙語單檔無損縫合 + 雙端點容錯
  if (pathname.startsWith('/api/tts')) {
    try {
      const edgeCache =
        typeof caches !== 'undefined'
          ? (caches as unknown as { default?: Cache }).default
          : undefined;

      const buildCacheReq = async (cacheInput: string): Promise<Request> => {
        const cacheDigestBuf = await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(cacheInput)
        );
        const cacheKeyHash = Array.from(new Uint8Array(cacheDigestBuf))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        return new Request(`https://hydrogen-tts-cache.local/v1/${cacheKeyHash}.mp3`, {
          method: 'GET',
        });
      };

      const putEdgeCache = async (req: Request, audioBytes: Uint8Array, upstream: string, segmentsCount: number) => {
        if (!edgeCache) return;
        const cacheRes = new Response(audioBytes.slice().buffer, {
          status: 200,
          headers: {
            'Content-Type': 'audio/mpeg',
            'Content-Length': String(audioBytes.byteLength),
            'Cache-Control': 'public, max-age=86400, s-maxage=604800',
            'Access-Control-Allow-Origin': '*',
            'X-Hydrogen-TTS-Cache': 'MISS',
            'X-Hydrogen-TTS-Upstream': upstream,
            'X-Hydrogen-TTS-Segments': String(segmentsCount),
          },
        });
        if (context.waitUntil) {
          context.waitUntil(edgeCache.put(req, cacheRes).catch(() => {}));
        } else {
          await edgeCache.put(req, cacheRes).catch(() => {});
        }
      };

      let rawSegments: unknown = [];
      let gapMs = EDGE_MULTI_GAP_DEFAULT_MS;

      if (request.method === 'POST') {
        const body = (await request.json().catch(() => ({}))) as {
          segments?: unknown;
          gapMs?: unknown;
          text?: string;
          voice?: string;
          rate?: string | number;
        };
        gapMs = normalizeTtsGapMs(body.gapMs);
        if (Array.isArray(body.segments)) {
          rawSegments = body.segments;
        } else {
          rawSegments = [
            {
              text: body.text,
              voice: body.voice,
              rate: body.rate,
            },
          ];
        }
      } else {
        rawSegments = [
          {
            text: url.searchParams.get('text') || '',
            voice: url.searchParams.get('voice') || '',
            rate: url.searchParams.get('rate') || '+0%',
          },
        ];
      }

      const segments = normalizeTtsSegments(rawSegments);
      if (segments.length === 0) {
        return jsonRes({ ok: false, error: 'Empty text' }, 400);
      }

      const combinedCacheInput = buildMultiTtsCacheInput(segments, gapMs);
      const combinedCacheReq = await buildCacheReq(combinedCacheInput);

      if (edgeCache) {
        const cached = await edgeCache.match(combinedCacheReq);
        if (cached) {
          const hitHeaders = new Headers(cached.headers);
          hitHeaders.set('Access-Control-Allow-Origin', '*');
          hitHeaders.set('X-Hydrogen-TTS-Cache', 'HIT');
          hitHeaders.set('X-Hydrogen-TTS-Segments', String(segments.length));
          return new Response(cached.body, {
            status: 200,
            headers: hitHeaders,
          });
        }
      }

      if (segments.length === 1) {
        const seg = segments[0];
        const synthResult = await synthesizeEdgeSpeech({
          text: seg.cleanText,
          voiceShortName: seg.shortName,
          xmlLang: seg.xmlLang,
          ratePercent: seg.ratePercent,
        });

        if (!synthResult.ok) {
          return jsonRes({ ok: false, error: synthResult.error }, 502);
        }

        await putEdgeCache(combinedCacheReq, synthResult.audio, synthResult.upstream, 1);
        return new Response(synthResult.audio.slice().buffer, {
          status: 200,
          headers: {
            'Content-Type': 'audio/mpeg',
            'Content-Length': String(synthResult.audio.byteLength),
            'Cache-Control': 'public, max-age=86400, s-maxage=604800',
            'Access-Control-Allow-Origin': '*',
            'X-Hydrogen-TTS-Cache': 'MISS',
            'X-Hydrogen-TTS-Upstream': synthResult.upstream,
            'X-Hydrogen-TTS-Segments': '1',
          },
        });
      }

      // 多段（先英後中 / 先中後英）：先查單段快取，只合成缺漏段落並無損縫合成單一 MP3
      const segCacheReqs = await Promise.all(segments.map((s) => buildCacheReq(s.singleCacheInput)));
      const segBuffers: (Uint8Array | null)[] = new Array(segments.length).fill(null);
      const upstreams: string[] = [];

      if (edgeCache) {
        const cachedSegs = await Promise.all(segCacheReqs.map((r) => edgeCache.match(r)));
        for (let i = 0; i < cachedSegs.length; i += 1) {
          const hit = cachedSegs[i];
          if (hit) {
            segBuffers[i] = new Uint8Array(await hit.arrayBuffer());
            upstreams.push('cache');
          }
        }
      }

      const missingIndices = segBuffers
        .map((buf, idx) => (buf === null ? idx : -1))
        .filter((idx) => idx >= 0);

      const synthOne = async (idx: number) => {
        const seg = segments[idx];
        const res = await synthesizeEdgeSpeech({
          text: seg.cleanText,
          voiceShortName: seg.shortName,
          xmlLang: seg.xmlLang,
          ratePercent: seg.ratePercent,
        });
        if (res.ok) {
          segBuffers[idx] = res.audio;
          upstreams.push(res.upstream);
          await putEdgeCache(segCacheReqs[idx], res.audio, res.upstream, 1);
        }
        return res;
      };

      let firstError = '';
      if (missingIndices.length === 2) {
        const distinctHosts =
          segments[0].xmlLang.toLowerCase().startsWith('zh') !==
          segments[1].xmlLang.toLowerCase().startsWith('zh');
        if (distinctHosts) {
          // 英（primary）與中（secondary）走不同端點主機，可安全同時合成
          const results = await Promise.all([synthOne(0), synthOne(1)]);
          const failed = results.find((r) => !r.ok);
          if (failed && !failed.ok) firstError = failed.error;
        } else {
          for (const idx of missingIndices) {
            const res = await synthOne(idx);
            if (!res.ok) {
              firstError = res.error;
              break;
            }
          }
        }
      } else if (missingIndices.length === 1) {
        const res = await synthOne(missingIndices[0]);
        if (!res.ok) firstError = res.error;
      }

      if (firstError || segBuffers.some((b) => b === null || b.byteLength === 0)) {
        return jsonRes({ ok: false, error: firstError || 'Multi-segment TTS synthesis failed' }, 502);
      }

      const validBuffers = segBuffers as Uint8Array[];
      const mergedAudio = stitchEdgeMp3BuffersWithSilence(validBuffers, gapMs);
      const upstreamLabel = upstreams.join('+') || 'merged';
      const cacheState = missingIndices.length === 0 ? 'HIT-STITCH' : 'MISS';

      await putEdgeCache(combinedCacheReq, mergedAudio, upstreamLabel, segments.length);

      return new Response(mergedAudio.slice().buffer, {
        status: 200,
        headers: {
          'Content-Type': 'audio/mpeg',
          'Content-Length': String(mergedAudio.byteLength),
          'Cache-Control': 'public, max-age=86400, s-maxage=604800',
          'Access-Control-Allow-Origin': '*',
          'X-Hydrogen-TTS-Cache': cacheState,
          'X-Hydrogen-TTS-Upstream': upstreamLabel,
          'X-Hydrogen-TTS-Segments': String(segments.length),
        },
      });
    } catch (err: any) {
      return jsonRes({ ok: false, error: err?.message || 'TTS proxy error' }, 502);
    }
  }

// 4 & 5. 外媒 RSS 列表與長文正文擷取 (/api/news, /api/article)
  const targetUrl = url.searchParams.get('url');
  if (!targetUrl) {
    return jsonRes({ ok: false, error: 'Missing url' }, 400);
  }

  try {
    const rawText = await fetchWithFallback(targetUrl);

    if (pathname.startsWith('/api/news')) {
      const blocks = rawText.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];
      const items = blocks
        .map((block, idx) => {
          const titleM = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
          const linkM =
            block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i) ||
            block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i) ||
            block.match(/<guid\b[^>]*>(https?:\/\/[^<]+)<\/guid>/i);
          const descM =
            block.match(/<(description|summary|content:encoded|content)\b[^>]*>([\s\S]*?)<\/\1>/i);
          const dateM =
            block.match(/<(pubDate|published|updated|dc:date)\b[^>]*>([\s\S]*?)<\/\1>/i);
          const rawDate = dateM ? decodeEntities(dateM[2]) : '';
          const parsedTs = rawDate ? Date.parse(rawDate) : NaN;

          return {
            title: titleM ? decodeEntities(titleM[1]) : '',
            link: linkM ? decodeEntities(linkM[1]) : '',
            description: descM ? decodeEntities(descM[2]) : '',
            publishedAt: Number.isFinite(parsedTs) ? parsedTs : undefined,
            _idx: idx,
          };
        })
        .filter((it) => it.title && it.link.startsWith('http'))
        .sort((a, b) => {
          if (a.publishedAt !== undefined && b.publishedAt !== undefined) {
            return b.publishedAt - a.publishedAt;
          }
          if (a.publishedAt !== undefined) return -1;
          if (b.publishedAt !== undefined) return 1;
          return a._idx - b._idx;
        })
        .map(({ _idx: _omit, ...rest }) => rest);

      return jsonRes({ ok: true, items });
    }

    const paragraphs = extractArticleParagraphsFromHtml(rawText, decodeEntities);

    return jsonRes({ ok: true, paragraphs });
  } catch (err: any) {
    return jsonRes({ ok: false, error: err?.message || 'Fetch error' }, 500);
  }
};





