# Hydrogen — 雙語精讀與聽力內化平台 (Bilingual Listening & Intensive Reading Web App)

> **線上正式站**：`https://hydrogen-mvp.pages.dev`  
> **定位**：專為英語聽力進階與輸入／輸出分離（Input/Output Separation）設計的輕量化全端學習工具。支援手機端碎片化盲聽與跟讀、電腦端深度語境拆解與費曼筆記內化，並透過 Cloudflare KV 實現跨裝置雙向同步。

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

```text
hydrogen-mvp/
├── public/
│   ├── favicon.svg
│   └── manifest.json          # PWA 設定（支援 iOS 加入主畫面全螢幕使用）
├── src/
│   ├── data/
│   │   └── mockData.ts        # 內建初始示範文章與資料型別定義
│   ├── App.tsx                # 核心主程式（播放器、書庫篩選、生字庫、費曼筆記、API 串接與雲端同步）
│   ├── index.css              # Tailwind v4 全局樣式與自訂捲軸設定
│   └── main.tsx               # React 掛載入口
├── index.html                 # HTML 進入點（含 mobile-web-app-capable meta）
├── package.json               # 依賴與腳本配置（包含本地 Windows 單機版打包指令 pack:exe）
├── vite.config.ts             # Vite 建置設定
└── README.md                  # 本技術文件
