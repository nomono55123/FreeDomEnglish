// HYDROGEN_DIRECT_TRANSLATE: 使用瀏覽器端網路直連支援 CORS 的翻譯節點（繞過機房 IP 與瀏覽器跨域限制）
const _origFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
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

        const lingvaHosts = [
          'https://lingva.ml',
          'https://lingva.lunar.icu',
          'https://translate.plausibility.cloud',
        ];

        const translateOne = async (s: string): Promise<string> => {
          const clean = (s || '').trim();
          if (!clean) return '';

          // 路線 1：Lingva 多節點（支援 CORS，底層為 Google 翻譯引擎）
          for (const host of lingvaHosts) {
            try {
              const res = await _origFetch(`${host}/api/v1/en/zh_HANT/${encodeURIComponent(clean)}`);
              if (res.ok) {
                const data = await res.json();
                const tr = (data?.translation || '').trim();
                if (tr) return normalizeTw(tr);
              }
            } catch {
              // 切換下一個 Lingva 節點
            }
          }

          // 路線 2：MyMemory 瀏覽器端直連（原生支援 CORS，走使用者家用/手機 IP 不受機房限制）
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
        for (let i = 0; i < sentences.length; i += 5) {
          const batch = sentences.slice(i, i + 5);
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
      // 忽略並退回後端
    }
  }
  return _origFetch(input, init);
};
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)


