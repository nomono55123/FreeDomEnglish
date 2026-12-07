#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as OpenCC from 'opencc-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(REPO_ROOT, 'public', 'data');

const SINGLE_WORD_RE = /^[A-Za-z]+$/;
const DEFAULT_TOEIC_URL =
  'https://huggingface.co/datasets/kknono668/toeic-vocab-tw/resolve/main/data/toeic_vocabulary.json';
const DEFAULT_NGSL_URL =
  'https://raw.githubusercontent.com/RealKai42/qwerty-learner/master/public/dicts/english-2818.json';
const KYLEBING_FILES = [
  '初中.jsonl',
  '高中.jsonl',
  '四级.jsonl',
  '六级.jsonl',
  '考研.jsonl',
];

const parseArgs = () => {
  const args = process.argv.slice(2);
  let rawDir = '';
  let minStars = 4;
  for (const a of args) {
    if (a.startsWith('--raw-dir=')) rawDir = a.slice('--raw-dir='.length);
    if (a.startsWith('--min-stars=')) minStars = Number(a.slice('--min-stars='.length)) || 4;
  }
  return { rawDir, minStars };
};

const readOrDownloadJson = async (filePath, url) => {
  if (fs.existsSync(filePath)) {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  const data = await res.json();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data));
  return data;
};

const readOrDownloadText = async (filePath, url) => {
  if (fs.existsSync(filePath)) {
    return fs.readFileSync(filePath, 'utf-8');
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  const text = await res.text();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, text);
  return text;
};

const extractWordTokens = (sentence) => {
  const matches = String(sentence || '').toLowerCase().match(/[a-z]+/g);
  return new Set(matches || []);
};

const pickBestExample = (word, forms, examples) => {
  const valid = (examples || []).filter((ex) => {
    const en = String(ex?.english || '').trim();
    const zh = String(ex?.chinese || '').trim();
    return en.length >= 10 && zh.length > 0;
  });
  const exactMatches = valid.filter((ex) => extractWordTokens(ex.english).has(word));
  if (exactMatches.length > 0) {
    exactMatches.sort((a, b) => a.english.length - b.english.length);
    return exactMatches[0];
  }
  const formSet = new Set(forms);
  const formMatches = valid.filter((ex) => {
    const toks = extractWordTokens(ex.english);
    for (const f of formSet) {
      if (toks.has(f)) return true;
    }
    return false;
  });
  if (formMatches.length > 0) {
    formMatches.sort((a, b) => a.english.length - b.english.length);
    return formMatches[0];
  }
  return null;
};

const main = async () => {
  const { rawDir, minStars } = parseArgs();
  const cacheDir =
    rawDir ||
    path.join('/tmp', 'hydrogen-vocab-raw');
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.mkdirSync(path.join(cacheDir, 'kb'), { recursive: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const s2twp = OpenCC.Converter({ from: 'cn', to: 'twp' });

  console.log('Loading TOEIC & NGSL raw datasets...');
  const toeicRaw = await readOrDownloadJson(
    path.join(cacheDir, 'toeic_vocabulary.json'),
    DEFAULT_TOEIC_URL
  );
  const ngslRaw = await readOrDownloadJson(
    path.join(cacheDir, 'ngsl.json'),
    DEFAULT_NGSL_URL
  );

  // Load KyleBing fallback dictionary with sentences
  const kbMap = new Map();
  for (const fname of KYLEBING_FILES) {
    const encoded = encodeURIComponent(fname);
    const localPath = path.join(cacheDir, 'kb', encoded);
    const url = `https://raw.githubusercontent.com/KyleBing/english-vocabulary/master/full_line_jsonl/sentence/%E6%AD%A3%E5%BA%8F/${encoded}`;
    const text = await readOrDownloadText(localPath, url);
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      const row = JSON.parse(line);
      const w = String(row.word || '').trim().toLowerCase();
      if (!SINGLE_WORD_RE.test(w)) continue;
      if (!Array.isArray(row.sentences) || row.sentences.length === 0) continue;
      if (!kbMap.has(w)) kbMap.set(w, row);
    }
  }

  const ngslWordSet = new Set();
  const ngslWords = [];
  for (const item of ngslRaw) {
    const w = String(item?.name || '').trim().toLowerCase();
    if (!SINGLE_WORD_RE.test(w) || ngslWordSet.has(w)) continue;
    ngslWordSet.add(w);
    ngslWords.push({
      word: w,
      fallbackTrans: Array.isArray(item?.trans) ? item.trans.join('；') : '',
    });
  }

  const toeicByWord = new Map();
  for (const row of toeicRaw) {
    const rawWord = String(row?.english_word || '').trim();
    if (!SINGLE_WORD_RE.test(rawWord)) continue;
    const w = rawWord.toLowerCase();

    const formsSet = new Set([w]);
    for (const wf of row?.word_forms || []) {
      for (const f of wf?.forms || []) {
        const cleanF = String(f || '').trim().toLowerCase();
        if (SINGLE_WORD_RE.test(cleanF)) formsSet.add(cleanF);
      }
    }
    const wordForms = Array.from(formsSet);
    const chosen = pickBestExample(w, wordForms, row?.examples);
    if (!chosen) continue;

    const tags = ngslWordSet.has(w) ? ['ngsl', 'toeic'] : ['toeic'];
    toeicByWord.set(w, {
      word: w,
      meaning: String(row.chinese_definition || '').trim(),
      wordForms,
      sentence: chosen.english.trim(),
      sentenceZh: chosen.chinese.trim(),
      starRating: Number(row.star_rating) || 3,
      scoreRange: String(row.toeic_score_range || '').trim(),
      tags,
      source: 'builtin',
    });
  }

  // Build NGSL output (TOEIC-first, fallback to KyleBing + OpenCC s2twp)
  const ngslEntries = [];
  let kbFallbackCount = 0;
  for (const { word, fallbackTrans } of ngslWords) {
    const fromToeic = toeicByWord.get(word);
    if (fromToeic) {
      ngslEntries.push(fromToeic);
      continue;
    }
    const kb = kbMap.get(word);
    if (!kb) continue;

    const kbExamples = (kb.sentences || []).map((s) => ({
      english: String(s?.sentence || '').trim(),
      chinese: String(s?.translation || '').trim(),
    }));
    const chosen = pickBestExample(word, [word], kbExamples);
    if (!chosen) continue;

    const transParts = (kb.translations || [])
      .map((t) => {
        const pos = t?.type ? `${t.type}. ` : '';
        return `${pos}${String(t?.translation || '').trim()}`;
      })
      .filter(Boolean);
    const rawMeaning = transParts.join('；') || fallbackTrans;
    if (!rawMeaning) continue;

    kbFallbackCount += 1;
    ngslEntries.push({
      word,
      meaning: s2twp(rawMeaning),
      wordForms: [word],
      sentence: chosen.english,
      sentenceZh: s2twp(chosen.chinese),
      starRating: 4,
      scoreRange: '',
      tags: ['ngsl'],
      source: 'builtin',
    });
  }

  // Build TOEIC core output filtered by minStars
  const toeicEntries = Array.from(toeicByWord.values()).filter(
    (entry) => (entry.starRating || 0) >= minStars
  );

  const ngslOutPath = path.join(OUT_DIR, 'vocab_ngsl.json');
  const toeicOutPath = path.join(OUT_DIR, 'vocab_toeic.json');
  fs.writeFileSync(ngslOutPath, JSON.stringify(ngslEntries));
  fs.writeFileSync(toeicOutPath, JSON.stringify(toeicEntries));

  console.log(
    `Built vocab_ngsl.json: ${ngslEntries.length} words (${(
      fs.statSync(ngslOutPath).size / 1024
    ).toFixed(1)} KB, ${kbFallbackCount} from KyleBing + OpenCC twp)`
  );
  console.log(
    `Built vocab_toeic.json (minStars=${minStars}): ${toeicEntries.length} words (${(
      fs.statSync(toeicOutPath).size / 1024
    ).toFixed(1)} KB)`
  );
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
