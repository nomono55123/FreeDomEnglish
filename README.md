# Hydrogen — 雙語精讀與聽力內化平台 (Bilingual Listening & Intensive Reading Web App)

> **線上正式站**：`https://hydrogen-mvp.pages.dev`  
> **定位**：專為英語聽力進階與輸入／輸出分離（Input/Output Separation）設計的輕量化全端學習工具。支援手機端碎片化盲聽與跟讀、電腦端深度語境拆解與費曼筆記內化，並透過 Cloudflare KV 實現跨裝置雙向同步。

---

## 0. 開發演進脈絡與設計初衷 (Design Motivation & Evolution)

本專案從個人真實的英文學習痛點出發，歷經四個階段逐步演進：

1. **起步初衷：打破「看懂字卻聽不懂、學完就忘」的學習困境**
   * **起因**：想透過閱讀與聽力提升英文實力，但市面工具常將閱讀與聽力綁死在單一情境。
   * **解法（輸入／輸出分離架構）**：將學習拆成「手機端通勤盲聽輸入（預設純英文、慢速 `0.80x`、三段字幕切換與單句循環）」與「電腦端深度精讀輸出」，並透過 Cloudflare KV 實現跨裝置無縫同步。
2. **閱讀與內化痛點：背了單字不會用、長文讀完沒留下印象**
   * **觸發原因**：傳統字典只給死板釋義，脫離句子仍看不懂；讀完長文若沒有輸出很快遺忘。
   * **新增功能**：加入**語境式單字點擊查詢**（結合整句上下文呼叫 Gemini 解析當前語境含意並收入生字庫）與**費曼內化筆記**（AI 提煉一句話核心骨架，搭配個人重新詮釋與一鍵匯出 PDF 報告）。
3. **選材與分級痛點：外媒來源偏重美國本土、且總字數分級不符合「聽力體感」**
   * **觸發原因**：發現「文章總字數少」不代表「聽得懂」，單句超過 20 個字即會超出聽力工作記憶負荷；同時原本的新聞來源偏重美國故事，缺少俄烏戰爭、能源石油與全球股市等世界時事。
   * **新增功能**：在原有四大主題外新增第五欄**「國際時事」**（接入 Al Jazeera World 與 CNBC World Markets）並升級電腦版雙欄選單；同時將難度分級演算法改為以**平均單句單字數**與**長單字比例**即時計算。
4. **穩定性與成本優化：免費額度撞牆與手機人聲體驗**
   * **觸發原因**：早期模型排序曾優先打每日僅 20 次上限的 `gemini-3.8-flash` 導致 `429` 報錯；手機預設瀏覽器語音機械感較重。
   * **新增優化**：鎖定高免費額度的 `Flash Lite` 系列模型（500 RPD），並搭配 iOS「朗讀內容」的 `Ava (增強音質)` 語音包，在零額外訂閱成本下達到接近真人發音的聽力體驗。

---

## 1. 技術棧與系統架構 (Tech Stack & Architecture)

| 層級 | 技術選型 | 說明 |
| :--- | :--- | :--- |
| **前端框架** | React 19.3 + TypeScript + Vite 8 | 單頁應用（SPA），核心業務邏輯集中於 `src/App.tsx` |
| **樣式與圖示** | Tailwind CSS v4 (`@tailwindcss/vite`) + Lucide React | 響應式雙端排版（手機單欄沉浸播放器 / 電腦三欄精讀工作台） |
| **語音合成 (TTS)** | Web Speech API (`window.speechSynthesis`) | 零後端成本；預設**純英文 (`en_only`)**、語速 **`0.80x`**（支援 `0.80x / 0.90x / 1.00x / 1.15x` 循環切換） |
| **AI 引擎 (BYOK)** | Google Gemini REST API (`v1beta`) | 使用者自帶 API Key（存於本機 `localStorage`），優先調用高免費額度模型（500 RPD） |
| **詞典查詢** | Free Dictionary API + `/api/translate` | 雙軌平行查詢音標、英文釋義與上下文台灣繁體中文語境翻譯 |
| **雲端部署與儲存** | Cloudflare Pages + Cloudflare Workers + KV | 前端託管於 Pages，`/api/*` 路由代理至 Workers 處理外媒 RSS 解析、網頁正文抽取與 KV 雲端同步 |

---

## 2. 專案目錄結構 (Directory Structure)

* `public/`
  * `favicon.svg`：網站圖示
  * `manifest.json`：PWA 設定（支援 iOS 加入主畫面全螢幕使用）
* `src/`
  * `data/mockData.ts`：內建初始示範文章與資料型別定義
  * `App.tsx`：核心主程式（播放器、書庫篩選、生字庫、費曼筆記、API 串接與雲端同步）
  * `index.css`：Tailwind v4 全局樣式與自訂捲軸設定
  * `main.tsx`：React 掛載入口
* `index.html`：HTML 進入點（含 `mobile-web-app-capable` meta）
* `package.json`：依賴與腳本配置（包含本地 Windows 單機版打包指令 `pack:exe`）
* `vite.config.ts`：Vite 建置設定
* `README.md`：本技術文件

> **協作注意**：本機開發環境另有 `electron/` 與 `release/` 用於偶爾打包 Windows 免安裝單機版（`npm run pack:exe`），已列入 `.gitignore`，**修改網頁版時請勿將 `vite.config.ts` 設為 `base: './'` 或強制訪客模式**，以免影響 Cloudflare Pages 路由與帳號同步。

---

## 3. 核心學習流程與功能設計 (Core Features)

### ① 雙端分工工作流 (Input / Output Separation)
* **手機端（通勤聽力輸入）**：
  * 預設開啟 **`純英文`** 朗讀與 **`0.80x`** 慢速模式（適合搭配 iOS 輔助使用「朗讀內容」下載的 `Ava (增強音質)` 語音包）。
  * 支援三段字幕切換：`中英對照` → `純英字幕` → `盲聽模式`（Blind Listening），以及單句循環（Loop）與自動連播待播清單（Queue）。
* **電腦端（深度拆解與輸出）**：
  * **情境式單字點擊查詢**：點擊句子中的任意英文單字，即時結合整句上下文呼叫 Gemini 解析該單字在**當前語境**的精準中文含意與詞性，一鍵收入「生字庫」。
  * **費曼內化筆記（Feynman Technique）**：AI 自動提煉文章「一句話核心骨架」與關鍵詞；使用者可於右側輸入「用自己的話重新詮釋」，並支援一鍵匯出為可列印 / 另存 PDF 的排版報告。

### ② 聽力導向難度自動分級演算法 (`calcDifficultyFromSentences`)
以**平均單句單字數（Words Per Sentence）**與**長單字比例（`>= 8` 字母）**即時計算難度標籤：
* **`Easy`**：平均每句 **`< 14` 個單字** 且長單字比例 `< 15%`（單一主述結構，適合盲聽入門）。
* **`Med`**：平均每句 **`14 ~ 20` 個單字**（含單一子句，標準外媒節奏）。
* **`Hard`**：平均每句 **`> 20` 個單字** 或長單字比例 `>= 20%`（多重子句與學術長句）。

### ③ 五大興趣外媒 RSS 抓取引擎 (`RSS_FEEDS`)
電腦版彈窗採用響應式雙欄網格（`md:grid-cols-2`），內建五大主題分類與精選外媒源：
1. **心理人性**：NPR Health & Life、Aeon Essays
2. **科學大腦**：ScienceDaily (Mind & Brain / Strange & Offbeat)
3. **金融經濟**：NPR Business、The Conversation
4. **國際物語**：NPR Stories、BBC News
5. **國際時事**：Al Jazeera World（全球地緣政治、俄烏與能源局勢）、CNBC World Markets（世界股市、原油與全球總經）

---

## 4. API 端點與資料狀態規格 (API & State Schema)

### ① 後端 API 介面 (`/api/*`)
前端透過同源相對路徑呼叫 Cloudflare Worker 後端：

| 端點 | Method | 參數 / Payload | 用途 |
| :--- | :--- | :--- | :--- |
| `/api/auth` | `POST` | `{ username, password, action }` | 帳號登入 / 註冊，回傳 `{ username, token }` |
| `/api/sync` | `GET` | `?user=...&token=...&t=...` | 從 Cloudflare KV 拉取該帳號的最新文章、生字庫、筆記與刪除時間戳 |
| `/api/sync` | `POST` | `?user=...&token=...` + JSON Body | 將本地變動（`articles`, `vocab`, `captures`, `notes`, `lastDeletedAt`）寫入 KV |
| `/api/news` | `GET` | `?url=<RSS_URL>` | 代理抓取並解析指定外媒 RSS 清單（回傳最新文章標題與連結列表） |
| `/api/article` | `GET` | `?url=<ARTICLE_URL>` | 抓取目標新聞網頁 HTML 並抽取乾淨英文正文段落 |
| `/api/translate` | `POST` | `{ text, context }` | 免 API Key 的基礎翻譯備援端點 |

### ② 本機 `localStorage` 鍵值一覽
* `hydrogen_auth_session`：登入工作階段 `{ username, token, isGuest? }`
* `hydrogen_gemini_key`：使用者自填的 Google Gemini API Key
* `hydrogen_articles`：文章書庫陣列 `Article[]`（含中英對照句陣列 `sentences`、骨架 `summary`、`keywords`、`isStarred`）
* `hydrogen_vocab`：語境生字庫陣列 `VocabItem[]`（含單字、音標、語境釋義、出處原句與文章 ID）
* `hydrogen_captures`：靈感捕手標記的句子 ID 陣列 `string[]`
* `hydrogen_notes`：使用者撰寫的費曼詮釋筆記紀錄
* `hydrogen_queue_v1` / `hydrogen_auto_next`：待播清單文章 ID 順序與自動連播開關
* `hydrogen_last_deleted_at` / `hydrogen_deleted_vocab_v1`：跨裝置刪除衝突解決的時間戳與黑名單（防止舊裝置離線重連時把已刪除資料覆蓋回來）

---

## 5. 開發避坑與維運注意事項 (Important Caveats)

1. **Gemini API 免費額度限制 (`429 Too Many Requests`)**：
   * Google AI Studio 免費版中，`gemini-3.8-flash` 每日上限僅 **20 RPD**，極易觸發 `429`。
   * 程式碼中的 `CANDIDATE_MODELS` 已鎖定優先使用每日 **500 RPD / 15 RPM** 的 **`gemini-3.5-flash-lite`** 與 **`gemini-3.1-flash-lite`**，並於單字查詞的模型清單過濾中明確排除 `3.8` 系列。擴充 AI 功能時請務必維持此優先順序，並避免在迴圈中無節流併發大量請求。
2. **Cloudflare KV 免費方案寫入上限（1,000 Writes / Day）**：
   * Cloudflare KV 讀取免費額度為 100,000 次/天，但**寫入上限為 1,000 次/天**。
   * 任何自動同步邏輯（`POST /api/sync`）都必須具備「資料無實質變更時不發送寫入請求」的防抖（Debounce）與比對機制，避免背景輪詢耗盡寫入額度。
3. **跨裝置資料合併（Merge Strategy）**：
   * 從雲端拉取資料時，必須比對 `lastDeletedAt` 與 `hydrogen_deleted_vocab_v1`，確保在電腦端刪除的文章或生字，不會在手機開啟網頁時被手機舊快取重新推回雲端。

---

## 6. 本地開發與部署指南 (Local Dev & Deployment)

* **安裝依賴**：`npm install`
* **啟動本地開發伺服器**：`npm run dev`（預設 `http://localhost:5173`）
* **型別檢查與正式打包**：`npm run build`
* **自動部署**：本倉庫已綁定 Cloudflare Pages，凡推送（`git push`）至 `main` 分支，約 30–45 秒內即會自動建置並更新至 `https://hydrogen-mvp.pages.dev`。
