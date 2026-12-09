import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  BookmarkCheck,
  BookmarkPlus,
  CheckCircle2,
  Eye,
  Headphones,
  Pause,
  Play,
  RotateCcw,
  Square,
  Volume2,
} from 'lucide-react';
import type { VocabItem } from '../data/mockData';
import { cancelSpeechIfBusy, primeSpeechChannelsSync } from '../lib/speechWarmup';
import { stopSharedTtsAudio } from '../lib/ttsPlayer';
import { getCachedBuiltinDecks, loadBuiltinDecksForMode } from '../lib/vocabDecks';
import {
  DAY_MS,
  computeNextListeningSrs,
  formatRelativeReviewTime,
  getListeningPoolStats,
  isEligibleListeningCandidate,
  listeningStageToDays,
  mergeVocabCandidates,
  normalizeVocabTermKey,
  resolveClozePrompt,
  resolveZhMeaningMask,
  selectListeningQuizDeck,
  type BuiltinVocabEntry,
  type ListeningSrsRecord,
  type QuizCandidate,
  type SrsRecord,
  type VocabPracticeMode,
} from '../lib/vocabSrs';

type AudioQuizStatus = 'idle' | 'playing' | 'paused';
type FlashPhase = 'setup' | 'active' | 'summary';
type CardStage = 'blind' | 'revealed';

const MAX_MANUAL_BLIND_REPLAYS = 3; // 進題自動播 1 次 ＋ 額外手動重播最多 3 次 = 共聽 4 次
const FIXED_LISTENING_RATE = 0.75; // 固定 0.75x 慢速，降低盲聽挫折感

const MODE_OPTIONS: { id: VocabPracticeMode; label: string; desc: string }[] = [
  { id: 'user', label: '僅自建生字', desc: '聽練你從文章收藏的單字與片語' },
  { id: 'ngsl', label: '日常高頻 NGSL', desc: '2,800+ 日常核心字彙（繁中＋例句）' },
  { id: 'toeic', label: '多益核心 TOEIC', desc: '5,100+ 4★–5★ 商務核心字彙' },
  { id: 'mixed', label: '混合模式', desc: '自建字彙＋日常高頻＋多益核心共用排程' },
];

interface ListeningResultItem {
  word: string;
  meaning: string;
  firstTryKnown: boolean;
  nextIntervalDays: number;
}

interface HandsFreeItem {
  id: string;
  word: string;
  sentenceEn: string;
  meaning: string;
}

interface AudioQuizProps {
  mode: VocabPracticeMode;
  onModeChange: (mode: VocabPracticeMode) => void;
  questionCount: number;
  onQuestionCountChange: (count: number) => void;
  vocabList: VocabItem[];
  builtinSrs: Record<string, SrsRecord>;
  builtinListeningSrs: Record<string, ListeningSrsRecord>;
  onRecordListeningAnswer: (
    candidate: QuizCandidate,
    isKnown: boolean,
    nextListening: ListeningSrsRecord
  ) => void;
  onSaveToUserVocab: (candidate: QuizCandidate) => void;
  speakText: (
    text: string,
    lang: 'en-US' | 'zh-TW',
    sessionId: number,
    rateOverride?: number
  ) => Promise<void>;
  prefetchSpeech?: (
    text: string,
    lang: 'en-US' | 'zh-TW',
    rateOverride?: number
  ) => void;
  playSessionRef: RefObject<number>;
  showToast: (msg: string) => void;
  isPlaying: boolean;
  // 必須同步停掉文章朗讀（含 effect cleanup），之後取的 session 才不會被打斷
  stopArticle: () => void;
  onActiveChange: (active: boolean) => void;
  onFlashcardActiveChange?: (active: boolean) => void;
}

// 讓進行中的朗讀迴圈失效並停掉目前這一句
const endSpeechSession = (sessionRef: RefObject<number>) => {
  ++sessionRef.current;
  stopSharedTtsAudio();
  cancelSpeechIfBusy(typeof window !== 'undefined' ? window.speechSynthesis : null);
};

function getAudioTextForCandidate(c: Pick<QuizCandidate, 'word' | 'sentenceEn'>): {
  text: string;
  usedSentence: boolean;
} {
  const sent = (c.sentenceEn || '').trim();
  if (sent) return { text: sent, usedSentence: true };
  return { text: (c.word || '').trim(), usedSentence: false };
}

export function AudioQuiz({
  mode,
  onModeChange,
  questionCount,
  onQuestionCountChange,
  vocabList,
  builtinSrs,
  builtinListeningSrs,
  onRecordListeningAnswer,
  onSaveToUserVocab,
  speakText,
  prefetchSpeech,
  playSessionRef,
  showToast,
  isPlaying,
  stopArticle,
  onActiveChange,
  onFlashcardActiveChange,
}: AudioQuizProps) {
  const initialDecks = getCachedBuiltinDecks();
  const [ngslData, setNgslData] = useState<BuiltinVocabEntry[]>(initialDecks.ngsl);
  const [toeicData, setToeicData] = useState<BuiltinVocabEntry[]>(initialDecks.toeic);
  const [failedMode, setFailedMode] = useState<VocabPracticeMode | null>(null);

  // ====== 兩段式盲聽翻卡狀態 ======
  const [flashPhase, setFlashPhase] = useState<FlashPhase>('setup');
  const [cardStage, setCardStage] = useState<CardStage>('blind');
  const [flashDeck, setFlashDeck] = useState<QuizCandidate[]>([]);
  const [initialDeckCount, setInitialDeckCount] = useState<number>(0);
  const [flashIdx, setFlashIdx] = useState<number>(0);
  const [manualReplaysUsed, setManualReplaysUsed] = useState<number>(0);
  const [failedInRoundKeys, setFailedInRoundKeys] = useState<Set<string>>(() => new Set());
  const [passedCount, setPassedCount] = useState<number>(0);
  const [flashResults, setFlashResults] = useState<ListeningResultItem[]>([]);

  // ====== 免看螢幕隨堂考 / 口袋模式狀態 ======
  const [status, setStatus] = useState<AudioQuizStatus>('idle');
  const [index, setIndex] = useState<number | null>(null);
  const [deck, setDeck] = useState<HandsFreeItem[] | null>(null);
  const [pocket, setPocket] = useState(false);
  const [finished, setFinished] = useState({ total: 0, word: '' });
  const posRef = useRef(0);
  const statusRef = useRef<AudioQuizStatus>('idle');

  const needNgsl = mode === 'ngsl' || mode === 'mixed';
  const needToeic = mode === 'toeic' || mode === 'mixed';
  const missingNgsl = needNgsl && ngslData.length === 0;
  const missingToeic = needToeic && toeicData.length === 0;
  const loadError = failedMode === mode ? '詞庫載入失敗，請確認網路連線後再試。' : '';
  const loadingMode = (missingNgsl || missingToeic) && !loadError;

  useEffect(() => {
    let cancelled = false;
    if (!missingNgsl && !missingToeic) return;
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
    () =>
      mergeVocabCandidates(
        mode,
        vocabList,
        ngslData,
        toeicData,
        builtinSrs,
        builtinListeningSrs
      ),
    [mode, vocabList, ngslData, toeicData, builtinSrs, builtinListeningSrs]
  );

  const poolStats = useMemo(() => getListeningPoolStats(candidates), [candidates]);
  const availableCount = poolStats.freshCount + poolStats.dueCount;

  const handsFreeEligibleItems = useMemo<HandsFreeItem[]>(() => {
    if (mode === 'user') {
      return vocabList.map((v) => ({
        id: v.id,
        word: v.word,
        sentenceEn: v.sentenceEn,
        meaning: v.meaning,
      }));
    }
    return candidates
      .filter(isEligibleListeningCandidate)
      .slice(0, Math.max(questionCount, 20))
      .map((c) => ({
        id: `hf-${c.key}`,
        word: c.word,
        sentenceEn: c.sentenceEn,
        meaning: c.meaning,
      }));
  }, [mode, vocabList, candidates, questionCount]);

  const items = deck ?? handsFreeEligibleItems;

  const updateStatus = useCallback(
    (next: AudioQuizStatus) => {
      statusRef.current = next;
      setStatus(next);
      onActiveChange(next !== 'idle' || flashPhase === 'active');
    },
    [onActiveChange, flashPhase]
  );

  useEffect(() => {
    onActiveChange(statusRef.current !== 'idle' || flashPhase === 'active');
    onFlashcardActiveChange?.(flashPhase === 'active');
  }, [flashPhase, onActiveChange, onFlashcardActiveChange]);

  // 只有隨堂考或翻卡正在念時才能停朗讀；暫停時 session 可能已被文章接手
  const haltSpeech = useCallback(() => {
    if (statusRef.current === 'playing' || flashPhase === 'active') {
      endSpeechSession(playSessionRef);
    }
  }, [playSessionRef, flashPhase]);

  const resetQuiz = useCallback(() => {
    posRef.current = 0;
    setIndex(null);
    setDeck(null);
    statusRef.current = 'idle';
    setStatus('idle');
  }, []);

  const pauseQuiz = useCallback(() => {
    if (statusRef.current === 'playing') endSpeechSession(playSessionRef);
    updateStatus('paused');
    showToast(`⏸ 已暫停隨堂考（第 ${posRef.current + 1} / ${items.length} 題）`);
  }, [playSessionRef, updateStatus, showToast, items.length]);

  const stopQuiz = useCallback(() => {
    if (statusRef.current === 'playing') endSpeechSession(playSessionRef);
    resetQuiz();
  }, [playSessionRef, resetQuiz]);

  // 文章開始播放時轉為暫停
  useEffect(() => {
    if (isPlaying && statusRef.current === 'playing') {
      ++playSessionRef.current;
      updateStatus('paused');
    }
  });

  // 卸載（離開練習分頁、登出、換帳號）時停住朗讀迴圈
  useEffect(() => {
    return () => {
      endSpeechSession(playSessionRef);
      statusRef.current = 'idle';
      onActiveChange(false);
      onFlashcardActiveChange?.(false);
    };
  }, [playSessionRef, onActiveChange, onFlashcardActiveChange]);

  // 鎖屏／背景時 iOS 會中斷語音，迴圈會無聲跳題：轉暫停，回前景不自動續播
  useEffect(() => {
    const pauseWhenHidden = () => {
      if (document.visibilityState === 'hidden' && statusRef.current === 'playing') pauseQuiz();
    };
    document.addEventListener('visibilitychange', pauseWhenHidden);
    return () => document.removeEventListener('visibilitychange', pauseWhenHidden);
  }, [pauseQuiz]);

  // 口袋中保持螢幕常亮；念完（idle）就釋放
  const holdWakeLock = pocket && status !== 'idle';
  useEffect(() => {
    if (!holdWakeLock) return;
    let active = true;
    let lock: WakeLockSentinel | undefined;
    const release = (target?: WakeLockSentinel) => {
      target?.release().catch(() => {});
    };
    const request = async () => {
      try {
        const next = await navigator.wakeLock?.request('screen');
        if (!active) return release(next);
        release(lock);
        lock = next;
      } catch {}
    };
    const requestWhenVisible = () => {
      if (document.visibilityState === 'visible') request();
    };
    request();
    document.addEventListener('visibilitychange', requestWhenVisible);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', requestWhenVisible);
      release(lock);
    };
  }, [holdWakeLock]);

  const quizWaitMs = (ms: number, sessionId: number): Promise<boolean> =>
    new Promise((resolve) => {
      setTimeout(() => resolve(playSessionRef.current === sessionId), ms);
    });

  const runHandsFreeQuiz = async (resume = false, sourceDeck?: HandsFreeItem[]) => {
    const round =
      sourceDeck && sourceDeck.length > 0
        ? sourceDeck
        : resume && deck
        ? deck
        : handsFreeEligibleItems.slice();
    if (round.length === 0) return;
    primeSpeechChannelsSync();
    stopArticle();
    stopSharedTtsAudio();
    cancelSpeechIfBusy(typeof window !== 'undefined' ? window.speechSynthesis : null);
    const sessionId = ++playSessionRef.current;
    const startIdx = resume ? Math.min(posRef.current, round.length - 1) : 0;
    setDeck(round);
    updateStatus('playing');

    for (let i = startIdx; i < round.length; i++) {
      if (playSessionRef.current !== sessionId) return;
      posRef.current = i;
      setIndex(i);
      const item = round[i];
      if ((item.sentenceEn || '').trim()) {
        prefetchSpeech?.(item.sentenceEn, 'en-US', FIXED_LISTENING_RATE);
      }
      await speakText(item.word, 'en-US', sessionId, FIXED_LISTENING_RATE);
      if (!(await quizWaitMs(600, sessionId))) return;
      if ((item.sentenceEn || '').trim()) {
        await speakText(item.sentenceEn, 'en-US', sessionId, FIXED_LISTENING_RATE);
        if (!(await quizWaitMs(1800, sessionId))) return;
      }
      await speakText(item.meaning, 'zh-TW', sessionId, FIXED_LISTENING_RATE);
      if (!(await quizWaitMs(1000, sessionId))) return;
    }

    if (playSessionRef.current === sessionId) {
      setFinished({ total: round.length, word: round[round.length - 1].word });
      resetQuiz();
      onActiveChange(flashPhase === 'active');
      showToast('🎉 生字聽覺隨堂考完成！');
    }
  };

  // 不碰文章播放；runHandsFreeQuiz 要直接在點擊事件裡呼叫（iOS 語音解鎖）
  const enterPocket = () => {
    const activeRemaining =
      flashPhase === 'active'
        ? flashDeck.slice(flashIdx).map((c) => ({
            id: `hf-${c.key}`,
            word: c.word,
            sentenceEn: c.sentenceEn,
            meaning: c.meaning,
          }))
        : undefined;
    if (status !== 'playing') {
      runHandsFreeQuiz(status === 'paused', activeRemaining);
    }
    setPocket(true);
  };

  const exitPocket = () => {
    setPocket(false);
    showToast('☀️ 已退出省電防誤觸模式');
  };

  // ====== 兩段式盲聽翻卡：進題與重播固定 0.75x 先念目標單字／片語 → 短停 → 英文原句（不播中文） ======
  const playCandidateSequence = useCallback(
    async (candidate: QuizCandidate) => {
      primeSpeechChannelsSync();
      stopArticle();
      if (statusRef.current === 'playing') {
        resetQuiz();
      }
      const sessionId = ++playSessionRef.current;
      const term = (candidate.word || '').trim();
      const sentence = (candidate.sentenceEn || '').trim();
      if (!term && !sentence) return;

      if (sentence && sentence.toLowerCase() !== term.toLowerCase()) {
        prefetchSpeech?.(sentence, 'en-US', FIXED_LISTENING_RATE);
      }

      if (term) {
        await speakText(term, 'en-US', sessionId, FIXED_LISTENING_RATE);
      }
      if (playSessionRef.current !== sessionId) return;

      if (sentence && sentence.toLowerCase() !== term.toLowerCase()) {
        const stillActive = await new Promise<boolean>((resolve) => {
          setTimeout(() => resolve(playSessionRef.current === sessionId), 450);
        });
        if (!stillActive) return;
        await speakText(sentence, 'en-US', sessionId, FIXED_LISTENING_RATE);
      }
    },
    [stopArticle, resetQuiz, playSessionRef, speakText, prefetchSpeech]
  );

  const playRevealAudio = useCallback(
    (candidate: QuizCandidate) => {
      primeSpeechChannelsSync();
      stopArticle();
      if (statusRef.current === 'playing') {
        resetQuiz();
      }
      const { text } = getAudioTextForCandidate(candidate);
      if (!text) return;
      const sessionId = ++playSessionRef.current;
      speakText(text, 'en-US', sessionId, FIXED_LISTENING_RATE);
    },
    [stopArticle, resetQuiz, playSessionRef, speakText]
  );

  const startFlashcardSession = (allowScheduledFuture = false) => {
    if (loadingMode) return;
    const selected = selectListeningQuizDeck(
      candidates,
      questionCount,
      Date.now(),
      Math.random,
      allowScheduledFuture
    );
    if (selected.length === 0) return;

    if (statusRef.current !== 'idle') {
      stopQuiz();
    }
    stopArticle();
    setFlashDeck(selected);
    setInitialDeckCount(selected.length);
    setFlashIdx(0);
    setCardStage('blind');
    setManualReplaysUsed(0);
    setFailedInRoundKeys(new Set());
    setPassedCount(0);
    setFlashResults([]);
    setFlashPhase('active');

    // 直接於 click handler 觸發第一題自動播放（單字 → 原句）
    void playCandidateSequence(selected[0]);
  };

  const handleExitFlashcard = () => {
    haltSpeech();
    setFlashPhase('setup');
    setCardStage('blind');
    setManualReplaysUsed(0);
  };

  const currentCard = flashPhase === 'active' ? flashDeck[flashIdx] || null : null;

  const handleManualBlindReplay = useCallback(() => {
    if (!currentCard || cardStage !== 'blind') return;
    if (manualReplaysUsed >= MAX_MANUAL_BLIND_REPLAYS) return;
    setManualReplaysUsed((c) => c + 1);
    void playCandidateSequence(currentCard);
  }, [currentCard, cardStage, manualReplaysUsed, playCandidateSequence]);

  const handleRevealCard = useCallback(() => {
    if (!currentCard || cardStage !== 'blind') return;
    setCardStage('revealed');
  }, [currentCard, cardStage]);

  const handleGradeCard = useCallback(
    (isKnown: boolean) => {
      if (!currentCard || cardStage !== 'revealed') return;
      const wordKey = currentCard.key;
      const alreadyFailedInRound = failedInRoundKeys.has(wordKey);
      const nowMs = Date.now();

      if (!alreadyFailedInRound) {
        const nextListening = computeNextListeningSrs(
          currentCard.listening_stage,
          isKnown,
          nowMs
        );
        onRecordListeningAnswer(currentCard, isKnown, nextListening);
        setFlashResults((prev) => [
          ...prev,
          {
            word: currentCard.word,
            meaning: currentCard.meaning,
            firstTryKnown: isKnown,
            nextIntervalDays: listeningStageToDays(nextListening.listening_stage),
          },
        ]);
        if (!isKnown) {
          setFailedInRoundKeys((prev) => {
            const next = new Set(prev);
            next.add(wordKey);
            return next;
          });
        } else {
          setPassedCount((c) => c + 1);
        }
      } else if (isKnown) {
        // 尾端重聽通過：本輪過關，維持明天複習不洗白成 7 天
        setPassedCount((c) => c + 1);
      }

      const nextDeck = isKnown ? flashDeck : [...flashDeck, currentCard];
      if (!isKnown) {
        setFlashDeck(nextDeck);
      }

      if (flashIdx + 1 < nextDeck.length) {
        const nextIdx = flashIdx + 1;
        const nextCard = nextDeck[nextIdx];
        setFlashIdx(nextIdx);
        setCardStage('blind');
        setManualReplaysUsed(0);
        // 按完直接切下一題並於點擊上下文內自動播音（iOS Safari 不會靜音擋掉）
        void playCandidateSequence(nextCard);
        const queuedCard = nextDeck[nextIdx + 1];
        if (queuedCard?.word) {
          prefetchSpeech?.(queuedCard.word, 'en-US', FIXED_LISTENING_RATE);
        }
      } else {
        endSpeechSession(playSessionRef);
        setCardStage('blind');
        setManualReplaysUsed(0);
        setFlashPhase('summary');
      }
    },
    [
      currentCard,
      cardStage,
      failedInRoundKeys,
      onRecordListeningAnswer,
      flashDeck,
      flashIdx,
      playCandidateSequence,
      prefetchSpeech,
      playSessionRef,
    ]
  );

  // 電腦版快速鍵支援（blind：R 重聽、Space/Enter 看答案；revealed：R 重聽句子、1/← 沒聽懂、2/→/Enter 聽懂了）
  useEffect(() => {
    if (flashPhase !== 'active' || !currentCard || pocket) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
      ) {
        return;
      }

      if (cardStage === 'blind') {
        if (e.code === 'KeyR' || e.key.toLowerCase() === 'r') {
          e.preventDefault();
          handleManualBlindReplay();
        } else if (e.code === 'Space' || e.key === 'Enter') {
          e.preventDefault();
          handleRevealCard();
        }
      } else {
        if (e.code === 'KeyR' || e.key.toLowerCase() === 'r') {
          e.preventDefault();
          playRevealAudio(currentCard);
        } else if (e.key === '1' || e.code === 'ArrowLeft') {
          e.preventDefault();
          handleGradeCard(false);
        } else if (e.key === '2' || e.code === 'ArrowRight' || e.key === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          handleGradeCard(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    flashPhase,
    currentCard,
    pocket,
    cardStage,
    handleManualBlindReplay,
    handleRevealCard,
    playRevealAudio,
    handleGradeCard,
  ]);

  const isCurrentInUserVocab = useMemo(() => {
    if (!currentCard) return false;
    const key = normalizeVocabTermKey(currentCard.word);
    return vocabList.some((v) => normalizeVocabTermKey(v.word) === key);
  }, [currentCard, vocabList]);

  const highlightedReveal = useMemo(() => {
    if (!currentCard || !(currentCard.sentenceEn || '').trim()) return null;
    return resolveClozePrompt(
      currentCard.word,
      currentCard.sentenceEn,
      currentCard.wordForms
    );
  }, [currentCard]);

  const zhMask = useMemo(() => {
    if (!currentCard) return { matched: false, segments: [] };
    return resolveZhMeaningMask(currentCard.sentenceZh, currentCard.meaning);
  }, [currentCard]);

  const pocketOverlay = pocket
    ? createPortal(
        <div
          data-testid="quiz-pocket"
          onDoubleClick={exitPocket}
          className="fixed inset-0 z-[9999] bg-black text-zinc-900 flex flex-col items-center justify-between p-8 select-none touch-manipulation"
        >
          <div className="text-xs tracking-widest uppercase">OLED 省電防誤觸模式 · 聽力隨堂考</div>
          <div className="text-center max-w-sm space-y-3 pointer-events-none">
            <p className="text-sm font-medium text-zinc-800 break-words">
              {status === 'idle' ? finished.word : items[index ?? 0]?.word}
            </p>
            <p className="text-xs">
              {status === 'idle'
                ? `第 ${finished.total} / ${finished.total} 題 · ✓ 完成`
                : `第 ${(index ?? 0) + 1} / ${items.length} 題 · ${status === 'playing' ? '▶ 朗讀中' : '⏸ 已暫停'}`}
            </p>
          </div>
          <p className="text-xs">雙擊畫面任意處即可退出省電模式</p>
        </div>,
        document.body
      )
    : null;

  const renderHandsFreeControls = (compact = false) => (
    <div className="flex items-center gap-1.5 flex-wrap">
      {status === 'idle' ? (
        <button
          type="button"
          onClick={() => {
            const remaining =
              flashPhase === 'active'
                ? flashDeck.slice(flashIdx).map((c) => ({
                    id: `hf-${c.key}`,
                    word: c.word,
                    sentenceEn: c.sentenceEn,
                    meaning: c.meaning,
                  }))
                : undefined;
            runHandsFreeQuiz(false, remaining);
          }}
          disabled={handsFreeEligibleItems.length === 0 && flashDeck.length === 0}
          className={`${
            compact ? 'text-[11px] px-2.5 py-1' : 'text-xs px-3.5 py-1.5'
          } bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 text-amber-300 rounded-full flex items-center gap-1 disabled:opacity-40 disabled:cursor-default cursor-pointer`}
        >
          <Headphones className="w-3.5 h-3.5" />
          <span>{compact ? '免看螢幕' : '🎧 免看螢幕隨堂考'}</span>
        </button>
      ) : (
        <>
          <button
            type="button"
            onClick={() => (status === 'playing' ? pauseQuiz() : runHandsFreeQuiz(true))}
            className={`${
              compact ? 'text-[11px] px-2.5 py-1' : 'text-xs px-3 py-1.5'
            } bg-amber-300 hover:bg-amber-200 text-zinc-950 font-semibold rounded-full flex items-center gap-1 cursor-pointer`}
          >
            {status === 'playing' ? (
              <>
                <Pause className="w-3 h-3 fill-current" />
                <span>暫停 ({(index ?? 0) + 1}/{items.length})</span>
              </>
            ) : (
              <>
                <Play className="w-3 h-3 fill-current" />
                <span>繼續 ({(index ?? 0) + 1}/{items.length})</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={stopQuiz}
            className={`${
              compact ? 'text-[11px] px-2 py-1' : 'text-xs px-2.5 py-1.5'
            } bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 rounded-full flex items-center gap-1 cursor-pointer`}
          >
            <Square className="w-2.5 h-2.5 fill-current" />
            <span>結束</span>
          </button>
        </>
      )}
      <button
        type="button"
        onClick={enterPocket}
        disabled={status === 'idle' && handsFreeEligibleItems.length === 0 && flashDeck.length === 0}
        title="純黑省電＋螢幕不休眠＋防誤觸"
        className={`${
          compact ? 'text-[11px] px-2.5 py-1' : 'text-xs px-3 py-1.5'
        } bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 rounded-full disabled:opacity-40 disabled:cursor-default cursor-pointer`}
      >
        🌙 口袋
      </button>
    </div>
  );

  // ====== 視圖 A：聽力設定頁（含免看螢幕／口袋入口） ======
  if (flashPhase === 'setup') {
    const firstTryFutureSummaryCount = Object.keys(builtinListeningSrs).length;

    return (
      <div className="max-w-2xl w-full mx-auto p-5 sm:p-8 space-y-5">
        {pocketOverlay}

        {/* 頂部功能列：保留「免看螢幕」與「口袋」模式 ＋ 固定 0.75x 慢速標示 */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Headphones className="w-5 h-5 text-amber-300" />
            <h2 className="text-xl font-bold text-white">單字聽力練習</h2>
          </div>
          <span className="text-[11px] px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400">
            自建 {vocabList.length} 字 · 內建聽力已排程 {firstTryFutureSummaryCount} 字
          </span>
        </div>

        <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-2xl px-4 py-3 flex items-center justify-between gap-2 flex-wrap">
          {renderHandsFreeControls(false)}
          <span className="text-[11px] px-2.5 py-1 rounded-full bg-zinc-950 border border-zinc-800 text-amber-300/90 font-medium">
            語速固定 0.75x
          </span>
        </div>

        {status !== 'idle' && (
          <div className="bg-zinc-900/90 border border-amber-400/30 rounded-2xl p-4 space-y-2.5">
            <div className="text-xs text-amber-200 font-medium">
              免看螢幕隨堂考進行中（第 {(index ?? 0) + 1} / {items.length} 題）
            </div>
            <ul className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
              {items.map((v, idx) => (
                <li
                  key={v.id}
                  aria-current={index === idx || undefined}
                  className={`bg-zinc-950 border rounded-xl px-3 py-2 text-xs font-semibold text-white break-words transition ${
                    index === idx ? 'border-amber-300' : 'border-zinc-800'
                  }`}
                >
                  {v.word}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 sm:p-6 space-y-4">
          <div className="text-xs text-zinc-400">選擇聽力練習詞庫（含單字與多字片語）</div>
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
                  {poolStats.totalEligible}（新字 {poolStats.freshCount} · 聽力到期{' '}
                  {poolStats.dueCount}）
                </div>
                <span className="text-[11px] text-zinc-500">
                  40% 新字 + 60% 聽力複習（與拼字排程分開計算）
                </span>
              </div>

              {availableCount === 0 ? (
                <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4 text-xs text-emerald-200 space-y-3 leading-relaxed">
                  <div>
                    {poolStats.totalEligible === 0
                      ? '目前此模式尚無可練習的生字（可在閱讀頁收藏單字或片語，或切換「日常高頻 NGSL / 多益核心 TOEIC」）。'
                      : `🎉 本模式聽力新字與到期複習已全部完成！下一批將於「${formatRelativeReviewTime(
                          poolStats.earliestNextReviewAt || 0
                        )}」開放。`}
                  </div>
                  {poolStats.totalEligible > 0 && (
                    <button
                      type="button"
                      onClick={() => startFlashcardSession(true)}
                      className="px-4 py-2 rounded-full bg-emerald-400 hover:bg-emerald-300 text-zinc-950 font-semibold text-xs cursor-pointer"
                    >
                      仍要全部自由複習（{Math.min(questionCount, poolStats.totalEligible)} 題）
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-4 pt-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-zinc-400">每次題數：</span>
                    {[5, 10, 15, 20, 30].map((n) => (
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
                      aria-label="自訂聽力題數"
                      className="w-16 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-center text-zinc-200 focus:outline-none focus:border-amber-400/50"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => startFlashcardSession(false)}
                    className="w-full py-3 rounded-full bg-amber-300 hover:bg-amber-200 text-zinc-950 font-bold text-sm inline-flex items-center justify-center gap-2 transition cursor-pointer"
                  >
                    <Volume2 className="w-4 h-4" />
                    開始兩段式盲聽翻卡（{Math.min(questionCount, availableCount)} 題）
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-4 text-xs text-zinc-400 space-y-1.5 leading-relaxed">
          <div className="text-zinc-200 font-medium">兩段式語境盲聽說明</div>
          <p>• 固定 0.75x 慢速，進題自動先播「目標字詞 → 完整英文原句」，點卡片可再手動重播最多 3 次（共聽 4 次，全程不播中文）。</p>
          <p>• 盲聽卡片會顯示挖空後的中英文語境句，先蓋住目標字詞避免直接看字猜題；按「看答案」亮出原句與中文後才可評分。</p>
        </div>
      </div>
    );
  }

  // ====== 視圖 B：聽力結算頁 ======
  if (flashPhase === 'summary') {
    const firstTryKnownCount = flashResults.filter((r) => r.firstTryKnown).length;

    return (
      <div className="max-w-2xl w-full mx-auto p-5 sm:p-8 space-y-5">
        {pocketOverlay}
        <div className="bg-zinc-900/90 border border-zinc-800 rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-emerald-300 font-bold text-base">
              <CheckCircle2 className="w-5 h-5" />
              <span>本次盲聽翻卡練習完成！</span>
            </div>
            <span className="text-xs text-zinc-300">
              一次聽懂 <strong className="text-emerald-300">{firstTryKnownCount}</strong> /{' '}
              {flashResults.length} 題
            </span>
          </div>

          <div className="space-y-2 max-h-[50dvh] overflow-y-auto pr-1">
            {flashResults.map((r, i) => (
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
                    !r.firstTryKnown
                      ? 'bg-rose-500/15 text-rose-300'
                      : 'bg-emerald-500/15 text-emerald-300'
                  }`}
                >
                  {!r.firstTryKnown
                    ? '↺ 明天複習 (1 天)'
                    : `✓ ${r.nextIntervalDays} 天後複習`}
                </span>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setFlashPhase('setup')}
              className="px-4 py-2.5 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium transition cursor-pointer"
            >
              調整詞庫／題數
            </button>
            <button
              type="button"
              onClick={() => startFlashcardSession(availableCount === 0)}
              className="px-5 py-2.5 rounded-full bg-amber-300 hover:bg-amber-200 text-zinc-950 font-bold text-xs inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              再練一輪
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ====== 視圖 C：兩段式盲聽翻卡作答畫面（對齊拼字卡視覺配置：上中文遮目標詞 + 下英文固定挖空） ======
  if (!currentCard) return null;

  const hasSentenceEn = Boolean((currentCard.sentenceEn || '').trim());
  const totalUnique = initialDeckCount || flashDeck.length || 1;
  const progressPct = Math.min(100, (passedCount / totalUnique) * 100);
  const isRetryRound = failedInRoundKeys.has(currentCard.key);
  const queuedRetryRemaining =
    flashIdx < totalUnique
      ? Math.max(0, flashDeck.length - totalUnique)
      : Math.max(0, flashDeck.length - flashIdx - 1);
  const remainingManualReplays = Math.max(0, MAX_MANUAL_BLIND_REPLAYS - manualReplaysUsed);
  const previewNextDays = listeningStageToDays(Math.max(0, currentCard.listening_stage || 0) + 1);
  const isPhrase = currentCard.word.includes(' ');

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 bg-zinc-950 select-none">
      {pocketOverlay}

      {/* 頂部控制列：進度條（例 3/15） ＋ 固定 0.75x 標示 ＋ 免看螢幕／口袋模式 */}
      <div className="shrink-0 max-w-2xl w-full mx-auto px-4 pt-3 pb-2 space-y-2 border-b border-zinc-900">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={handleExitFlashcard}
              aria-label="退出盲聽翻卡"
              className="p-2 -ml-1 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-900 transition cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-semibold text-amber-300">
                {flashIdx < totalUnique
                  ? `${flashIdx + 1} / ${totalUnique}`
                  : `尾端重聽（剩 ${flashDeck.length - flashIdx} 題）`}
              </span>
              {queuedRetryRemaining > 0 && flashIdx < totalUnique && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 text-[10px]">
                  重聽 +{queuedRetryRemaining}
                </span>
              )}
              {isRetryRound ? (
                <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[10px]">
                  尾端重聽
                </span>
              ) : (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] ${
                    (currentCard.listening_next_review_at || 0) > 0
                      ? 'bg-sky-500/15 text-sky-300'
                      : 'bg-emerald-500/15 text-emerald-300'
                  }`}
                >
                  {(currentCard.listening_next_review_at || 0) > 0
                    ? `聽力 stage ${currentCard.listening_stage || 0}`
                    : '首次盲聽'}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-800 text-amber-300/90 font-medium">
              0.75x
            </span>
            {renderHandsFreeControls(true)}
          </div>
        </div>

        <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-amber-300 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* 置中卡片區（上中文語境、下英文挖空，對齊拼字卡手感） */}
      <div className="flex-1 overflow-y-auto px-4 py-3 flex flex-col justify-center">
        <div className="max-w-2xl w-full mx-auto">
          {cardStage === 'blind' ? (
            <button
              type="button"
              onClick={handleManualBlindReplay}
              disabled={remainingManualReplays <= 0}
              aria-label="重播目標單字與英文原句"
              className={`w-full text-left rounded-3xl border p-4 sm:p-7 space-y-4 transition ${
                remainingManualReplays > 0
                  ? 'bg-zinc-900/90 border-zinc-800 hover:border-amber-400/50 active:scale-[0.995] cursor-pointer'
                  : 'bg-zinc-900/60 border-zinc-800/70 opacity-90 cursor-default'
              }`}
            >
              {/* 頂部詞庫標籤 ＋ 盲聽重播計數條 */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span className="px-2.5 py-0.5 rounded-full bg-zinc-950 border border-zinc-800 text-zinc-400">
                    {currentCard.source === 'user'
                      ? '自建生字'
                      : currentCard.tags.includes('ngsl')
                      ? 'NGSL'
                      : 'TOEIC'}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-zinc-950 border border-zinc-800 text-zinc-400">
                    {isPhrase ? '片語' : '單字'}
                  </span>
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border ${
                    remainingManualReplays > 0
                      ? 'bg-amber-400/15 border-amber-400/40 text-amber-200'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                  }`}
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  {remainingManualReplays > 0
                    ? `點卡片重聽（剩 ${remainingManualReplays} / ${MAX_MANUAL_BLIND_REPLAYS} 次）`
                    : `已聽 ${1 + manualReplaysUsed} / 4 次（請看答案）`}
                </span>
              </div>

              {/* 上區：中文語境（目標詞已遮罩；意譯整句暫模糊防爆雷；單字黃字釋義隱藏） */}
              <div className="space-y-1.5">
                {currentCard.sentenceZh ? (
                  zhMask.matched ? (
                    <p className="text-base sm:text-xl font-semibold text-white leading-relaxed">
                      {zhMask.segments.map((seg, idx) =>
                        seg.masked ? (
                          <span
                            key={idx}
                            aria-label="遮住的中文目標詞"
                            className="inline-flex items-center justify-center min-w-[3.2rem] mx-1 px-2 py-0.5 rounded-lg bg-amber-400/15 border border-amber-400/40 text-amber-300/80 text-sm align-baseline"
                          >
                            ＿＿
                          </span>
                        ) : (
                          <span key={idx}>{seg.text}</span>
                        )
                      )}
                    </p>
                  ) : (
                    <div className="relative rounded-xl bg-zinc-950/70 border border-zinc-800/80 px-3.5 py-3 overflow-hidden">
                      <p
                        aria-hidden="true"
                        className="text-base sm:text-xl font-semibold text-zinc-200 leading-relaxed blur-[6px] opacity-30 select-none pointer-events-none"
                      >
                        {currentCard.sentenceZh}
                      </p>
                      <div className="absolute inset-0 flex items-center justify-center px-3 text-center">
                        <span className="text-xs text-zinc-300 bg-zinc-900/90 border border-zinc-700/80 rounded-full px-3 py-1">
                          中文為意譯已暫時遮蓋防爆雷（按看答案顯示）
                        </span>
                      </div>
                    </div>
                  )
                ) : (
                  <p className="text-xs sm:text-sm text-zinc-500">
                    （無中文例句，請專注聽英文發音）
                  </p>
                )}
              </div>

              {/* 中區：英文語境例句（目標字固定寬度膠囊挖空、不暗示字母長度或首字母） */}
              <div className="border-t border-zinc-800/80 pt-3.5 sm:pt-4">
                {hasSentenceEn ? (
                  highlightedReveal?.matchedInSentence ? (
                    <p className="text-base sm:text-2xl text-zinc-100 leading-relaxed font-medium">
                      <span>{highlightedReveal.sentenceBefore}</span>
                      <span
                        aria-label="英文聽力填空位置"
                        className="inline-flex items-center justify-center gap-1 mx-1.5 px-3 py-0.5 min-w-[5.5rem] rounded-xl bg-amber-400/15 border border-amber-400/45 text-amber-200 font-mono text-sm sm:text-lg align-baseline"
                      >
                        <Headphones className="w-3.5 h-3.5 shrink-0" />
                        <span>＿＿＿＿</span>
                      </span>
                      <span>{highlightedReveal.sentenceAfter}</span>
                    </p>
                  ) : (
                    <div className="rounded-2xl bg-zinc-950/70 border border-zinc-800/80 px-4 py-3 text-xs sm:text-sm text-zinc-400 flex items-center gap-2">
                      <Volume2 className="w-4 h-4 text-amber-300 shrink-0" />
                      <span>盲聽完整英文原句中（按「看答案」揭曉文字）</span>
                    </div>
                  )
                ) : (
                  <div className="rounded-2xl bg-zinc-950/70 border border-zinc-800/80 px-4 py-3 text-xs sm:text-sm text-zinc-400 flex items-center gap-2">
                    <Volume2 className="w-4 h-4 text-amber-300 shrink-0" />
                    <span>此筆無附帶例句，已播放目標單字／片語本身</span>
                  </div>
                )}
              </div>

              <div className="text-[11px] text-zinc-500 pt-0.5 flex items-center justify-between gap-2 flex-wrap">
                <span>
                  {hasSentenceEn
                    ? '進題自動播「目標字 → 英文原句」· 固定 0.75x'
                    : '進題自動播目標字詞 · 固定 0.75x'}
                </span>
                <span className="text-zinc-400">
                  {remainingManualReplays > 0 ? '點擊卡片任意處再聽一次' : '按下方「看答案」對答案'}
                </span>
              </div>
            </button>
          ) : (
            <div className="w-full rounded-3xl border border-amber-400/40 bg-zinc-900/95 p-4 sm:p-7 space-y-4">
              {/* 上區（與盲聽段對齊）：完整中文例句亮出高亮目標詞 ＋ 黃字完整釋義 */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap pb-1">
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <span className="px-2.5 py-0.5 rounded-full bg-zinc-950 border border-zinc-800 text-zinc-400">
                      {currentCard.source === 'user'
                        ? '自建生字'
                        : currentCard.tags.includes('ngsl')
                        ? 'NGSL'
                        : 'TOEIC'}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-zinc-950 border border-zinc-800 text-zinc-400">
                      {isPhrase ? '片語' : '單字'}
                    </span>
                  </div>
                  <span className="text-[11px] text-emerald-300/90 font-medium">
                    已揭曉 · 請誠實評估剛盲聽是否聽懂
                  </span>
                </div>

                {currentCard.sentenceZh && (
                  <p className="text-base sm:text-xl font-semibold text-white leading-relaxed">
                    {zhMask.matched
                      ? zhMask.segments.map((seg, idx) =>
                          seg.masked ? (
                            <span
                              key={idx}
                              className="inline-block mx-0.5 px-1.5 py-0.5 rounded-md bg-amber-400/20 text-amber-200 font-bold"
                            >
                              {seg.text}
                            </span>
                          ) : (
                            <span key={idx}>{seg.text}</span>
                          )
                        )
                      : currentCard.sentenceZh}
                  </p>
                )}

                <div className="text-sm sm:text-base font-medium text-amber-300 leading-relaxed">
                  {currentCard.meaning}
                </div>
              </div>

              {/* 中區：點擊英文原句不限次數重聽（目標單字／片語亮綠高亮膠囊） */}
              <div className="border-t border-zinc-800/80 pt-3.5 sm:pt-4">
                {hasSentenceEn ? (
                  <button
                    type="button"
                    onClick={() => playRevealAudio(currentCard)}
                    className="w-full text-left rounded-2xl bg-zinc-950/90 hover:bg-zinc-950 border border-zinc-800 hover:border-amber-400/40 p-3.5 sm:p-4 space-y-2 transition cursor-pointer"
                  >
                    <p className="text-base sm:text-2xl text-zinc-100 leading-relaxed font-medium">
                      {highlightedReveal?.matchedInSentence ? (
                        <>
                          <span>{highlightedReveal.sentenceBefore}</span>
                          <span className="inline-block px-2 py-0.5 mx-0.5 rounded-xl bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 font-bold">
                            {highlightedReveal.matchedInSentence}
                          </span>
                          <span>{highlightedReveal.sentenceAfter}</span>
                        </>
                      ) : (
                        <span>{currentCard.sentenceEn}</span>
                      )}
                    </p>
                    <div className="text-[11px] text-amber-300/90 inline-flex items-center gap-1 font-medium">
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>點擊原句重聽（不限次數 · 0.75x）</span>
                    </div>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => playRevealAudio(currentCard)}
                    className="w-full text-left rounded-2xl bg-zinc-950/90 border border-zinc-800 hover:border-amber-400/40 p-3.5 text-xs text-zinc-400 flex items-center justify-between cursor-pointer"
                  >
                    <span>此筆無附帶例句（重聽目標字詞 · 0.75x）</span>
                    <span className="text-amber-300 inline-flex items-center gap-1 shrink-0">
                      <Volume2 className="w-3.5 h-3.5" /> 重聽
                    </span>
                  </button>
                )}
              </div>

              {/* 下區：目標單字／片語單獨播音膠囊 ＋ 一鍵收入自建生字庫 */}
              <div className="border-t border-zinc-800/80 pt-3 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      primeSpeechChannelsSync();
                      stopArticle();
                      const sessionId = ++playSessionRef.current;
                      speakText(currentCard.word, 'en-US', sessionId, FIXED_LISTENING_RATE);
                    }}
                    className="px-3.5 py-1.5 rounded-xl bg-amber-400/20 border border-amber-400/40 text-amber-200 font-mono font-bold text-base sm:text-lg inline-flex items-center gap-2 hover:bg-amber-400/30 transition cursor-pointer"
                    aria-label="播放目標字詞發音"
                  >
                    <span>{currentCard.word}</span>
                    <Volume2 className="w-4 h-4 text-amber-300" />
                  </button>
                  {currentCard.phonetic && (
                    <span className="text-xs text-zinc-400 font-mono">
                      {currentCard.phonetic}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  disabled={isCurrentInUserVocab}
                  onClick={() => onSaveToUserVocab(currentCard)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border inline-flex items-center gap-1.5 transition shrink-0 ${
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
            </div>
          )}
        </div>
      </div>

      {/* 底部單手拇指固定大按鈕區 */}
      <div className="shrink-0 bg-zinc-900/95 border-t border-zinc-800 px-4 pt-3.5 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div className="max-w-2xl w-full mx-auto space-y-2">
          {cardStage === 'blind' ? (
            <button
              type="button"
              onClick={handleRevealCard}
              className="w-full h-16 rounded-2xl bg-amber-300 hover:bg-amber-200 active:scale-[0.99] text-zinc-950 font-bold text-base inline-flex items-center justify-center gap-2 shadow-lg shadow-amber-400/10 transition cursor-pointer"
            >
              <Eye className="w-5 h-5" />
              <span>看答案</span>
            </button>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleGradeCard(false)}
                className="h-16 rounded-2xl bg-rose-500/15 hover:bg-rose-500/25 active:scale-[0.98] border border-rose-400/50 text-rose-100 flex flex-col items-center justify-center transition cursor-pointer"
              >
                <span className="text-sm sm:text-base font-bold">沒聽懂 / 假懂</span>
                <span className="text-[11px] text-rose-300/90">明天重考・本輪尾端再聽</span>
              </button>

              <button
                type="button"
                onClick={() => handleGradeCard(true)}
                className="h-16 rounded-2xl bg-emerald-400 hover:bg-emerald-300 active:scale-[0.98] border border-emerald-300 text-zinc-950 flex flex-col items-center justify-center shadow-lg shadow-emerald-400/10 transition cursor-pointer"
              >
                <span className="text-sm sm:text-base font-bold">聽懂了</span>
                <span className="text-[11px] text-emerald-950/80 font-medium">
                  {isRetryRound
                    ? `重聽過關（維持明天 ${formatRelativeReviewTime(Date.now() + DAY_MS).replace('複習', '')}）`
                    : `${previewNextDays} 天後複習`}
                </span>
              </button>
            </div>
          )}
          <p className="hidden md:block text-[11px] text-zinc-500 text-center">
            {cardStage === 'blind'
              ? '快捷鍵：R 重聽（上限 3 次）· Space / Enter 看答案'
              : '快捷鍵：R 重聽 · ← / 1 沒聽懂 · → / 2 / Enter 聽懂了'}
          </p>
        </div>
      </div>
    </div>
  );
}
