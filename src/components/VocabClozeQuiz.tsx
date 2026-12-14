import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  BookmarkCheck,
  BookmarkPlus,
  CheckCircle2,
  Delete,
  Gauge,
  Lightbulb,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type { VocabItem } from '../data/mockData';
import { getCachedBuiltinDecks, loadBuiltinDecksForMode } from '../lib/vocabDecks';
import {
  DAY_MS,
  buildSpellingSegments,
  cleanTypingTarget,
  computeNextSrs,
  extractTypingKeyAction,
  formatInlineBlankPreview,
  formatRelativeReviewTime,
  getQuizPoolStats,
  mergeVocabCandidates,
  normalizeVocabTermKey,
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

const MODE_OPTIONS: { id: VocabPracticeMode; label: string; desc: string }[] = [
  { id: 'user', label: '僅自建生字', desc: '測驗你從文章收藏的單字與片語' },
  { id: 'ngsl', label: '日常高頻 NGSL', desc: '2,800+ 日常核心字彙（繁中＋例句）' },
  { id: 'toeic', label: '多益核心 TOEIC', desc: '5,100+ 4★–5★ 商務核心字彙' },
  { id: 'mixed', label: '混合模式', desc: '自建字彙＋日常高頻＋多益核心共用排程' },
];

const QWERTY_ROW_1 = ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'];
const QWERTY_ROW_2 = ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'];
const QWERTY_ROW_3 = ['z', 'x', 'c', 'v', 'b', 'n', 'm'];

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
  const initialDecks = getCachedBuiltinDecks();
  const [ngslData, setNgslData] = useState<BuiltinVocabEntry[]>(initialDecks.ngsl);
  const [toeicData, setToeicData] = useState<BuiltinVocabEntry[]>(initialDecks.toeic);
  const [failedMode, setFailedMode] = useState<VocabPracticeMode | null>(null);

  const [sessionPhase, setSessionPhase] = useState<'setup' | 'active' | 'summary'>('setup');
  const [questionPhase, setQuestionPhase] = useState<'typing' | 'answered'>('typing');
  const [deck, setDeck] = useState<QuizCandidate[]>([]);
  const [initialDeckCount, setInitialDeckCount] = useState<number>(0);
  const [qIdx, setQIdx] = useState<number>(0);
  const [typedInput, setTypedInput] = useState<string>('');
  const [usedHint, setUsedHint] = useState<boolean>(false);
  const [failedInRoundKeys, setFailedInRoundKeys] = useState<Set<string>>(() => new Set());
  const [pendingRequeueOnNext, setPendingRequeueOnNext] = useState<boolean>(false);
  const [passedCount, setPassedCount] = useState<number>(0);
  const [lastAnsweredSrs, setLastAnsweredSrs] = useState<SrsRecord | null>(null);
  const [practiceSlow, setPracticeSlow] = useState<boolean>(false);
  const [sessionResults, setSessionResults] = useState<SessionResultItem[]>([]);

  useEffect(() => {
    onSessionActiveChange?.(sessionPhase === 'active');
  }, [sessionPhase, onSessionActiveChange]);

  useEffect(() => {
    return () => {
      onSessionActiveChange?.(false);
    };
  }, [onSessionActiveChange]);

  const needNgsl = mode === 'ngsl' || mode === 'mixed';
  const needToeic = mode === 'toeic' || mode === 'mixed';
  const missingNgsl = needNgsl && ngslData.length === 0;
  const missingToeic = needToeic && toeicData.length === 0;
  const loadError = failedMode === mode ? '詞庫載入失敗，請確認網路連線後再試。' : '';
  const loadingMode = (missingNgsl || missingToeic) && !loadError;

  // Lazy Load 共用雙詞庫 JSON：僅在切換到需要該詞庫的模式時動態下載並快取
  useEffect(() => {
    let cancelled = false;
    if (!missingNgsl && !missingToeic) {
      return;
    }

    loadBuiltinDecksForMode(mode)
      .then(({ ngsl, toeic }) => {
        if (cancelled) return;
        if (ngsl.length > 0) setNgslData(ngsl);
        if (toeic.length > 0) setToeicData(toeic);
        setFailedMode(null);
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

  const targetLetters = useMemo(
    () => (cloze ? cleanTypingTarget(cloze.expectedWord) : ''),
    [cloze]
  );
  const spellingSegments = useMemo(
    () => (cloze ? buildSpellingSegments(cloze.expectedWord) : []),
    [cloze]
  );

  const isCurrentInUserVocab = useMemo(() => {
    if (!currentQuestion) return false;
    const key = normalizeVocabTermKey(currentQuestion.word);
    return userVocab.some((v) => normalizeVocabTermKey(v.word) === key);
  }, [currentQuestion, userVocab]);

  const activeSpeechRate = practiceSlow ? 0.75 : 1.0;

  const startQuizSession = () => {
    if (loadingMode || availableCount === 0) return;
    const selected = selectSrsQuizDeck(candidates, questionCount);
    if (selected.length === 0) return;

    onStopSpeaking();
    setDeck(selected);
    setInitialDeckCount(selected.length);
    setQIdx(0);
    setTypedInput('');
    setUsedHint(false);
    setFailedInRoundKeys(new Set());
    setPendingRequeueOnNext(false);
    setPassedCount(0);
    setLastAnsweredSrs(null);
    setQuestionPhase('typing');
    setSessionResults([]);
    setSessionPhase('active');
  };

  const handleExitQuiz = () => {
    onStopSpeaking();
    setSessionPhase('setup');
    setQuestionPhase('typing');
    setTypedInput('');
    setUsedHint(false);
    setFailedInRoundKeys(new Set());
    setPendingRequeueOnNext(false);
    setPassedCount(0);
    setLastAnsweredSrs(null);
  };

  const submitTypedValue = useCallback(
    (nextValue: string) => {
      if (!currentQuestion || !cloze || questionPhase !== 'typing') return;
      const cleaned = nextValue.replace(/[^a-zA-Z]/g, '').slice(0, targetLetters.length);
      setTypedInput(cleaned);

      if (
        cleaned.length === targetLetters.length &&
        cleaned.toLowerCase() === targetLetters.toLowerCase()
      ) {
        const wordKey = currentQuestion.key;
        const alreadyFailedInRound = failedInRoundKeys.has(wordKey);
        const nowMs = Date.now();

        if (alreadyFailedInRound) {
          // 尾端重練過關後維持原本錯誤排程（明天複習），不覆寫為 7 天；若又點提示則繼續排尾端
          setLastAnsweredSrs({
            isTested: true,
            intervalDays: 1,
            nextReviewAt: nowMs + DAY_MS,
            srsUpdatedAt: nowMs,
          });
          setPendingRequeueOnNext(usedHint);
          if (!usedHint) {
            setPassedCount((c) => c + 1);
          }
        } else {
          const isCorrect = !usedHint;
          const nextSrs = computeNextSrs(currentQuestion, isCorrect, nowMs);
          onRecordAnswer(currentQuestion, isCorrect, nextSrs);
          setLastAnsweredSrs(nextSrs);
          setSessionResults((prev) => [
            ...prev,
            {
              word: currentQuestion.word,
              meaning: currentQuestion.meaning,
              usedHint,
              nextIntervalDays: nextSrs.intervalDays,
            },
          ]);
          if (usedHint) {
            setFailedInRoundKeys((prev) => {
              const next = new Set(prev);
              next.add(wordKey);
              return next;
            });
            setPendingRequeueOnNext(true);
          } else {
            setPassedCount((c) => c + 1);
            setPendingRequeueOnNext(false);
          }
        }

        setQuestionPhase('answered');
        onSpeakText(currentQuestion.sentenceEn, activeSpeechRate);
      }
    },
    [
      currentQuestion,
      cloze,
      questionPhase,
      targetLetters,
      failedInRoundKeys,
      usedHint,
      onRecordAnswer,
      onSpeakText,
      activeSpeechRate,
    ]
  );

  const handleAppendChar = useCallback(
    (ch: string) => {
      if (!cloze || questionPhase !== 'typing') return;
      if (typedInput.length >= targetLetters.length) return;
      submitTypedValue(`${typedInput}${ch.toLowerCase()}`);
    },
    [cloze, questionPhase, typedInput, targetLetters.length, submitTypedValue]
  );

  const handleBackspace = useCallback(() => {
    if (questionPhase !== 'typing' || typedInput.length === 0) return;
    setTypedInput((prev) => prev.slice(0, -1));
  }, [questionPhase, typedInput.length]);

  const handleRevealHint = useCallback(() => {
    if (!currentQuestion || questionPhase !== 'typing') return;
    setUsedHint(true);
  }, [currentQuestion, questionPhase]);

  const handleNextQuestion = useCallback(() => {
    onStopSpeaking();
    const shouldRequeue = pendingRequeueOnNext && Boolean(currentQuestion);
    const totalAfterRequeue = shouldRequeue ? deck.length + 1 : deck.length;
    if (shouldRequeue && currentQuestion) {
      setDeck((prev) => [...prev, currentQuestion]);
    }
    if (qIdx + 1 < totalAfterRequeue) {
      setQIdx((prev) => prev + 1);
      setTypedInput('');
      setUsedHint(false);
      setPendingRequeueOnNext(false);
      setLastAnsweredSrs(null);
      setQuestionPhase('typing');
    } else {
      setPendingRequeueOnNext(false);
      setQuestionPhase('typing');
      setSessionPhase('summary');
    }
  }, [onStopSpeaking, pendingRequeueOnNext, currentQuestion, deck.length, qIdx]);

  const handleToggleSlowAndReplay = () => {
    if (!currentQuestion) return;
    const nextSlow = !practiceSlow;
    setPracticeSlow(nextSlow);
    onSpeakText(currentQuestion.sentenceEn, nextSlow ? 0.75 : 1.0);
  };

  // 全域實體鍵盤監聽：以物理鍵位 e.code（KeyA–KeyZ）輸入，就算電腦開著中文注音也不必切輸入法
  useEffect(() => {
    if (sessionPhase !== 'active' || !currentQuestion) return;

    const onKeyDown = (e: KeyboardEvent) => {
      // 焦點在其他可輸入元素（設定面板等）時，按鍵歸該元素
      const target = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable) return;

      if (questionPhase === 'answered') {
        if (e.key === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          handleNextQuestion();
        } else if (e.code === 'KeyR' || e.key.toLowerCase() === 'r') {
          e.preventDefault();
          onSpeakText(currentQuestion.sentenceEn, activeSpeechRate);
        }
        return;
      }

      if ((e.key === 'Tab' || e.code === 'Tab') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        handleRevealHint();
        return;
      }

      const action = extractTypingKeyAction({
        code: e.code,
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
      });
      if (!action) return;

      e.preventDefault();
      if (action.type === 'backspace') {
        handleBackspace();
      } else {
        handleAppendChar(action.char);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    sessionPhase,
    questionPhase,
    currentQuestion,
    handleAppendChar,
    handleBackspace,
    handleRevealHint,
    handleNextQuestion,
    onSpeakText,
    activeSpeechRate,
  ]);

  const correctCount = sessionResults.filter((r) => !r.usedHint).length;

  // ====== 視圖 A：題庫與題數設定頁 ======
  if (sessionPhase === 'setup') {
    return (
      <div className="max-w-2xl w-full mx-auto p-5 sm:p-8 space-y-5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-amber-300" />
            <h2 className="text-xl sm:text-2xl font-bold text-white">單字拼字練習</h2>
          </div>
          <span className="text-[13px] px-3 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300">
            自建 {userVocab.length} 字 · 內建已排程 {Object.keys(builtinSrs).length} 字
          </span>
        </div>

        <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 sm:p-6 space-y-4">
          <div className="text-sm font-medium text-zinc-300">選擇練習詞庫</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {MODE_OPTIONS.map((opt) => {
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onModeChange(opt.id)}
                  className={`text-left px-3.5 py-3.5 rounded-xl border transition cursor-pointer ${
                    active
                      ? 'bg-amber-400/15 border-amber-400/60 text-amber-200'
                      : 'bg-zinc-950/70 border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-700'
                  }`}
                >
                  <div className="text-[15px] font-semibold">{opt.label}</div>
                  <div className="text-[13px] opacity-80 mt-1 line-clamp-2 leading-snug">
                    {opt.desc}
                  </div>
                </button>
              );
            })}
          </div>

          {loadingMode ? (
            <div className="text-sm text-amber-300 bg-zinc-950/80 border border-zinc-800 rounded-xl px-4 py-3">
              ⏳ 正在動態載入內建字庫資料...
            </div>
          ) : loadError ? (
            <div className="text-sm text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-4 py-3">
              {loadError}
            </div>
          ) : (
            <>
              <div className="bg-zinc-950/70 border border-zinc-800/80 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div className="text-zinc-200">
                  可抽題詞彙：<span className="font-semibold text-white">{availableCount}</span> /{' '}
                  {poolStats.totalEligible}（新字 {poolStats.freshCount} · 到期複習{' '}
                  {poolStats.dueCount}）
                </div>
                <span className="text-[13px] text-zinc-400">
                  40% 新字 + 60% 到期複習（不足自動補滿）
                </span>
              </div>

              {availableCount === 0 ? (
                <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4 text-sm text-emerald-200 leading-relaxed">
                  {poolStats.totalEligible === 0
                    ? '目前此模式尚無可拼字測驗的字詞，可切換「日常高頻 NGSL」或「多益核心 TOEIC」開始練習！'
                    : `🎉 已完成目前所有新字與到期複習！下一批複習將於「${formatRelativeReviewTime(
                        poolStats.earliestNextReviewAt || 0
                      )}」開放。`}
                </div>
              ) : (
                <div className="space-y-4 pt-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm text-zinc-300">每次題數：</span>
                    {[5, 10, 15, 20, 30].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => onQuestionCountChange(n)}
                        className={`px-3.5 py-2 rounded-full text-sm border transition cursor-pointer ${
                          questionCount === n
                            ? 'bg-amber-300 text-zinc-950 border-amber-300 font-semibold'
                            : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:text-white'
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
                      className="w-16 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-2 text-sm text-center text-zinc-100 focus:outline-none focus:border-amber-400/50"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={startQuizSession}
                    className="w-full py-3.5 rounded-full bg-amber-300 hover:bg-amber-200 text-zinc-950 font-bold text-base inline-flex items-center justify-center gap-2 transition cursor-pointer"
                  >
                    <BookOpen className="w-5 h-5" />
                    開始單字拼字練習（{Math.min(questionCount, availableCount)} 題）
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-4 text-[13px] text-zinc-400 space-y-1.5 leading-relaxed">
          <div className="text-zinc-200 font-medium text-sm">練習方式說明</div>
          <p>• 單字與多字片語皆可作答，片語只須連續輸入英文字母（會自動跳過空白），電腦開著中文輸入法也能直接拼。</p>
          <p>• 若點 💡 查看答案，系統會排為明天複習，並把該題塞回本輪尾端重練，直到不靠提示拼對才過關。</p>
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
            <div className="flex items-center gap-2 text-emerald-300 font-bold text-lg">
              <CheckCircle2 className="w-5 h-5" />
              <span>本次 SRS 拼字練習完成！</span>
            </div>
            <span className="text-sm text-zinc-200">
              無提示答對 <strong className="text-emerald-300">{correctCount}</strong> /{' '}
              {sessionResults.length} 題
            </span>
          </div>

          <div className="space-y-2 max-h-[50dvh] overflow-y-auto pr-1">
            {sessionResults.map((r, i) => (
              <div
                key={`${r.word}-${i}`}
                className="flex items-center justify-between gap-2 bg-zinc-950/80 border border-zinc-800/80 rounded-xl px-4 py-3 text-sm"
              >
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-white mr-2">{r.word}</span>
                  <span className="text-zinc-300">{r.meaning}</span>
                </div>
                <span
                  className={`shrink-0 text-[13px] px-2.5 py-0.5 rounded-full ${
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
              className="px-4 py-2.5 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm font-medium transition cursor-pointer"
            >
              調整詞庫／題數
            </button>
            {availableCount > 0 && (
              <button
                type="button"
                onClick={startQuizSession}
                className="px-5 py-2.5 rounded-full bg-amber-300 hover:bg-amber-200 text-zinc-950 font-bold text-sm inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                再練一輪
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ====== 視圖 C：全專注作答視圖（電腦實體鍵盤免切輸入法 ／ 手機自製純英鍵盤無縫切換 EPOP 操作區） ======
  if (!currentQuestion || !cloze) return null;

  const isAnswered = questionPhase === 'answered';
  const completedWordDisplay = cloze.matchedInSentence || cloze.expectedWord;
  const totalUnique = initialDeckCount || deck.length || 1;
  const progressPct = Math.min(100, (passedCount / totalUnique) * 100);
  const isRetryRound = failedInRoundKeys.has(currentQuestion.key);
  const queuedRetryRemaining =
    qIdx < totalUnique
      ? Math.max(0, deck.length - totalUnique) + (pendingRequeueOnNext ? 1 : 0)
      : Math.max(0, deck.length - qIdx - (isAnswered ? 1 : 0)) + (pendingRequeueOnNext ? 1 : 0);

  const hasMultipleSegments = spellingSegments.length > 1;
  const longestWordLen = Math.max(
    1,
    ...spellingSegments
      .filter((s): s is { type: 'word'; chars: string[]; letterStartIndex: number } => s.type === 'word')
      .map((s) => s.chars.length)
  );
  const wordLen = targetLetters.length;

  const slotSizeClass = hasMultipleSegments
    ? longestWordLen >= 10
      ? 'w-6 sm:w-7 h-8 sm:h-9 text-sm sm:text-base shrink-0'
      : longestWordLen >= 7
      ? 'w-7 sm:w-8 h-9 sm:h-10 text-base sm:text-lg shrink-0'
      : 'w-7 sm:w-9 h-9 sm:h-11 text-lg sm:text-xl shrink-0'
    : wordLen >= 12
    ? 'flex-1 min-w-0 max-w-6 sm:max-w-7 h-8 sm:h-9 text-sm sm:text-base'
    : wordLen >= 9
    ? 'flex-1 min-w-0 max-w-7 sm:max-w-8 h-9 sm:h-10 text-base sm:text-lg'
    : 'w-8 sm:w-9 h-10 sm:h-11 text-lg sm:text-xl shrink-0';
  const slotGapClass = longestWordLen >= 10 ? 'gap-0.5' : longestWordLen >= 8 ? 'gap-1' : 'gap-1.5';

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 bg-zinc-950 select-none">
      {/* 極簡頂部進度列 */}
      <div className="shrink-0 max-w-2xl w-full mx-auto px-4 pt-3 pb-1.5 flex items-center gap-3">
        <button
          type="button"
          onClick={handleExitQuiz}
          aria-label="結束練習"
          className="p-2 -ml-1 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900 transition cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <div className="flex-1 space-y-1">
          <div className="flex items-center justify-between text-[13px] gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-amber-300 font-semibold">
                {qIdx < totalUnique
                  ? `${qIdx + 1} / ${totalUnique}`
                  : `尾端重練（剩 ${deck.length - qIdx} 題）`}
              </span>
              {queuedRetryRemaining > 0 && qIdx < totalUnique && (
                <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-xs">
                  待重練 +{queuedRetryRemaining}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <span className="px-2.5 py-0.5 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-200">
                {currentQuestion.source === 'user'
                  ? '自建生字'
                  : currentQuestion.tags.includes('ngsl')
                  ? 'NGSL 高頻'
                  : 'TOEIC 核心'}
              </span>
              {isAnswered && lastAnsweredSrs ? (
                <span className="px-2.5 py-0.5 rounded-full bg-teal-500/20 border border-teal-400/40 text-teal-200 font-medium">
                  {pendingRequeueOnNext
                    ? '明天複習 · 待會尾端重練'
                    : isRetryRound
                    ? '重練過關（明天複習）'
                    : formatRelativeReviewTime(lastAnsweredSrs.nextReviewAt)}
                </span>
              ) : isRetryRound ? (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300">
                  尾端重練（需無提示）
                </span>
              ) : (
                <span
                  className={`px-2.5 py-0.5 rounded-full ${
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
        <div className="max-w-2xl w-full mx-auto">
          <div
            className={`rounded-3xl border p-4 sm:p-7 space-y-3.5 sm:space-y-4 transition ${
              isAnswered
                ? 'bg-zinc-900/95 border-emerald-400/50 animate-vocab-correct'
                : 'bg-zinc-900/90 border-zinc-800'
            }`}
          >
            {/* 完整中文句子 + 目標單字中文解釋（看中文拼英文） */}
            <div className="space-y-1.5">
              {currentQuestion.sentenceZh && (
                <p className="text-lg sm:text-xl font-semibold text-white leading-relaxed">
                  {currentQuestion.sentenceZh}
                </p>
              )}
              <div className="text-sm sm:text-base text-amber-300/95 font-medium leading-relaxed">
                {currentQuestion.meaning}
              </div>
            </div>

            <div className="border-t border-zinc-800/80 pt-3 sm:pt-4 space-y-1.5">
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
                      <span className="inline-flex items-baseline mx-1 px-2 py-0.5 rounded-xl bg-amber-400/15 border border-amber-400/40 text-amber-200 font-mono text-base sm:text-xl whitespace-pre-wrap">
                        {formatInlineBlankPreview(cloze.expectedWord, typedInput)}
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
                <p className="text-[13px] text-sky-300/90">
                  💡 本句出現詞態變化（原形：{cloze.baseWordHint}，請依句中詞形拼寫）
                </p>
              )}
            </div>

            {/* 自適應字母格子區：單字維持單行不換行；多字片語按單字分組，自動跳過空白並提示每詞首字 */}
            {!isAnswered && (
              <div className="space-y-2 pt-0.5">
                <div className="flex items-center gap-2">
                  <div
                    aria-label="拼字顯示區"
                    className={`flex-1 min-h-[52px] bg-zinc-950 border border-zinc-700/80 rounded-2xl px-2.5 py-2 flex items-center justify-center ${
                      hasMultipleSegments
                        ? 'flex-wrap gap-x-2.5 gap-y-2'
                        : `flex-nowrap overflow-hidden ${slotGapClass}`
                    }`}
                  >
                    {spellingSegments.map((seg, segIdx) => {
                      if (seg.type === 'separator') {
                        if (seg.char === ' ') {
                          return <span key={`sep-${segIdx}`} className="w-1.5 sm:w-2.5 shrink-0" aria-hidden="true" />;
                        }
                        return (
                          <span
                            key={`sep-${segIdx}`}
                            className="shrink-0 font-mono text-base sm:text-xl font-bold text-zinc-400 px-0.5"
                          >
                            {seg.char}
                          </span>
                        );
                      }

                      const slotNodes = seg.chars.map((targetCh, idxInWord) => {
                        const letterIdx = seg.letterStartIndex + idxInWord;
                        const typedCh = typedInput[letterIdx];
                        const hasTyped = typedCh !== undefined;
                        const isCharRight =
                          hasTyped && typedCh.toLowerCase() === targetCh.toLowerCase();
                        const isCurrentCursor = letterIdx === typedInput.length;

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
                            key={letterIdx}
                            className={`${slotSizeClass} border-b-2 rounded-t-md flex items-center justify-center font-mono font-bold transition ${boxStyle}`}
                          >
                            {hasTyped ? (
                              typedCh
                            ) : idxInWord === 0 ? (
                              <span className="text-zinc-500/50">{targetCh}</span>
                            ) : (
                              ''
                            )}
                          </span>
                        );
                      });

                      if (!hasMultipleSegments) {
                        return <React.Fragment key={`w-${segIdx}`}>{slotNodes}</React.Fragment>;
                      }

                      return (
                        <span
                          key={`w-${segIdx}`}
                          className={`inline-flex items-center flex-nowrap ${slotGapClass}`}
                        >
                          {slotNodes}
                        </span>
                      );
                    })}
                    {cloze.preservedSuffix && (
                      <span className="shrink-0 font-mono text-sm sm:text-lg text-zinc-400 pl-0.5">
                        {cloze.preservedSuffix}
                      </span>
                    )}
                  </div>

                  {/* 電腦版提示按鈕（支援 Tab 快捷鍵；手機版改整合至下方純英鍵盤左下角） */}
                  <button
                    type="button"
                    onClick={handleRevealHint}
                    title="查看提示（快捷鍵 Tab），標記為明天再次複習"
                    className={`hidden md:flex shrink-0 h-[52px] px-3.5 rounded-2xl border text-sm font-medium items-center gap-1.5 transition cursor-pointer ${
                      usedHint
                        ? 'bg-amber-400/20 border-amber-400/60 text-amber-200'
                        : 'bg-zinc-950 hover:bg-zinc-800 border-zinc-700 text-zinc-200'
                    }`}
                  >
                    <Lightbulb className="w-4 h-4 text-amber-300" />
                    <span>提示</span>
                    <kbd className="text-xs font-mono text-zinc-400">Tab</kbd>
                  </button>
                </div>

                {usedHint ? (
                  <div className="text-sm text-amber-200 bg-amber-500/10 border border-amber-400/30 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <span>
                      💡 答案：<strong className="font-mono tracking-wide">{cloze.expectedWord}</strong>
                      {isRetryRound
                        ? '（請再完整輸入，仍需稍後無提示拼對才算過關）'
                        : '（已記為明天複習，輸入完成後會排到本輪尾端再考一次）'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSpeakText(cloze.expectedWord, activeSpeechRate)}
                      className="p-1.5 rounded-full bg-amber-400/20 text-amber-300 shrink-0 cursor-pointer"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <p className="hidden md:block text-[13px] text-zinc-500 text-center">
                    直接用實體鍵盤輸入（開著中文輸入法也能直接打英文）· 按 Tab 看提示 · 紅字可按 Backspace 修改
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 下半部固定等高容器：對齊紅框與 EPOP 操作高度（手機約 264px + safe-area） */}
      <div
        className={`shrink-0 bg-zinc-900/95 border-t border-zinc-800 ${
          isAnswered
            ? 'h-[calc(264px+env(safe-area-inset-bottom))] md:h-auto'
            : 'h-[calc(264px+env(safe-area-inset-bottom))] md:hidden'
        }`}
      >
        {!isAnswered ? (
          /* 手機端自製純英文 QWERTY 鍵盤：內部維持 56px 鍵高與 8px 緊湊列距，下方留白把鍵盤整體往上抬 */
          <div
            aria-label="純英文虛擬鍵盤"
            className="h-full px-1.5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] flex flex-col justify-start gap-2"
          >
            {/* Row 1: q - p */}
            <div className="flex items-center gap-1">
              {QWERTY_ROW_1.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => handleAppendChar(ch)}
                  className="flex-1 h-[56px] rounded-lg bg-zinc-800 hover:bg-zinc-700 active:bg-amber-300 active:text-zinc-950 active:scale-95 text-white text-[24px] font-semibold leading-none flex items-center justify-center transition-transform touch-manipulation cursor-pointer"
                >
                  {ch}
                </button>
              ))}
            </div>

            {/* Row 2: a - l */}
            <div className="flex items-center gap-1 px-[5%]">
              {QWERTY_ROW_2.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => handleAppendChar(ch)}
                  className="flex-1 h-[56px] rounded-lg bg-zinc-800 hover:bg-zinc-700 active:bg-amber-300 active:text-zinc-950 active:scale-95 text-white text-[24px] font-semibold leading-none flex items-center justify-center transition-transform touch-manipulation cursor-pointer"
                >
                  {ch}
                </button>
              ))}
            </div>

            {/* Row 3: 💡 + z - m + ⌫ */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleRevealHint}
                aria-label="查看答案提示"
                title="查看提示並標記需複習"
                className={`w-12 h-[56px] rounded-lg border flex items-center justify-center active:scale-95 transition-transform touch-manipulation cursor-pointer ${
                  usedHint
                    ? 'bg-amber-400/25 border-amber-400/70 text-amber-200'
                    : 'bg-zinc-950 border-zinc-700 text-amber-300'
                }`}
              >
                <Lightbulb className="w-6 h-6" />
              </button>

              {QWERTY_ROW_3.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => handleAppendChar(ch)}
                  className="flex-1 h-[56px] rounded-lg bg-zinc-800 hover:bg-zinc-700 active:bg-amber-300 active:text-zinc-950 active:scale-95 text-white text-[24px] font-semibold leading-none flex items-center justify-center transition-transform touch-manipulation cursor-pointer"
                >
                  {ch}
                </button>
              ))}

              <button
                type="button"
                onClick={handleBackspace}
                aria-label="退格刪除"
                className="w-12 h-[56px] rounded-lg bg-zinc-700/90 hover:bg-zinc-600 active:bg-zinc-500 active:scale-95 text-zinc-100 flex items-center justify-center transition-transform touch-manipulation cursor-pointer"
              >
                <Delete className="w-6 h-6" />
              </button>
            </div>
          </div>
        ) : (
          /* 答對檢視態底部大按鈕面板（與手機自製鍵盤高度 100% 等高無縫銜接） */
          <div className="h-full px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:py-5 flex flex-col justify-between">
            <div className="max-w-2xl w-full mx-auto flex-1 flex flex-col justify-between gap-3">
              {/* 上排工具列：單字膠囊（點聽單字）＋ 收入自建生字庫 */}
              <div className="flex items-center justify-between gap-2 flex-wrap border-b border-zinc-800/80 pb-3">
                <button
                  type="button"
                  onClick={() => onSpeakText(cloze.expectedWord, activeSpeechRate)}
                  className="px-4 py-2 rounded-xl bg-amber-400/20 border border-amber-400/40 text-amber-200 font-mono font-bold text-lg inline-flex items-center gap-2 hover:bg-amber-400/30 transition cursor-pointer"
                >
                  <span>{cloze.expectedWord}</span>
                  <Volume2 className="w-4 h-4 text-amber-300" />
                </button>

                <button
                  type="button"
                  disabled={isCurrentInUserVocab}
                  onClick={() => onSaveToUserVocab(currentQuestion, lastAnsweredSrs || undefined)}
                  className={`px-3.5 py-2 rounded-full text-sm font-medium border inline-flex items-center gap-1.5 transition ${
                    isCurrentInUserVocab
                      ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300 cursor-default'
                      : 'bg-zinc-950 hover:bg-zinc-800 border-zinc-700 text-zinc-200 hover:border-amber-400/50 cursor-pointer'
                  }`}
                >
                  {isCurrentInUserVocab ? (
                    <>
                      <BookmarkCheck className="w-4 h-4" />
                      已在生字庫
                    </>
                  ) : (
                    <>
                      <BookmarkPlus className="w-4 h-4 text-amber-300" />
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
                      : 'bg-zinc-950/90 hover:bg-zinc-800/90 border-zinc-800 text-zinc-200'
                  }`}
                >
                  <Gauge className="w-7 h-7" />
                  <span className="text-sm font-semibold">
                    {practiceSlow ? '慢速 0.75x' : '正常 1.0x'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onSpeakText(currentQuestion.sentenceEn, activeSpeechRate)}
                  className="h-28 sm:h-24 rounded-2xl bg-zinc-950/90 hover:bg-zinc-800/90 border border-zinc-800 text-zinc-100 flex flex-col items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer"
                >
                  <Volume2 className="w-7 h-7 text-amber-300" />
                  <span className="text-sm font-semibold">重聽整句</span>
                </button>

                <button
                  type="button"
                  onClick={handleNextQuestion}
                  className="h-28 sm:h-24 rounded-2xl bg-amber-300 hover:bg-amber-200 border border-amber-200 text-zinc-950 flex flex-col items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer shadow-lg shadow-amber-400/10"
                >
                  <Play className="w-7 h-7 fill-current" />
                  <span className="text-sm font-bold">
                    {qIdx + 1 < deck.length || pendingRequeueOnNext ? '下一題' : '完成結算'}
                  </span>
                </button>
              </div>

              <p className="hidden md:block text-[13px] text-zinc-500 text-center">
                快捷鍵：按 <kbd className="text-zinc-300">Enter</kbd> 或 <kbd className="text-zinc-300">Space</kbd> 進入下一題 · 按 <kbd className="text-zinc-300">R</kbd> 重聽整句
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
