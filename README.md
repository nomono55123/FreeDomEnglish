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
   * **新增優化**：優先使用高免費額度的 `Flash Lite` 系列模型（500 RPD，最後備援 `gemini-3.5-flash`），並搭配 iOS「朗讀內容」的 `Ava (增強音質)` 語音包，在零額外訂閱成本下達到接近真人發音的聽力體驗。

---

## 1. 技術棧與系統架構 (Tech Stack & Architecture)

| 層級 | 技術選型 | 說明 |
| :--- | :--- | :--- |
| **前端框架** | React 19.3 + TypeScript + Vite 8 | 單頁應用（SPA），核心業務邏輯集中於 `src/App.tsx` |
| **樣式與圖示** | Tailwind CSS v4 (`@tailwindcss/vite`) + Lucide React | 響應式雙端排版（手機單欄沉浸播放器 / 電腦三欄精讀工作台） |
| **語音合成 (TTS)** | Web Speech API (`window.speechSynthesis`) | 零後端成本；預設**純英文 (`en_only`)**、語速 **`0.80x`**（支援 `0.80x / 0.90x / 1.00x / 1.15x` 循環切換） |
| **AI 引擎 (BYOK)** | Google Gemini REST API (`v1beta`) | 使用者自帶 API Key（存於本機 `localStorage`，登入帳號後也會隨同步資料存進 Cloudflare KV 供跨裝置使用），優先調用高免費額度模型（500 RPD） |
| **詞典查詢** | Free Dictionary API + `/api/translate` | 雙軌平行查詢音標、英文釋義與上下文台灣繁體中文語境翻譯 |
| **雲端部署與儲存** | Cloudflare Pages + Cloudflare Workers + KV | 前端託管於 Pages，`/api/*` 路由代理至 Workers 處理外媒 RSS 解析、網頁正文抽取與 KV 雲端同步 |

---

## 2. 專案目錄結構 (Directory Structure)

* `public/`
  * `data/vocab_ngsl.json`：離線精簡產出之 NGSL 日常高頻字庫（2,815 字，動態載入）
  * `data/vocab_toeic.json`：離線精簡產出之 TOEIC 4★–5★ 核心字庫（5,134 字，動態載入）
  * `favicon.svg`：網站圖示
  * `manifest.json`：PWA 設定（支援 iOS 加入主畫面全螢幕使用）
* `scripts/`
  * `build-vocab-data.mjs`：離線詞庫前處理腳本（過濾片語、匹配例句、`opencc-js` 簡轉繁中並分檔輸出）
* `src/`
  * `components/VocabClozeQuiz.tsx`：SRS 語境例句挖空拼字測驗與雙詞庫切換元件
  * `data/mockData.ts`：內建初始示範文章與資料型別定義（含 `VocabItem` SRS 欄位）
  * `App.tsx`：核心主程式（播放器、書庫篩選、生字庫、費曼筆記、API 串接與雲端同步）
  * `index.css`：Tailwind v4 全局樣式、答對動畫與自訂捲軸設定
  * `lib/`：純邏輯模組（`geminiModels.ts`、`announce.ts`、`syncDedupe.ts`、`phrase.ts`、`easyEnglish.ts`、`articleQuality.ts`、`articleDedupe.ts`、`articleSort.ts`、`comprehensionQuiz.ts`、`accountStorage.ts`、`pdfExport.ts`、`vocabSrs.ts`、`resumePosition.ts`）
  * `main.tsx`：React 掛載入口；另負責 Gemini key 讀存、覆寫 `window.fetch`（Gemini 請求限速與 `429` 退避重試、`/api/sync` 夾帶與還原 key、`/api/translate` 先走 Google Apps Script）
* `functions/api/[[route]].ts`：Cloudflare Pages Functions 後端（`/api/*` 全部路由）
* `tests/`：`node:test` 測試（`npm test`）
* `index.html`：HTML 進入點（含 `mobile-web-app-capable` meta）
* `package.json`：依賴與腳本配置
* `vite.config.ts`：Vite 建置設定
* `README.md`：本技術文件

> **協作注意**：**修改網頁版時請勿將 `vite.config.ts` 設為 `base: './'` 或強制訪客模式**，以免影響 Cloudflare Pages 路由與帳號同步。

---

## 3. 核心學習流程與功能設計 (Core Features)

### ① 雙端分工工作流 (Input / Output Separation)
* **手機端（通勤聽力輸入）**：
  * 預設開啟 **`純英文`** 朗讀與 **`0.80x`** 慢速模式（適合搭配 iOS 輔助使用「朗讀內容」下載的 `Ava (增強音質)` 語音包）。
  * 支援三段字幕切換：`中英對照` → `純英字幕` → `盲聽模式`（Blind Listening），以及單句循環（Loop）與自動連播待播清單（Queue）。
* **電腦端（深度拆解與輸出）**：
  * **情境式單字點擊查詢**：點擊句子中的任意英文單字會立即暫停朗讀（記錄 `wasPlayingBeforeLookup`，並可於設定調整關閉視窗後是否自動續播），即時結合整句上下文呼叫 Gemini 解析該單字在**當前語境**的精準中文含意與詞性，一鍵收入「生字庫」。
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
| `/api/auth` | `POST` | `{ username, password, initialPayload }` | 帳號登入 / 註冊合一：帳號不存在即以 `initialPayload`（本機資料）建立新帳號並回傳 `{ ok, isNew: true, token, data }`；帳號已存在則比對密碼，正確回傳 `{ ok, isNew: false, token, data }`，錯誤回 `401`；帳號至少 2 字元、密碼至少 3 字元，否則 `400` |
| `/api/sync` | `GET` | `?user=...&token=...&t=...` | 從 Cloudflare KV 拉取該帳號的最新文章、生字庫、筆記、內建 SRS 進度與刪除時間戳 |
| `/api/sync` | `POST` | `?user=...&token=...` + JSON Body | 將本地變動（`articles`, `vocabList`, `builtinSrs`, `captures`, `notes`, `lastDeletedAt`）寫入 KV |
| `/api/news` | `GET` | `?url=<RSS_URL>` | 代理抓取並解析指定外媒 RSS 清單（回傳最新文章標題與連結列表） |
| `/api/article` | `GET` | `?url=<ARTICLE_URL>` | 抓取目標新聞網頁 HTML 並抽取乾淨英文正文段落 |
| `/api/translate` | `POST` | `{ sentences: string[] }` | 免 API Key 的整篇繁中翻譯端點（Edge 批次翻譯，失敗時逐句改走 Google Translate、MyMemory），回傳 `{ ok: true, translations: string[] }`（與 `sentences` 逐項對應）；`sentences` 為空回 `400` |

### ② 本機 `localStorage` 鍵值一覽
* `hydrogen_auth_session`：登入工作階段 `{ username, token, isGuest? }`
* `hydrogen_gemini_key`：使用者自填的 Google Gemini API Key
* `hydrogen_auto_resume_lookup`：查字視窗關閉後是否自動續播（`1` 開啟／`0` 維持暫停）
* `last_position`（依帳號隔離為 `hydrogen_u:<帳號>:last_position`）：本機上次閱讀之文章 ID 與句子索引（僅存本機，不同步至伺服器）
* `hydrogen_articles`（依帳號隔離為 `..._articles`）：文章書庫陣列 `Article[]`（含中英對照句陣列 `sentences`、骨架 `summary`、`keywords`、`isStarred`）
* `hydrogen_vocab`（依帳號隔離）：語境生字庫陣列 `VocabItem[]`（含單字、音標、語境釋義、出處原句與 SRS 欄位 `isTested` / `intervalDays` / `nextReviewAt`）
* `builtin_srs`（依帳號隔離）：內建 NGSL / TOEIC 單字已測驗之 SRS 排程映射表 `Record<string, SrsRecord>`
* `hydrogen_captures`：靈感捕手標記的句子 ID 陣列 `string[]`
* `hydrogen_notes`：使用者撰寫的費曼詮釋筆記紀錄
* `hydrogen_queue_v1` / `hydrogen_auto_next`：待播清單文章 ID 順序與自動連播開關
* `hydrogen_last_deleted_at` / `hydrogen_deleted_vocab_v1`：跨裝置刪除衝突解決的時間戳與黑名單（防止舊裝置離線重連時把已刪除資料覆蓋回來）

---

## 5. 開發避坑與維運注意事項 (Important Caveats)

1. **Gemini API 免費額度限制 (`429 Too Many Requests`)**：
   * Google AI Studio 免費版中，`gemini-3.8-flash` 每日上限僅 **20 RPD**，極易觸發 `429`。
   * 程式碼中的 `GEMINI_MODELS`（`src/lib/geminiModels.ts`，三處呼叫共用）依序為 **`gemini-3.5-flash-lite`**、**`gemini-3.1-flash-lite`**（每日 **500 RPD / 15 RPM**）、**`gemini-3.5-flash`**（最後備援）。擴充 AI 功能時請務必維持此優先順序，並避免在迴圈中無節流併發大量請求。
2. **Cloudflare KV 免費方案寫入上限（1,000 Writes / Day）**：
   * Cloudflare KV 讀取免費額度為 100,000 次/天，但**寫入上限為 1,000 次/天**。
   * 任何自動同步邏輯（`POST /api/sync`）都必須具備「資料無實質變更時不發送寫入請求」的防抖（Debounce）與比對機制，避免背景輪詢耗盡寫入額度。
3. **跨裝置資料合併（Merge Strategy）**：
   * 從雲端拉取資料時，必須比對 `lastDeletedAt` 與 `hydrogen_deleted_vocab_v1`，確保在電腦端刪除的文章或生字，不會在手機開啟網頁時被手機舊快取重新推回雲端。

---

## 6. 本地開發與部署指南 (Local Dev & Deployment)

* **安裝依賴**：`npm install`
* **重建內建單字 JSON**：`node scripts/build-vocab-data.mjs`
* **啟動本地開發伺服器**：`npm run dev`（`http://localhost:5174`，`strictPort`，埠被占用時不會自動換埠）
* **型別檢查與正式打包**：`npm run build`
* **執行測試**：`npm test`（即 `node --test "tests/*.test.ts"`）
* **程式碼檢查**：`npm run lint`
* **自動部署**：本倉庫已綁定 Cloudflare Pages，凡推送（`git push`）至 `main` 分支，約 30–45 秒內即會自動建置並更新至 `https://hydrogen-mvp.pages.dev`。

---

## 7. 規格書落實狀態（改進了什麼／沒改進什麼）

依據《Hydrogen 待改進項目與功能規格書》實作與取捨如下：

### ✅ 已改進項目
| 規格章節 | 項目 | 實作細節 |
| :--- | :--- | :--- |
| **1** | **首頁預設為文章列表 + 續讀捷徑** | 將初始 `activeTab` 改為 `'library'`（並將電腦左側與手機底部導覽首位改為書庫）；書庫頂部加入輕量「繼續閱讀」快捷條，並整併 PR #12 優化：`last_position` 本機記憶（重新整理後恢復上次文章與句數且開機同步不覆蓋）、`prevTabRef` 防重複拉取及切回播放器自動捲到目前句。 |
| **2** | **查詢生字時自動暫停播放** | `handleWordClick` 開啟查字視窗時立即暫停朗讀並取消語音，以 `wasPlayingBeforeLookupRef` 記錄開啟前狀態（擴展前後詞時不覆蓋）；設定頁提供「查字關閉後自動續播 / 維持暫停」切換開關，關閉視窗／加入生字皆統一執行。 |
| **3.1** | **獨立「單字練習」分頁 ＋ EPOP 風格兩段式拼字** | 獨立新增「單字練習」分頁（電腦自動隱藏右側費曼筆記欄、手機作答中隱藏頂部與底部列）；「生字庫」回歸純淨清單管理。作答中顯示完整中文句意與單字釋義（不進場朗讀、無字母音），單行自適應寬度格子防止長單字折行；拼對後原地亮綠補齊單字、**自動朗讀完整英文例句一次**，並在底部等高區域切換為「慢速 / 重聽 / 下一題」與「＋收入自建生字庫」面板。 |
| **3.2** | **SRS 間隔重複與抽題排程** | 每個單字記錄 `isTested`、`intervalDays`、`nextReviewAt`（同步至雲端 KV）；新字對 → `7` 天，複習對 → 間隔翻倍、最長 `180` 天（`7→14→28→56→112→180`），點 `💡` 答錯 → 重置為 `1` 天後複習再翻倍；自選單次題數 $n$，依 **40% 新字 + 60% 到期複習** 抽題並支援互補填滿；無可測字詞時顯示完成提示與最近複習時間。 |
| **3.3** | **NGSL + TOEIC 雙詞庫 Lazy Load** | 以 `scripts/build-vocab-data.mjs` 離線精簡產出 `public/data/vocab_ngsl.json`（2,815 字 / ~979 KB）與 `public/data/vocab_toeic.json`（5,134 字 / ~1.77 MB），僅於切換模式時動態載入；支援「僅自建生字 / 日常高頻 NGSL / 多益核心 TOEIC / 混合模式」四選一；於設定彈窗標註 `kknono668/toeic-vocab-tw`（CC BY-SA 4.0）等來源與授權。 |
| **3.4** | **電腦免切輸入法 ＋ 手機自製純英鍵盤** | 徹底移除原生 `<input>`：電腦端透過 `window.keydown` 優先讀取物理鍵位 `e.code`（`KeyA–KeyZ`），開著中文注音等輸入法也能直接拼英文；手機端內建純英文 QWERTY 虛擬鍵盤（徹底消除系統 `^ v ✓` 遮擋列與底部 `🌐／🎙️` 列，採 `24px` 加大號小寫鍵帽、`56px` 鍵高、固定 `8px` 緊湊列距並以底部留白托高至黃金拇指區），與答對 EPOP 面板共用 `264px + safe-area` 等高容器零跳動切換；詞態維持規則保留字尾（`____ed`）與不規則提示原形。 |

### ⚠️ 未改進／刻意取捨與限制說明
1. **舊版「聽覺隨堂考 (免看螢幕)」已移除取代**：依規格 3 將原本生字庫頁的純聽覺隨堂考全面改版為「SRS 例句拼字測驗」，目前畫面上不再保留純語音自動連播複習入口；若未來仍需通勤純聽生字複習，建議另行加回獨立按鈕。
2. **`vocab_toeic.json` 採 `4★–5★` 核心子集（5,134 字）**：原始 `kknono668/toeic-vocab-tw` 過濾片語後有 9,718 個單字（再扣除 139 筆例句不含任何詞形的資料後為 9,579 字，全量 JSON 約 3.5 MB）。為符合規格「精簡版約 1 MB～2 MB」目標，目前設定 `--min-stars=4`（1.77 MB raw / ~520 KB gzip），因此 `1★–3★`（含大部分 `780-900` 與 `900+` 進階字）尚未收錄；可隨時重跑 `node scripts/build-vocab-data.mjs --min-stars=1` 產生完整版。
3. **NGSL 來源路徑差異與極少數缺字**：規格提到的 `NGSL_1.2.json` 在 `RealKai42/qwerty-learner` 實際檔名為 `public/dicts/english-2818.json`（2,817 個單字詞條）；其中 2,739 筆直接對應 TOEIC 繁中例句，76 筆由 `KyleBing/english-vocabulary` 經 `opencc-js`（`cn → twp`）轉換繁中補齊，另有 2 筆在前述詞庫均無包含自身例句而略過（如 `which`），實產 **2,815 字**（未壓縮 JSON 約 979 KB，gzip 後約 290 KB，比規格預估 500–800 KB 略高約 180 KB）。
4. **多字片語不參與拼字測驗**：使用者從文章收藏的片語（如 `look up`）仍會正常保存、顯示於生字庫清單與同步，但為維持無 Enter 單字格子節奏，不會被抽入拼字測驗。
5. **詞態變化單一目標判定**：為讓每個字母底線格具備固定長度與即時紅字檢查，目前針對「例句詞態變化」採「規則字尾保留＋拼原形」或「不規則以句中詞形作答並附原形提示」擇一對齊，未實作同一題同時接受兩種不同字長的動態判定。
6. **手機自製網頁鍵盤特性**：因不呼叫系統鍵盤（避免被 iOS `^ v ✓` 與 `🌐／🎙️` 列遮擋），故不支援系統滑動打字（Swipe）與 iOS 震動回饋，改以明確按壓微縮高亮提升手感；外接藍牙實體鍵盤仍可透過 `keydown` 直接輸入。
