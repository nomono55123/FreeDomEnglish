import React, { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Lightbulb, RotateCcw, Sparkles, CheckCircle2, Volume2, BookOpen } from 'lucide-react';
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
  onSpeakWord: (word: string) => void;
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
  onSpeakWord,
}) => {
  const [ngslData, setNgslData] = useState<BuiltinVocabEntry[]>(cachedNgsl || []);
  const [toeicData, setToeicData] = useState<BuiltinVocabEntry[]>(cachedToeic || []);
  const [loadingMode, setLoadingMode] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string>('');

  const [sessionPhase, setSessionPhase] = useState<'setup' | 'active' | 'summary'>('setup');
  const [deck, setDeck] = useState<QuizCandidate[]>([]);
  const [qIdx, setQIdx] = useState<number>(0);
  const [typedInput, setTypedInput] = useState<string>('');
  const [usedHint, setUsedHint] = useState<boolean>(false);
  const [isCorrectFlash, setIsCorrectFlash] = useState<boolean>(false);
  const [sessionResults, setSessionResults] = useState<SessionResultItem[]>([]);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const advancingRef = useRef<boolean>(false);
  const advanceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current !== null) {
        window.clearTimeout(advanceTimerRef.current);
      }
    };
  }, []);

  // Lazy Load 雙詞庫 JSON：僅在切換到需要該詞庫的模式時動態下載
  useEffect(() => {
    let cancelled = false;
    const needNgsl = mode === 'ngsl' || mode === 'mixed';
    const needToeic = mode === 'toeic' || mode === 'mixed';

    const missingNgsl = needNgsl && !cachedNgsl;
    const missingToeic = needToeic && !cachedToeic;
    if (!missingNgsl && !missingToeic) {
      setLoadError('');
      return;
    }

    setLoadingMode(true);
    setLoadError('');

    const tasks: Promise<void>[] = [];
    if (missingNgsl) {
      tasks.push(
        fetch('/data/vocab_ngsl.json')
          .then((r) => {
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return r.json();
          })
          .then((data: BuiltinVocabEntry[]) => {
            cachedNgsl = data;
            if (!cancelled) setNgslData(data);
          })
      );
    }
    if (missingToeic) {
      tasks.push(
        fetch('/data/vocab_toeic.json')
          .then((r) => {
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return r.json();
          })
          .then((data: BuiltinVocabEntry[]) => {
            cachedToeic = data;
            if (!cancelled) setToeicData(data);
          })
      );
    }

    Promise.all(tasks)
      .catch(() => {
        if (!cancelled) setLoadError('詞庫載入失敗，請確認網路連線後再試。');
      })
      .finally(() => {
        if (!cancelled) setLoadingMode(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mode]);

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

  const startQuizSession = () => {
    if (loadingMode || availableCount === 0) return;
    const selected = selectSrsQuizDeck(candidates, questionCount);
    if (selected.length === 0) return;

    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    advancingRef.current = false;

    flushSync(() => {
      setDeck(selected);
      setQIdx(0);
      setTypedInput('');
      setUsedHint(false);
      setIsCorrectFlash(false);
      setSessionResults([]);
      setSessionPhase('active');
    });

    inputRef.current?.focus();
  };

  const handleExitQuiz = () => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    advancingRef.current = false;
    setSessionPhase('setup');
    setTypedInput('');
    setUsedHint(false);
    setIsCorrectFlash(false);
  };

  const handleTypingChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!currentQuestion || !cloze || advancingRef.current) return;
    const expected = cloze.expectedWord;
    const cleaned = e.target.value.replace(/[^a-zA-Z]/g, '').slice(0, expected.length);
    setTypedInput(cleaned);

    if (cleaned.length === expected.length && cleaned.toLowerCase() === expected.toLowerCase()) {
      advancingRef.current = true;
      setIsCorrectFlash(true);
      onSpeakWord(expected);

      const isCorrect = !usedHint;
      const nextSrs = computeNextSrs(currentQuestion, isCorrect);
      onRecordAnswer(currentQuestion, isCorrect, nextSrs);
      setSessionResults((prev) => [
        ...prev,
        {
          word: expected,
          meaning: currentQuestion.meaning,
          usedHint,
          nextIntervalDays: nextSrs.intervalDays,
        },
      ]);

      advanceTimerRef.current = window.setTimeout(() => {
        advancingRef.current = false;
        setTypedInput('');
        setUsedHint(false);
        setIsCorrectFlash(false);

        if (qIdx + 1 < deck.length) {
          setQIdx((prev) => prev + 1);
          inputRef.current?.focus();
        } else {
          setSessionPhase('summary');
        }
      }, 700);
    }
  };

  const handleRevealHint = () => {
    if (!currentQuestion || advancingRef.current) return;
    setUsedHint(true);
    inputRef.current?.focus();
  };

  const correctCount = sessionResults.filter((r) => !r.usedHint).length;

  return (
    <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
      {/* 頂部標題與模式切換 */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-amber-300" />
          <h3 className="text-sm font-bold text-white">SRS 語境例句拼字測驗</h3>
        </div>
        {sessionPhase !== 'setup' && (
          <button
            type="button"
            onClick={handleExitQuiz}
            className="text-xs px-3 py-1 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition cursor-pointer"
          >
            結束測驗
          </button>
        )}
      </div>

      {/* 詞庫學習模式選擇器（閒置時顯示完整切換，測驗中顯示目前模式標籤） */}
      {sessionPhase === 'setup' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {MODE_OPTIONS.map((opt) => {
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onModeChange(opt.id)}
                  className={`text-left px-3 py-2.5 rounded-xl border transition cursor-pointer ${
                    active
                      ? 'bg-amber-400/15 border-amber-400/60 text-amber-200'
                      : 'bg-zinc-950/70 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                  }`}
                >
                  <div className="text-xs font-semibold">{opt.label}</div>
                  <div className="text-[11px] opacity-75 mt-0.5 line-clamp-2 leading-snug">
                    {opt.desc}
                  </div>
                </button>
              );
            })}
          </div>

          {loadingMode ? (
            <div className="text-xs text-amber-300 bg-zinc-950/80 border border-zinc-800 rounded-xl px-3.5 py-3">
              ⏳ 正在動態載入內建字庫資料...
            </div>
          ) : loadError ? (
            <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3.5 py-3">
              {loadError}
            </div>
          ) : (
            <>
              <div className="bg-zinc-950/70 border border-zinc-800/80 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="text-zinc-300">
                  可抽題詞彙：<span className="font-semibold text-white">{availableCount}</span> /{' '}
                  {poolStats.totalEligible}（新字 {poolStats.freshCount} · 到期複習{' '}
                  {poolStats.dueCount}）
                </div>
                <span className="text-[11px] text-zinc-500">
                  預設 40% 新字 + 60% 到期複習（不足自動補滿）
                </span>
              </div>

              {availableCount === 0 ? (
                <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3.5 text-xs text-emerald-200 leading-relaxed">
                  {poolStats.totalEligible === 0
                    ? '目前此模式尚無可拼字測驗的單字（多字片語僅保留瀏覽，不參與單字拼字測驗）。可切換「日常高頻 NGSL」或「多益核心 TOEIC」開始練習！'
                    : `🎉 已完成目前所有新字與到期複習！下一批複習將於「${formatRelativeReviewTime(
                        poolStats.earliestNextReviewAt || Date.now()
                      )}」開放。`}
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs text-zinc-400 mr-1">每次題數：</span>
                    {[5, 10, 20, 30].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => onQuestionCountChange(n)}
                        className={`px-2.5 py-1 rounded-full text-xs border transition cursor-pointer ${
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
                      className="w-14 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 text-xs text-center text-zinc-200 focus:outline-none focus:border-amber-400/50"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={startQuizSession}
                    className="px-4 py-2 rounded-full bg-amber-300 hover:bg-amber-200 text-zinc-950 font-semibold text-xs inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    開始拼字測驗（{Math.min(questionCount, availableCount)} 題）
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* 作答中：保持單一常駐 <input> 不銷毀，防止 iOS 鍵盤在換題時反覆收合 */}
      {sessionPhase === 'active' && currentQuestion && cloze && (
        <div
          className={`space-y-4 rounded-2xl border p-4 transition ${
            isCorrectFlash
              ? 'bg-emerald-500/10 border-emerald-400/70 animate-vocab-correct'
              : 'bg-zinc-950/70 border-zinc-800'
          }`}
        >
          {/* 題號與進度條 */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-amber-300 font-semibold">
                第 {qIdx + 1} / {deck.length} 題
              </span>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300">
                  {currentQuestion.source === 'user'
                    ? '自建生字'
                    : currentQuestion.tags.includes('ngsl')
                    ? 'NGSL 高頻'
                    : 'TOEIC 核心'}
                </span>
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full ${
                    currentQuestion.isTested
                      ? 'bg-sky-500/15 text-sky-300'
                      : 'bg-emerald-500/15 text-emerald-300'
                  }`}
                >
                  {currentQuestion.isTested
                    ? `複習（原間隔 ${currentQuestion.intervalDays} 天）`
                    : '首次新字'}
                </span>
              </div>
            </div>
            <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-amber-300 transition-all duration-300"
                style={{ width: `${((qIdx + (isCorrectFlash ? 1 : 0)) / deck.length) * 100}%` }}
              />
            </div>
          </div>

          {/* 語境英文例句（挖空） */}
          <div className="space-y-1.5">
            <p className="text-base sm:text-lg text-white leading-relaxed font-medium">
              {cloze.matchedInSentence ? (
                <>
                  <span>{cloze.sentenceBefore}</span>
                  <span className="inline-flex items-baseline mx-1 px-2 py-0.5 rounded-lg bg-amber-400/15 border border-amber-400/40 text-amber-200 font-mono text-sm">
                    {typedInput
                      ? typedInput.padEnd(cloze.expectedWord.length, '_')
                      : `${cloze.expectedWord[0]}${'_'.repeat(
                          Math.max(0, cloze.expectedWord.length - 1)
                        )}`}
                    {cloze.preservedSuffix && (
                      <span className="text-zinc-300">{cloze.preservedSuffix}</span>
                    )}
                  </span>
                  <span>{cloze.sentenceAfter}</span>
                </>
              ) : (
                <span>{currentQuestion.sentenceEn}</span>
              )}
            </p>
            {cloze.baseWordHint && (
              <p className="text-[11px] text-sky-300/90">
                💡 本句出現詞態變化（原形：{cloze.baseWordHint}，請依句中詞形拼寫）
              </p>
            )}
          </div>

          {/* 中文解釋提示 */}
          <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl px-3.5 py-2.5 space-y-1">
            <div className="text-[11px] text-zinc-400">目標單字中文解釋</div>
            <div className="text-sm font-medium text-amber-200">{currentQuestion.meaning}</div>
            {currentQuestion.sentenceZh && (
              <div className="text-xs text-zinc-500 pt-0.5">{currentQuestion.sentenceZh}</div>
            )}
          </div>

          {/* 方案 A 拼字格子區 + 常駐透明 <input> + 💡 答案提示鈕 */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <div
                onClick={() => inputRef.current?.focus()}
                className="relative flex-1 min-h-[52px] bg-zinc-950 border border-zinc-700/80 focus-within:border-amber-400/70 rounded-xl px-3 py-2 flex items-center justify-center flex-wrap gap-1.5 cursor-text"
              >
                {cloze.expectedWord.split('').map((targetCh, idx) => {
                  const typedCh = typedInput[idx];
                  const hasTyped = typedCh !== undefined;
                  const isCharRight =
                    hasTyped && typedCh.toLowerCase() === targetCh.toLowerCase();
                  const isCurrentCursor = idx === typedInput.length && !isCorrectFlash;

                  let boxStyle = 'border-zinc-700 text-zinc-600';
                  if (isCorrectFlash) {
                    boxStyle = 'border-emerald-400 text-emerald-300 bg-emerald-500/10';
                  } else if (hasTyped) {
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

                {/* 整個測驗流程共用這顆常駐 input，不綁 key 避免切換題目時重建導致 iOS 鍵盤收合 */}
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
                className={`shrink-0 h-[52px] px-3.5 rounded-xl border text-sm font-medium flex items-center gap-1 transition cursor-pointer ${
                  usedHint
                    ? 'bg-amber-400/20 border-amber-400/60 text-amber-200'
                    : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-zinc-200'
                }`}
              >
                <Lightbulb className="w-4 h-4 text-amber-300" />
                <span className="hidden sm:inline">提示</span>
              </button>
            </div>

            {usedHint ? (
              <div className="text-xs text-amber-200 bg-amber-500/10 border border-amber-400/30 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                <span>
                  💡 正確答案：<strong className="font-mono tracking-wide">{cloze.expectedWord}</strong>
                  （已記為需複習，請完整輸入以進入下一題）
                </span>
                <button
                  type="button"
                  onClick={() => onSpeakWord(cloze.expectedWord)}
                  className="p-1 rounded-full bg-amber-400/20 text-amber-300 shrink-0 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-zinc-500">
                免按 Enter，逐字母即時比對；紅字表示拼錯，可按 Backspace 修改。
              </p>
            )}
          </div>
        </div>
      )}

      {/* 測驗結算頁面 */}
      {sessionPhase === 'summary' && (
        <div className="space-y-4 bg-zinc-950/70 border border-zinc-800 rounded-2xl p-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-emerald-300 font-bold text-sm">
              <CheckCircle2 className="w-4 h-4" />
              <span>本次 SRS 拼字測驗完成！</span>
            </div>
            <span className="text-xs text-zinc-300">
              無提示答對 <strong className="text-emerald-300">{correctCount}</strong> /{' '}
              {sessionResults.length} 題
            </span>
          </div>

          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
            {sessionResults.map((r, i) => (
              <div
                key={`${r.word}-${i}`}
                className="flex items-center justify-between gap-2 bg-zinc-900/90 border border-zinc-800/80 rounded-xl px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-white mr-2">{r.word}</span>
                  <span className="text-zinc-400 truncate">{r.meaning}</span>
                </div>
                <span
                  className={`shrink-0 text-[11px] px-2 py-0.5 rounded-full ${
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

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setSessionPhase('setup')}
              className="px-3.5 py-2 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs transition cursor-pointer"
            >
              調整詞庫／題數
            </button>
            {availableCount > 0 && (
              <button
                type="button"
                onClick={startQuizSession}
                className="px-4 py-2 rounded-full bg-amber-300 hover:bg-amber-200 text-zinc-950 font-semibold text-xs inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                再測一輪
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
