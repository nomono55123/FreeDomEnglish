import { useEffect, useRef, useState, type RefObject } from 'react';
import { Headphones, Pause, Play, Square } from 'lucide-react';
import type { VocabItem } from '../data/mockData';

type AudioQuizStatus = 'idle' | 'playing' | 'paused';

interface AudioQuizProps {
  vocabList: VocabItem[];
  speakText: (text: string, lang: 'en-US' | 'zh-TW', sessionId: number) => Promise<void>;
  playSessionRef: RefObject<number>;
  showToast: (msg: string) => void;
  isPlaying: boolean;
  // 必須同步停掉文章朗讀（含 effect cleanup），之後取的 session 才不會被打斷
  stopArticle: () => void;
  onActiveChange: (active: boolean) => void;
}

// 讓進行中的朗讀迴圈失效並停掉目前這一句
const endSpeechSession = (sessionRef: RefObject<number>) => {
  ++sessionRef.current;
  try { window.speechSynthesis.cancel(); } catch {}
};

export function AudioQuiz({
  vocabList,
  speakText,
  playSessionRef,
  showToast,
  isPlaying,
  stopArticle,
  onActiveChange,
}: AudioQuizProps) {
  const [status, setStatus] = useState<AudioQuizStatus>('idle');
  const [index, setIndex] = useState<number | null>(null);
  // 開始時存下題目快照：進行中生字庫被同步改動也照原清單念完
  const [deck, setDeck] = useState<VocabItem[] | null>(null);
  const posRef = useRef(0);
  const statusRef = useRef<AudioQuizStatus>('idle');
  const items = deck ?? vocabList;

  const updateStatus = (next: AudioQuizStatus) => {
    statusRef.current = next;
    setStatus(next);
    onActiveChange(next !== 'idle');
  };

  // 只有隨堂考正在念時才能停朗讀；暫停時 session 可能已被文章接手
  const haltSpeech = () => {
    if (statusRef.current === 'playing') endSpeechSession(playSessionRef);
  };

  const resetQuiz = () => {
    posRef.current = 0;
    setIndex(null);
    setDeck(null);
    updateStatus('idle');
  };

  const pauseQuiz = () => {
    haltSpeech();
    updateStatus('paused');
    showToast(`⏸ 已暫停隨堂考（第 ${posRef.current + 1} / ${items.length} 題）`);
  };

  const stopQuiz = () => {
    haltSpeech();
    resetQuiz();
  };

  // 文章開始播放時轉為暫停（子元件 effect 先於 App 的播放 effect，之後由文章取新 session）
  useEffect(() => {
    if (isPlaying && statusRef.current === 'playing') {
      ++playSessionRef.current;
      updateStatus('paused');
    }
  });

  // 卸載（離開練習分頁、登出、換帳號）時停住朗讀迴圈
  useEffect(() => {
    return () => {
      if (statusRef.current === 'playing') endSpeechSession(playSessionRef);
      statusRef.current = 'idle';
      onActiveChange(false);
    };
  }, [playSessionRef, onActiveChange]);

  const quizWaitMs = (ms: number, sessionId: number): Promise<boolean> =>
    new Promise((resolve) => {
      setTimeout(() => resolve(playSessionRef.current === sessionId), ms);
    });

  const runQuiz = async (resume = false) => {
    const round = resume && deck ? deck : vocabList.slice();
    if (round.length === 0) return;
    stopArticle();
    try { window.speechSynthesis.cancel(); } catch {}
    const sessionId = ++playSessionRef.current;
    const startIdx = resume ? Math.min(posRef.current, round.length - 1) : 0;
    setDeck(round);
    updateStatus('playing');

    for (let i = startIdx; i < round.length; i++) {
      if (playSessionRef.current !== sessionId) return;
      posRef.current = i;
      setIndex(i);
      const item = round[i];
      await speakText(item.word, 'en-US', sessionId);
      if (!(await quizWaitMs(600, sessionId))) return;
      await speakText(item.sentenceEn, 'en-US', sessionId);
      if (!(await quizWaitMs(1800, sessionId))) return;
      await speakText(item.meaning, 'zh-TW', sessionId);
      if (!(await quizWaitMs(1000, sessionId))) return;
    }

    if (playSessionRef.current === sessionId) {
      resetQuiz();
      showToast('🎉 生字聽覺隨堂考完成！');
    }
  };

  return (
    <div className="max-w-2xl w-full mx-auto p-5 sm:p-8 space-y-4">
      <div className="flex items-center gap-2 flex-wrap">
        {status === 'idle' ? (
          <button
            type="button"
            onClick={() => runQuiz(false)}
            disabled={vocabList.length === 0}
            className="text-xs bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/40 text-amber-300 px-3.5 py-1.5 rounded-full flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-default cursor-pointer"
          >
            <Headphones className="w-3.5 h-3.5" />
            聽覺隨堂考 (免看螢幕)
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => (status === 'playing' ? pauseQuiz() : runQuiz(true))}
              className="text-xs bg-amber-300 hover:bg-amber-200 text-zinc-950 font-semibold px-3.5 py-1.5 rounded-full flex items-center gap-1.5 cursor-pointer"
            >
              {status === 'playing' ? (
                <>
                  <Pause className="w-3.5 h-3.5 fill-current" />
                  暫停 ({(index ?? 0) + 1}/{items.length})
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  繼續 ({(index ?? 0) + 1}/{items.length})
                </>
              )}
            </button>
            <button
              type="button"
              onClick={stopQuiz}
              className="text-xs bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 px-3 py-1.5 rounded-full flex items-center gap-1 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              結束
            </button>
          </>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-zinc-400">生字庫是空的，先到閱讀頁點單字加入生字庫。</p>
      ) : (
        <ul className="space-y-2">
          {items.map((v, idx) => (
            <li
              key={v.id}
              aria-current={index === idx || undefined}
              className={`bg-zinc-900 border rounded-xl px-3.5 py-2.5 text-sm font-semibold text-white break-words transition ${
                index === idx ? 'border-amber-300' : 'border-zinc-800'
              }`}
            >
              {v.word}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
