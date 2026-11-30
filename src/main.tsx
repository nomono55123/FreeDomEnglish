// HYDROGEN_DIRECT_TRANSLATE: 優先使用瀏覽器端網路直連翻譯，繞過雲端機房 IP 限制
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

        const translateOne = async (s: string): Promise<string> => {
          const clean = (s || '').trim();
          if (!clean) return '';
          try {
            const gtUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-TW&dt=t&q=${encodeURIComponent(clean)}`;
            const res = await _origFetch(gtUrl);
            if (!res.ok) return '';
            const data = await res.json();
            const raw = (data?.[0] || []).map((seg: any) => seg?.[0] || '').join('').trim();
            return raw ? normalizeTw(raw) : '';
          } catch {
            return '';
          }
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
      // 解析失敗則退回原始雲端 API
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

