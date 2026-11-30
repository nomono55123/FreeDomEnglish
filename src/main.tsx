import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';

let _geminiQueue: Promise<void> = Promise.resolve();
let _lastGeminiCallAt = 0;

async function throttledGeminiFetch(
origFetch: typeof window.fetch,
input: RequestInfo | URL,
init?: RequestInit
): Promise<Response> {
const runTask = async (): Promise<Response> => {
const minIntervalMs = 5000;
const waitMs = Math.max(0, minIntervalMs - (Date.now() - _lastGeminiCallAt));
if (waitMs > 0) {
  await new Promise((r) => setTimeout(r, waitMs));
}

for (let attempt = 0; attempt < 3; attempt++) {
  _lastGeminiCallAt = Date.now();
  const res = await origFetch(input, init);
  if (res.status !== 429) {
    return res;
  }
  await new Promise((r) => setTimeout(r, 15000 * (attempt + 1)));
}

_lastGeminiCallAt = Date.now();
return origFetch(input, init);
};

const resultPromise = _geminiQueue.then(runTask, runTask);
_geminiQueue = resultPromise.then(() => undefined, () => undefined);
return resultPromise;
}

const _origFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

if (urlStr.includes('generativelanguage.googleapis.com')) {
return throttledGeminiFetch(_origFetch, input, init);
}

if (urlStr.includes('/api/translate') && init?.method?.toUpperCase() === 'POST' && typeof init.body === 'string') {
try {
  const parsed = JSON.parse(init.body);
  const sentences: string[] = Array.isArray(parsed?.sentences) ? parsed.sentences : [];
  if (sentences.length > 0) {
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

    const gasUrl = (
      localStorage.getItem('hydrogen_gas_url') ||
      'https://script.google.com/macros/s/AKfycbzuJllEhhk-Td5Mnpgr_hV5RFy6ftEkJD2ytB8gl5JpS3nyZr3I4qmjywqZrkcrwywD/exec'
    ).trim();

    if (gasUrl) {
      try {
        const gasResults: string[] = [];
        for (let i = 0; i < sentences.length; i += 20) {
          const chunk = sentences.slice(i, i + 20);
          const target = `${gasUrl}?q=${encodeURIComponent(JSON.stringify(chunk))}`;
          const res = await _origFetch(target);
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data?.translations)) {
              gasResults.push(...data.translations.map((t: string) => normalizeTw(t || '')));
            }
          }
        }
        if (gasResults.length === sentences.length && gasResults.some((t) => t.length > 0)) {
          return new Response(
            JSON.stringify({ ok: true, translations: gasResults }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
      } catch {
        // 退回 MyMemory
      }
    }

    const translateOne = async (s: string): Promise<string> => {
      const clean = (s || '').trim();
      if (!clean) return '';
      try {
        const mmUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean.slice(0, 480))}&langpair=en|zh-TW`;
        const res = await _origFetch(mmUrl);
        if (res.ok) {
          const data = await res.json();
          const tr = (data?.responseData?.translatedText || '').trim();
          if (tr && !/MYMEMORY WARNING/i.test(tr)) return normalizeTw(tr);
        }
      } catch {
        // 忽略
      }
      return '';
    };

    const results: string[] = [];
    for (let i = 0; i < sentences.length; i += 6) {
      const batch = sentences.slice(i, i + 6);
      const out = await Promise.all(batch.map((s) => translateOne(s)));
      results.push(...out);
    }

    if (results.some((t) => t.length > 0)) {
      return new Response(JSON.stringify({ ok: true, translations: results }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }
} catch {
  // 退回後端
}
}

return _origFetch(input, init);
};

createRoot(document.getElementById('root')!).render(
<StrictMode>
<App />
</StrictMode>
);
