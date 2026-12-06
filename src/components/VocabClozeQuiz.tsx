import React, { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  ArrowLeft,
  BookOpen,
  BookmarkCheck,
  BookmarkPlus,
  CheckCircle2,
  Gauge,
  Lightbulb,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type { VocabItem } from '../data/mockData';
import {
  computeNextSrs,
  formatRelativeReviewTime,
  getQuizPoolStats,
  mergeVocabCandidates,
  resolveClozePrompt,
  selectSrsQuizDeck,
  type BuiltinVocabEntry,
  type QuizCandidate,
  type SrsRecord,
  type VocabPracticeMode,
} from '../lib/vocabSrs';

interface VocabClozeQuizProps {
  mode: VocabPracticeMode;
  onModeChange: (mode: VocabPracticeMode) => void;
  questionCount: number;
  onQuestionCountChange: (count: number) => void;
  userVocab: VocabItem[];
  builtinSrs: Record<string, SrsRecord>;
  onRecordAnswer: (candidate: QuizCandidate, isCorrect: boolean, nextSrs: SrsRecord) => void;
  onSaveToUserVocab: (candidate: QuizCandidate, nextSrs?: SrsRecord) => void;
  onSpeakText: (text: string, rateOverride?: number) => void;
  onStopSpeaking: () => void;
  onSessionActiveChange?: (active: boolean) => void;
}

interface SessionResultItem {
  word: string;
  meaning: string;
  usedHint: boolean;
  nextIntervalDays: number;
}

let cachedNgsl: BuiltinVocabEntry[] | null = null;
let cachedToeic: BuiltinVocabEntry[] | null = null;

const MODE_OPTIONS: { id: VocabPracticeMode; label: string; desc: string }[] = [
  { id: 'user', label: '僅自建生字', desc: '只測驗你從文章收藏的單字' },
  { id: 'ngsl', label: '日常高頻 NGSL', desc: '2,800+ 日常核心字彙（繁中＋例句）' },
  { id: 'toeic', label: '多益核心 TOEIC', desc: '5,100+ 4★–5★ 商務核心字彙' },
  { id: 'mixed', label: '混合模式', desc: '自建生字 + 日常高頻 + 多益核心共用排程' },
];

export const VocabClozeQuiz: React.FC<VocabClozeQuizProps> = ({
  mode,
  onModeChange,
  questionCount,
  onQuestionCountChange,
  userVocab,
  builtinSrs,
  onRecordAnswer,
  onSaveToUserVocab,
  onSpeakText,
  onStopSpeaking,
  onSessionActiveChange,
}) => {
  const [ngslData, setNgslData] = useState<BuiltinVocabEntry[]>(cachedNgsl || []);
  const [toeicData, setToeicData] = useState<BuiltinVocabEntry[]>(cachedToeic || []);
  const [failedMode, setFailedMode] = useState<VocabPracticeMode | null>(null);

  const [sessionPhase, setSessionPhase] = useState<'setup' | 'active' | 'summary'>('setup');
  const [questionPhase, setQuestionPhase] = useState<'typing' | 'answered'>('typing');
  const [deck, setDeck] = useState<QuizCandidate[]>([]);
  const [qIdx, setQIdx] = useState<number>(0);
  const [typedInput, setTypedInput] = useState<string>('');
  const [usedHint, setUsedHint] = useState<boolean>(false);
  const [lastAnsweredSrs, setLastAnsweredSrs] = useState<SrsRecord | null>(null);
  const [practiceSlow, setPracticeSlow] = useState<boolean>(false);
  const [sessionResults, setSessionResults] = useState<SessionResultItem[]>([]);
  const [keyboardHeight, setKeyboardHeight] = useState<number>(300);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const maxViewportHeightRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerHeight : 844
  );

  useEffect(() => {
    onSessionActiveChange?.(sessionPhase === 'active');
  }, [sessionPhase, onSessionActiveChange]);

  useEffect(() => {
    return () => {
      onSessionActiveChange?.(false);
    };
  }, [onSessionActiveChange]);

  // 透過 visualViewport 記錄手機軟鍵盤實際高度，讓答對面板與鍵盤等高無縫銜接
  useEffect(() => {
    if (sessionPhase !== 'active' || typeof window === 'undefined' || !window.visualViewport) {
      return;
    }
    const vv = window.visualViewport;
    maxViewportHeightRef.current = Math.max(maxViewportHeightRef.current, window.innerHeight, vv.height);

    const handleResize = () => {
      if (vv.height > maxViewportHeightRef.current) {
        maxViewportHeightRef.current = vv.height;
      }
      const diff = Math.round(maxViewportHeightRef.current - vv.height);
      if (diff >= 140 && diff <= 460) {
        setKeyboardHeight(Math.max(250, Math.min(360, diff)));
      }
    };

    vv.addEventListener('resize', handleResize);
    return () => {
      vv.removeEventListener('resize', handleResize);
    };
  }, [sessionPhase]);

  const needNgsl = mode === 'ngsl' || mode === 'mixed';
  const needToeic = mode === 'toeic' || mode === 'mixed';
  const missingNgsl = needNgsl && ngslData.length === 0;
  const missingToeic = needToeic && toeicData.length === 0;
  const loadError = failedMode === mode ? '詞庫載入失敗，請確認網路連線後再試。' : '';
  const loadingMode = (missingNgsl || missingToeic) && !loadError;

  // Lazy Load 雙詞庫 JSON：僅在切換到需要該詞庫的模式時動態下載
  useEffect(() => {
    let cancelled = false;
    if (!missingNgsl && !missingToeic) {
      return;
    }

    const tasks: Promise<void>[] = [];
    if (missingNgsl) {
      tasks.push(
        (cachedNgsl
          ? Promise.resolve(cachedNgsl)
          : fetch('/data/vocab_ngsl.json').then((r) => {
              if (!r.ok) throw new Error(`HTTP ${r.status}`);
              return r.json();
            })
        ).then((data: BuiltinVocabEntry[]) => {
          cachedNgsl = data;
          if (!cancelled) setNgslData(data);
        })
      );
    }
    if (missingToeic) {
      tasks.push(
        (cachedToeic
          ? Promise.resolve(cachedToeic)
          : fetch('/data/vocab_toeic.json').then((r) => {
              if (!r.ok) throw new Error(`HTTP ${r.status}`);
              return r.json();
            })
        ).then((data: BuiltinVocabEntry[]) => {
          cachedToeic = data;
          if (!cancelled) setToeicData(data);
        })
      );
    }

    Promise.all(tasks)
      .then(() => {
        if (!cancelled) setFailedMode(null);
      })
      .catch(() => {
        if (!cancelled) setFailedMode(mode);
      });

    return () => {
      cancelled = true;
    };
  }, [mode, missingNgsl, missingToeic]);

  const candidates = useMemo(
    () => mergeVocabCandidates(mode, userVocab, ngslData, toeicData, builtinSrs),
    [mode, userVocab, ngslData, toeicData, builtinSrs]
  );

  const poolStats = useMemo(() => getQuizPoolStats(candidates), [candidates]);
  const availableCount = poolStats.freshCount + poolStats.dueCount;

  const currentQuestion = sessionPhase === 'active' ? deck[qIdx] || null : null;
  const cloze = useMemo(() => {
    if (!currentQuestion) return null;
    return resolveClozePrompt(
      currentQuestion.word,
      currentQuestion.sentenceEn,
      currentQuestion.wordForms
    );
  }, [currentQuestion]);

  const isCurrentInUserVocab = useMemo(() => {
    if (!currentQuestion) return false;
    const key = currentQuestion.word.trim().toLowerCase();
    return userVocab.some((v) => v.word.trim().toLowerCase() === key);
  }, [currentQuestion, userVocab]);

  const activeSpeechRate = practiceSlow ? 0.75 : 1.0;

  const startQuizSession = () => {
    if (loadingMode || availableCount === 0) return;
    const selected = selectSrsQuizDeck(candidates, questionCount);
    if (selected.length === 0) return;

    onStopSpeaking();
    flushSync(() => {
      setDeck(selected);
      setQIdx(0);
      setTypedInput('');
      setUsedHint(false);
      setLastAnsweredSrs(null);
      setQuestionPhase('typing');
      setSessionResults([]);
      setSessionPhase('active');
    });

    inputRef.current?.focus();
  };

  const handleExitQuiz = () => {
    onStopSpeaking();
    setSessionPhase('setup');
    setQuestionPhase('typing');
    setTypedInput('');
    setUsedHint(false);
    setLastAnsweredSrs(null);
  };

  const handleTypingChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!currentQuestion || !cloze || questionPhase !== 'typing') return;
    const expected = cloze.expectedWord;
    const cleaned = e.target.value.replace(/[^a-zA-Z]/g, '').slice(0, expected.length);
    setTypedInput(cleaned);

    if (cleaned.length === expected.length && cleaned.toLowerCase() === expected.toLowerCase()) {
      const isCorrect = !usedHint;
      const nextSrs = computeNextSrs(currentQuestion, isCorrect);
      onRecordAnswer(currentQuestion, isCorrect, nextSrs);
      setLastAnsweredSrs(nextSrs);
      setSessionResults((prev) => [
        ...prev,
        {
          word: expected,
          meaning: currentQuestion.meaning,
          usedHint,
          nextIntervalDays: nextSrs.intervalDays,
        },
      ]);
      setQuestionPhase('answered');

      // 收起手機鍵盤，無縫交棒給底部等高操作面板，並自動朗讀完整英文例句一次
      inputRef.current?.blur();
      onSpeakText(currentQuestion.sentenceEn, activeSpeechRate);
    }
  };

  const handleRevealHint = () => {
    if (!currentQuestion || questionPhase !== 'typing') return;
    setUsedHint(true);
    inputRef.current?.focus();
  };

  const handleNextQuestion = () => {
    onStopSpeaking();
    if (qIdx + 1 < deck.length) {
      flushSync(() => {
        setQIdx((prev) => prev + 1);
        setTypedInput('');
        setUsedHint(false);
        setLastAnsweredSrs(null);
        setQuestionPhase('typing');
      });
      // 在使用者點擊「下一題」的同步事件內聚焦輸入框，確保 iOS Safari 無縫彈出鍵盤
      inputRef.current?.focus();
    } else {
      setQuestionPhase('typing');
      setSessionPhase('summary');
    }
  };

  const handleToggleSlowAndReplay = () => {
    if (!currentQuestion) return;
    const nextSlow = !practiceSlow;
    setPracticeSlow(nextSlow);
    onSpeakText(currentQuestion.sentenceEn, nextSlow ? 0.75 : 1.0);
  };

  // 電腦版答對檢視態支援快捷鍵：Enter / Space 進下一題、R 重聽整句
  useEffect(() => {
    if (sessionPhase !== 'active' || questionPhase !== 'answered' || !currentQuestion) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        handleNextQuestion();
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        onSpeakText(currentQuestion.sentenceEn, activeSpeechRate);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const correctCount = sessionResults.filter((r) => !r.usedHint).length;

  // ====== 視圖 A：題庫與題數設定頁 ======
  if (sessionPhase === 'setup') {
    return (
      <div className="max-w-2xl w-full mx-auto p-5 sm:p-8 space-y-5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-amber-300" />
            <h2 className="text-xl font-bold text-white">單字拼字練習</h2>
          </div>
          <span className="text-[11px] px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400">
            自建 {userVocab.length} 字 · 內建已排程 {Object.keys(builtinSrs).length} 字
          </span>
        </div>

        <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 sm:p-6 space-y-4">
          <div className="text-xs text-zinc-400">選擇練習詞庫</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {MODE_OPTIONS.map((opt) => {
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onModeChange(opt.id)}
                  className={`text-left px-3 py-3 rounded-xl border transition cursor-pointer ${
                    active
                      ? 'bg-amber-400/15 border-amber-400/60 text-amber-200'
                      : 'bg-zinc-950/70 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                  }`}
                >
                  <div className="text-xs font-semibold">{opt.label}</div>
                  <div className="text-[11px] opacity-75 mt-1 line-clamp-2 leading-snug">
                    {opt.desc}
                  </div>
                </button>
              );
            })}
          </div>

          {loadingMode ? (
            <div className="text-xs text-amber-300 bg-zinc-950/80 border border-zinc-800 rounded-xl px-4 py-3">
              ⏳ 正在動態載入內建字庫資料...
            </div>
          ) : loadError ? (
            <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-4 py-3">
              {loadError}
            </div>
          ) : (
            <>
              <div className="bg-zinc-950/70 border border-zinc-800/80 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="text-zinc-300">
                  可抽題詞彙：<span className="font-semibold text-white">{availableCount}</span> /{' '}
                  {poolStats.totalEligible}（新字 {poolStats.freshCount} · 到期複習{' '}
                  {poolStats.dueCount}）
                </div>
                <span className="text-[11px] text-zinc-500">
                  40% 新字 + 60% 到期複習（不足自動補滿）
                </span>
              </div>

              {availableCount === 0 ? (
                <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4 text-xs text-emerald-200 leading-relaxed">
                  {poolStats.totalEligible === 0
                    ? '目前此模式尚無可拼字測驗的單字（多字片語僅保留於生字庫瀏覽，不參與單字拼字）。可切換「日常高頻 NGSL」或「多益核心 TOEIC」開始練習！'
                    : `🎉 已完成目前所有新字與到期複習！下一批複習將於「${formatRelativeReviewTime(
                        poolStats.earliestNextReviewAt || 0
                      )}」開放。`}
                </div>
              ) : (
                <div className="space-y-4 pt-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-zinc-400">每次題數：</span>
                    {[5, 10, 20, 30].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => onQuestionCountChange(n)}
                        className={`px-3 py-1.5 rounded-full text-xs border transition cursor-pointer ${
                          questionCount === n
                            ? 'bg-amber-300 text-zinc-950 border-amber-300 font-semibold'
                            : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {n} 題
                      </button>
                    ))}
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={questionCount}
                      onChange={(e) => {
                        const v = Math.max(1, Math.min(100, Number(e.target.value) || 1));
                        onQuestionCountChange(v);
                      }}
                      aria-label="自訂測驗題數"
                      className="w-16 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-center text-zinc-200 focus:outline-none focus:border-amber-400/50"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={startQuizSession}
                    className="w-full py-3 rounded-full bg-amber-300 hover:bg-amber-200 text-zinc-950 font-bold text-sm inline-flex items-center justify-center gap-2 transition cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4" />
                    開始單字拼字練習（{Math.min(questionCount, availableCount)} 題）
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-4 text-xs text-zinc-400 space-y-1.5 leading-relaxed">
          <div className="text-zinc-200 font-medium">練習方式說明</div>
          <p>• 看完整中文句意與單字釋義拼出英文，免按 Enter 即時對字；想不出來可點 💡 查看答案（將記為明天複習）。</p>
          <p>• 拼對後自動朗讀完整英文例句一次，下方會展開大按鈕面板可重聽、切換慢速，點「下一題」即可無縫接續鍵盤。</p>
        </div>
      </div>
    );
  }

  // ====== 視圖 B：測驗結算頁 ======
  if (sessionPhase === 'summary') {
    return (
      <div className="max-w-2xl w-full mx-auto p-5 sm:p-8 space-y-5">
        <div className="bg-zinc-900/90 border border-zinc-800 rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-emerald-300 font-bold text-base">
              <CheckCircle2 className="w-5 h-5" />
              <span>本次 SRS 拼字練習完成！</span>
            </div>
            <span className="text-xs text-zinc-300">
              無提示答對 <strong className="text-emerald-300">{correctCount}</strong> /{' '}
              {sessionResults.length} 題
            </span>
          </div>

          <div className="space-y-2 max-h-[50dvh] overflow-y-auto pr-1">
            {sessionResults.map((r, i) => (
              <div
                key={`${r.word}-${i}`}
                className="flex items-center justify-between gap-2 bg-zinc-950/80 border border-zinc-800/80 rounded-xl px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-white mr-2">{r.word}</span>
                  <span className="text-zinc-400">{r.meaning}</span>
                </div>
                <span
                  className={`shrink-0 text-[11px] px-2.5 py-0.5 rounded-full ${
                    r.usedHint
                      ? 'bg-amber-500/15 text-amber-300'
                      : 'bg-emerald-500/15 text-emerald-300'
                  }`}
                >
                  {r.usedHint ? '💡 明天複習 (1 天)' : `✓ ${r.nextIntervalDays} 天後複習`}
                </span>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setSessionPhase('setup')}
              className="px-4 py-2.5 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium transition cursor-pointer"
            >
              調整詞庫／題數
            </button>
            {availableCount > 0 && (
              <button
                type="button"
                onClick={startQuizSession}
                className="px-5 py-2.5 rounded-full bg-amber-300 hover:bg-amber-200 text-zinc-950 font-bold text-xs inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                再練一輪
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ====== 視圖 C：全專注作答視圖（EPOP 風格兩段式：typing ↔ answered） ======
  if (!currentQuestion || !cloze) return null;

  const isAnswered = questionPhase === 'answered';
  const completedWordDisplay = cloze.matchedInSentence || cloze.expectedWord;
  const progressPct = ((qIdx + (isAnswered ? 1 : 0)) / deck.length) * 100;

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 bg-zinc-950">
      {/* 極簡頂部進度列（像 EPOP 一樣乾淨，釋放垂直空間） */}
      <div className="shrink-0 max-w-2xl w-full mx-auto px-4 pt-3 pb-2 flex items-center gap-3">
        <button
          type="button"
          onClick={handleExitQuiz}
          aria-label="結束練習"
          className="p-2 -ml-1 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900 transition cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <div className="flex-1 space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-amber-300 font-semibold">
              {qIdx + 1} / {deck.length}
            </span>
            <div className="flex items-center gap-1.5">
              <span className="px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300">
                {currentQuestion.source === 'user'
                  ? '自建生字'
                  : currentQuestion.tags.includes('ngsl')
                  ? 'NGSL 高頻'
                  : 'TOEIC 核心'}
              </span>
              {isAnswered && lastAnsweredSrs ? (
                <span className="px-2 py-0.5 rounded-full bg-teal-500/20 border border-teal-400/40 text-teal-200 font-medium">
                  {formatRelativeReviewTime(lastAnsweredSrs.nextReviewAt)}
                </span>
              ) : (
                <span
                  className={`px-2 py-0.5 rounded-full ${
                    currentQuestion.isTested
                      ? 'bg-sky-500/15 text-sky-300'
                      : 'bg-emerald-500/15 text-emerald-300'
                  }`}
                >
                  {currentQuestion.isTested
                    ? `複習 · ${currentQuestion.intervalDays} 天`
                    : '首次新字'}
                </span>
              )}
            </div>
          </div>
          <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-amber-300 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* 上半部：題目卡片區（答對前後位置穩定不跳動） */}
      <div className="flex-1 overflow-y-auto px-4 py-2 flex flex-col justify-center">
        <div className="max-w-2xl w-full mx-auto space-y-4">
          <div
            className={`rounded-3xl border p-5 sm:p-7 space-y-4 transition ${
              isAnswered
                ? 'bg-zinc-900/95 border-emerald-400/50 animate-vocab-correct'
                : 'bg-zinc-900/90 border-zinc-800'
            }`}
          >
            {/* 完整中文句子 + 目標單字中文解釋（作答中即完整提供，看中文拼英文） */}
            <div className="space-y-1.5">
              {currentQuestion.sentenceZh && (
                <p className="text-base sm:text-xl font-semibold text-white leading-relaxed">
                  {currentQuestion.sentenceZh}
                </p>
              )}
              <div className="text-xs sm:text-sm text-amber-300/95 font-medium leading-relaxed">
                {currentQuestion.meaning}
              </div>
            </div>

            <div className="border-t border-zinc-800/80 pt-4 space-y-2">
              {/* 英文語境例句：作答中挖空，答對瞬間補齊為亮綠色高亮膠囊 */}
              <p className="text-lg sm:text-2xl text-zinc-100 leading-relaxed font-medium">
                {cloze.matchedInSentence ? (
                  <>
                    <span>{cloze.sentenceBefore}</span>
                    {isAnswered ? (
                      <span className="inline-block mx-1 px-2.5 py-0.5 rounded-xl bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 font-bold">
                        {completedWordDisplay}
                      </span>
                    ) : (
                      <span className="inline-flex items-baseline mx-1 px-2.5 py-0.5 rounded-xl bg-amber-400/15 border border-amber-400/40 text-amber-200 font-mono text-base sm:text-xl">
                        {typedInput
                          ? typedInput.padEnd(cloze.expectedWord.length, '_')
                          : `${cloze.expectedWord[0]}${'_'.repeat(
                              Math.max(0, cloze.expectedWord.length - 1)
                            )}`}
                        {cloze.preservedSuffix && (
                          <span className="text-zinc-300">{cloze.preservedSuffix}</span>
                        )}
                      </span>
                    )}
                    <span>{cloze.sentenceAfter}</span>
                  </>
                ) : (
                  <span>{currentQuestion.sentenceEn}</span>
                )}
              </p>

              {cloze.baseWordHint && !isAnswered && (
                <p className="text-[11px] text-sky-300/90">
                  💡 本句出現詞態變化（原形：{cloze.baseWordHint}，請依句中詞形拼寫）
                </p>
              )}
            </div>

            {/* 方案 A 拼字格子區 + 常駐 <input>（始終掛載以維持 iOS 鍵盤穩定性，答對態隱藏不佔版） */}
            <div className={isAnswered ? 'sr-only pointer-events-none' : 'space-y-2.5 pt-1'}>
              <div className="flex items-center gap-2">
                <div
                  onClick={() => inputRef.current?.focus()}
                  className="relative flex-1 min-h-[54px] bg-zinc-950 border border-zinc-700/80 focus-within:border-amber-400/70 rounded-2xl px-3 py-2 flex items-center justify-center flex-wrap gap-1.5 cursor-text"
                >
                  {cloze.expectedWord.split('').map((targetCh, idx) => {
                    const typedCh = typedInput[idx];
                    const hasTyped = typedCh !== undefined;
                    const isCharRight =
                      hasTyped && typedCh.toLowerCase() === targetCh.toLowerCase();
                    const isCurrentCursor = idx === typedInput.length;

                    let boxStyle = 'border-zinc-700 text-zinc-600';
                    if (hasTyped) {
                      boxStyle = isCharRight
                        ? 'border-amber-300/80 text-white bg-zinc-900'
                        : 'border-rose-500 text-rose-400 bg-rose-500/15';
                    } else if (isCurrentCursor) {
                      boxStyle = 'border-amber-400/70 text-zinc-500';
                    }

                    return (
                      <span
                        key={idx}
                        className={`w-7 h-9 sm:w-8 sm:h-10 border-b-2 rounded-t-md flex items-center justify-center font-mono text-lg sm:text-xl font-bold select-none transition ${boxStyle}`}
                      >
                        {hasTyped ? (
                          typedCh
                        ) : idx === 0 && typedInput.length === 0 ? (
                          <span className="text-zinc-500/50">{targetCh}</span>
                        ) : (
                          ''
                        )}
                      </span>
                    );
                  })}
                  {cloze.preservedSuffix && (
                    <span className="font-mono text-base sm:text-lg text-zinc-400 pl-0.5 select-none">
                      {cloze.preservedSuffix}
                    </span>
                  )}

                  {/* 常駐單一 input，換題不銷毀 DOM，並由「下一題」按鈕同步 focus 喚起 iOS 鍵盤 */}
                  <input
                    ref={inputRef}
                    type="text"
                    inputMode="text"
                    autoCorrect="off"
                    autoComplete="off"
                    spellCheck={false}
                    autoCapitalize="none"
                    enterKeyHint="next"
                    aria-label="拼字輸入框"
                    value={typedInput}
                    onChange={handleTypingChange}
                    className="absolute inset-0 w-full h-full opacity-0 text-[16px] cursor-text"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleRevealHint}
                  title="查看提示並標記需複習（明天再次出現）"
                  className={`shrink-0 h-[54px] px-3.5 rounded-2xl border text-sm font-medium flex items-center gap-1 transition cursor-pointer ${
                    usedHint
                      ? 'bg-amber-400/20 border-amber-400/60 text-amber-200'
                      : 'bg-zinc-950 hover:bg-zinc-800 border-zinc-700 text-zinc-200'
                  }`}
                >
                  <Lightbulb className="w-4 h-4 text-amber-300" />
                  <span className="hidden sm:inline">提示</span>
                </button>
              </div>

              {usedHint ? (
                <div className="text-xs text-amber-200 bg-amber-500/10 border border-amber-400/30 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                  <span>
                    💡 答案：<strong className="font-mono tracking-wide">{cloze.expectedWord}</strong>
                    （已記為明天複習，請完整輸入過關）
                  </span>
                  <button
                    type="button"
                    onClick={() => onSpeakText(cloze.expectedWord, activeSpeechRate)}
                    className="p-1 rounded-full bg-amber-400/20 text-amber-300 shrink-0 cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <p className="text-[11px] text-zinc-500 text-center">
                  免按 Enter 即時比對 · 紅字為拼錯字元，可按 Backspace 修改
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 下半部：答對檢視態才展開的 EPOP 風格「與手機鍵盤等高」底部操作區 */}
      {isAnswered && (
        <div
          style={{ minHeight: `${keyboardHeight}px` }}
          className="shrink-0 bg-zinc-900/95 border-t border-zinc-800 px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] md:min-h-0 md:py-5 flex flex-col justify-between"
        >
          <div className="max-w-2xl w-full mx-auto flex-1 flex flex-col justify-between gap-4">
            {/* 上排工具列：單字膠囊（點聽單字）＋ 收入自建生字庫 */}
            <div className="flex items-center justify-between gap-2 flex-wrap border-b border-zinc-800/80 pb-3">
              <button
                type="button"
                onClick={() => onSpeakText(cloze.expectedWord, activeSpeechRate)}
                className="px-4 py-1.5 rounded-xl bg-amber-400/20 border border-amber-400/40 text-amber-200 font-mono font-bold text-base inline-flex items-center gap-2 hover:bg-amber-400/30 transition cursor-pointer"
              >
                <span>{cloze.expectedWord}</span>
                <Volume2 className="w-4 h-4 text-amber-300" />
              </button>

              <button
                type="button"
                disabled={isCurrentInUserVocab}
                onClick={() => onSaveToUserVocab(currentQuestion, lastAnsweredSrs || undefined)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium border inline-flex items-center gap-1.5 transition ${
                  isCurrentInUserVocab
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300 cursor-default'
                    : 'bg-zinc-950 hover:bg-zinc-800 border-zinc-700 text-zinc-200 hover:border-amber-400/50 cursor-pointer'
                }`}
              >
                {isCurrentInUserVocab ? (
                  <>
                    <BookmarkCheck className="w-3.5 h-3.5" />
                    已在生字庫
                  </>
                ) : (
                  <>
                    <BookmarkPlus className="w-3.5 h-3.5 text-amber-300" />
                    ＋ 收入自建生字庫
                  </>
                )}
              </button>
            </div>

            {/* 下排三顆 EPOP 風格大拇指按鈕：慢速語速 / 重聽整句 / 下一題 */}
            <div className="grid grid-cols-3 gap-3 my-auto">
              <button
                type="button"
                onClick={handleToggleSlowAndReplay}
                className={`h-28 sm:h-24 rounded-2xl border flex flex-col items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer ${
                  practiceSlow
                    ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                    : 'bg-zinc-950/90 hover:bg-zinc-800/90 border-zinc-800 text-zinc-300'
                }`}
              >
                <Gauge className="w-7 h-7" />
                <span className="text-xs font-semibold">
                  {practiceSlow ? '慢速 0.75x' : '正常 1.0x'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onSpeakText(currentQuestion.sentenceEn, activeSpeechRate)}
                className="h-28 sm:h-24 rounded-2xl bg-zinc-950/90 hover:bg-zinc-800/90 border border-zinc-800 text-zinc-100 flex flex-col items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer"
              >
                <Volume2 className="w-7 h-7 text-amber-300" />
                <span className="text-xs font-semibold">重聽整句</span>
              </button>

              <button
                type="button"
                onClick={handleNextQuestion}
                className="h-28 sm:h-24 rounded-2xl bg-amber-300 hover:bg-amber-200 border border-amber-200 text-zinc-950 flex flex-col items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer shadow-lg shadow-amber-400/10"
              >
                <Play className="w-7 h-7 fill-current" />
                <span className="text-xs font-bold">
                  {qIdx + 1 < deck.length ? '下一題' : '完成結算'}
                </span>
              </button>
            </div>

            <p className="hidden md:block text-[11px] text-zinc-500 text-center">
              快捷鍵：按 <kbd className="text-zinc-300">Enter</kbd> 或 <kbd className="text-zinc-300">Space</kbd> 進入下一題 · 按 <kbd className="text-zinc-300">R</kbd> 重聽整句
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
