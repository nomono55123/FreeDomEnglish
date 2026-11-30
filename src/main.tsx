import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';

let _geminiQueue: Promise<void> = Promise.resolve();
let _lastGeminiCallAt = 0;

function getStoredGeminiKey(): string {
  for (const k of ['hydrogen_gemini_key', 'gemini_api_key', 'geminiApiKey']) {
    const val = (localStorage.getItem(k) || '').trim();
    if (val.startsWith('AIzaSy')) return val;
  }
  for (let i = 0; i < localStorage.length; i++) {
    const keyName = localStorage.key(i);
    if (!keyName) continue;
    const val = (localStorage.getItem(keyName) || '').trim();
    if (val.startsWith('AIzaSy')) return val;
  }
  return '';
}

function saveStoredGeminiKey(apiKey: string) {
  const clean = (apiKey || '').trim();
  if (!clean.startsWith('AIzaSy')) return;
  localStorage.setItem('hydrogen_gemini_key', clean);
  localStorage.setItem('gemini_api_key', clean);
  localStorage.setItem('geminiApiKey', clean);
}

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

  // 雲端同步攔截：隨帳號自動雙向同步 Gemini API Key
  if (urlStr.includes('/api/sync')) {
    const method = (init?.method || 'GET').toUpperCase();
    if (method === 'POST' && typeof init?.body === 'string') {
      try {
        const payload = JSON.parse(init.body);
        const currentKey = getStoredGeminiKey();
        if (currentKey && payload && typeof payload === 'object') {
          payload.settings = {
            ...(payload.settings || {}),
            geminiKeyB64: btoa(currentKey),
          };
          init = { ...init, body: JSON.stringify(payload) };
        }
      } catch {
        // 保持原始請求
      }
      return _origFetch(input, init);
    }

    if (method === 'GET') {
      const res = await _origFetch(input, init);
      if (res.ok) {
        try {
          const cloned = res.clone();
          const data = await cloned.json();
          const b64 = data?.settings?.geminiKeyB64 || data?.data?.settings?.geminiKeyB64;
          if (typeof b64 === 'string' && b64.length > 10) {
            const decoded = atob(b64).trim();
            if (decoded.startsWith('AIzaSy') && getStoredGeminiKey() !== decoded) {
              saveStoredGeminiKey(decoded);
              window.dispatchEvent(new Event('storage'));
            }
          }
        } catch {
          // 忽略解析錯誤
        }
      }
      return res;
    }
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

// HYDROGEN_DIRECT_PDF_EXPORT: 攔截「輸出 PDF」，直接在背景生成標準 .pdf 檔案並觸發下載或 iOS 分享存檔
function loadHtml2Pdf(): Promise<any> {
  return new Promise((resolve, reject) => {
    if ((window as any).html2pdf) {
      resolve((window as any).html2pdf);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
    script.onload = () => resolve((window as any).html2pdf);
    script.onerror = () => reject(new Error('無法載入 PDF 產生器'));
    document.head.appendChild(script);
  });
}

document.addEventListener(
  'click',
  async (e: MouseEvent) => {
    const target = e.target as HTMLElement | null;
    const btn = target?.closest('button');
    if (!btn) return;
    const label = (btn.textContent || '').trim();
    if (!label.includes('輸出 PDF')) return;

    // 攔截原本會切換成全螢幕白底畫面的預設行為
    e.preventDefault();
    e.stopImmediatePropagation();

    const origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = '生成 PDF 中...';

    try {
      const html2pdf = await loadHtml2Pdf();

      // 從目前畫面與快取資料組裝乾淨的白底 A4 筆記 HTML（不影響現有暗黑畫面）
      const titleEl = document.querySelector('h1, h2, [class*="title"]');
      const rawTitle = (titleEl?.textContent || 'Hydrogen_精讀筆記').trim();
      const safeFilename = rawTitle.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40) + '.pdf';

      // 收集畫面上所有中英對照句對與筆記內容
      const sentenceBlocks = Array.from(document.querySelectorAll('main p, main div'))
        .filter((el) => {
          const t = (el.textContent || '').trim();
          return t.length > 15 && t.length < 600 && el.children.length === 0;
        })
        .map((el) => (el.textContent || '').trim());

      // 去除重複並配對排版
      const uniqueLines = Array.from(new Set(sentenceBlocks)).filter(
        (line) =>
          !line.includes('播放') &&
          !line.includes('上一句') &&
          !line.includes('靈感捕手') &&
          !line.includes('輸出 PDF') &&
          !line.includes('中英對照')
      );

      const container = document.createElement('div');
      container.style.cssText =
        'position:fixed;left:-9999px;top:0;width:720px;background:#ffffff;color:#111827;padding:36px 40px;font-family:-apple-system,BlinkMacSystemFont,"Noto Sans TC",sans-serif;line-height:1.65;';

      const headerHtml = `
        <div style="border-bottom:2px solid #111827;padding-bottom:12px;margin-bottom:20px;">
          <div style="font-size:11px;color:#6b7280;letter-spacing:1px;margin-bottom:4px;">HYDROGEN BILINGUAL READING NOTES</div>
          <h1 style="font-size:20px;font-weight:700;margin:0;color:#111827;">${rawTitle}</h1>
        </div>
      `;

      const bodyHtml = uniqueLines
        .map((line) => {
          const isChinese = /[\u4e00-\u9fa5]/.test(line);
          return isChinese
            ? `<p style="font-size:13.5px;color:#4b5563;margin:2px 0 14px 0;padding-left:10px;border-left:2px solid #eab308;">${line}</p>`
            : `<p style="font-size:14.5px;font-weight:600;color:#111827;margin:10px 0 2px 0;">${line}</p>`;
        })
        .join('');

      container.innerHTML = headerHtml + (bodyHtml || '<p>無可匯出的文章內容</p>');
      document.body.appendChild(container);

      const worker = html2pdf()
        .set({
          margin: [12, 12, 12, 12],
          filename: safeFilename,
          image: { type: 'jpeg', quality: 0.96 },
          html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        })
        .from(container);

      const pdfBlob: Blob = await worker.outputPdf('blob');
      container.remove();

      const pdfFile = new File([pdfBlob], safeFilename, { type: 'application/pdf' });

      // iPhone / 行動裝置優先呼叫原生分享面板（可直接點「儲存到檔案」或傳送到 LINE）
      if (navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
        await navigator.share({
          files: [pdfFile],
          title: rawTitle,
        });
      } else {
        // 電腦版或一般瀏覽器直接觸發標準 .pdf 檔案下載
        const url = URL.createObjectURL(pdfBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = safeFilename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }
    } catch (err) {
      console.error('PDF 匯出失敗:', err);
      alert('PDF 生成失敗，請稍後再試一次。');
    } finally {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  },
  true
);
