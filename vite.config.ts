import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DB_FILE = path.resolve(process.cwd(), 'hydrogen_db.json');

const hashPassword = (pwd: string) =>
  crypto.createHash('sha256').update(`hydrogen_salt_${pwd}`).digest('hex');

// 儲存抽象層：雲端有設定 Upstash Redis 環境變數時自動走雲端，本機則自動走 hydrogen_db.json
const readUserRecord = async (username: string): Promise<any | null> => {
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL;
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (upstashUrl && upstashToken) {
    try {
      const res = await fetch(`${upstashUrl}/get/${encodeURIComponent(`user:${username}`)}`, {
        headers: { Authorization: `Bearer ${upstashToken}` },
      });
      const json = (await res.json()) as { result?: string };
      return json?.result ? JSON.parse(json.result) : null;
    } catch {
      return null;
    }
  }

  try {
    if (!fs.existsSync(DB_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
    // 相容舊版單人資料結構：若尚未遷移，自動保留舊資料供第一個註冊帳號繼承
    if (!raw.users && Array.isArray(raw.articles)) {
      return { legacyData: raw };
    }
    return raw.users?.[username] || null;
  } catch {
    return null;
  }
};

const writeUserRecord = async (username: string, record: any): Promise<void> => {
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL;
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (upstashUrl && upstashToken) {
    await fetch(`${upstashUrl}/set/${encodeURIComponent(`user:${username}`)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${upstashToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(record),
    });
    return;
  }

  let db: any = { users: {} };
  try {
    if (fs.existsSync(DB_FILE)) {
      const existing = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
      if (existing.users) db = existing;
    }
  } catch {
    db = { users: {} };
  }
  db.users[username] = record;
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf-8');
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
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          'Accept': 'application/rss+xml, application/xml, text/xml, text/html, */*',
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

export default defineConfig({
  server: {
    host: true,
    port: 5174,
    strictPort: true,
  },
  plugins: [
    {
      name: 'local-news-backend',
      enforce: 'pre',
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (
            !req.url ||
            (!req.url.startsWith('/api/news') &&
              !req.url.startsWith('/api/article') &&
              !req.url.startsWith('/api/translate') &&
              !req.url.startsWith('/api/sync') &&
              !req.url.startsWith('/api/auth'))
          ) {
            return next();
          }
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Access-Control-Allow-Origin', '*');

          // 端點 E：自訂帳號密碼驗證（首次自動註冊，已存在則驗證密碼）
          if (req.url.startsWith('/api/auth') && req.method === 'POST') {
            try {
              let bodyStr = '';
              for await (const chunk of req) bodyStr += chunk;
              const { username, password, initialPayload } = JSON.parse(bodyStr || '{}');
              const cleanUser = String(username || '').trim().toLowerCase();
              const cleanPwd = String(password || '').trim();

              if (!cleanUser || cleanUser.length < 2 || !cleanPwd || cleanPwd.length < 3) {
                res.statusCode = 400;
                res.end(JSON.stringify({ ok: false, error: '帳號至少需 2 個字元，密碼至少需 3 個字元' }));
                return;
              }

              const pwdHash = hashPassword(cleanPwd);
              const existing = await readUserRecord(cleanUser);

              // 首次註冊或繼承舊版單人資料庫
              if (!existing || existing.legacyData) {
                const seedData = existing?.legacyData || initialPayload || {};
                const newRecord = {
                  username: cleanUser,
                  passwordHash: pwdHash,
                  data: {
                    articles: seedData.articles || [],
                    vocabList: seedData.vocabList || [],
                    capturedIds: seedData.capturedIds || [],
                    userNotes: seedData.userNotes || {},
                    geminiKey: seedData.geminiKey || '',
                    lastDeletedAt: seedData.lastDeletedAt || 0,
                    updatedAt: Date.now(),
                  },
                };
                await writeUserRecord(cleanUser, newRecord);
                res.statusCode = 200;
                res.end(JSON.stringify({ ok: true, isNew: true, token: pwdHash, data: newRecord.data }));
                return;
              }

              // 已存在帳號：驗證密碼雜湊
              if (existing.passwordHash !== pwdHash) {
                res.statusCode = 401;
                res.end(JSON.stringify({ ok: false, error: '密碼錯誤（若要註冊新帳號請換一個帳號 ID）' }));
                return;
              }

              res.statusCode = 200;
              res.end(JSON.stringify({ ok: true, isNew: false, token: pwdHash, data: existing.data || {} }));
            } catch (err: any) {
              res.statusCode = 500;
              res.end(JSON.stringify({ ok: false, error: err?.message || 'Auth error' }));
            }
            return;
          }

          // 端點 D：依帳號隔離的雙向雲端同步（需帶 user 與 token 驗證）
          if (req.url.startsWith('/api/sync')) {
            const queryStr = req.url.includes('?') ? req.url.split('?')[1] : '';
            const params = new URLSearchParams(queryStr);
            const username = (params.get('user') || '').trim().toLowerCase();
            const token = (params.get('token') || '').trim();

            if (!username || !token) {
              res.statusCode = 200;
              res.end(JSON.stringify({ empty: true }));
              return;
            }

            if (req.method === 'GET') {
              const record = await readUserRecord(username);
              if (!record || record.legacyData || record.passwordHash !== token) {
                res.statusCode = 401;
                res.end(JSON.stringify({ ok: false, error: 'Unauthorized' }));
                return;
              }
              res.statusCode = 200;
              res.end(JSON.stringify(record.data || { empty: true }));
              return;
            }

            if (req.method === 'POST') {
              try {
                let bodyStr = '';
                for await (const chunk of req) bodyStr += chunk;
                const incoming = JSON.parse(bodyStr || '{}');
                const record = await readUserRecord(username);

                if (!record || record.legacyData || record.passwordHash !== token) {
                  res.statusCode = 401;
                  res.end(JSON.stringify({ ok: false, error: 'Unauthorized' }));
                  return;
                }

                record.data = incoming;
                await writeUserRecord(username, record);
                res.statusCode = 200;
                res.end(JSON.stringify({ ok: true }));
              } catch (err: any) {
                res.statusCode = 500;
                res.end(JSON.stringify({ ok: false, error: err?.message || 'Sync write failed' }));
              }
              return;
            }
          }

          // 端點 C：毫秒級整篇繁體中文翻譯
          if (req.url.startsWith('/api/translate') && req.method === 'POST') {
            try {
              let bodyStr = '';
              for await (const chunk of req) bodyStr += chunk;
              const { sentences } = JSON.parse(bodyStr || '{}');
              if (!Array.isArray(sentences) || sentences.length === 0) {
                res.statusCode = 400;
                res.end(JSON.stringify({ ok: false, error: 'Empty sentences' }));
                return;
              }

              const results = await Promise.all(
                sentences.map(async (sentence: string) => {
                  try {
                    const gtUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-TW&dt=t&q=${encodeURIComponent(sentence)}`;
                    const gtRes = await fetch(gtUrl, {
                      headers: { 'User-Agent': 'Mozilla/5.0' },
                    });
                    const gtData = await gtRes.json();
                    const rawZh = ((gtData as any)?.[0] || []).map((seg: any) => seg?.[0] || '').join('').trim();
                    return rawZh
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
                      .replace(/網絡/g, '網路')
                      .replace(/巨大的振盪/g, '劇烈的氣候擺盪');
                  } catch {
                    return '';
                  }
                })
              );

              res.statusCode = 200;
              res.end(JSON.stringify({ ok: true, translations: results }));
            } catch (err: any) {
              res.statusCode = 500;
              res.end(JSON.stringify({ ok: false, error: err?.message || 'Translate failed' }));
            }
            return;
          }

          const queryStr = req.url.includes('?') ? req.url.split('?')[1] : '';
          const targetUrl = new URLSearchParams(queryStr).get('url');
          if (!targetUrl) {
            res.statusCode = 400;
            res.end(JSON.stringify({ ok: false, error: 'Missing url' }));
            return;
          }

          try {
            const rawText = await fetchWithFallback(targetUrl);

            if (req.url.startsWith('/api/news')) {
              const blocks = rawText.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];
              const items = blocks
                .map((block) => {
                  const titleM = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
                  const linkM =
                    block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i) ||
                    block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i) ||
                    block.match(/<guid\b[^>]*>(https?:\/\/[^<]+)<\/guid>/i);
                  const descM =
                    block.match(/<(description|summary|content:encoded|content)\b[^>]*>([\s\S]*?)<\/\1>/i);

                  return {
                    title: titleM ? decodeEntities(titleM[1]) : '',
                    link: linkM ? decodeEntities(linkM[1]) : '',
                    description: descM ? decodeEntities(descM[2]) : '',
                  };
                })
                .filter((it) => it.title && it.link.startsWith('http'));

              res.statusCode = 200;
              res.end(JSON.stringify({ ok: true, items }));
              return;
            }

            let paragraphs: string[] = [];
            const jsonLdMatches = rawText.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
            for (const tag of jsonLdMatches) {
              const bodyMatch = tag.match(/"articleBody"\s*:\s*"((?:[^"\\]|\\.)*)"/);
              if (bodyMatch && bodyMatch[1]) {
                try {
                  const fullBody = JSON.parse(`"${bodyMatch[1]}"`);
                  const splitParas = fullBody
                    .split(/\n+/)
                    .map((p: string) => decodeEntities(p))
                    .filter((p: string) => p.length >= 40);
                  if (splitParas.length >= 2) {
                    paragraphs = splitParas;
                    break;
                  }
                } catch {
                  // 忽略
                }
              }
            }

            if (paragraphs.length < 2) {
              const cleanedHtml = rawText
                .replace(/<(script|style|nav|header|footer|aside|form|svg|noscript)\b[\s\S]*?<\/\1>/gi, ' ');
              const pMatches = cleanedHtml.match(/<p\b[^>]*>([\s\S]*?)<\/p>/gi) || [];
              paragraphs = pMatches
                .map((p) => decodeEntities(p))
                .filter(
                  (p) =>
                    p.length >= 45 &&
                    /[.!?]["”']?$/.test(p) &&
                    !/cookie|subscribe|sign up|advertisement|all rights reserved|privacy policy|terms of use|follow us|copyright/i.test(p)
                );
            }

            res.statusCode = 200;
            res.end(JSON.stringify({ ok: true, paragraphs: paragraphs.filter((p) => !/^Additional reporting by\b/i.test(p)) }));
          } catch (err: any) {
            res.statusCode = 500;
            res.end(JSON.stringify({ ok: false, error: err?.message || 'Fetch error' }));
          }
        });
      },
    },
    react(),
    tailwindcss(),
  ],
});


