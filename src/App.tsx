import React, { useState, useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { syncPayloadKey, pushedKeyFor, isPushAccepted } from './lib/syncDedupe';
import { GEMINI_MODELS } from './lib/geminiModels';
import {
  MODEL_COOLDOWN_MS,
  TRANSLATE_CHUNK_SIZE,
  TRANSLATE_RETRY_BATCH_SIZE,
  buildTranslationBatchPrompt,
  cleanZhPrefix,
  formatTranslationToast,
  getOrderedModelsByHealth,
  isPendingTranslationText,
  isUsableTranslation,
  parseTranslationBatchResponse,
} from './lib/articleTranslate';
import { nextArticleAnnouncement, shouldAnnounceTitle } from './lib/announce';
import { filterFeedItems } from './lib/easyEnglish';
import {
  type DifficultyLevel,
  type FeedSource,
  type FeedTopicTab,
  type TopicCategory,
  PINNED_FEEDS_STORAGE_KEY,
  RSS_FEEDS,
  TOPIC_LIST,
  filterFeedCatalog,
  getAvailableLibraryTopics,
  inferTopicFromArticle,
  normalizePinnedFeedUrls,
  pickShuffledFeeds,
} from './lib/feedCatalog';
import { tokenizeSentence, cleanToken, buildPhrase, extendPhraseRange, normalizeVocabWord } from './lib/phrase';
import { validateArticleQuality } from './lib/articleQuality';
import {
  type FetchedHistoryEntry,
  isAlreadySeenArticle,
  isSimilarTopicTitle,
  recordFetchedHistory,
} from './lib/articleDedupe';
import {
  sortArticles,
  pruneExpiredUnstarredArticles,
  getRemainingDays,
} from './lib/articleSort';
import {
  type QuizQuestion,
  buildQuizPrompt,
  parseQuizResponse,
  scoreQuiz,
} from './lib/comprehensionQuiz';
import {
  accountScope,
  scopedStorageKey,
  cleanPendingVocabMeaning,
} from './lib/accountStorage';
import { resolveResumePosition } from './lib/resumePosition';
import {
  countDailyDueReviews,
  formatRelativeReviewTime,
  normalizeVocabTermKey,
  type ListeningSrsRecord,
  type QuizCandidate,
  type SrsRecord,
  type VocabPracticeMode,
} from './lib/vocabSrs';
import {
  computeArticleProgressPercent,
  formatCountdownSeconds,
  matchesArticleSearch,
  matchesVocabSearch,
} from './lib/searchFilter';
import {
  DEFAULT_EN_VOICE_ROLE,
  DEFAULT_VOICE_ENGINE,
  DEFAULT_ZH_VOICE_ROLE,
  VOICE_ENGINE_STORAGE_KEY,
  VOICE_PREF_SYSTEM,
  VOICE_STORAGE_KEY_EN,
  VOICE_STORAGE_KEY_ZH,
  getAiVoiceOptions,
  getCuratedVoiceOptions,
  inspectDeviceVoices,
  normalizeVoiceEngineMode,
  normalizeVoicePreference,
  resolveAiVoiceForRole,
  resolveVoicePreference,
  type VoiceEngineMode,
} from './lib/speechVoice';
import {
  SPEECH_WARMUP_DELAY_MS,
  SPEECH_WARMUP_IDLE_MS,
  cancelSpeechIfBusy,
  computePreSpeakDelayMs,
  ensureAudioChannelWarm,
  markRealSpeechStarted,
  primeSpeechChannelsSync,
} from './lib/speechWarmup';
import {
  AI_COLD_START_PREROLL_MS,
  AI_MID_STREAM_JUMP_PREROLL_MS,
  BILINGUAL_INTRA_GAP_MS,
  buildFullArticleMp3Track,
  findSentenceIndexAtTimeMs,
  formatTrackTimeMmSs,
  stitchEdgeMp3BlobsWithSilence,
  type FullArticleMp3Track,
} from './lib/mp3PreRoll';
import {
  clearMediaSession,
  syncMediaSession,
  syncMediaSessionPosition,
} from './lib/mediaSession';
import {
  canAttemptAiTts,
  clearActiveFetchAbort,
  createActiveFetchAbort,
  fetchArticleVoicePack,
  fetchEdgeTtsBlob,
  fetchMultiEdgeTtsBlob,
  getCachedArticleVoicePack,
  getSharedTtsAudioTimeMs,
  isKeepAliveWarm,
  playArticleTrackOnSharedAudio,
  playTtsBlobOnSharedAudio,
  prefetchArticleVoicePack,
  prefetchEdgeTtsAudio,
  prefetchMultiEdgeTtsAudio,
  resetAiTtsCircuitBreaker,
  seekSharedTtsAudioMs,
  setBackgroundAudioKeepAlive,
  stopSharedTtsAudio,
} from './lib/ttsPlayer';
import {
  mergeArticles,
  mergeBuiltinListeningSrs,
  mergeBuiltinSrs,
  mergeCapturedIds,
  mergeFetchedHistory,
  mergeGeminiKey,
  mergeLocalFirst,
  mergePreferences,
  mergeSyncState,
  mergeVocabList,
  type SyncedPreferences,
} from './lib/syncMerge';
import { VocabClozeQuiz } from './components/VocabClozeQuiz';
import { AudioQuiz } from './components/AudioQuiz';
import {
  buildFullTextPdfBodyHtml,
  buildFullTextPdfFilename,
  buildPdfFilename,
  buildPdfBodyHtml,
  buildNotionMarkdown,
  escapeHtml,
  resolveFullTextPdfMode,
} from './lib/pdfExport';
import {
  DEFAULT_EN_SPEECH_RATE,
  DEFAULT_PAUSE_GAP,
  DEFAULT_READING_FONT_SCALE,
  DEFAULT_ZH_SPEECH_RATE,
  EN_SPEECH_RATE_PRESETS,
  EN_SPEECH_RATE_STORAGE_KEY,
  PAUSE_GAP_STORAGE_KEY,
  READING_FONT_SCALE_STORAGE_KEY,
  ZH_SPEECH_RATE_PRESETS,
  ZH_SPEECH_RATE_STORAGE_KEY,
  cycleLoopMode,
  formatRateCompact,
  getEffectiveSpeechRate,
  getLoopModeInfo,
  getLyricsTypographyClasses,
  normalizePauseGap,
  normalizeReadingFontScale,
  normalizeSpeechRate,
  type LoopMode,
  type ReadingFontScale,
} from './lib/speechRate';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Star,
  Home,
  BookOpen,
  Tag,
  FileText,
  Mic,
  Volume2,
  Plus,
  Copy,
  Headphones,
  Sparkles,
  X,
  Repeat,
  Repeat1,
  Settings,
  Award,
  Keyboard,
  Globe,
  RefreshCw,
  Pencil,
  Trash2,
  Check,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  MoreHorizontal,
  SlidersHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Search,
  Timer,
  Dices,
} from 'lucide-react';
import { normalizeSourceUrlInput } from './lib/pdfExport';
import {
  INITIAL_ARTICLES,
  INITIAL_VOCAB,
  QUICK_DICTIONARY,
  type Article,
  type VocabItem,
} from './data/mockData';

type SubtitleMode = 'bilingual' | 'en' | 'blind';
type AudioMode = 'en_only' | 'en_zh' | 'zh_en';
type TabType = 'player' | 'library' | 'vocab' | 'practice' | 'notes';
type SleepTimerMode = 'off' | '15m' | '30m' | 'end_of_article';

const PREFS_UPDATED_AT_STORAGE_KEY = 'hydrogen_prefs_updated_at_v1';

// 自動依句子平均長度與長單字比例計算 Easy / Med / Hard
const calcDifficultyFromSentences = (sentences: { en: string }[], forceEasy = false): DifficultyLevel => {
  if (forceEasy) return 'Easy';
  const valid = sentences.filter((s) => s.en && s.en.trim().length > 0);
  if (valid.length === 0) return 'Med';

  const allWords = valid.flatMap((s) =>
    s.en
      .toLowerCase()
      .replace(/[^a-z\s-]/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
  );
  if (allWords.length === 0) return 'Med';

  const avgWordsPerSentence = allWords.length / valid.length;
  const longWordCount = allWords.filter((w) => w.replace(/-/g, '').length >= 8).length;
  const longWordRatio = longWordCount / allWords.length;

  if (avgWordsPerSentence > 20 || longWordRatio >= 0.20) return 'Hard';
  if (avgWordsPerSentence < 14 && longWordRatio < 0.15) return 'Easy';
  return 'Med';
};

const normalizeDifficultyBadge = (rawLevel: string | undefined, sentences: { en: string }[]): DifficultyLevel => {
  if (Array.isArray(sentences) && sentences.length > 0) {
    return calcDifficultyFromSentences(sentences);
  }
  if (rawLevel === 'Easy' || rawLevel === 'Med' || rawLevel === 'Hard') return rawLevel;
  if (/b1|a2|easy/i.test(String(rawLevel || ''))) return 'Easy';
  if (/c1|c2|hard/i.test(String(rawLevel || ''))) return 'Hard';
  return 'Med';
};

const difficultyBadgeClass = (level: DifficultyLevel) => {
  if (level === 'Easy') return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
  if (level === 'Hard') return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
  return 'bg-amber-400/15 text-amber-300 border-amber-400/30';
};

const SYNC_POLL_INTERVAL_MS = 30_000;
const PULL_THROTTLE_MS = 5_000;
const DEFAULT_USER_NOTES: Record<string, string> = {
  'art-1': '其實就是不要把生活排太滿，每天留一點純粹發呆的時間，大腦才不會過勞。',
};

type AuthSession = { username: string; token: string; isGuest?: boolean };

const readStoredAuthSession = (): AuthSession | null => {
  try {
    const saved = localStorage.getItem('hydrogen_auth_session');
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
};

const safeJsonParse = <T,>(raw: string | null, fallback: T): T => {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

const migrateLegacyStorageOnce = (scope: string) => {
  if (scope === '__anon__' || localStorage.getItem('hydrogen_legacy_migrated_v1')) return;
  try {
    if (!localStorage.getItem(scopedStorageKey(scope, 'articles'))) {
      const legacyPairs: [string, string][] = [
        ['hydrogen_articles', 'articles'],
        ['hydrogen_vocab', 'vocab'],
        ['hydrogen_captures', 'captures'],
        ['hydrogen_notes', 'notes'],
        ['hydrogen_queue_v1', 'queue'],
        ['hydrogen_last_deleted_at', 'last_deleted_at'],
        ['hydrogen_deleted_vocab_v1', 'deleted_vocab'],
      ];
      for (const [oldKey, newName] of legacyPairs) {
        const val = localStorage.getItem(oldKey);
        if (val !== null) localStorage.setItem(scopedStorageKey(scope, newName), val);
      }
    }
    localStorage.setItem('hydrogen_legacy_migrated_v1', '1');
  } catch {
    // 忽略儲存空間錯誤
  }
};

const normalizeArticleList = (rawArticles: Article[]): Article[] =>
  rawArticles.map((a) => ({
    ...a,
    level: normalizeDifficultyBadge(a.level, a.sentences || []),
    topic: inferTopicFromArticle(a),
  })) as Article[];

const loadScopedAccountData = (session: AuthSession | null) => {
  if (!session) {
    return {
      articles: normalizeArticleList(INITIAL_ARTICLES),
      vocabList: INITIAL_VOCAB,
      capturedIds: ['s2'],
      userNotes: { ...DEFAULT_USER_NOTES },
      queueIds: [] as string[],
      fetchedHistory: [] as FetchedHistoryEntry[],
      quizAnswers: {} as Record<string, Record<number, number>>,
      builtinSrs: {} as Record<string, SrsRecord>,
      builtinListeningSrs: {} as Record<string, ListeningSrsRecord>,
    };
  }
  const scope = accountScope(session);
  migrateLegacyStorageOnce(scope);

  const rawArticles = safeJsonParse<Article[]>(
    localStorage.getItem(scopedStorageKey(scope, 'articles')),
    INITIAL_ARTICLES
  );
  const { kept, removed } = pruneExpiredUnstarredArticles(normalizeArticleList(rawArticles));
  let fetchedHistory = safeJsonParse<FetchedHistoryEntry[]>(
    localStorage.getItem(scopedStorageKey(scope, 'fetched_history')),
    []
  );
  for (const r of removed) {
    fetchedHistory = recordFetchedHistory(fetchedHistory, {
      url: r.sourceUrl,
      title: r.titleEn || r.title,
    });
  }

  return {
    articles: sortArticles(kept, 'newest'),
    vocabList: safeJsonParse<VocabItem[]>(
      localStorage.getItem(scopedStorageKey(scope, 'vocab')),
      INITIAL_VOCAB
    ),
    capturedIds: safeJsonParse<string[]>(
      localStorage.getItem(scopedStorageKey(scope, 'captures')),
      ['s2']
    ),
    userNotes: safeJsonParse<Record<string, string>>(
      localStorage.getItem(scopedStorageKey(scope, 'notes')),
      { ...DEFAULT_USER_NOTES }
    ),
    queueIds: safeJsonParse<string[]>(
      localStorage.getItem(scopedStorageKey(scope, 'queue')),
      []
    ),
    fetchedHistory,
    quizAnswers: safeJsonParse<Record<string, Record<number, number>>>(
      localStorage.getItem(scopedStorageKey(scope, 'quiz_answers')),
      {}
    ),
    builtinSrs: safeJsonParse<Record<string, SrsRecord>>(
      localStorage.getItem(scopedStorageKey(scope, 'builtin_srs')),
      {}
    ),
    builtinListeningSrs: safeJsonParse<Record<string, ListeningSrsRecord>>(
      localStorage.getItem(scopedStorageKey(scope, 'builtin_listening_srs')),
      {}
    ),
  };
};

// 上次閱讀位置只存本機，不進 /api/sync
const readResumePosition = (scope: string, articles: Article[]) =>
  resolveResumePosition(
    safeJsonParse<unknown>(localStorage.getItem(scopedStorageKey(scope, 'last_position')), null),
    articles
  );

export default function App() {
  const [bootstrap] = useState(() => {
    const session = readStoredAuthSession();
    const data = loadScopedAccountData(session);
    return {
      session,
      data,
      resume: readResumePosition(accountScope(session), data.articles),
    };
  });
  const initialData = bootstrap.data;

  const [authSession, setAuthSession] = useState<AuthSession | null>(bootstrap.session);
  const [articles, setArticles] = useState<Article[]>(initialData.articles);
  const [vocabList, setVocabList] = useState<VocabItem[]>(initialData.vocabList);
  const [capturedIds, setCapturedIds] = useState<string[]>(initialData.capturedIds);
  const [userNotes, setUserNotes] = useState<Record<string, string>>(initialData.userNotes);
  const [queueIds, setQueueIds] = useState<string[]>(initialData.queueIds);
  const [fetchedHistory, setFetchedHistory] = useState<FetchedHistoryEntry[]>(initialData.fetchedHistory);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, Record<number, number>>>(initialData.quizAnswers);
  const [builtinSrs, setBuiltinSrs] = useState<Record<string, SrsRecord>>(initialData.builtinSrs);
  const [builtinListeningSrs, setBuiltinListeningSrs] = useState<Record<string, ListeningSrsRecord>>(
    initialData.builtinListeningSrs
  );
  const [geminiKey, setGeminiKey] = useState<string>(() => localStorage.getItem('hydrogen_gemini_key') || '');
  const [voiceEngine, setVoiceEngine] = useState<VoiceEngineMode>(() => {
    try {
      return normalizeVoiceEngineMode(localStorage.getItem(VOICE_ENGINE_STORAGE_KEY));
    } catch {
      return DEFAULT_VOICE_ENGINE;
    }
  });
  const [aiTtsStatus, setAiTtsStatus] = useState<'ready' | 'fallback'>('ready');
  const [preferredEnVoice, setPreferredEnVoice] = useState<string>(() =>
    normalizeVoicePreference(
      'en-US',
      localStorage.getItem(VOICE_STORAGE_KEY_EN) || DEFAULT_EN_VOICE_ROLE,
      undefined,
      normalizeVoiceEngineMode(localStorage.getItem(VOICE_ENGINE_STORAGE_KEY))
    )
  );
  const [preferredZhVoice, setPreferredZhVoice] = useState<string>(() =>
    normalizeVoicePreference(
      'zh-TW',
      localStorage.getItem(VOICE_STORAGE_KEY_ZH) || DEFAULT_ZH_VOICE_ROLE,
      undefined,
      normalizeVoiceEngineMode(localStorage.getItem(VOICE_ENGINE_STORAGE_KEY))
    )
  );
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>(() => {
    try {
      return typeof window !== 'undefined' && window.speechSynthesis
        ? window.speechSynthesis.getVoices()
        : [];
    } catch {
      return [];
    }
  });

  const [authUsernameInput, setAuthUsernameInput] = useState('');
  const [authPasswordInput, setAuthPasswordInput] = useState('');
  const [authErrorMsg, setAuthErrorMsg] = useState('');
  const [isAuthSubmitting, setIsAuthSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<TabType>('library');
  const [currentArticleId, setCurrentArticleId] = useState<string>(
    bootstrap.resume?.articleId || initialData.articles[0]?.id || 'art-1'
  );
  const [currentIndex, setCurrentIndex] = useState<number>(bootstrap.resume?.index ?? 0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [loopMode, setLoopMode] = useState<LoopMode>('off');
  const [subtitleMode, setSubtitleMode] = useState<SubtitleMode>('bilingual');
  const [audioMode, setAudioMode] = useState<AudioMode>('en_only');
  const [speechRateEn, setSpeechRateEn] = useState<number>(() => {
    try {
      return normalizeSpeechRate('en-US', localStorage.getItem(EN_SPEECH_RATE_STORAGE_KEY));
    } catch {
      return DEFAULT_EN_SPEECH_RATE;
    }
  });
  const [speechRateZh, setSpeechRateZh] = useState<number>(() => {
    try {
      return normalizeSpeechRate('zh-TW', localStorage.getItem(ZH_SPEECH_RATE_STORAGE_KEY));
    } catch {
      return DEFAULT_ZH_SPEECH_RATE;
    }
  });
  const [readingFontScale, setReadingFontScale] = useState<ReadingFontScale>(() => {
    try {
      return normalizeReadingFontScale(localStorage.getItem(READING_FONT_SCALE_STORAGE_KEY));
    } catch {
      return DEFAULT_READING_FONT_SCALE;
    }
  });
  const [pauseGap, setPauseGap] = useState<number>(() => {
    try {
      return normalizePauseGap(localStorage.getItem(PAUSE_GAP_STORAGE_KEY) ?? DEFAULT_PAUSE_GAP);
    } catch {
      return DEFAULT_PAUSE_GAP;
    }
  });
  const [autoResumeAfterLookup, setAutoResumeAfterLookup] = useState<boolean>(
    () => localStorage.getItem('hydrogen_auto_resume_lookup') !== '0'
  );
  const [preferencesUpdatedAt, setPreferencesUpdatedAt] = useState<number>(() => {
    try {
      const parsed = Number(localStorage.getItem(PREFS_UPDATED_AT_STORAGE_KEY) || '0');
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch {
      return 0;
    }
  });

  // 書庫與生字本搜尋、雙軸篩選與睡眠定時
  const [librarySearch, setLibrarySearch] = useState<string>('');
  const [vocabSearch, setVocabSearch] = useState<string>('');
  const [sleepTimerMode, setSleepTimerMode] = useState<SleepTimerMode>('off');
  const [sleepTimerRemainingSec, setSleepTimerRemainingSec] = useState<number | null>(null);
  const sleepEndAtRef = useRef<number | null>(null);
  const sleepTimerModeRef = useRef<SleepTimerMode>('off');
  sleepTimerModeRef.current = sleepTimerMode;
  const [libraryFilter, setLibraryFilter] = useState<'all' | 'starred' | 'queue'>('all');
  const [levelFilter, setLevelFilter] = useState<'all' | DifficultyLevel>('all');
  const [topicFilter, setTopicFilter] = useState<'all' | TopicCategory>('all');
  const [librarySortOrder, setLibrarySortOrder] = useState<'newest' | 'oldest'>('newest');
  const [showLibraryFilters, setShowLibraryFilters] = useState<boolean>(false);

  const [editingArticleId, setEditingArticleId] = useState<string | null>(null);
  const [editingTitleValue, setEditingTitleValue] = useState<string>('');
  const [openArticleMenuId, setOpenArticleMenuId] = useState<string | null>(null);
  const [showRatePopover, setShowRatePopover] = useState<boolean>(false);
  const [showPlayerMoreMenu, setShowPlayerMoreMenu] = useState<boolean>(false);
  const [desktopNotesOpen, setDesktopNotesOpen] = useState<boolean>(true);

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [selectedWord, setSelectedWord] = useState<{
    word: string;
    phonetic: string;
    meaning: string;
    sentenceEn: string;
    sentenceZh: string;
    start: number;
    end: number;
  } | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showFeedModal, setShowFeedModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [importTitle, setImportTitle] = useState('');
  const [importText, setImportText] = useState('');
  const [importTopic, setImportTopic] = useState<TopicCategory>('健康');
  const [simplifyLevel, setSimplifyLevel] = useState(false);
  const [isImportingAI, setIsImportingAI] = useState(false);
  const [fetchingFeedUrl, setFetchingFeedUrl] = useState<string | null>(null);
  const [isRandomFetching, setIsRandomFetching] = useState(false);
  const [pinnedFeedUrls, setPinnedFeedUrls] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(PINNED_FEEDS_STORAGE_KEY);
      return raw ? normalizePinnedFeedUrls(JSON.parse(raw)) : [];
    } catch {
      return [];
    }
  });
  const [feedTopicTab, setFeedTopicTab] = useState<FeedTopicTab>('all');
  const [feedLevelFilter, setFeedLevelFilter] = useState<'all' | DifficultyLevel>('all');

  const [isRecordingNote, setIsRecordingNote] = useState(false);
  const [isGeneratingQuiz, setIsGeneratingQuiz] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [editingSourceUrlArticleId, setEditingSourceUrlArticleId] = useState<string | null>(null);
  const [editingSourceUrlValue, setEditingSourceUrlValue] = useState<string>('');
  const [showSkeletonBox, setShowSkeletonBox] = useState(false);
  const [showPersonalNoteBox, setShowPersonalNoteBox] = useState(false);
  const [showShadowingBar, setShowShadowingBar] = useState(false);
  const [isShadowing, setIsShadowing] = useState(false);
  const [shadowingResult, setShadowingResult] = useState<{
    score: number;
    spoken: string;
    missedWords: string[];
  } | null>(null);
  const [vocabPracticeMode, setVocabPracticeMode] = useState<VocabPracticeMode>('user');
  const [vocabQuizCount, setVocabQuizCount] = useState<number>(15);
  const [isPracticeSessionActive, setIsPracticeSessionActive] = useState<boolean>(false);
  const [practiceType, setPracticeType] = useState<'spelling' | 'listening'>('spelling');
  const [isAudioQuizActive, setIsAudioQuizActive] = useState<boolean>(false);
  const [isListeningFlashcardActive, setIsListeningFlashcardActive] = useState<boolean>(false);
  const [isHandsFreeQuizPlaying, setIsHandsFreeQuizPlaying] = useState<boolean>(false);
  const [isPreparingArticleAudio, setIsPreparingArticleAudio] = useState<boolean>(false);
  const [activeTrackInfo, setActiveTrackInfo] = useState<FullArticleMp3Track | null>(null);
  const [trackPositionMs, setTrackPositionMs] = useState<number>(0);
  const [trackPlaybackEpoch, setTrackPlaybackEpoch] = useState<number>(0);

  const activeTabRef = useRef<TabType>(activeTab);
  activeTabRef.current = activeTab;
  const currentIndexRef = useRef<number>(currentIndex);
  currentIndexRef.current = currentIndex;
  const loopModeRef = useRef<LoopMode>(loopMode);
  loopModeRef.current = loopMode;
  const speechRateEnRef = useRef<number>(speechRateEn);
  speechRateEnRef.current = speechRateEn;
  const speechRateZhRef = useRef<number>(speechRateZh);
  speechRateZhRef.current = speechRateZh;
  const voiceEngineRef = useRef<VoiceEngineMode>(voiceEngine);
  voiceEngineRef.current = voiceEngine;
  const preferredEnVoiceRef = useRef<string>(preferredEnVoice);
  preferredEnVoiceRef.current = preferredEnVoice;
  const preferredZhVoiceRef = useRef<string>(preferredZhVoice);
  preferredZhVoiceRef.current = preferredZhVoice;
  const triggerSmartPrevRef = useRef<() => void>(() => {});
  const triggerNextSentenceRef = useRef<() => void>(() => {});
  const primeActiveAudioChannelsRef = useRef<(startKeepAlive?: boolean) => void>(() => {});
  const sentenceStartTimeRef = useRef<number>(0);
  const playSessionRef = useRef<number>(0);
  const speechAttemptRef = useRef<number>(0);
  const lastAudioActiveAtRef = useRef<number>(0);
  const lastAiFallbackToastAtRef = useRef<number>(0);
  const articleSequenceRef = useRef<boolean>(false);
  const isTrackModePlayingRef = useRef<boolean>(false);
  const suppressPausePositionSaveRef = useRef<boolean>(false);
  const activeTrackRef = useRef<FullArticleMp3Track | null>(null);
  const activeTrackMetaRef = useRef<{
    articleId: string;
    metaKey: string;
  } | null>(null);
  const loadedVoicePackRef = useRef<{
    articleId: string;
    enVoice: string;
    rateEn: number;
    enSignature: string;
    enSegments: Uint8Array[];
    zhVoice: string;
    rateZh: number;
    zhSignature: string;
    zhSegments: Uint8Array[] | null;
  } | null>(null);
  const pausedTrackResumeRef = useRef<{
    articleId: string;
    metaKey: string;
    ms: number;
    index: number;
  } | null>(null);
  const wasPlayingBeforeLookupRef = useRef<boolean>(false);
  const isLookupOpenRef = useRef<boolean>(false);
  const pendingTitleAnnounceRef = useRef<string | null>(null);
  const activeSentenceRef = useRef<HTMLDivElement | null>(null);

  const readingFontScaleRef = useRef<ReadingFontScale>(readingFontScale);
  readingFontScaleRef.current = readingFontScale;
  const pauseGapRef = useRef<number>(pauseGap);
  pauseGapRef.current = pauseGap;
  const autoResumeAfterLookupRef = useRef<boolean>(autoResumeAfterLookup);
  autoResumeAfterLookupRef.current = autoResumeAfterLookup;
  const pinnedFeedUrlsRef = useRef<string[]>(pinnedFeedUrls);
  pinnedFeedUrlsRef.current = pinnedFeedUrls;
  const preferencesUpdatedAtRef = useRef<number>(preferencesUpdatedAt);

  useEffect(() => {
    try { localStorage.setItem(EN_SPEECH_RATE_STORAGE_KEY, String(speechRateEn)); } catch {}
  }, [speechRateEn]);
  useEffect(() => {
    try { localStorage.setItem(ZH_SPEECH_RATE_STORAGE_KEY, String(speechRateZh)); } catch {}
  }, [speechRateZh]);
  useEffect(() => {
    try { localStorage.setItem(READING_FONT_SCALE_STORAGE_KEY, readingFontScale); } catch {}
  }, [readingFontScale]);
  useEffect(() => {
    try { localStorage.setItem(PAUSE_GAP_STORAGE_KEY, String(pauseGap)); } catch {}
  }, [pauseGap]);
  useEffect(() => {
    try { localStorage.setItem(PINNED_FEEDS_STORAGE_KEY, JSON.stringify(pinnedFeedUrls)); } catch {}
  }, [pinnedFeedUrls]);
  useEffect(() => {
    try { localStorage.setItem(PREFS_UPDATED_AT_STORAGE_KEY, String(preferencesUpdatedAt)); } catch {}
  }, [preferencesUpdatedAt]);

  const touchPrefsUpdatedAt = (): number => {
    const ts = Math.max(Date.now(), preferencesUpdatedAtRef.current + 1);
    preferencesUpdatedAtRef.current = ts;
    setPreferencesUpdatedAt(ts);
    return ts;
  };

  const buildSyncedPreferences = (): SyncedPreferences => ({
    speechRateEn: speechRateEnRef.current,
    speechRateZh: speechRateZhRef.current,
    readingFontScale: readingFontScaleRef.current,
    voiceEngine: voiceEngineRef.current,
    preferredEnVoice: preferredEnVoiceRef.current,
    preferredZhVoice: preferredZhVoiceRef.current,
    pauseGap: pauseGapRef.current,
    autoResumeAfterLookup: autoResumeAfterLookupRef.current,
    pinnedFeedUrls: pinnedFeedUrlsRef.current,
    preferencesUpdatedAt: preferencesUpdatedAtRef.current,
  });

  const applyMergedPreferencesIfNewer = (serverPrefs: SyncedPreferences | undefined) => {
    const mergedPrefs = mergePreferences(serverPrefs, buildSyncedPreferences());
    const nextTs = Number(mergedPrefs?.preferencesUpdatedAt || 0);
    if (!mergedPrefs || nextTs <= preferencesUpdatedAtRef.current) return;
    const nextEnRate = normalizeSpeechRate('en-US', mergedPrefs.speechRateEn);
    const nextZhRate = normalizeSpeechRate('zh-TW', mergedPrefs.speechRateZh);
    const nextScale = normalizeReadingFontScale(mergedPrefs.readingFontScale);
    const nextEngine = normalizeVoiceEngineMode(mergedPrefs.voiceEngine);
    const nextEnVoice = normalizeVoicePreference('en-US', mergedPrefs.preferredEnVoice, availableVoices, nextEngine);
    const nextZhVoice = normalizeVoicePreference('zh-TW', mergedPrefs.preferredZhVoice, availableVoices, nextEngine);
    const nextPauseGap = normalizePauseGap(mergedPrefs.pauseGap);
    const nextAutoResume = Boolean(mergedPrefs.autoResumeAfterLookup);
    const nextPinnedFeeds = Array.isArray(mergedPrefs.pinnedFeedUrls)
      ? normalizePinnedFeedUrls(mergedPrefs.pinnedFeedUrls)
      : null;
    speechRateEnRef.current = nextEnRate;
    speechRateZhRef.current = nextZhRate;
    readingFontScaleRef.current = nextScale;
    voiceEngineRef.current = nextEngine;
    preferredEnVoiceRef.current = nextEnVoice;
    preferredZhVoiceRef.current = nextZhVoice;
    pauseGapRef.current = nextPauseGap;
    autoResumeAfterLookupRef.current = nextAutoResume;
    if (nextPinnedFeeds !== null) {
      pinnedFeedUrlsRef.current = nextPinnedFeeds;
    }
    preferencesUpdatedAtRef.current = nextTs;
    setSpeechRateEn(nextEnRate);
    setSpeechRateZh(nextZhRate);
    setReadingFontScale(nextScale);
    setVoiceEngine(nextEngine);
    setPreferredEnVoice(nextEnVoice);
    setPreferredZhVoice(nextZhVoice);
    setPauseGap(nextPauseGap);
    setAutoResumeAfterLookup(nextAutoResume);
    if (nextPinnedFeeds !== null) {
      setPinnedFeedUrls(nextPinnedFeeds);
    }
    setPreferencesUpdatedAt(nextTs);
  };

  const togglePinnedFeed = (feedUrl: string) => {
    const next = pinnedFeedUrlsRef.current.includes(feedUrl)
      ? pinnedFeedUrlsRef.current.filter((u) => u !== feedUrl)
      : normalizePinnedFeedUrls([...pinnedFeedUrlsRef.current, feedUrl]);
    pinnedFeedUrlsRef.current = next;
    setPinnedFeedUrls(next);
    touchPrefsUpdatedAt();
  };

  const openFeedModal = () => {
    setFeedTopicTab(pinnedFeedUrlsRef.current.length > 0 ? 'favorites' : 'all');
    setFeedLevelFilter('all');
    setShowFeedModal(true);
  };

  const updateSpeechRateEn = (rate: number) => {
    const normalized = normalizeSpeechRate('en-US', rate);
    speechRateEnRef.current = normalized;
    setSpeechRateEn(normalized);
    touchPrefsUpdatedAt();
  };
  const updateSpeechRateZh = (rate: number) => {
    const normalized = normalizeSpeechRate('zh-TW', rate);
    speechRateZhRef.current = normalized;
    setSpeechRateZh(normalized);
    touchPrefsUpdatedAt();
  };
  const updateReadingFontScale = (scale: ReadingFontScale) => {
    const normalized = normalizeReadingFontScale(scale);
    readingFontScaleRef.current = normalized;
    setReadingFontScale(normalized);
    touchPrefsUpdatedAt();
  };
  const updateVoiceEngine = (engine: VoiceEngineMode) => {
    const normalizedEngine = normalizeVoiceEngineMode(engine);
    const nextEn = normalizeVoicePreference('en-US', preferredEnVoiceRef.current, availableVoices, normalizedEngine);
    const nextZh = normalizeVoicePreference('zh-TW', preferredZhVoiceRef.current, availableVoices, normalizedEngine);
    voiceEngineRef.current = normalizedEngine;
    preferredEnVoiceRef.current = nextEn;
    preferredZhVoiceRef.current = nextZh;
    setVoiceEngine(normalizedEngine);
    setPreferredEnVoice(nextEn);
    setPreferredZhVoice(nextZh);
    touchPrefsUpdatedAt();
  };
  const updatePreferredEnVoice = (pref: string) => {
    const normalized = normalizeVoicePreference('en-US', pref, availableVoices, voiceEngineRef.current);
    preferredEnVoiceRef.current = normalized;
    setPreferredEnVoice(normalized);
    touchPrefsUpdatedAt();
  };
  const updatePreferredZhVoice = (pref: string) => {
    const normalized = normalizeVoicePreference('zh-TW', pref, availableVoices, voiceEngineRef.current);
    preferredZhVoiceRef.current = normalized;
    setPreferredZhVoice(normalized);
    touchPrefsUpdatedAt();
  };
  const updatePauseGap = (gap: number) => {
    const normalized = normalizePauseGap(gap);
    pauseGapRef.current = normalized;
    setPauseGap(normalized);
    touchPrefsUpdatedAt();
  };
  const updateAutoResumeAfterLookup = (val: boolean) => {
    const next = Boolean(val);
    autoResumeAfterLookupRef.current = next;
    setAutoResumeAfterLookup(next);
    touchPrefsUpdatedAt();
  };

  const isHydratedRef = useRef(false);
  const lastPushedKeyRef = useRef<string | null>(null);
  const lastPullAtRef = useRef(0);
  const loadedScopeRef = useRef<string>(accountScope(bootstrap.session));
  const activeUsernameRef = useRef<string | null>(
    bootstrap.session && !bootstrap.session.isGuest ? bootstrap.session.username : null
  );
  const skipInitialPullForUserRef = useRef<string | null>(null);
  const hasResumedRef = useRef(bootstrap.resume !== null);
  const translationControllersRef = useRef<Map<string, AbortController>>(new Map());
  const activeTranslationIdsRef = useRef<Set<string>>(new Set());
  const modelCooldownUntilRef = useRef<Map<string, number>>(new Map());

  const currentScope = accountScope(authSession);
  const currentArticle = articles.find((a) => a.id === currentArticleId) || articles[0] || INITIAL_ARTICLES[0];
  const currentSentence = currentArticle.sentences[currentIndex] || currentArticle.sentences[0];

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2600);
  };

  const configureSleepTimer = (mode: SleepTimerMode) => {
    if (mode === 'off') {
      sleepEndAtRef.current = null;
      setSleepTimerMode('off');
      setSleepTimerRemainingSec(null);
      showToast('⏱️ 已關閉定時暫停');
      return;
    }
    if (mode === 'end_of_article') {
      sleepEndAtRef.current = null;
      setSleepTimerMode('end_of_article');
      setSleepTimerRemainingSec(null);
      showToast('🌙 將在本篇播完後自動暫停');
      return;
    }
    const durationMs = mode === '15m' ? 15 * 60 * 1000 : 30 * 60 * 1000;
    sleepEndAtRef.current = Date.now() + durationMs;
    setSleepTimerMode(mode);
    setSleepTimerRemainingSec(Math.round(durationMs / 1000));
    showToast(mode === '15m' ? '⏱️ 已設定 15 分鐘後自動暫停' : '⏱️ 已設定 30 分鐘後自動暫停');
  };

  useEffect(() => {
    if (sleepTimerMode !== '15m' && sleepTimerMode !== '30m') return;
    const tick = () => {
      const endAt = sleepEndAtRef.current;
      if (!endAt) return;
      const remainSec = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      setSleepTimerRemainingSec(remainSec);
      if (remainSec <= 0) {
        sleepEndAtRef.current = null;
        setSleepTimerMode('off');
        setSleepTimerRemainingSec(null);
        setIsPlaying(false);
        showToast('🌙 睡眠定時結束，已自動暫停播放');
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [sleepTimerMode]);

  const applyAccountDataToState = (
    scope: string,
    data: ReturnType<typeof loadScopedAccountData>,
    persistToStorage = false
  ) => {
    loadedScopeRef.current = scope;
    setArticles(data.articles);
    setVocabList(data.vocabList);
    setCapturedIds(data.capturedIds);
    setUserNotes(data.userNotes);
    setQueueIds(data.queueIds);
    setFetchedHistory(data.fetchedHistory);
    setQuizAnswers(data.quizAnswers);
    setBuiltinSrs(data.builtinSrs);
    setBuiltinListeningSrs(data.builtinListeningSrs);
    const resume = readResumePosition(scope, data.articles);
    hasResumedRef.current = resume !== null;
    setCurrentArticleId(resume?.articleId || data.articles[0]?.id || 'art-1');
    setCurrentIndex(resume?.index ?? 0);

    if (persistToStorage && scope !== '__anon__') {
      try {
        localStorage.setItem(scopedStorageKey(scope, 'articles'), JSON.stringify(data.articles));
        localStorage.setItem(scopedStorageKey(scope, 'vocab'), JSON.stringify(data.vocabList));
        localStorage.setItem(scopedStorageKey(scope, 'captures'), JSON.stringify(data.capturedIds));
        localStorage.setItem(scopedStorageKey(scope, 'notes'), JSON.stringify(data.userNotes));
        localStorage.setItem(scopedStorageKey(scope, 'queue'), JSON.stringify(data.queueIds));
        localStorage.setItem(scopedStorageKey(scope, 'fetched_history'), JSON.stringify(data.fetchedHistory));
        localStorage.setItem(scopedStorageKey(scope, 'quiz_answers'), JSON.stringify(data.quizAnswers));
        localStorage.setItem(scopedStorageKey(scope, 'builtin_srs'), JSON.stringify(data.builtinSrs));
        localStorage.setItem(
          scopedStorageKey(scope, 'builtin_listening_srs'),
          JSON.stringify(data.builtinListeningSrs)
        );
      } catch {
        // 忽略儲存空間錯誤
      }
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthErrorMsg('');
    const u = authUsernameInput.trim().toLowerCase();
    const p = authPasswordInput.trim();
    if (u.length < 2 || p.length < 3) {
      setAuthErrorMsg('帳號至少需 2 個字元，密碼至少需 3 個字元');
      return;
    }
    setIsAuthSubmitting(true);
    try {
      const cleanInitialPayload = {
        articles: INITIAL_ARTICLES,
        vocabList: INITIAL_VOCAB,
        capturedIds: ['s2'],
        userNotes: { ...DEFAULT_USER_NOTES },
        fetchedHistory: [],
        quizAnswers: {},
        builtinSrs: {},
        builtinListeningSrs: {},
        preferences: buildSyncedPreferences(),
        geminiKey: '',
        lastDeletedAt: 0,
      };
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: u,
          password: p,
          initialPayload: cleanInitialPayload,
        }),
      });
      const result = await res.json();
      if (!res.ok || !result.ok) {
        setAuthErrorMsg(result.error || '驗證失敗，請再試一次');
        return;
      }

      isHydratedRef.current = false;
      lastPushedKeyRef.current = null;
      lastPullAtRef.current = 0;

      const sessionObj: AuthSession = { username: u, token: result.token };
      const nextScope = accountScope(sessionObj);
      activeUsernameRef.current = u;
      skipInitialPullForUserRef.current = u;
      localStorage.setItem('hydrogen_auth_session', JSON.stringify(sessionObj));
      localStorage.setItem('hydrogen_legacy_migrated_v1', '1');

      const serverArtsRaw: Article[] =
        result.data && Array.isArray(result.data.articles) && result.data.articles.length > 0
          ? result.data.articles
          : INITIAL_ARTICLES;
      const { kept, removed } = pruneExpiredUnstarredArticles(normalizeArticleList(serverArtsRaw));
      let nextHistory: FetchedHistoryEntry[] = Array.isArray(result.data?.fetchedHistory)
        ? result.data.fetchedHistory
        : [];
      for (const r of removed) {
        nextHistory = recordFetchedHistory(nextHistory, {
          url: r.sourceUrl,
          title: r.titleEn || r.title,
        });
      }

      if (result.data?.lastDeletedAt !== undefined) {
        localStorage.setItem(scopedStorageKey(nextScope, 'last_deleted_at'), String(result.data.lastDeletedAt));
      } else {
        localStorage.setItem(scopedStorageKey(nextScope, 'last_deleted_at'), '0');
      }

      applyAccountDataToState(
        nextScope,
        {
          articles: sortArticles(kept, 'newest'),
          vocabList: Array.isArray(result.data?.vocabList) ? result.data.vocabList : INITIAL_VOCAB,
          capturedIds: Array.isArray(result.data?.capturedIds) ? result.data.capturedIds : ['s2'],
          userNotes:
            result.data?.userNotes && typeof result.data.userNotes === 'object'
              ? result.data.userNotes
              : { ...DEFAULT_USER_NOTES },
          queueIds: safeJsonParse<string[]>(localStorage.getItem(scopedStorageKey(nextScope, 'queue')), []),
          fetchedHistory: nextHistory,
          quizAnswers:
            result.data?.quizAnswers && typeof result.data.quizAnswers === 'object'
              ? result.data.quizAnswers
              : {},
          builtinSrs:
            result.data?.builtinSrs && typeof result.data.builtinSrs === 'object'
              ? result.data.builtinSrs
              : {},
          builtinListeningSrs:
            result.data?.builtinListeningSrs && typeof result.data.builtinListeningSrs === 'object'
              ? result.data.builtinListeningSrs
              : {},
        },
        true
      );
      applyMergedPreferencesIfNewer(result.data?.preferences);
      if (result.data?.geminiKey) {
        setGeminiKey(result.data.geminiKey);
      }

      setAuthSession(sessionObj);
      isHydratedRef.current = true;
      showToast(result.isNew ? `🎉 已建立專屬雲端書庫：${u}` : `✨ 歡迎回來，${u}（已切換獨立書庫）`);
    } catch {
      setAuthErrorMsg('無法連線至驗證伺服器，請確認網路狀態');
    } finally {
      setIsAuthSubmitting(false);
    }
  };

  const handleGuestMode = () => {
    const guestSession: AuthSession = { username: '訪客模式', token: '', isGuest: true };
    const guestScope = accountScope(guestSession);
    isHydratedRef.current = false;
    lastPushedKeyRef.current = null;
    activeUsernameRef.current = null;
    localStorage.setItem('hydrogen_auth_session', JSON.stringify(guestSession));
    localStorage.setItem('hydrogen_legacy_migrated_v1', '1');
    const guestData = loadScopedAccountData(guestSession);
    applyAccountDataToState(guestScope, guestData, true);
    setAuthSession(guestSession);
    showToast('已進入訪客模式（資料僅存於本機瀏覽器）');
  };

  const handleLogout = () => {
    ++playSessionRef.current;
    stopSharedTtsAudio();
    setBackgroundAudioKeepAlive(false);
    clearMediaSession();
    try { window.speechSynthesis.cancel(); } catch {}
    setIsPlaying(false);

    isHydratedRef.current = false;
    lastPushedKeyRef.current = null;
    lastPullAtRef.current = 0;
    activeUsernameRef.current = null;
    skipInitialPullForUserRef.current = null;

    localStorage.removeItem('hydrogen_auth_session');
    applyAccountDataToState('__anon__', loadScopedAccountData(null), false);
    setAuthSession(null);
    setAuthPasswordInput('');
    setAuthErrorMsg('');
  };

  useEffect(() => {
    if (!authSession || loadedScopeRef.current !== currentScope) return;
    try { localStorage.setItem(scopedStorageKey(currentScope, 'articles'), JSON.stringify(articles)); } catch {}
  }, [articles, authSession, currentScope]);
  useEffect(() => {
    if (!authSession || loadedScopeRef.current !== currentScope) return;
    try { localStorage.setItem(scopedStorageKey(currentScope, 'vocab'), JSON.stringify(vocabList)); } catch {}
  }, [vocabList, authSession, currentScope]);
  useEffect(() => {
    if (!authSession || loadedScopeRef.current !== currentScope) return;
    try { localStorage.setItem(scopedStorageKey(currentScope, 'captures'), JSON.stringify(capturedIds)); } catch {}
  }, [capturedIds, authSession, currentScope]);
  useEffect(() => {
    if (!authSession || loadedScopeRef.current !== currentScope) return;
    try { localStorage.setItem(scopedStorageKey(currentScope, 'notes'), JSON.stringify(userNotes)); } catch {}
  }, [userNotes, authSession, currentScope]);
  useEffect(() => {
    if (!authSession || loadedScopeRef.current !== currentScope) return;
    try { localStorage.setItem(scopedStorageKey(currentScope, 'fetched_history'), JSON.stringify(fetchedHistory)); } catch {}
  }, [fetchedHistory, authSession, currentScope]);
  useEffect(() => {
    if (!authSession || loadedScopeRef.current !== currentScope) return;
    try { localStorage.setItem(scopedStorageKey(currentScope, 'quiz_answers'), JSON.stringify(quizAnswers)); } catch {}
  }, [quizAnswers, authSession, currentScope]);
  useEffect(() => {
    if (!authSession || loadedScopeRef.current !== currentScope) return;
    try { localStorage.setItem(scopedStorageKey(currentScope, 'builtin_srs'), JSON.stringify(builtinSrs)); } catch {}
  }, [builtinSrs, authSession, currentScope]);
  useEffect(() => {
    if (!authSession || loadedScopeRef.current !== currentScope) return;
    try {
      localStorage.setItem(
        scopedStorageKey(currentScope, 'builtin_listening_srs'),
        JSON.stringify(builtinListeningSrs)
      );
    } catch {}
  }, [builtinListeningSrs, authSession, currentScope]);
  useEffect(() => localStorage.setItem('hydrogen_gemini_key', geminiKey), [geminiKey]);
  useEffect(() => {
    try { localStorage.setItem(VOICE_ENGINE_STORAGE_KEY, voiceEngine); } catch {}
  }, [voiceEngine]);
  useEffect(() => {
    try { localStorage.setItem(VOICE_STORAGE_KEY_EN, preferredEnVoice); } catch {}
  }, [preferredEnVoice]);
  useEffect(() => {
    try { localStorage.setItem(VOICE_STORAGE_KEY_ZH, preferredZhVoice); } catch {}
  }, [preferredZhVoice]);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    const syncVoices = () => {
      try {
        setAvailableVoices(window.speechSynthesis.getVoices());
      } catch {}
    };
    window.speechSynthesis.addEventListener?.('voiceschanged', syncVoices);
    const timer = window.setTimeout(syncVoices, 350);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoices);
      window.clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    try { localStorage.setItem('hydrogen_auto_resume_lookup', autoResumeAfterLookup ? '1' : '0'); } catch {}
  }, [autoResumeAfterLookup]);

  const pushStateToServer = (payload: {
    articles: Article[];
    vocabList: VocabItem[];
    capturedIds: string[];
    userNotes: Record<string, string>;
    fetchedHistory?: FetchedHistoryEntry[];
    quizAnswers?: Record<string, Record<number, number>>;
    builtinSrs?: Record<string, SrsRecord>;
    builtinListeningSrs?: Record<string, ListeningSrsRecord>;
    preferences?: SyncedPreferences;
    geminiKey: string;
  }) => {
    if (!authSession || authSession.isGuest) return;
    const scope = accountScope(authSession);
    const savedDeleteTs = Number(localStorage.getItem(scopedStorageKey(scope, 'last_deleted_at')) || '0');
    const body = {
      ...payload,
      fetchedHistory: payload.fetchedHistory ?? fetchedHistory,
      quizAnswers: payload.quizAnswers ?? quizAnswers,
      builtinSrs: payload.builtinSrs ?? builtinSrs,
      builtinListeningSrs: payload.builtinListeningSrs ?? builtinListeningSrs,
      preferences: payload.preferences ?? buildSyncedPreferences(),
      lastDeletedAt: savedDeleteTs,
    };
    const key = pushedKeyFor(authSession.username, syncPayloadKey(body));
    if (key === lastPushedKeyRef.current) return;
    lastPushedKeyRef.current = key;
    const clearKey = () => {
      if (lastPushedKeyRef.current === key) lastPushedKeyRef.current = null;
    };
    fetch(`/api/sync?user=${encodeURIComponent(authSession.username)}&token=${encodeURIComponent(authSession.token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, updatedAt: Date.now() }),
    })
      .then(async (res) => {
        const resBody: unknown = await res.json().catch(() => null);
        if (!isPushAccepted(res.ok, resBody)) clearKey();
      })
      .catch(clearKey);
  };

  // 只給拉取後的回推讀「最新本機值」，不取代任何 state
  const syncSnapshot = {
    articles,
    vocabList,
    capturedIds,
    userNotes,
    fetchedHistory,
    quizAnswers,
    builtinSrs,
    builtinListeningSrs,
    preferences: buildSyncedPreferences(),
    geminiKey,
  };
  const latestSyncStateRef = useRef(syncSnapshot);
  useEffect(() => {
    latestSyncStateRef.current = syncSnapshot;
  });

  const pullAndMergeFromServer = async (pushBackIfNeeded = false) => {
    try {
      if (!authSession || authSession.isGuest) return;
      const expectedUser = authSession.username;
      const scope = accountScope(authSession);
      if (!pushBackIfNeeded) {
        const now = Date.now();
        if (now - lastPullAtRef.current < PULL_THROTTLE_MS) return;
        lastPullAtRef.current = now;
      }
      const res = await fetch(
        `/api/sync?user=${encodeURIComponent(expectedUser)}&token=${encodeURIComponent(authSession.token)}&t=${Date.now()}`
      );
      if (!res.ok || activeUsernameRef.current !== expectedUser) return;
      const serverData = await res.json();
      if (activeUsernameRef.current !== expectedUser) return;

      if (serverData && !serverData.empty && Array.isArray(serverData.articles) && serverData.articles.length > 0) {
        const localDeleteTs = Number(localStorage.getItem(scopedStorageKey(scope, 'last_deleted_at')) || '0');
        const serverDeleteTs = Number(serverData.lastDeletedAt || '0');

        if (serverDeleteTs > localDeleteTs) {
          localStorage.setItem(scopedStorageKey(scope, 'last_deleted_at'), String(serverDeleteTs));
          localStorage.setItem(scopedStorageKey(scope, 'articles'), JSON.stringify(serverData.articles));
          window.location.reload();
          return;
        }

        const normalizedServerArts = normalizeArticleList(serverData.articles);

        const server = { ...serverData, articles: normalizedServerArts };
        const readDeletedVocab = () => {
          try {
            const delRaw = localStorage.getItem(scopedStorageKey(scope, 'deleted_vocab'));
            if (delRaw) return new Set<string>(JSON.parse(delRaw));
          } catch {}
          return new Set<string>();
        };

        setArticles((localArts) => {
          if (activeUsernameRef.current !== expectedUser) return localArts;
          const mergedList = mergeArticles(normalizedServerArts, localArts, activeTranslationIdsRef.current);
          if (!hasResumedRef.current && currentArticleId === 'art-1' && mergedList[0] && mergedList[0].id !== 'art-1') {
            setCurrentArticleId(mergedList[0].id);
          }
          if (pushBackIfNeeded && mergedList.length > serverData.articles.length) {
            // 回推送合併後的各欄位；本機值讀 ref，閉包裡的是 fetch 之前的
            const merged = mergeSyncState<Article, VocabItem>(
              server,
              { ...latestSyncStateRef.current, articles: localArts },
              { deletedVocab: readDeletedVocab(), translatingIds: activeTranslationIdsRef.current }
            );
            pushStateToServer({ ...merged, articles: mergedList });
          }
          return mergedList;
        });

        setVocabList((prev) =>
          activeUsernameRef.current !== expectedUser
            ? prev
            : mergeVocabList(server.vocabList, prev, readDeletedVocab())
        );
        setCapturedIds((prev) => mergeCapturedIds(server.capturedIds, prev));
        setUserNotes((prev) => mergeLocalFirst(server.userNotes, prev));
        setFetchedHistory((prev) => mergeFetchedHistory(server.fetchedHistory, prev));
        setQuizAnswers((prev) => mergeLocalFirst(server.quizAnswers, prev));
        setBuiltinSrs((prev) => mergeBuiltinSrs(server.builtinSrs, prev));
        setBuiltinListeningSrs((prev) => mergeBuiltinListeningSrs(server.builtinListeningSrs, prev) || prev);
        applyMergedPreferencesIfNewer(server.preferences);
        setGeminiKey((prev) => mergeGeminiKey(server.geminiKey, prev));
      } else if (pushBackIfNeeded) {
        pushStateToServer({
          articles,
          vocabList,
          capturedIds,
          userNotes,
          fetchedHistory,
          quizAnswers,
          builtinSrs,
          builtinListeningSrs,
          preferences: buildSyncedPreferences(),
          geminiKey,
        });
      }
    } catch {
      // 離線時使用本地資料
    } finally {
      isHydratedRef.current = true;
    }
  };

  useEffect(() => {
    if (authSession && !authSession.isGuest) {
      if (skipInitialPullForUserRef.current === authSession.username) {
        skipInitialPullForUserRef.current = null;
        return;
      }
      pullAndMergeFromServer(true);
    }
  }, [authSession?.username]);

  useEffect(() => {
    const pullThrottled = () => pullAndMergeFromServer(false);
    const interval = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      pullThrottled();
    }, SYNC_POLL_INTERVAL_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') pullThrottled();
    };
    window.addEventListener('focus', pullThrottled);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', pullThrottled);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [authSession?.username, geminiKey]);

  // 只在「切換進」書庫時拉取；開機那次已由登入拉取負責。比對前一個分頁，StrictMode 重跑 effect 也不會誤觸
  const prevTabRef = useRef<TabType>(activeTab);
  useEffect(() => {
    const prevTab = prevTabRef.current;
    prevTabRef.current = activeTab;
    if (activeTab === 'library' && prevTab !== 'library') {
      pullAndMergeFromServer(false);
    }
  }, [activeTab]);

  useEffect(() => {
    if (!isHydratedRef.current || !authSession || authSession.isGuest) return;
    if (loadedScopeRef.current !== currentScope) return;
    const timer = setTimeout(() => {
      pushStateToServer({
        articles,
        vocabList,
        capturedIds,
        userNotes,
        fetchedHistory,
        quizAnswers,
        builtinSrs,
        builtinListeningSrs,
        preferences: buildSyncedPreferences(),
        geminiKey,
      });
    }, 5000);
    return () => clearTimeout(timer);
  }, [
    articles,
    vocabList,
    capturedIds,
    userNotes,
    fetchedHistory,
    quizAnswers,
    builtinSrs,
    builtinListeningSrs,
    speechRateEn,
    speechRateZh,
    readingFontScale,
    voiceEngine,
    preferredEnVoice,
    preferredZhVoice,
    pauseGap,
    autoResumeAfterLookup,
    pinnedFeedUrls,
    preferencesUpdatedAt,
    geminiKey,
    authSession?.username,
    currentScope,
  ]);

  useEffect(() => {
    if (!authSession || loadedScopeRef.current !== currentScope) return;
    try {
      localStorage.setItem(
        scopedStorageKey(currentScope, 'last_position'),
        JSON.stringify({ articleId: currentArticleId, index: currentIndex })
      );
    } catch {}
  }, [currentArticleId, currentIndex, authSession, currentScope]);

  useEffect(() => {
    activeSentenceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [currentIndex, currentArticleId, activeTab]);

  const fetchWithTimeout = async (url: string, options: RequestInit = {}, timeoutMs = 10000) => {
    const controller = new AbortController();
    const externalSignal = options.signal;
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  };

  const [autoNextArticle, setAutoNextArticle] = useState<boolean>(() => {
    return localStorage.getItem('hydrogen_auto_next') === '1';
  });

  useEffect(() => {
    if (!authSession || loadedScopeRef.current !== currentScope) return;
    try { localStorage.setItem(scopedStorageKey(currentScope, 'queue'), JSON.stringify(queueIds)); } catch {}
  }, [queueIds, authSession, currentScope]);

  useEffect(() => {
    try { localStorage.setItem('hydrogen_auto_next', autoNextArticle ? '1' : '0'); } catch {}
  }, [autoNextArticle]);

  const articlesRef = useRef<Article[]>(articles);
  useEffect(() => { articlesRef.current = articles; }, [articles]);
  const queueIdsRef = useRef<string[]>(queueIds);
  const autoNextRef = useRef<boolean>(autoNextArticle);
  useEffect(() => { queueIdsRef.current = queueIds; }, [queueIds]);
  useEffect(() => { autoNextRef.current = autoNextArticle; }, [autoNextArticle]);

  const toggleQueueArticle = (id: string) => {
    setQueueIds((prev) => {
      if (prev.includes(id)) {
        showToast('已從待播清單移出');
        return prev.filter((item) => item !== id);
      }
      showToast(`已加入待播清單（第 ${prev.length + 1} 篇）`);
      return [...prev, id];
    });
  };

  const prefetchBilingualSpeech = (
    segments: ReadonlyArray<{
      text: string;
      lang: 'en-US' | 'zh-TW';
      rateOverride?: number;
    }>,
    gapMs = BILINGUAL_INTRA_GAP_MS
  ) => {
    if (voiceEngineRef.current !== 'ai' || !canAttemptAiTts()) return;
    const mapped: Array<{ text: string; voice: string; rate: number }> = [];
    for (const seg of segments) {
      const cleanText = seg.text.trim();
      if (!cleanText) continue;
      const voicePref =
        seg.lang === 'en-US' ? preferredEnVoiceRef.current : preferredZhVoiceRef.current;
      const aiVoice = resolveAiVoiceForRole(seg.lang, voicePref);
      if (!aiVoice) return;
      mapped.push({
        text: cleanText,
        voice: aiVoice.shortName,
        rate: getEffectiveSpeechRate(
          seg.lang,
          speechRateEnRef.current,
          speechRateZhRef.current,
          seg.rateOverride
        ),
      });
    }
    if (mapped.length === 0) return;
    if (mapped.length === 1) {
      prefetchEdgeTtsAudio(mapped[0]);
    } else {
      prefetchMultiEdgeTtsAudio({ segments: mapped, gapMs });
    }
  };

  const prefetchSpeech = (
    text: string,
    lang: 'en-US' | 'zh-TW',
    rateOverride?: number
  ) => {
    prefetchBilingualSpeech([{ text, lang, rateOverride }]);
  };

  const primeActiveAudioChannels = (startKeepAlive = false) => {
    const useAi = voiceEngineRef.current === 'ai' && canAttemptAiTts();
    primeSpeechChannelsSync({ includeLocalSpeech: !useAi });
    if (useAi && startKeepAlive) {
      setBackgroundAudioKeepAlive(true);
    }
  };
  primeActiveAudioChannelsRef.current = primeActiveAudioChannels;

  const speakSegments = (
    segments: ReadonlyArray<{
      text: string;
      lang: 'en-US' | 'zh-TW';
      rateOverride?: number;
    }>,
    sessionId: number,
    options?: {
      gapMs?: number;
      onPlaybackStarted?: () => void;
      forceLocal?: boolean;
    }
  ): Promise<void> => {
    const cleanSegments = segments
      .map((seg) => ({
        cleanText: seg.text.trim(),
        lang: seg.lang,
        rateOverride: seg.rateOverride,
      }))
      .filter((seg) => seg.cleanText.length > 0);

    if (
      cleanSegments.length === 0 ||
      playSessionRef.current !== sessionId ||
      typeof window === 'undefined'
    ) {
      return Promise.resolve();
    }

    const attemptId = ++speechAttemptRef.current;
    const gapMs = options?.gapMs ?? BILINGUAL_INTRA_GAP_MS;
    const resolvedSegments = cleanSegments.map((seg) => {
      const rate = getEffectiveSpeechRate(
        seg.lang,
        speechRateEnRef.current,
        speechRateZhRef.current,
        seg.rateOverride
      );
      const voicePref =
        seg.lang === 'en-US' ? preferredEnVoiceRef.current : preferredZhVoiceRef.current;
      const aiVoice =
        voiceEngineRef.current === 'ai' ? resolveAiVoiceForRole(seg.lang, voicePref) : null;
      return {
        cleanText: seg.cleanText,
        lang: seg.lang,
        rate,
        voicePref,
        aiVoice,
      };
    });

    const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;
    const keepAliveWarm = isKeepAliveWarm();
    const didInterruptAi = stopSharedTtsAudio();
    const didCancelLocal = cancelSpeechIfBusy(synth);
    const delayMs = computePreSpeakDelayMs({
      lastActiveAt: lastAudioActiveAtRef.current,
      nowMs: Date.now(),
      didCancelBusySpeech: didInterruptAi || didCancelLocal,
    });

    const speakLocalSequence = async (): Promise<void> => {
      let startedNotified = false;
      for (let i = 0; i < resolvedSegments.length; i += 1) {
        if (
          !synth ||
          playSessionRef.current !== sessionId ||
          speechAttemptRef.current !== attemptId
        ) {
          return;
        }
        if (i > 0 && gapMs > 0) {
          await new Promise<void>((resolve) => window.setTimeout(resolve, gapMs));
          if (playSessionRef.current !== sessionId || speechAttemptRef.current !== attemptId) {
            return;
          }
        }
        const seg = resolvedSegments[i];
        await new Promise<void>((resolve) => {
          if (
            !synth ||
            playSessionRef.current !== sessionId ||
            speechAttemptRef.current !== attemptId
          ) {
            resolve();
            return;
          }

          const utterance = new SpeechSynthesisUtterance(seg.cleanText);
          utterance.lang = seg.lang;
          utterance.rate = seg.rate;

          const voices = synth.getVoices();
          const preferred = resolveVoicePreference(voices, seg.lang, seg.voicePref);
          if (preferred) {
            utterance.voice = preferred;
            if (preferred.lang) utterance.lang = preferred.lang;
          }

          let settled = false;
          let watchdogId: number | null = null;
          const finish = () => {
            if (settled) return;
            settled = true;
            if (watchdogId !== null) window.clearTimeout(watchdogId);
            lastAudioActiveAtRef.current = Date.now();
            resolve();
          };
          const maxWaitMs = Math.max(
            8_000,
            Math.min(45_000, Math.ceil((seg.cleanText.length / Math.max(0.5, seg.rate)) * 450))
          );
          watchdogId = window.setTimeout(() => {
            cancelSpeechIfBusy(synth);
            finish();
          }, maxWaitMs);

          utterance.onend = finish;
          utterance.onerror = finish;
          lastAudioActiveAtRef.current = Date.now();
          markRealSpeechStarted();
          if (!startedNotified) {
            startedNotified = true;
            options?.onPlaybackStarted?.();
          }
          synth.speak(utterance);
        });
      }
    };

    const canUseAiForAll =
      !options?.forceLocal &&
      voiceEngineRef.current === 'ai' &&
      canAttemptAiTts() &&
      resolvedSegments.every((seg) => seg.aiVoice !== null);

    if (canUseAiForAll) {
      const fetchCtrl = createActiveFetchAbort();
      primeSpeechChannelsSync({ includeLocalSpeech: false });

      const isColdStart =
        !keepAliveWarm &&
        (lastAudioActiveAtRef.current <= 0 ||
          Date.now() - lastAudioActiveAtRef.current >= SPEECH_WARMUP_IDLE_MS);
      const aiPreRollMs = isColdStart
        ? AI_COLD_START_PREROLL_MS
        : didInterruptAi
        ? AI_MID_STREAM_JUMP_PREROLL_MS
        : 0;

      return (async () => {
        try {
          const { blob } = await fetchMultiEdgeTtsBlob({
            segments: resolvedSegments.map((seg) => ({
              text: seg.cleanText,
              voice: seg.aiVoice!.shortName,
              rate: seg.rate,
            })),
            gapMs,
            signal: fetchCtrl.signal,
          });
          clearActiveFetchAbort(fetchCtrl);

          if (
            playSessionRef.current !== sessionId ||
            speechAttemptRef.current !== attemptId
          ) {
            return;
          }

          setAiTtsStatus('ready');
          options?.onPlaybackStarted?.();
          const outcome = await playTtsBlobOnSharedAudio(blob, {
            signal: fetchCtrl.signal,
            preRollMs: aiPreRollMs,
          });
          if (outcome === 'ended') {
            lastAudioActiveAtRef.current = Date.now();
          }
        } catch (err) {
          clearActiveFetchAbort(fetchCtrl);
          const isAborted =
            fetchCtrl.signal.aborted ||
            (err instanceof DOMException && err.name === 'AbortError');
          if (
            isAborted ||
            playSessionRef.current !== sessionId ||
            speechAttemptRef.current !== attemptId
          ) {
            return;
          }
          if (!canAttemptAiTts()) {
            setAiTtsStatus('fallback');
            setBackgroundAudioKeepAlive(false);
            if (Date.now() - lastAiFallbackToastAtRef.current > 30_000) {
              lastAiFallbackToastAtRef.current = Date.now();
              showToast('📶 語音服務暫時忙碌／離線，已自動切換本機語音保底');
            }
          }
          primeSpeechChannelsSync({ includeLocalSpeech: true });
          if (isColdStart) {
            await ensureAudioChannelWarm(SPEECH_WARMUP_DELAY_MS).catch(() => {});
          }
          await speakLocalSequence();
        }
      })();
    }

    if (delayMs >= SPEECH_WARMUP_DELAY_MS) {
      primeSpeechChannelsSync({ includeLocalSpeech: true });
      return ensureAudioChannelWarm(delayMs).then(speakLocalSequence, speakLocalSequence);
    }
    if (delayMs > 0) {
      return new Promise<void>((resolve) => {
        window.setTimeout(() => {
          void speakLocalSequence().then(resolve);
        }, delayMs);
      });
    }
    return speakLocalSequence();
  };

  const speakText = (
    text: string,
    lang: 'en-US' | 'zh-TW',
    sessionId: number,
    rateOverride?: number
  ): Promise<void> => speakSegments([{ text, lang, rateOverride }], sessionId);

  const previewVoice = (lang: 'en-US' | 'zh-TW') => {
    if (typeof window === 'undefined') return;
    const voicePref = lang === 'en-US' ? preferredEnVoice : preferredZhVoice;
    const usesAi =
      voiceEngine === 'ai' && resolveAiVoiceForRole(lang, voicePref) !== null;
    if (!usesAi && !('speechSynthesis' in window)) {
      showToast('此瀏覽器不支援語音朗讀');
      return;
    }
    primeSpeechChannelsSync({ includeLocalSpeech: !usesAi });
    if ('speechSynthesis' in window) {
      const freshVoices = window.speechSynthesis.getVoices();
      if (freshVoices.length > 0) {
        setAvailableVoices(freshVoices);
      }
    }
    stopArticleForQuiz();
    playSessionRef.current += 1;
    const sessionId = playSessionRef.current;
    const sampleText =
      lang === 'en-US'
        ? 'Hello, this is a voice preview for Freedom English.'
        : '你好，這是 Freedom English 的中文語音試聽。';
    void speakText(sampleText, lang, sessionId);
  };

  const waitMs = (ms: number, sessionId: number) =>
    new Promise<void>((resolve) => {
      setTimeout(() => {
        if (playSessionRef.current === sessionId) resolve();
      }, ms);
    });

  const isAiAudioHealthy = voiceEngine === 'ai' && aiTtsStatus !== 'fallback';

  useEffect(() => {
    setBackgroundAudioKeepAlive(isAiAudioHealthy && (isPlaying || isHandsFreeQuizPlaying));
  }, [isAiAudioHealthy, isPlaying, isHandsFreeQuizPlaying]);

  useEffect(() => {
    return () => {
      setBackgroundAudioKeepAlive(false);
      clearMediaSession();
    };
  }, []);

  useEffect(() => {
    if (isHandsFreeQuizPlaying) return;
    const active = Boolean(authSession) && (activeTab === 'player' || isPlaying);
    syncMediaSession({
      isActive: active,
      isPlaying,
      title: currentArticle.title,
      artist: `第 ${currentIndex + 1} / ${currentArticle.sentences.length} 句`,
      album: 'Freedom English 雙語有聲書',
      handlers: {
        onPlay: () => {
          primeActiveAudioChannelsRef.current(true);
          setIsPlaying(true);
        },
        onPause: () => {
          setIsPlaying(false);
        },
        onPrev: () => {
          triggerSmartPrevRef.current();
        },
        onNext: () => {
          triggerNextSentenceRef.current();
        },
        onSeekTo: (seekTimeSec) => {
          const track = activeTrackRef.current;
          if (!track || activeTrackMetaRef.current?.articleId !== currentArticle.id) return;
          const targetMs = Math.max(0, Math.min(track.totalDurationMs, Math.round(seekTimeSec * 1000)));
          const targetIdx = findSentenceIndexAtTimeMs(track.sentenceTimeline, targetMs);
          setTrackPositionMs(targetMs);
          currentIndexRef.current = targetIdx;
          sentenceStartTimeRef.current = Date.now();
          setCurrentIndex(targetIdx);
          if (isTrackModePlayingRef.current) {
            seekSharedTtsAudioMs(targetMs);
            syncMediaSessionPosition({
              durationSec: track.totalDurationMs / 1000,
              positionSec: targetMs / 1000,
            });
          } else if (activeTrackMetaRef.current) {
            pausedTrackResumeRef.current = {
              articleId: currentArticle.id,
              metaKey: activeTrackMetaRef.current.metaKey,
              ms: targetMs,
              index: targetIdx,
            };
          }
        },
      },
    });
  }, [
    authSession,
    activeTab,
    isPlaying,
    isHandsFreeQuizPlaying,
    currentArticle.id,
    currentArticle.title,
    currentIndex,
    currentArticle.sentences.length,
  ]);

  // 暫停或切換模式／留白時，若記憶體已有該篇語音包則 0ms 同步重組時間軸，否則清除舊篇殘留時間軸
  useEffect(() => {
    if (isPlaying) return;
    const article = articlesRef.current.find((a) => a.id === currentArticleId) ?? currentArticle;
    const enVoice = resolveAiVoiceForRole('en-US', preferredEnVoice);
    const zhVoice = resolveAiVoiceForRole('zh-TW', preferredZhVoice);
    const needsZh = audioMode !== 'en_only';
    const enTexts = article.sentences.map((s) => s.en.trim());
    const zhTexts = article.sentences.map((s) =>
      isPendingTranslationText(s.zh) ? '' : cleanZhPrefix(cleanZhPrefix(s.zh))
    );
    const enSig = enTexts.join('\u001f');
    const zhSig = zhTexts.join('\u001f');
    const loaded = loadedVoicePackRef.current;

    const loadedEnMatches =
      Boolean(loaded) &&
      loaded!.articleId === article.id &&
      Boolean(enVoice) &&
      loaded!.enVoice === enVoice!.shortName &&
      loaded!.rateEn === speechRateEn &&
      loaded!.enSignature === enSig;
    const resolvedEnSegs = loadedEnMatches
      ? loaded!.enSegments
      : enVoice
      ? getCachedArticleVoicePack({
          sentences: enTexts,
          voice: enVoice.shortName,
          rate: speechRateEn,
        }) ?? null
      : null;

    const loadedZhMatches =
      !needsZh ||
      (Boolean(loaded) &&
        loaded!.zhSegments !== null &&
        Boolean(zhVoice) &&
        loaded!.zhVoice === zhVoice!.shortName &&
        loaded!.rateZh === speechRateZh &&
        loaded!.zhSignature === zhSig);
    const resolvedZhSegs = !needsZh
      ? null
      : loadedZhMatches
      ? loaded!.zhSegments
      : zhVoice
      ? getCachedArticleVoicePack({
          sentences: zhTexts,
          voice: zhVoice.shortName,
          rate: speechRateZh,
        }) ?? null
      : null;

    if (
      voiceEngine === 'ai' &&
      enVoice &&
      resolvedEnSegs &&
      (!needsZh || (zhVoice && resolvedZhSegs))
    ) {
      if (!loadedEnMatches || (needsZh && !loadedZhMatches)) {
        loadedVoicePackRef.current = {
          articleId: article.id,
          enVoice: enVoice.shortName,
          rateEn: speechRateEn,
          enSignature: enSig,
          enSegments: resolvedEnSegs,
          zhVoice: zhVoice?.shortName ?? '',
          rateZh: speechRateZh,
          zhSignature: zhSig,
          zhSegments: needsZh
            ? resolvedZhSegs
            : loaded?.articleId === article.id
            ? loaded.zhSegments
            : null,
        };
      }
      const track = buildFullArticleMp3Track({
        mode: audioMode,
        enSegments: resolvedEnSegs,
        zhSegments: needsZh ? resolvedZhSegs ?? [] : [],
        pauseGapMs: pauseGap * 1000,
        intraGapMs: BILINGUAL_INTRA_GAP_MS,
        preRollMs: AI_COLD_START_PREROLL_MS,
      });
      const signature = `${enSig}||${needsZh ? zhSig : ''}`;
      const metaKey = `${audioMode}::${pauseGap}::${speechRateEn}::${speechRateZh}::${enVoice.shortName}::${zhVoice?.shortName ?? ''}::${signature}`;
      activeTrackRef.current = track;
      activeTrackMetaRef.current = { articleId: article.id, metaKey };
      setActiveTrackInfo(track);

      const curIdx = Math.min(
        Math.max(0, currentIndexRef.current),
        Math.max(0, track.sentenceTimeline.length - 1)
      );
      const pausedResume = pausedTrackResumeRef.current;
      const nextPosMs =
        pausedResume &&
        pausedResume.articleId === article.id &&
        pausedResume.metaKey === metaKey &&
        pausedResume.index === curIdx
          ? Math.max(0, Math.min(pausedResume.ms, track.totalDurationMs))
          : curIdx === 0
          ? 0
          : track.sentenceTimeline[curIdx]?.seekMs ?? 0;
      setTrackPositionMs(nextPosMs);
    } else if (activeTrackMetaRef.current?.articleId !== article.id || activeTrackRef.current !== null) {
      activeTrackRef.current = null;
      activeTrackMetaRef.current = null;
      setActiveTrackInfo(null);
      setTrackPositionMs(0);
    }
  }, [
    isPlaying,
    currentArticleId,
    currentArticle,
    audioMode,
    pauseGap,
    speechRateEn,
    speechRateZh,
    preferredEnVoice,
    preferredZhVoice,
    voiceEngine,
  ]);

  // Layer 1：進入／切換／剛建立文章後靜默於背景預載全文語音包，讓使用者按下播放時直接 0ms 開播
  useEffect(() => {
    if (
      !authSession ||
      isPlaying ||
      isHandsFreeQuizPlaying ||
      voiceEngine !== 'ai' ||
      !canAttemptAiTts()
    ) {
      return;
    }
    if (activeTab !== 'player' && activeTab !== 'library') return;

    const article = articlesRef.current.find((a) => a.id === currentArticleId) ?? currentArticle;
    if (!article || article.sentences.length === 0) return;

    const enVoice = resolveAiVoiceForRole('en-US', preferredEnVoice);
    const zhVoice = resolveAiVoiceForRole('zh-TW', preferredZhVoice);
    const needsZh = audioMode !== 'en_only';
    if (!enVoice || (needsZh && !zhVoice)) return;

    const enTexts = article.sentences.map((s) => s.en.trim());
    const hasPendingZh = needsZh && article.sentences.some((s) => isPendingTranslationText(s.zh));
    const zhTexts = article.sentences.map((s) =>
      isPendingTranslationText(s.zh) ? '' : cleanZhPrefix(cleanZhPrefix(s.zh))
    );
    const enSig = enTexts.join('\u001f');
    const zhSig = zhTexts.join('\u001f');

    const cachedEn = getCachedArticleVoicePack({
      sentences: enTexts,
      voice: enVoice.shortName,
      rate: speechRateEn,
    });
    const cachedZh =
      needsZh && zhVoice && !hasPendingZh
        ? getCachedArticleVoicePack({
            sentences: zhTexts,
            voice: zhVoice.shortName,
            rate: speechRateZh,
          })
        : undefined;

    const needFetchEn = !cachedEn;
    const needFetchZh = needsZh && !hasPendingZh && !cachedZh;
    if (!needFetchEn && !needFetchZh) return;

    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      if (ctrl.signal.aborted) return;
      void Promise.all([
        cachedEn
          ? Promise.resolve<Uint8Array[] | null>(cachedEn)
          : prefetchArticleVoicePack({
              sentences: enTexts,
              voice: enVoice.shortName,
              rate: speechRateEn,
              signal: ctrl.signal,
            }),
        !needsZh || hasPendingZh || !zhVoice
          ? Promise.resolve<Uint8Array[] | null>(null)
          : cachedZh
          ? Promise.resolve<Uint8Array[] | null>(cachedZh)
          : prefetchArticleVoicePack({
              sentences: zhTexts,
              voice: zhVoice.shortName,
              rate: speechRateZh,
              signal: ctrl.signal,
            }),
      ]).then(([enSegs, zhSegs]) => {
        if (ctrl.signal.aborted || !enSegs) return;
        const stillSamePause =
          !articleSequenceRef.current &&
          currentArticle.id === article.id;
        if (!stillSamePause) return;

        const prevLoaded = loadedVoicePackRef.current;
        const preservedZhSegments =
          needsZh && !hasPendingZh
            ? zhSegs
            : prevLoaded &&
              prevLoaded.articleId === article.id &&
              prevLoaded.zhSegments !== null &&
              prevLoaded.zhVoice === (zhVoice?.shortName ?? '') &&
              prevLoaded.rateZh === speechRateZh &&
              prevLoaded.zhSignature === zhSig
            ? prevLoaded.zhSegments
            : null;

        loadedVoicePackRef.current = {
          articleId: article.id,
          enVoice: enVoice.shortName,
          rateEn: speechRateEn,
          enSignature: enSig,
          enSegments: enSegs,
          zhVoice: zhVoice?.shortName ?? '',
          rateZh: speechRateZh,
          zhSignature: zhSig,
          zhSegments: preservedZhSegments,
        };

        if (needsZh && (hasPendingZh || !zhSegs)) return;

        const track = buildFullArticleMp3Track({
          mode: audioMode,
          enSegments: enSegs,
          zhSegments: needsZh ? zhSegs ?? [] : [],
          pauseGapMs: pauseGap * 1000,
          intraGapMs: BILINGUAL_INTRA_GAP_MS,
          preRollMs: AI_COLD_START_PREROLL_MS,
        });
        const signature = `${enSig}||${needsZh ? zhSig : ''}`;
        const metaKey = `${audioMode}::${pauseGap}::${speechRateEn}::${speechRateZh}::${enVoice.shortName}::${zhVoice?.shortName ?? ''}::${signature}`;
        activeTrackRef.current = track;
        activeTrackMetaRef.current = { articleId: article.id, metaKey };
        setActiveTrackInfo(track);

        const curIdx = Math.min(
          Math.max(0, currentIndexRef.current),
          Math.max(0, track.sentenceTimeline.length - 1)
        );
        const pausedResume = pausedTrackResumeRef.current;
        const nextPosMs =
          pausedResume &&
          pausedResume.articleId === article.id &&
          pausedResume.metaKey === metaKey &&
          pausedResume.index === curIdx
            ? Math.max(0, Math.min(pausedResume.ms, track.totalDurationMs))
            : curIdx === 0
            ? 0
            : track.sentenceTimeline[curIdx]?.seekMs ?? 0;
        setTrackPositionMs(nextPosMs);
      });
    }, 320);

    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [
    authSession,
    activeTab,
    isPlaying,
    isHandsFreeQuizPlaying,
    currentArticleId,
    currentArticle,
    audioMode,
    pauseGap,
    speechRateEn,
    speechRateZh,
    preferredEnVoice,
    preferredZhVoice,
    voiceEngine,
    aiTtsStatus,
  ]);

  useEffect(() => {
    const wasArticlePlaying = articleSequenceRef.current;
    articleSequenceRef.current = isPlaying;
    if (!isPlaying) {
      pendingTitleAnnounceRef.current = null;
      setIsPreparingArticleAudio(false);
      // 文章本來就沒在播：playSessionRef 可能正被隨堂考等朗讀使用，不可打斷
      if (!wasArticlePlaying) return;
    }

    stopSharedTtsAudio();
    cancelSpeechIfBusy(typeof window !== 'undefined' ? window.speechSynthesis : null);
    const sessionId = ++playSessionRef.current;
    if (!isPlaying) return;

    const article = articlesRef.current.find((a) => a.id === currentArticleId) ?? currentArticle;
    if (!article.sentences || article.sentences.length === 0) {
      pendingTitleAnnounceRef.current = null;
      setIsPlaying(false);
      return;
    }

    const buildSegmentsForSentence = (item: { en: string; zh: string }) =>
      audioMode === 'en_only'
        ? [{ text: item.en, lang: 'en-US' as const }]
        : audioMode === 'en_zh'
        ? [
            { text: item.en, lang: 'en-US' as const },
            { text: item.zh, lang: 'zh-TW' as const },
          ]
        : [
            { text: item.zh, lang: 'zh-TW' as const },
            { text: item.en, lang: 'en-US' as const },
          ];

    const runLocalArticleSequence = async (startIdx: number) => {
      let idx = Math.min(Math.max(0, startIdx), article.sentences.length - 1);
      while (playSessionRef.current === sessionId) {
        const sentence = article.sentences[idx];
        if (!sentence) break;
        currentIndexRef.current = idx;
        sentenceStartTimeRef.current = Date.now();
        setCurrentIndex(idx);

        await speakSegments(buildSegmentsForSentence(sentence), sessionId, {
          gapMs: BILINGUAL_INTRA_GAP_MS,
          forceLocal: true,
        });
        if (playSessionRef.current !== sessionId) return;

        await waitMs(pauseGapRef.current * 1000, sessionId);
        if (playSessionRef.current !== sessionId) return;

        const curLoop = loopModeRef.current;
        if (curLoop === 'single') {
          continue;
        }
        if (idx < article.sentences.length - 1) {
          idx += 1;
          continue;
        }
        if (sleepTimerModeRef.current === 'end_of_article') {
          sleepEndAtRef.current = null;
          setSleepTimerMode('off');
          setSleepTimerRemainingSec(null);
          setIsPlaying(false);
          showToast('🌙 本篇已播完，定時暫停完成');
          return;
        }
        if (curLoop === 'article') {
          idx = 0;
          continue;
        }
        if (autoNextRef.current && articlesRef.current.length > 1) {
          const validQueue = queueIdsRef.current.filter((qid) =>
            articlesRef.current.some((a) => a.id === qid)
          );
          const playlist =
            validQueue.length > 0 ? validQueue : articlesRef.current.map((a) => a.id);
          const curPos = playlist.indexOf(article.id);
          const nextId = curPos >= 0 ? playlist[(curPos + 1) % playlist.length] : playlist[0];
          if (nextId && nextId !== article.id) {
            setCurrentIndex(0);
            currentIndexRef.current = 0;
            pendingTitleAnnounceRef.current = nextId;
            setCurrentArticleId(nextId);
            showToast('⏭️ 自動連播下一篇...');
          } else {
            setIsPlaying(false);
            showToast('🎉 待播清單全部聽讀完成！');
          }
          return;
        }
        setIsPlaying(false);
        showToast('🎉 本篇聽讀完成！');
        return;
      }
    };

    const enVoice = resolveAiVoiceForRole('en-US', preferredEnVoiceRef.current);
    const zhVoice = resolveAiVoiceForRole('zh-TW', preferredZhVoiceRef.current);
    const needsZh = audioMode !== 'en_only';
    const canUseAiTrack =
      voiceEngineRef.current === 'ai' &&
      canAttemptAiTts() &&
      enVoice !== null &&
      (!needsZh || zhVoice !== null);

    if (!canUseAiTrack) {
      void runLocalArticleSequence(currentIndexRef.current);
      return () => {
        stopSharedTtsAudio();
        cancelSpeechIfBusy(typeof window !== 'undefined' ? window.speechSynthesis : null);
      };
    }

    const fetchCtrl = createActiveFetchAbort();
    primeSpeechChannelsSync({ includeLocalSpeech: false });

    const runTrackPlayback = async () => {
      const startIdx = Math.min(
        Math.max(0, currentIndexRef.current),
        Math.max(0, article.sentences.length - 1)
      );
      const announceTitle = shouldAnnounceTitle(
        pendingTitleAnnounceRef.current,
        article.id,
        startIdx
      );
      pendingTitleAnnounceRef.current = null;

      try {
        const enTexts = article.sentences.map((s) => s.en.trim());
        const zhTexts = article.sentences.map((s) =>
          isPendingTranslationText(s.zh) ? '' : cleanZhPrefix(cleanZhPrefix(s.zh))
        );
        const enSig = enTexts.join('\u001f');
        const zhSig = zhTexts.join('\u001f');
        const loaded = loadedVoicePackRef.current;

        const hasLoadedEn =
          Boolean(loaded) &&
          loaded!.articleId === article.id &&
          loaded!.enVoice === enVoice.shortName &&
          loaded!.rateEn === speechRateEn &&
          loaded!.enSignature === enSig;
        const hasLoadedZh =
          !needsZh ||
          (Boolean(loaded) &&
            loaded!.zhSegments !== null &&
            loaded!.zhVoice === zhVoice!.shortName &&
            loaded!.rateZh === speechRateZh &&
            loaded!.zhSignature === zhSig);

        const cachedEnPack = hasLoadedEn
          ? loaded!.enSegments
          : getCachedArticleVoicePack({
              sentences: enTexts,
              voice: enVoice.shortName,
              rate: speechRateEn,
            }) ?? null;
        const cachedZhPack = !needsZh
          ? null
          : hasLoadedZh
          ? loaded!.zhSegments
          : getCachedArticleVoicePack({
              sentences: zhTexts,
              voice: zhVoice!.shortName,
              rate: speechRateZh,
            }) ?? null;

        const signature = `${enSig}||${needsZh ? zhSig : ''}`;
        const metaKey = `${audioMode}::${pauseGap}::${speechRateEn}::${speechRateZh}::${enVoice.shortName}::${zhVoice?.shortName ?? ''}::${signature}`;

        const pausedResumeSnapshot = pausedTrackResumeRef.current;
        const hasExactPausedResume = Boolean(
          pausedResumeSnapshot &&
            pausedResumeSnapshot.articleId === article.id &&
            pausedResumeSnapshot.metaKey === metaKey &&
            pausedResumeSnapshot.index === startIdx
        );

        const titleClipPromise = announceTitle
          ? fetchEdgeTtsBlob({
              text: nextArticleAnnouncement(article.titleEn, article.title),
              voice: enVoice.shortName,
              rate: speechRateEn,
              signal: fetchCtrl.signal,
            }).catch(() => null)
          : Promise.resolve(null);

        const enPromise = cachedEnPack
          ? Promise.resolve(cachedEnPack)
          : fetchArticleVoicePack({
              sentences: enTexts,
              voice: enVoice.shortName,
              rate: speechRateEn,
              signal: fetchCtrl.signal,
            }).then((res) => res.segments);

        const zhPromise = !needsZh
          ? Promise.resolve<Uint8Array[] | null>(null)
          : cachedZhPack
          ? Promise.resolve(cachedZhPack)
          : fetchArticleVoicePack({
              sentences: zhTexts,
              voice: zhVoice!.shortName,
              rate: speechRateZh,
              signal: fetchCtrl.signal,
            }).then((res) => res.segments);

        type BatchPackResult = { enSegments: Uint8Array[]; zhSegments: Uint8Array[] | null };
        let batchSettled: { ok: true; value: BatchPackResult } | { ok: false; err: unknown } | null =
          cachedEnPack !== null && (!needsZh || cachedZhPack !== null)
            ? { ok: true, value: { enSegments: cachedEnPack, zhSegments: cachedZhPack } }
            : null;

        const batchAllPromise = Promise.all([enPromise, zhPromise]).then(
          ([enSegments, zhSegments]): BatchPackResult => {
            const value = { enSegments, zhSegments };
            batchSettled = { ok: true, value };
            return value;
          },
          (err) => {
            batchSettled = { ok: false, err };
            throw err;
          }
        );
        void batchAllPromise.catch(() => {});

        if (!batchSettled) {
          setIsPreparingArticleAudio(true);
        }

        if (announceTitle) {
          const titleClip = await titleClipPromise;
          if (fetchCtrl.signal.aborted || playSessionRef.current !== sessionId) {
            return;
          }
          if (titleClip?.blob) {
            setIsPreparingArticleAudio(false);
            const titleOutcome = await playTtsBlobOnSharedAudio(titleClip.blob, {
              signal: fetchCtrl.signal,
              preRollMs: AI_COLD_START_PREROLL_MS,
            });
            if (
              titleOutcome === 'stopped' ||
              fetchCtrl.signal.aborted ||
              playSessionRef.current !== sessionId
            ) {
              return;
            }
            await waitMs(800, sessionId);
            if (fetchCtrl.signal.aborted || playSessionRef.current !== sessionId) return;
          }
        }

        let resumeStartIdx = startIdx;

        // Layer 2：若全文批次尚未完成，搶先以單句快車道秒播第 startIdx 句並無縫接軌整篇單音軌
        if (!batchSettled && !hasExactPausedResume) {
          const fastParts: Array<{
            text: string;
            voice: string;
            rate: number;
            cachedBytes?: Uint8Array;
          }> = [];
          const firstEn = enTexts[startIdx] || '';
          const firstZh = needsZh ? zhTexts[startIdx] || '' : '';

          if (audioMode === 'en_only') {
            if (firstEn) {
              fastParts.push({
                text: firstEn,
                voice: enVoice.shortName,
                rate: speechRateEn,
                cachedBytes: cachedEnPack?.[startIdx],
              });
            }
          } else if (audioMode === 'en_zh') {
            if (firstEn) {
              fastParts.push({
                text: firstEn,
                voice: enVoice.shortName,
                rate: speechRateEn,
                cachedBytes: cachedEnPack?.[startIdx],
              });
            }
            if (firstZh && zhVoice) {
              fastParts.push({
                text: firstZh,
                voice: zhVoice.shortName,
                rate: speechRateZh,
                cachedBytes: cachedZhPack?.[startIdx],
              });
            }
          } else {
            if (firstZh && zhVoice) {
              fastParts.push({
                text: firstZh,
                voice: zhVoice.shortName,
                rate: speechRateZh,
                cachedBytes: cachedZhPack?.[startIdx],
              });
            }
            if (firstEn) {
              fastParts.push({
                text: firstEn,
                voice: enVoice.shortName,
                rate: speechRateEn,
                cachedBytes: cachedEnPack?.[startIdx],
              });
            }
          }

          if (fastParts.length > 0) {
            const fastCtrl = new AbortController();
            const onAbortFast = () => fastCtrl.abort();
            fetchCtrl.signal.addEventListener('abort', onAbortFast, { once: true });

            const fetchFastBlob = async (): Promise<Blob> => {
              const allCachedParts = fastParts.every(
                (p) => p.cachedBytes && p.cachedBytes.byteLength > 0
              );
              if (allCachedParts) {
                const blobs = fastParts.map(
                  (p) => new Blob([p.cachedBytes!.slice().buffer], { type: 'audio/mpeg' })
                );
                return blobs.length === 1
                  ? blobs[0]
                  : stitchEdgeMp3BlobsWithSilence(blobs, BILINGUAL_INTRA_GAP_MS);
              }
              const missingParts = fastParts.filter(
                (p) => !p.cachedBytes || p.cachedBytes.byteLength === 0
              );
              if (missingParts.length === fastParts.length) {
                const res = await fetchMultiEdgeTtsBlob({
                  segments: fastParts.map((p) => ({
                    text: p.text,
                    voice: p.voice,
                    rate: p.rate,
                  })),
                  gapMs: BILINGUAL_INTRA_GAP_MS,
                  signal: fastCtrl.signal,
                });
                return res.blob;
              }
              const fetchedSingle = await fetchEdgeTtsBlob({
                text: missingParts[0].text,
                voice: missingParts[0].voice,
                rate: missingParts[0].rate,
                signal: fastCtrl.signal,
              });
              const partBlobs = fastParts.map((p) =>
                p.cachedBytes && p.cachedBytes.byteLength > 0
                  ? new Blob([p.cachedBytes.slice().buffer], { type: 'audio/mpeg' })
                  : fetchedSingle.blob
              );
              return stitchEdgeMp3BlobsWithSilence(partBlobs, BILINGUAL_INTRA_GAP_MS);
            };

            const fastLanePromise = fetchFastBlob();
            try {
              const winner = await Promise.race([
                batchAllPromise.then((batch) => ({ kind: 'batch' as const, batch })),
                fastLanePromise.then((blob) => ({ kind: 'fast' as const, blob })),
              ]);

              if (winner.kind === 'batch') {
                fastCtrl.abort();
              } else {
                let fastPlayCount = 0;
                while (playSessionRef.current === sessionId && !fetchCtrl.signal.aborted) {
                  setIsPreparingArticleAudio(false);
                  setAiTtsStatus('ready');
                  currentIndexRef.current = startIdx;
                  setCurrentIndex(startIdx);
                  sentenceStartTimeRef.current = Date.now();

                  const fastOutcome = await playTtsBlobOnSharedAudio(winner.blob, {
                    signal: fetchCtrl.signal,
                    preRollMs:
                      fastPlayCount === 0
                        ? AI_COLD_START_PREROLL_MS
                        : AI_MID_STREAM_JUMP_PREROLL_MS,
                  });
                  fastPlayCount += 1;

                  if (
                    fastOutcome === 'stopped' ||
                    playSessionRef.current !== sessionId ||
                    fetchCtrl.signal.aborted
                  ) {
                    return;
                  }

                  lastAudioActiveAtRef.current = Date.now();
                  await waitMs(pauseGapRef.current * 1000, sessionId);
                  if (playSessionRef.current !== sessionId || fetchCtrl.signal.aborted) {
                    return;
                  }

                  if (loopModeRef.current === 'single') {
                    if (batchSettled) {
                      resumeStartIdx = startIdx;
                      break;
                    }
                    continue;
                  }

                  if (startIdx >= article.sentences.length - 1) {
                    if (sleepTimerModeRef.current === 'end_of_article') {
                      isTrackModePlayingRef.current = false;
                      suppressPausePositionSaveRef.current = true;
                      pausedTrackResumeRef.current = null;
                      sleepEndAtRef.current = null;
                      setSleepTimerMode('off');
                      setSleepTimerRemainingSec(null);
                      setTrackPositionMs(0);
                      setIsPlaying(false);
                      showToast('🌙 本篇已播完，定時暫停完成');
                      return;
                    }
                    if (loopModeRef.current === 'article') {
                      resumeStartIdx = 0;
                      currentIndexRef.current = 0;
                      setCurrentIndex(0);
                      sentenceStartTimeRef.current = Date.now();
                      break;
                    }
                    if (autoNextRef.current && articlesRef.current.length > 1) {
                      const validQueue = queueIdsRef.current.filter((qid) =>
                        articlesRef.current.some((a) => a.id === qid)
                      );
                      const playlist =
                        validQueue.length > 0 ? validQueue : articlesRef.current.map((a) => a.id);
                      const curPos = playlist.indexOf(article.id);
                      const nextId =
                        curPos >= 0 ? playlist[(curPos + 1) % playlist.length] : playlist[0];
                      if (nextId && nextId !== article.id) {
                        isTrackModePlayingRef.current = false;
                        suppressPausePositionSaveRef.current = true;
                        pausedTrackResumeRef.current = null;
                        currentIndexRef.current = 0;
                        setCurrentIndex(0);
                        pendingTitleAnnounceRef.current = nextId;
                        setCurrentArticleId(nextId);
                        showToast('⏭️ 自動連播下一篇...');
                      } else {
                        isTrackModePlayingRef.current = false;
                        suppressPausePositionSaveRef.current = true;
                        pausedTrackResumeRef.current = null;
                        setTrackPositionMs(0);
                        setIsPlaying(false);
                        showToast('🎉 待播清單全部聽讀完成！');
                      }
                      return;
                    }

                    isTrackModePlayingRef.current = false;
                    suppressPausePositionSaveRef.current = true;
                    pausedTrackResumeRef.current = null;
                    setTrackPositionMs(0);
                    setIsPlaying(false);
                    showToast('🎉 本篇聽讀完成！');
                    return;
                  }

                  resumeStartIdx = startIdx + 1;
                  currentIndexRef.current = resumeStartIdx;
                  setCurrentIndex(resumeStartIdx);
                  sentenceStartTimeRef.current = Date.now();
                  break;
                }
              }
            } catch {
              // 若單句快車道先出錯而整篇批次仍在執行，退回等候 batchAllPromise
              fastCtrl.abort();
            } finally {
              fetchCtrl.signal.removeEventListener('abort', onAbortFast);
            }
          }
        }

        if (!batchSettled) {
          setIsPreparingArticleAudio(true);
        }

        const { enSegments, zhSegments } = await batchAllPromise;

        clearActiveFetchAbort(fetchCtrl);
        if (fetchCtrl.signal.aborted || playSessionRef.current !== sessionId) {
          return;
        }

        loadedVoicePackRef.current = {
          articleId: article.id,
          enVoice: enVoice.shortName,
          rateEn: speechRateEn,
          enSignature: enSig,
          enSegments,
          zhVoice: zhVoice?.shortName ?? '',
          rateZh: speechRateZh,
          zhSignature: zhSig,
          zhSegments: needsZh ? zhSegments : hasLoadedZh ? loaded?.zhSegments ?? null : null,
        };

        const track = buildFullArticleMp3Track({
          mode: audioMode,
          enSegments,
          zhSegments: zhSegments ?? [],
          pauseGapMs: pauseGap * 1000,
          intraGapMs: BILINGUAL_INTRA_GAP_MS,
          preRollMs: AI_COLD_START_PREROLL_MS,
        });

        activeTrackRef.current = track;
        activeTrackMetaRef.current = { articleId: article.id, metaKey };
        setActiveTrackInfo(track);
        setIsPreparingArticleAudio(false);
        setAiTtsStatus('ready');

        const clampedIdx = Math.min(
          Math.max(0, resumeStartIdx),
          Math.max(0, track.sentenceTimeline.length - 1)
        );
        const pausedResume = pausedTrackResumeRef.current;
        pausedTrackResumeRef.current = null;

        let playFromMs = 0;
        if (
          resumeStartIdx === startIdx &&
          pausedResume &&
          pausedResume.articleId === article.id &&
          pausedResume.metaKey === metaKey &&
          pausedResume.index === clampedIdx
        ) {
          playFromMs = Math.max(0, Math.min(pausedResume.ms, Math.max(0, track.totalDurationMs - 200)));
        } else if (clampedIdx > 0) {
          playFromMs = track.sentenceTimeline[clampedIdx]?.seekMs ?? 0;
        }

        currentIndexRef.current = clampedIdx;
        setCurrentIndex(clampedIdx);
        setTrackPositionMs(playFromMs);
        sentenceStartTimeRef.current = Date.now();
        isTrackModePlayingRef.current = true;

        let lastPosSyncAt = 0;
        let lastUiTimeUpdateAt = 0;

        while (playSessionRef.current === sessionId && !fetchCtrl.signal.aborted) {
          const outcome = await playArticleTrackOnSharedAudio(track, {
            startMs: playFromMs,
            signal: fetchCtrl.signal,
            onPlaybackStarted: () => {
              lastPosSyncAt = Date.now();
              syncMediaSessionPosition({
                durationSec: track.totalDurationMs / 1000,
                positionSec: playFromMs / 1000,
              });
            },
            onTimeUpdate: (timeMs) => {
              if (playSessionRef.current !== sessionId || fetchCtrl.signal.aborted) return;
              const now = Date.now();
              if (now - lastUiTimeUpdateAt >= 200) {
                lastUiTimeUpdateAt = now;
                setTrackPositionMs(timeMs);
              }
              if (now - lastPosSyncAt >= 1000) {
                lastPosSyncAt = now;
                syncMediaSessionPosition({
                  durationSec: track.totalDurationMs / 1000,
                  positionSec: timeMs / 1000,
                });
              }

              const curIdx = currentIndexRef.current;
              if (loopModeRef.current === 'single') {
                const curEntry = track.sentenceTimeline[curIdx];
                if (
                  curEntry &&
                  curIdx < track.sentenceTimeline.length - 1 &&
                  timeMs >= Math.max(curEntry.seekMs + 120, curEntry.endMs - 80)
                ) {
                  seekSharedTtsAudioMs(curEntry.seekMs);
                  setTrackPositionMs(curEntry.seekMs);
                  sentenceStartTimeRef.current = now;
                }
                return;
              }

              const nextIdx = findSentenceIndexAtTimeMs(track.sentenceTimeline, timeMs);
              if (nextIdx !== curIdx) {
                currentIndexRef.current = nextIdx;
                sentenceStartTimeRef.current = now;
                setCurrentIndex(nextIdx);
              }
            },
          });

          if (
            outcome === 'stopped' ||
            playSessionRef.current !== sessionId ||
            fetchCtrl.signal.aborted
          ) {
            return;
          }

          lastAudioActiveAtRef.current = Date.now();
          if (loopModeRef.current === 'single') {
            await waitMs(pauseGapRef.current * 1000, sessionId);
            if (playSessionRef.current !== sessionId) return;
            const curEntry = track.sentenceTimeline[currentIndexRef.current];
            playFromMs = curEntry?.seekMs ?? 0;
            setTrackPositionMs(playFromMs);
            sentenceStartTimeRef.current = Date.now();
            continue;
          }
          if (sleepTimerModeRef.current === 'end_of_article') {
            isTrackModePlayingRef.current = false;
            suppressPausePositionSaveRef.current = true;
            pausedTrackResumeRef.current = null;
            sleepEndAtRef.current = null;
            setSleepTimerMode('off');
            setSleepTimerRemainingSec(null);
            setTrackPositionMs(0);
            setIsPlaying(false);
            showToast('🌙 本篇已播完，定時暫停完成');
            return;
          }
          if (loopModeRef.current === 'article') {
            currentIndexRef.current = 0;
            setCurrentIndex(0);
            playFromMs = 0;
            setTrackPositionMs(0);
            sentenceStartTimeRef.current = Date.now();
            continue;
          }
          if (autoNextRef.current && articlesRef.current.length > 1) {
            const validQueue = queueIdsRef.current.filter((qid) =>
              articlesRef.current.some((a) => a.id === qid)
            );
            const playlist =
              validQueue.length > 0 ? validQueue : articlesRef.current.map((a) => a.id);
            const curPos = playlist.indexOf(article.id);
            const nextId = curPos >= 0 ? playlist[(curPos + 1) % playlist.length] : playlist[0];
            if (nextId && nextId !== article.id) {
              isTrackModePlayingRef.current = false;
              suppressPausePositionSaveRef.current = true;
              pausedTrackResumeRef.current = null;
              currentIndexRef.current = 0;
              setCurrentIndex(0);
              pendingTitleAnnounceRef.current = nextId;
              setCurrentArticleId(nextId);
              showToast('⏭️ 自動連播下一篇...');
            } else {
              isTrackModePlayingRef.current = false;
              suppressPausePositionSaveRef.current = true;
              pausedTrackResumeRef.current = null;
              setTrackPositionMs(0);
              setIsPlaying(false);
              showToast('🎉 待播清單全部聽讀完成！');
            }
            return;
          }

          isTrackModePlayingRef.current = false;
          suppressPausePositionSaveRef.current = true;
          pausedTrackResumeRef.current = null;
          setTrackPositionMs(0);
          setIsPlaying(false);
          showToast('🎉 本篇聽讀完成！');
          return;
        }
      } catch (err) {
        clearActiveFetchAbort(fetchCtrl);
        isTrackModePlayingRef.current = false;
        setIsPreparingArticleAudio(false);
        const isAborted =
          fetchCtrl.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError');
        if (isAborted || playSessionRef.current !== sessionId) {
          return;
        }
        if (!canAttemptAiTts()) {
          setAiTtsStatus('fallback');
          setBackgroundAudioKeepAlive(false);
          if (Date.now() - lastAiFallbackToastAtRef.current > 30_000) {
            lastAiFallbackToastAtRef.current = Date.now();
            showToast('📶 語音服務暫時忙碌／離線，已自動切換本機語音保底');
          }
        }
        await runLocalArticleSequence(currentIndexRef.current);
      }
    };

    void runTrackPlayback();

    return () => {
      if (isTrackModePlayingRef.current && activeTrackMetaRef.current?.articleId === currentArticleId) {
        const ms = getSharedTtsAudioTimeMs();
        if (ms > 0 && !suppressPausePositionSaveRef.current) {
          pausedTrackResumeRef.current = {
            articleId: currentArticleId,
            metaKey: activeTrackMetaRef.current.metaKey,
            ms,
            index: currentIndexRef.current,
          };
          setTrackPositionMs(ms);
        }
      }
      suppressPausePositionSaveRef.current = false;
      isTrackModePlayingRef.current = false;
      setIsPreparingArticleAudio(false);
      fetchCtrl.abort();
      stopSharedTtsAudio();
      cancelSpeechIfBusy(typeof window !== 'undefined' ? window.speechSynthesis : null);
    };
  }, [
    isPlaying,
    currentArticleId,
    audioMode,
    pauseGap,
    speechRateEn,
    speechRateZh,
    preferredEnVoice,
    preferredZhVoice,
    voiceEngine,
    trackPlaybackEpoch,
  ]);

  // 隨堂考開始前同步停文章：flushSync 讓播放 effect 的 cleanup 在返回前跑完，不會切掉隨堂考的第一句
  const stopArticleForQuiz = () => {
    articleSequenceRef.current = false;
    pendingTitleAnnounceRef.current = null;
    flushSync(() => setIsPlaying(false));
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedWord) {
          e.preventDefault();
          closeWordLookup();
          return;
        }
        if (showRatePopover) {
          e.preventDefault();
          setShowRatePopover(false);
          return;
        }
        if (showPlayerMoreMenu) {
          e.preventDefault();
          setShowPlayerMoreMenu(false);
          return;
        }
        if (openArticleMenuId) {
          e.preventDefault();
          setOpenArticleMenuId(null);
          return;
        }
        if (showSettingsModal) {
          e.preventDefault();
          setShowSettingsModal(false);
          return;
        }
        if (showFeedModal) {
          e.preventDefault();
          setShowFeedModal(false);
          return;
        }
        if (showImportModal) {
          e.preventDefault();
          setShowImportModal(false);
          return;
        }
        return;
      }

      if (!authSession || activeTabRef.current === 'practice') return;
      if (selectedWord || showSettingsModal || showFeedModal || showImportModal) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || targetEl?.isContentEditable) return;

      const lowerKey = e.key.toLowerCase();
      if (e.code === 'Space') {
        e.preventDefault();
        if (!isPlaying) primeActiveAudioChannelsRef.current(true);
        setIsPlaying((p) => !p);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        triggerSmartPrevRef.current();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        triggerNextSentenceRef.current();
      } else if (lowerKey === 'm') {
        e.preventDefault();
        cycleSubtitleMode();
      } else if (lowerKey === 'r') {
        e.preventDefault();
        restartArticlePlayback();
      } else if (lowerKey === 'l') {
        e.preventDefault();
        handleCycleLoopMode();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    authSession,
    currentIndex,
    currentArticle,
    subtitleMode,
    isPlaying,
    selectedWord,
    showRatePopover,
    showPlayerMoreMenu,
    openArticleMenuId,
    showSettingsModal,
    showFeedModal,
    showImportModal,
  ]);

  const jumpToSentence = (
    targetIdx: number,
    options?: { startPlaying?: boolean; restartFromZero?: boolean }
  ) => {
    const total = Math.max(1, currentArticle.sentences.length);
    const idx = Math.min(Math.max(0, targetIdx), total - 1);
    const track = activeTrackRef.current;
    const meta = activeTrackMetaRef.current;
    const hasTrack = Boolean(track && meta && meta.articleId === currentArticle.id);

    currentIndexRef.current = idx;
    sentenceStartTimeRef.current = Date.now();
    setCurrentIndex(idx);

    if (hasTrack && track && meta && track.sentenceTimeline[idx]) {
      const entry = track.sentenceTimeline[idx];
      const targetMs =
        options?.restartFromZero && idx === 0
          ? 0
          : isTrackModePlayingRef.current
          ? entry.seekMs
          : idx === 0
          ? 0
          : entry.seekMs;
      pausedTrackResumeRef.current = {
        articleId: currentArticle.id,
        metaKey: meta.metaKey,
        ms: targetMs,
        index: idx,
      };
      setTrackPositionMs(targetMs);
      if (isTrackModePlayingRef.current) {
        seekSharedTtsAudioMs(targetMs);
        syncMediaSessionPosition({
          durationSec: track.totalDurationMs / 1000,
          positionSec: targetMs / 1000,
        });
      } else if (isPlaying) {
        setTrackPlaybackEpoch((e) => e + 1);
      }
    } else {
      pausedTrackResumeRef.current = null;
      if (isPlaying) {
        setTrackPlaybackEpoch((e) => e + 1);
      }
    }

    if (options?.startPlaying && !isPlaying) {
      setIsPlaying(true);
    }
  };

  const seekTrackByMs = (targetMsRaw: number) => {
    const track = activeTrackRef.current;
    const meta = activeTrackMetaRef.current;
    if (!track || !meta || meta.articleId !== currentArticle.id) return;
    const targetMs = Math.max(0, Math.min(track.totalDurationMs, targetMsRaw));
    const targetIdx = findSentenceIndexAtTimeMs(track.sentenceTimeline, targetMs);

    setLoopMode((m) => (m === 'single' ? 'off' : m));
    setShadowingResult(null);
    setTrackPositionMs(targetMs);
    currentIndexRef.current = targetIdx;
    sentenceStartTimeRef.current = Date.now();
    setCurrentIndex(targetIdx);

    pausedTrackResumeRef.current = {
      articleId: currentArticle.id,
      metaKey: meta.metaKey,
      ms: targetMs,
      index: targetIdx,
    };

    if (isTrackModePlayingRef.current) {
      seekSharedTtsAudioMs(targetMs);
      syncMediaSessionPosition({
        durationSec: track.totalDurationMs / 1000,
        positionSec: targetMs / 1000,
      });
    } else if (isPlaying && !isPreparingArticleAudio) {
      setTrackPlaybackEpoch((e) => e + 1);
    }
  };

  const triggerSmartPrev = () => {
    primeActiveAudioChannels(true);
    const curIdx = currentIndexRef.current;
    const elapsed = (Date.now() - sentenceStartTimeRef.current) / 1000;
    if (elapsed > 1.5 || curIdx === 0) {
      jumpToSentence(curIdx, { startPlaying: true, restartFromZero: curIdx === 0 });
      showToast('↺ 重聽本句');
    } else {
      setLoopMode((m) => (m === 'single' ? 'off' : m));
      jumpToSentence(Math.max(0, curIdx - 1), { startPlaying: true });
      showToast('⏮ 回到上一句');
    }
  };
  triggerSmartPrevRef.current = triggerSmartPrev;

  const triggerNextSentence = () => {
    primeActiveAudioChannels(true);
    const curIdx = currentIndexRef.current;
    setLoopMode((m) => (m === 'single' ? 'off' : m));
    if (curIdx < currentArticle.sentences.length - 1) {
      jumpToSentence(curIdx + 1, { startPlaying: true });
      showToast('⏭ 前往下一句');
    } else if (loopModeRef.current === 'article') {
      jumpToSentence(0, { startPlaying: true, restartFromZero: true });
      showToast('↺ 循環回到第 1 句');
    } else {
      showToast('已是最後一句');
    }
  };
  triggerNextSentenceRef.current = triggerNextSentence;

  const restartArticlePlayback = () => {
    primeActiveAudioChannels(true);
    setLoopMode((m) => (m === 'single' ? 'off' : m));
    setShadowingResult(null);
    jumpToSentence(0, { startPlaying: true, restartFromZero: true });
    showToast('↺ 從第 1 句從頭播放');
  };

  const handleCycleLoopMode = () => {
    setLoopMode((prev) => {
      const next = cycleLoopMode(prev);
      showToast(getLoopModeInfo(next).toast);
      return next;
    });
  };

  const [queuePanelOpen, setQueuePanelOpen] = useState(true);

  const toggleStarArticle = (id: string) => {
    setArticles((prev) => prev.map((a) => (a.id === id ? { ...a, isStarred: !a.isStarred } : a)));
    showToast('已更新收藏狀態');
  };

  const startRenameArticle = (art: Article) => {
    setEditingArticleId(art.id);
    setEditingTitleValue(art.title);
  };

  const saveRenameArticle = (id: string) => {
    const trimmed = editingTitleValue.trim();
    if (trimmed) {
      setArticles((prev) => prev.map((a) => (a.id === id ? { ...a, title: trimmed } : a)));
      showToast('✏️ 已更新文章標題');
    }
    setEditingArticleId(null);
  };

  const deleteArticle = (id: string) => {
    if (articles.length <= 1) {
      showToast('至少需保留一篇文章');
      return;
    }
    translationControllersRef.current.get(id)?.abort();
    const target = articles.find((a) => a.id === id);
    const remaining = articles.filter((a) => a.id !== id);
    const nextHistory = target
      ? recordFetchedHistory(fetchedHistory, {
          url: target.sourceUrl,
          title: target.titleEn || target.title,
        })
      : fetchedHistory;
    const nextQuizAnswers = { ...quizAnswers };
    delete nextQuizAnswers[id];

    const deleteTs = Date.now();
    if (authSession && loadedScopeRef.current === currentScope) {
      try {
        localStorage.setItem(scopedStorageKey(currentScope, 'last_deleted_at'), String(deleteTs));
        localStorage.setItem(scopedStorageKey(currentScope, 'articles'), JSON.stringify(remaining));
        localStorage.setItem(scopedStorageKey(currentScope, 'fetched_history'), JSON.stringify(nextHistory));
      } catch {}
    }

    setArticles(remaining);
    setFetchedHistory(nextHistory);
    setQuizAnswers(nextQuizAnswers);
    if (currentArticleId === id) {
      setIsPlaying(false);
      setCurrentArticleId(remaining[0].id);
      setCurrentIndex(0);
    }

    pushStateToServer({
      articles: remaining,
      vocabList,
      capturedIds,
      userNotes,
      fetchedHistory: nextHistory,
      quizAnswers: nextQuizAnswers,
      geminiKey,
    });

    showToast('🗑️ 已刪除文章並同步至所有裝置');
  };

  const handleWordClick = async (sentenceEn: string, sentenceZh: string, start: number, end: number) => {
    const clean = buildPhrase(tokenizeSentence(sentenceEn), start, end);
    if (!clean) return;

    if (!isLookupOpenRef.current) {
      wasPlayingBeforeLookupRef.current = isPlaying;
      isLookupOpenRef.current = true;
    }
    if (isPlaying) {
      if (isTrackModePlayingRef.current && activeTrackMetaRef.current?.articleId === currentArticle.id) {
        const ms = getSharedTtsAudioTimeMs();
        if (ms > 0) {
          pausedTrackResumeRef.current = {
            articleId: currentArticle.id,
            metaKey: activeTrackMetaRef.current.metaKey,
            ms,
            index: currentIndexRef.current,
          };
          setTrackPositionMs(ms);
        }
        suppressPausePositionSaveRef.current = true;
      }
      ++playSessionRef.current;
      stopSharedTtsAudio();
      try { window.speechSynthesis.cancel(); } catch {}
      setIsPlaying(false);
    }

    const cacheKey = 'hydrogen_context_word_cache_v2';
    const contextCache: Record<string, { phonetic: string; meaning: string }> = JSON.parse(
      localStorage.getItem(cacheKey) || '{}'
    );
    const contextId = `${clean}::${sentenceEn.slice(0, 60)}`;
    const cached = contextCache[contextId];

    const fallbackDict = QUICK_DICTIONARY[clean];
    setSelectedWord({
      word: clean,
      phonetic: cached?.phonetic || fallbackDict?.phonetic || '查詢中...',
      meaning: cached?.meaning || (fallbackDict ? `${fallbackDict.meaning}（語境對齊中...）` : '⚡ 正在對齊本句語境詞義...'),
      sentenceEn,
      sentenceZh,
      start,
      end,
    });

    if (cached) return;

    let basePhonetic = fallbackDict?.phonetic || '';
    let baseMeaning = fallbackDict?.meaning || '';

    try {
      const [dictRes, transRes] = await Promise.all([
        fetchWithTimeout(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(clean)}`, {}, 3500).catch(() => null),
        fetchWithTimeout(
          '/api/translate',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sentences: [clean] }),
          },
          3500
        ).catch(() => null),
      ]);

      if (dictRes && dictRes.ok) {
        const dictData = await dictRes.json();
        const entry = dictData?.[0];
        basePhonetic =
          entry?.phonetic ||
          entry?.phonetics?.find((p: any) => p.text)?.text ||
          basePhonetic;
        const pos = entry?.meanings?.[0]?.partOfSpeech;
        if (pos && !baseMeaning) baseMeaning = `(${pos}) `;
      }

      if (transRes && transRes.ok && !fallbackDict) {
        const transData = await transRes.json();
        const zhWord = transData?.translations?.[0] || '';
        if (zhWord) baseMeaning += zhWord;
      }

      if (baseMeaning) {
        setSelectedWord((prev) =>
          prev && prev.word === clean && prev.sentenceEn === sentenceEn
            ? {
                ...prev,
                phonetic: basePhonetic || '/.../',
                meaning: geminiKey.trim() ? `${baseMeaning}（語境對齊中...）` : baseMeaning,
              }
            : prev
        );
      }
    } catch {
      // 交由語境 AI 處理
    }

    const cleanKey = geminiKey.trim();
    if (!cleanKey) return;

    try {
      const hasValidZh = sentenceZh && !sentenceZh.startsWith('⏳') && !sentenceZh.startsWith('❌');
      const prompt = `請分析${clean.includes(' ') ? '英文片語' : '英文單字'} "${clean}" 在這句話中的真實語境含意。
英文原句：${sentenceEn}
${hasValidZh ? `中文語境譯文：${sentenceZh}` : ''}

請直接對照上下文，用台灣繁體中文回傳純 JSON：
{
  "phonetic": "KK或IPA音標",
  "meaning": "【本句語境】符合整句語意的精準中文意思（若與字面本義不同，請括號補充本義，例如：劇變、大擺盪（本義：振盪））"
}`;

      for (const model of GEMINI_MODELS) {
        try {
          const aiRes = await fetchWithTimeout(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(cleanKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { responseMimeType: 'application/json' },
              }),
            },
            9000
          );
          if (!aiRes.ok) continue;

          const data = await aiRes.json();
          const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          const jsonMatch = rawText.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]);
            if (parsed.meaning) {
              const aligned = {
                phonetic: parsed.phonetic || basePhonetic || '/.../',
                meaning: parsed.meaning,
              };
              contextCache[contextId] = aligned;
              localStorage.setItem(cacheKey, JSON.stringify(contextCache));
              setSelectedWord((prev) =>
                prev && prev.word === clean && prev.sentenceEn === sentenceEn ? { ...prev, ...aligned } : prev
              );
              const normalizedTarget = normalizeVocabWord(clean) || clean;
              setVocabList((prev) =>
                prev.map((v) =>
                  v.word.toLowerCase() === normalizedTarget &&
                  v.sentenceEn === sentenceEn &&
                  (v.meaning.includes('語境對齊中') || v.meaning.includes('正在對齊') || v.meaning === '（尚未取得釋義）')
                    ? { ...v, phonetic: aligned.phonetic, meaning: aligned.meaning }
                    : v
                )
              );
              return;
            }
          }
        } catch {
          // 換下一個可用模型
        }
      }

      if (baseMeaning) {
        setSelectedWord((prev) =>
          prev && prev.word === clean && prev.sentenceEn === sentenceEn
            ? { ...prev, phonetic: basePhonetic || '/.../', meaning: baseMeaning }
            : prev
        );
      }
    } catch {
      // 忽略錯誤
    }
  };

  const closeWordLookup = () => {
    const shouldResume = wasPlayingBeforeLookupRef.current && autoResumeAfterLookup;
    wasPlayingBeforeLookupRef.current = false;
    isLookupOpenRef.current = false;
    ++playSessionRef.current;
    stopSharedTtsAudio();
    cancelSpeechIfBusy(typeof window !== 'undefined' ? window.speechSynthesis : null);
    setSelectedWord(null);
    if (shouldResume) {
      primeActiveAudioChannels(true);
      setIsPlaying(true);
    }
  };

  const handleRecordQuizAnswer = (
    candidate: QuizCandidate,
    _isCorrect: boolean,
    nextSrs: SrsRecord
  ) => {
    const wordKey = normalizeVocabTermKey(candidate.key || candidate.word);
    if (
      candidate.source === 'user' ||
      vocabList.some((v) => normalizeVocabTermKey(v.word) === wordKey)
    ) {
      setVocabList((prev) =>
        prev.map((v) =>
          normalizeVocabTermKey(v.word) === wordKey
            ? {
                ...v,
                isTested: nextSrs.isTested,
                intervalDays: nextSrs.intervalDays,
                nextReviewAt: nextSrs.nextReviewAt,
                srsUpdatedAt: nextSrs.srsUpdatedAt,
              }
            : v
        )
      );
    }
    if (candidate.source === 'builtin' || candidate.tags.includes('ngsl') || candidate.tags.includes('toeic')) {
      setBuiltinSrs((prev) => ({
        ...prev,
        [wordKey]: nextSrs,
      }));
    }
  };

  const handleRecordListeningAnswer = (
    candidate: QuizCandidate,
    _isKnown: boolean,
    nextListening: ListeningSrsRecord
  ) => {
    const wordKey = normalizeVocabTermKey(candidate.key || candidate.word);
    if (
      candidate.source === 'user' ||
      vocabList.some((v) => normalizeVocabTermKey(v.word) === wordKey)
    ) {
      setVocabList((prev) =>
        prev.map((v) =>
          normalizeVocabTermKey(v.word) === wordKey
            ? {
                ...v,
                listening_stage: nextListening.listening_stage,
                listening_next_review_at: nextListening.listening_next_review_at,
                listening_updated_at: nextListening.listening_updated_at,
              }
            : v
        )
      );
    }
    if (candidate.source === 'builtin' || candidate.tags.includes('ngsl') || candidate.tags.includes('toeic')) {
      setBuiltinListeningSrs((prev) => ({
        ...prev,
        [wordKey]: nextListening,
      }));
    }
  };

  const savePracticeWordToUserVocab = (candidate: QuizCandidate, nextSrs?: SrsRecord) => {
    const cleanWord = candidate.word.trim().replace(/\s+/g, ' ').toLowerCase();
    const wordKey = normalizeVocabTermKey(cleanWord);
    if (!cleanWord) return;
    if (vocabList.some((v) => normalizeVocabTermKey(v.word) === wordKey)) {
      showToast('此單字已在自建生字庫中');
      return;
    }
    const existingBuiltinSrs = builtinSrs[wordKey];
    const existingListeningSrs = builtinListeningSrs[wordKey];
    const listeningStage = candidate.listening_stage ?? existingListeningSrs?.listening_stage;
    const listeningNextReviewAt =
      candidate.listening_next_review_at ?? existingListeningSrs?.listening_next_review_at;
    const listeningUpdatedAt =
      candidate.listening_updated_at ?? existingListeningSrs?.listening_updated_at;
    const newItem: VocabItem = {
      id: `v-${Date.now()}`,
      word: cleanWord,
      phonetic: candidate.phonetic || '/.../',
      meaning: candidate.meaning,
      sentenceEn: candidate.sentenceEn,
      sentenceZh: candidate.sentenceZh,
      seenCount: 1,
      isTested: nextSrs?.isTested ?? existingBuiltinSrs?.isTested ?? candidate.isTested,
      intervalDays: nextSrs?.intervalDays ?? existingBuiltinSrs?.intervalDays ?? candidate.intervalDays,
      nextReviewAt: nextSrs?.nextReviewAt ?? existingBuiltinSrs?.nextReviewAt ?? candidate.nextReviewAt,
      srsUpdatedAt: nextSrs?.srsUpdatedAt ?? existingBuiltinSrs?.srsUpdatedAt,
      ...(listeningStage !== undefined ? { listening_stage: listeningStage } : {}),
      ...(listeningNextReviewAt !== undefined
        ? { listening_next_review_at: listeningNextReviewAt }
        : {}),
      ...(listeningUpdatedAt !== undefined
        ? { listening_updated_at: listeningUpdatedAt }
        : {}),
    };
    const nextVocab = [newItem, ...vocabList];
    setVocabList(nextVocab);
    if (authSession && loadedScopeRef.current === currentScope) {
      try {
        localStorage.setItem(scopedStorageKey(currentScope, 'vocab'), JSON.stringify(nextVocab));
        const delKey = scopedStorageKey(currentScope, 'deleted_vocab');
        const delRaw = localStorage.getItem(delKey);
        const delSet = new Set<string>(delRaw ? JSON.parse(delRaw) : []);
        if (delSet.delete(cleanWord)) {
          localStorage.setItem(delKey, JSON.stringify(Array.from(delSet)));
        }
      } catch {}
    }
    pushStateToServer({
      articles,
      vocabList: nextVocab,
      capturedIds,
      userNotes,
      geminiKey,
    });
    showToast(`✅ 已收入自建生字庫：${cleanWord}`);
  };

  const addSelectedToVocab = () => {
    if (!selectedWord) return;
    const cleanWord = normalizeVocabWord(selectedWord.word) || selectedWord.word.trim().toLowerCase();
    if (vocabList.some((v) => v.word.toLowerCase() === cleanWord)) {
      showToast('此單字已在生字庫中');
      closeWordLookup();
      return;
    }
    const newItem: VocabItem = {
      id: `v-${Date.now()}`,
      word: cleanWord,
      phonetic: selectedWord.phonetic === '查詢中...' ? '/.../' : selectedWord.phonetic,
      meaning: cleanPendingVocabMeaning(selectedWord.meaning),
      sentenceEn: selectedWord.sentenceEn,
      sentenceZh: selectedWord.sentenceZh,
      seenCount: 1,
    };
    const nextVocab = [newItem, ...vocabList];
    setVocabList(nextVocab);
    if (authSession && loadedScopeRef.current === currentScope) {
      try {
        localStorage.setItem(scopedStorageKey(currentScope, 'vocab'), JSON.stringify(nextVocab));
        const delKey = scopedStorageKey(currentScope, 'deleted_vocab');
        const delRaw = localStorage.getItem(delKey);
        const delSet = new Set<string>(delRaw ? JSON.parse(delRaw) : []);
        if (delSet.delete(cleanWord)) {
          localStorage.setItem(delKey, JSON.stringify(Array.from(delSet)));
        }
      } catch {}
    }
    pushStateToServer({
      articles,
      vocabList: nextVocab,
      capturedIds,
      userNotes,
      geminiKey,
    });
    showToast(`✅ 已加入並同步生字：${cleanWord}`);
    closeWordLookup();
  };

  const removeFromVocab = (id: string, word: string) => {
    const cleanWord = word.trim().toLowerCase();
    const nextVocab = vocabList.filter((item) => item.id !== id && item.word.trim().toLowerCase() !== cleanWord);
    setVocabList(nextVocab);
    if (authSession && loadedScopeRef.current === currentScope) {
      try {
        localStorage.setItem(scopedStorageKey(currentScope, 'vocab'), JSON.stringify(nextVocab));
        const delKey = scopedStorageKey(currentScope, 'deleted_vocab');
        const delRaw = localStorage.getItem(delKey);
        const delSet = new Set<string>(delRaw ? JSON.parse(delRaw) : []);
        if (cleanWord) delSet.add(cleanWord);
        localStorage.setItem(delKey, JSON.stringify(Array.from(delSet)));
      } catch {}
    }
    pushStateToServer({
      articles,
      vocabList: nextVocab,
      capturedIds,
      userNotes,
      geminiKey,
    });
    showToast(`🗑️ 已移出生字庫：${word}`);
  };

  const splitEnglishSentences = (rawEnglishContent: string): string[] => {
    const cleanBlocks = rawEnglishContent
      .replace(/\b(Mr|Mrs|Ms|Dr|Prof|St|U\.S|U\.K|etc|vs)\./gi, '$1__DOT__')
      .split(/\n+/)
      .flatMap((para) => para.split(/(?<=[.!?]["”']?)\s+(?=[A-Z“"'])/))
      .map((s) => s.replace(/__DOT__/g, '.').trim())
      .filter((s) => s.length > 15);
    return cleanBlocks.length > 0 ? cleanBlocks : [rawEnglishContent];
  };

  const streamTranslateArticle = async (articleId: string, sentences: { id: string; en: string; zh: string }[]) => {
    const cleanKey = geminiKey.trim();
    if (!cleanKey) {
      showToast('⚠️ 請先在右上角設定填入 Gemini API Key');
      return;
    }

    translationControllersRef.current.get(articleId)?.abort();
    const runController = new AbortController();
    translationControllersRef.current.set(articleId, runController);
    activeTranslationIdsRef.current.add(articleId);

    showToast('✨ AI 正在逐段直譯與在地化潤飾...');

    const pauseWithAbort = (ms: number) =>
      new Promise<void>((resolve) => {
        if (runController.signal.aborted) {
          resolve();
          return;
        }
        const timer = setTimeout(() => {
          runController.signal.removeEventListener('abort', onAbort);
          resolve();
        }, ms);
        const onAbort = () => {
          clearTimeout(timer);
          resolve();
        };
        runController.signal.addEventListener('abort', onAbort, { once: true });
      });

    const runGeminiBatch = async (
      batchIndices: number[],
      includeHeader: boolean,
      notifyFallback?: () => void
    ) => {
      if (batchIndices.length === 0) {
        return {
          parsed: null,
          aborted: false,
          authError: false,
          rateLimited: false,
          serviceUnavailable: false,
        };
      }

      const prompt = buildTranslationBatchPrompt(
        batchIndices.map((idx) => sentences[idx]),
        includeHeader
      );

      let sawRateLimit = false;
      let sawServiceUnavailable = false;
      let sawAuthError = false;
      let nonAuthFailure = false;

      const candidateModels = getOrderedModelsByHealth(
        GEMINI_MODELS,
        modelCooldownUntilRef.current
      );

      for (let mIdx = 0; mIdx < candidateModels.length; mIdx++) {
        const model = candidateModels[mIdx];
        if (runController.signal.aborted) {
          return {
            parsed: null,
            aborted: true,
            authError: false,
            rateLimited: sawRateLimit,
            serviceUnavailable: sawServiceUnavailable,
          };
        }
        try {
          const aiRes = await fetchWithTimeout(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(cleanKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
              signal: runController.signal,
            },
            15000
          );

          if (runController.signal.aborted) {
            return {
              parsed: null,
              aborted: true,
              authError: false,
              rateLimited: sawRateLimit,
              serviceUnavailable: sawServiceUnavailable,
            };
          }

          if (!aiRes.ok) {
            const errBody = await aiRes.text().catch(() => '');
            if (aiRes.status === 429) {
              sawRateLimit = true;
              nonAuthFailure = true;
              modelCooldownUntilRef.current.set(model, Date.now() + MODEL_COOLDOWN_MS);
              if (mIdx + 1 < candidateModels.length) notifyFallback?.();
            } else if (aiRes.status === 500 || aiRes.status === 502 || aiRes.status === 503 || aiRes.status === 504) {
              sawServiceUnavailable = true;
              nonAuthFailure = true;
              modelCooldownUntilRef.current.set(model, Date.now() + MODEL_COOLDOWN_MS);
              if (mIdx + 1 < candidateModels.length) notifyFallback?.();
            } else if (
              aiRes.status === 401 ||
              aiRes.status === 403 ||
              (aiRes.status === 400 && /API_KEY_INVALID|API key not valid/i.test(errBody))
            ) {
              sawAuthError = true;
            } else {
              nonAuthFailure = true;
            }
            continue;
          }

          const aiData = await aiRes.json();
          const outText = aiData?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          if (!outText.trim()) {
            nonAuthFailure = true;
            continue;
          }

          const parsed = parseTranslationBatchResponse(
            outText,
            batchIndices,
            sentences,
            includeHeader
          );

          if (parsed.translations.size > 0 || (includeHeader && (parsed.meta.title || parsed.meta.summary))) {
            setArticles((prev) =>
              prev.map((a) => {
                if (a.id !== articleId) return a;
                return {
                  ...a,
                  title: parsed.meta.title || a.title,
                  summary: parsed.meta.summary || a.summary,
                  keywords:
                    parsed.meta.keywords && parsed.meta.keywords.length > 0
                      ? parsed.meta.keywords
                      : a.keywords,
                  sentences: a.sentences.map((s, idx) =>
                    parsed.translations.has(idx) ? { ...s, zh: parsed.translations.get(idx)! } : s
                  ),
                };
              })
            );
            if (parsed.translations.size > 0) {
              modelCooldownUntilRef.current.delete(model);
              return {
                parsed,
                aborted: false,
                authError: false,
                rateLimited: false,
                serviceUnavailable: false,
              };
            }
          }

          nonAuthFailure = true;
        } catch {
          if (runController.signal.aborted) {
            return {
              parsed: null,
              aborted: true,
              authError: false,
              rateLimited: sawRateLimit,
              serviceUnavailable: sawServiceUnavailable,
            };
          }
          sawServiceUnavailable = true;
          nonAuthFailure = true;
          modelCooldownUntilRef.current.set(model, Date.now() + MODEL_COOLDOWN_MS);
          if (mIdx + 1 < candidateModels.length) notifyFallback?.();
          // 單一模型逾時或錯誤則立即切換下一個備援模型
        }
      }

      return {
        parsed: null,
        aborted: runController.signal.aborted,
        authError: sawAuthError && !nonAuthFailure,
        rateLimited: sawRateLimit,
        serviceUnavailable: sawServiceUnavailable,
      };
    };

    const translatedIndices = new Set<number>();
    for (let i = 0; i < sentences.length; i++) {
      if (isUsableTranslation(sentences[i].zh, sentences[i].en)) {
        translatedIndices.add(i);
      }
    }

    let anyAuthError = false;
    let anyRateLimit = false;
    let anyServiceUnavailable = false;
    let fallbackNotified = false;
    const notifyFallbackOnce = () => {
      if (fallbackNotified) return;
      fallbackNotified = true;
      showToast('⚠️ 模型暫時忙碌，自動切換備援模型...');
    };
    const skipSecondPassIndices = new Set<number>();

    try {
      // Pass 1：每批最多 15 句（固定送局部編號 1..N），單批失敗不中斷後面批次
      for (let start = 0; start < sentences.length; start += TRANSLATE_CHUNK_SIZE) {
        if (runController.signal.aborted) return;

        const end = Math.min(start + TRANSLATE_CHUNK_SIZE, sentences.length);
        const batchIndices: number[] = [];
        for (let idx = start; idx < end; idx++) {
          if (!translatedIndices.has(idx)) batchIndices.push(idx);
        }
        if (batchIndices.length === 0) continue;

        const isFirstChunk = start === 0;
        const outcome = await runGeminiBatch(batchIndices, isFirstChunk, notifyFallbackOnce);
        if (outcome.aborted || runController.signal.aborted) return;

        if (outcome.authError) {
          anyAuthError = true;
          if (translatedIndices.size === 0) break;
        }
        if (outcome.rateLimited) {
          anyRateLimit = true;
        }
        if (outcome.serviceUnavailable) {
          anyServiceUnavailable = true;
        }

        if (outcome.parsed) {
          for (const idx of outcome.parsed.translations.keys()) {
            translatedIndices.add(idx);
          }

          const missing = outcome.parsed.missingIndices;
          if (missing.length > 0 && missing.length < batchIndices.length && !runController.signal.aborted) {
            await pauseWithAbort(200);
            if (runController.signal.aborted) return;
            const retryOutcome = await runGeminiBatch(missing, false, notifyFallbackOnce);
            if (retryOutcome.aborted || runController.signal.aborted) return;
            if (retryOutcome.rateLimited) anyRateLimit = true;
            if (retryOutcome.serviceUnavailable) anyServiceUnavailable = true;
            if (retryOutcome.parsed) {
              for (const idx of retryOutcome.parsed.translations.keys()) {
                translatedIndices.add(idx);
              }
            }
          }

          if (end < sentences.length && !runController.signal.aborted) {
            showToast(`✨ 已翻譯 ${translatedIndices.size} / ${sentences.length} 句，繼續處理中...`);
          }
        } else {
          if (batchIndices.length <= TRANSLATE_RETRY_BATCH_SIZE) {
            for (const idx of batchIndices) skipSecondPassIndices.add(idx);
          }
          if (start === 0 && anyRateLimit && translatedIndices.size === 0) {
            // 第一批三個模型皆 429 限流時不再繼續空耗後續額度
            break;
          }
        }

        if (end < sentences.length && !runController.signal.aborted) {
          await pauseWithAbort(200);
        }
      }

      // Pass 2：前文已翻出部分句子代表 Key 可用，針對剩餘較大漏段（> 8 句失敗）改用較小批次補救一次
      if (!runController.signal.aborted && !anyAuthError && translatedIndices.size > 0) {
        const remainingIndices: number[] = [];
        for (let i = 0; i < sentences.length; i++) {
          if (!translatedIndices.has(i) && !skipSecondPassIndices.has(i)) {
            remainingIndices.push(i);
          }
        }
        for (let pos = 0; pos < remainingIndices.length; pos += TRANSLATE_RETRY_BATCH_SIZE) {
          if (runController.signal.aborted) return;
          const subBatch = remainingIndices.slice(pos, pos + TRANSLATE_RETRY_BATCH_SIZE);
          await pauseWithAbort(200);
          if (runController.signal.aborted) return;
          const recoveryOutcome = await runGeminiBatch(subBatch, false, notifyFallbackOnce);
          if (recoveryOutcome.aborted || runController.signal.aborted) return;
          if (recoveryOutcome.rateLimited) anyRateLimit = true;
          if (recoveryOutcome.serviceUnavailable) anyServiceUnavailable = true;
          if (recoveryOutcome.parsed) {
            for (const idx of recoveryOutcome.parsed.translations.keys()) {
              translatedIndices.add(idx);
            }
          }
        }
      }

      if (!runController.signal.aborted) {
        showToast(
          formatTranslationToast(translatedIndices.size, sentences.length, {
            authError: anyAuthError,
            rateLimited: anyRateLimit,
            serviceUnavailable: anyServiceUnavailable,
          })
        );
      }
    } finally {
      activeTranslationIdsRef.current.delete(articleId);
      if (translationControllersRef.current.get(articleId) === runController) {
        translationControllersRef.current.delete(articleId);
      }
    }
  };

  const processAndAddArticle = async (
    rawTitle: string,
    rawEnglishContent: string,
    shouldSimplify = false,
    sourceUrl?: string,
    topic: TopicCategory = '國際',
    publishedAt?: number
  ) => {
    const cleanKey = geminiKey.trim();
    const nowTs = Date.now();

    if (cleanKey && shouldSimplify) {
      const prompt = `請將以下英文文章改寫為 Easy 等級（約 2500-3500 單字等級、句型清晰易懂）、自然流暢且保留故事趣味的英文版本，並逐句切分翻譯。回傳純 JSON：{"title":"台灣繁中標題","titleEn":"英文標題","summary":"一句話核心","keywords":["詞1","詞2"],"sentences":[{"en":"英文","zh":"台灣繁中"}]}\n內容：\n${rawEnglishContent}`;
      for (const model of GEMINI_MODELS) {
        try {
          const res = await fetchWithTimeout(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(cleanKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { responseMimeType: 'application/json' },
              }),
            },
            20000
          );
          if (!res.ok) continue;
          const data = await res.json();
          const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          const jsonMatch = rawText.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]);
            const sents = (parsed.sentences || []).map((s: any, idx: number) => ({
              id: `ai-${nowTs}-${idx}`,
              en: s.en,
              zh: cleanZhPrefix(s.zh),
            }));
            return {
              id: `art-${nowTs}`,
              title: rawTitle || parsed.title || 'AI 雙語文章',
              titleEn: parsed.titleEn || rawTitle || 'AI Bilingual Article',
              sourceUrl,
              topic,
              duration: `${Math.max(1, Math.ceil((sents.length || 4) / 4))} 分鐘`,
              level: calcDifficultyFromSentences(sents, true),
              isStarred: false,
              expiresInDays: 7,
              createdAt: nowTs,
              publishedAt,
              summary: parsed.summary || '',
              keywords: parsed.keywords || ['reading'],
              sentences: sents,
            } as Article;
          }
        } catch {
          // 換下一個模型
        }
      }
    }

    const rawSentences = splitEnglishSentences(rawEnglishContent);
    const articleId = `art-${nowTs}`;
    const fallbackTitle = rawTitle || rawSentences[0]?.slice(0, 52) || '英文精選文章';
    const sentenceObjs = rawSentences.map((en, idx) => ({
      id: `c-${articleId}-${idx}`,
      en,
      zh: '⏳ 翻譯準備中...',
    }));
    const computedLevel = calcDifficultyFromSentences(sentenceObjs, shouldSimplify);

    setTimeout(() => {
      streamTranslateArticle(articleId, sentenceObjs);
    }, 80);

    return {
      id: articleId,
      title: fallbackTitle,
      titleEn: fallbackTitle,
      sourceUrl,
      topic,
      duration: `${Math.max(1, Math.ceil(rawSentences.length / 4))} 分鐘`,
      level: computedLevel,
      isStarred: false,
      expiresInDays: 7,
      createdAt: nowTs,
      publishedAt,
      summary: rawSentences[0] || '',
      keywords: [topic, 'english'],
      sentences: sentenceObjs,
    } as Article;
  };

  const tryFetchSingleFeedArticle = async (
    feed: FeedSource
  ): Promise<
    | { ok: true }
    | { ok: false; reason: 'no_new' | 'feed_error'; detail: string }
  > => {
    const res = await fetchWithTimeout(`/api/news?url=${encodeURIComponent(feed.url)}`, {}, 10000);
    const data = await res.json();

    const feedItems: any[] =
      data.ok && Array.isArray(data.items) ? filterFeedItems(feed.url, data.items) : [];
    if (feedItems.length === 0) {
      return { ok: false, reason: 'feed_error', detail: data.error || '請稍後再試' };
    }

    const textArticles = feedItems.filter(
      (it: any) => !/\/(videos?|av|live|sounds|podcasts?|gallery)\//i.test(it.link)
    );
    const candidates = textArticles.length > 0 ? textArticles : feedItems;

    const sevenDaysAgo = Date.now() - 7 * 86_400_000;
    const recentTitles = [
      ...articles.map((a) => a.titleEn || a.title),
      ...fetchedHistory.filter((h) => h.fetchedAt >= sevenDaysAgo).map((h) => h.title),
    ].filter(Boolean);

    let chosenItem: any = null;
    let fullEnglishText = '';
    let skippedDup = 0;
    let skippedTopic = 0;
    let skippedQuality = 0;

    for (const item of candidates) {
      if (isAlreadySeenArticle(item, articles, fetchedHistory)) {
        skippedDup++;
        continue;
      }
      if (isSimilarTopicTitle(item.title || '', recentTitles)) {
        skippedTopic++;
        continue;
      }
      try {
        const artRes = await fetchWithTimeout(
          `/api/article?url=${encodeURIComponent(item.link)}`,
          {},
          10000
        );
        if (artRes.ok) {
          const artData = await artRes.json();
          if (artData.ok && Array.isArray(artData.paragraphs) && artData.paragraphs.length > 0) {
            const bodySentences = artData.paragraphs.flatMap((p: string) => splitEnglishSentences(p));
            const quality = validateArticleQuality(bodySentences);
            if (quality.ok) {
              chosenItem = item;
              fullEnglishText = quality.wasClipped
                ? `${item.title}.\n\n${quality.clippedSentences.join(' ')}`
                : `${item.title}.\n\n${artData.paragraphs.join('\n\n')}`;
              break;
            }
          }
        }
      } catch {
        // 換下一篇檢查
      }
      skippedQuality++;
    }

    if (!chosenItem) {
      return {
        ok: false,
        reason: 'no_new',
        detail: `略過 ${skippedDup} 篇已讀、${skippedTopic} 篇相似題材、${skippedQuality} 篇非完整正文`,
      };
    }

    const articleSourceUrl: string = chosenItem.link || feed.url;
    const newArt = await processAndAddArticle(
      chosenItem.title,
      fullEnglishText,
      false,
      articleSourceUrl,
      feed.topic,
      typeof chosenItem.publishedAt === 'number' ? chosenItem.publishedAt : undefined
    );
    setArticles((prev) => sortArticles([newArt, ...prev], 'newest'));
    setFetchedHistory((prev) =>
      recordFetchedHistory(prev, { url: articleSourceUrl, title: chosenItem.title })
    );
    setCurrentArticleId(newArt.id);
    setCurrentIndex(0);
    setShowFeedModal(false);
    setActiveTab('player');
    showToast(`🌐 已載入【${feed.topic} · ${newArt.level}】（共 ${newArt.sentences.length} 句）`);
    return { ok: true };
  };

  const handleFetchFromWeb = async (feed: FeedSource) => {
    setFetchingFeedUrl(feed.url);
    try {
      showToast(`📡 正在抓取【${feed.topic} · ${feed.name}】...`);
      const result = await tryFetchSingleFeedArticle(feed);
      if (!result.ok) {
        if (result.reason === 'no_new') {
          showToast(`⚠️ 此來源暫無可抓的新文章（${result.detail}）`);
        } else {
          showToast(`⚠️ 無法取得該頻道內容（${result.detail}）`);
        }
      }
    } catch {
      showToast('⚠️ 抓取發生異常，請確認伺服器是否正在運行');
    } finally {
      setFetchingFeedUrl(null);
    }
  };

  const handleFetchRandomFeed = async (candidates: readonly FeedSource[]) => {
    if (candidates.length === 0 || fetchingFeedUrl !== null) return;
    const shuffled = pickShuffledFeeds(candidates).slice(0, 6);
    setIsRandomFetching(true);
    try {
      for (const feed of shuffled) {
        setFetchingFeedUrl(feed.url);
        showToast(`🎲 隨機挑選中：【${feed.topic} · ${feed.name}】...`);
        try {
          const result = await tryFetchSingleFeedArticle(feed);
          if (result.ok) return;
        } catch {
          // 嘗試下一個候選來源
        }
      }
      showToast('⚠️ 目前篩選條件下的來源暫無可抓的新文章，可切換分類或難度再試');
    } finally {
      setFetchingFeedUrl(null);
      setIsRandomFetching(false);
    }
  };

  const handleImportArticle = async () => {
    const rawInput = importText.trim();
    if (!rawInput) return;
    setIsImportingAI(true);
    try {
      let contentToProcess = rawInput;
      let detectedUrl: string | undefined = undefined;

      if (/^https?:\/\/\S+$/i.test(rawInput)) {
        detectedUrl = rawInput;
        showToast('🌐 偵測到網址，正在擷取網頁完整長文...');
        const artRes = await fetchWithTimeout(`/api/article?url=${encodeURIComponent(rawInput)}`, {}, 12000);
        const artData = await artRes.json();
        if (artData.ok && Array.isArray(artData.paragraphs) && artData.paragraphs.length > 0) {
          const bodySentences = artData.paragraphs.flatMap((p: string) => splitEnglishSentences(p));
          const quality = validateArticleQuality(bodySentences);
          if (!quality.ok && quality.reason === 'cloze_or_exercise') {
            showToast('⚠️ 該網址內容多為練習題或克漏字，請改貼純文章文字');
            setIsImportingAI(false);
            return;
          }
          contentToProcess = quality.wasClipped
            ? quality.clippedSentences.join(' ')
            : artData.paragraphs.join('\n\n');
        } else {
          showToast('⚠️ 無法從該網址擷取正文，請直接貼上文章文字');
          setIsImportingAI(false);
          return;
        }
      }

      const newArt = await processAndAddArticle(
        importTitle.trim(),
        contentToProcess,
        simplifyLevel,
        detectedUrl,
        importTopic
      );
      newArt.isStarred = true;
      setArticles((prev) => sortArticles([newArt, ...prev], 'newest'));
      if (detectedUrl) {
        setFetchedHistory((prev) =>
          recordFetchedHistory(prev, { url: detectedUrl, title: newArt.titleEn || newArt.title })
        );
      }
      setCurrentArticleId(newArt.id);
      setCurrentIndex(0);
      setImportTitle('');
      setImportText('');
      setShowImportModal(false);
      setActiveTab('player');
      showToast(`✨ 已建立【${importTopic} · ${newArt.level}】（共 ${newArt.sentences.length} 句）！`);
    } catch {
      showToast('匯入時發生錯誤');
    }
    setIsImportingAI(false);
  };

  const startShadowing = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      showToast('目前瀏覽器不支援語音辨識（建議使用 Edge 或 Chrome）');
      return;
    }

    setIsPlaying(false);
    window.speechSynthesis.cancel();
    setShadowingResult(null);

    const recognition = new SpeechRecognition();
    recognition.lang = 'en-US';
    recognition.interimResults = false;

    setIsShadowing(true);
    recognition.onresult = (event: any) => {
      const spoken: string = event.results[0][0].transcript;
      const targetWords = currentSentence.en
        .toLowerCase()
        .replace(/[^a-z\s]/g, '')
        .split(/\s+/)
        .filter(Boolean);
      const spokenWords = spoken
        .toLowerCase()
        .replace(/[^a-z\s]/g, '')
        .split(/\s+/)
        .filter(Boolean);

      const missed = targetWords.filter((w) => !spokenWords.includes(w));
      const matchedCount = targetWords.length - missed.length;
      const score = Math.max(40, Math.min(100, Math.round((matchedCount / Math.max(1, targetWords.length)) * 100)));

      setShadowingResult({ score, spoken, missedWords: missed });
    };
    recognition.onerror = () => showToast('未偵測到英文語音，請再試一次');
    recognition.onend = () => setIsShadowing(false);
    recognition.start();
  };

  const handleVoiceNote = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      showToast('目前瀏覽器不支援語音輸入，請直接打字');
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = 'zh-TW';
    recognition.interimResults = false;

    setIsRecordingNote(true);
    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      setUserNotes((prev) => ({
        ...prev,
        [currentArticle.id]: (prev[currentArticle.id] ? prev[currentArticle.id] + ' ' : '') + transcript,
      }));
      showToast('🎙️ 已轉成文字並填入筆記');
    };
    recognition.onerror = () => showToast('語音辨識未偵測到聲音');
    recognition.onend = () => setIsRecordingNote(false);
    recognition.start();
  };

  const copyNotionMarkdown = () => {
    const artTopic = inferTopicFromArticle(currentArticle);
    const md = buildNotionMarkdown({
      article: currentArticle,
      noteText: userNotes[currentArticle.id] || '',
      capturedIds,
      quizAnswers: quizAnswers[currentArticle.id] || {},
      topic: artTopic,
    });
    navigator.clipboard.writeText(md);
    showToast('📋 已複製 Notion 筆記格式！');
  };

  const loadHtml2Pdf = (): Promise<any> =>
    new Promise((resolve, reject) => {
      if ((window as any).html2pdf) {
        resolve((window as any).html2pdf);
        return;
      }
      const existing = document.querySelector('script[data-hydrogen-html2pdf="1"]') as HTMLScriptElement | null;
      if (existing) {
        existing.addEventListener('load', () => resolve((window as any).html2pdf), { once: true });
        existing.addEventListener('error', () => reject(new Error('無法載入 PDF 產生器')), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.dataset.hydrogenHtml2pdf = '1';
      script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
      script.onload = () => resolve((window as any).html2pdf);
      script.onerror = () => reject(new Error('無法載入 PDF 產生器'));
      document.head.appendChild(script);
    });

  const exportHtmlDocumentToPdf = async (
    bodyHtml: string,
    safeFilename: string,
    fallbackPrintTitle: string
  ) => {
    if (isExportingPdf) return;
    setIsPlaying(false);
    try { window.speechSynthesis.cancel(); } catch {}

    setIsExportingPdf(true);

    try {
      const html2pdf = await loadHtml2Pdf();
      const measureHost = document.createElement('div');
      measureHost.style.cssText =
        'position:absolute;left:0;top:0;width:718px;visibility:hidden;pointer-events:none;z-index:-1;-webkit-text-size-adjust:100%;text-size-adjust:100%;';
      const container = document.createElement('div');
      container.id = 'hydrogen-pdf-export-root';
      container.style.cssText =
        'width:718px;background:#ffffff;color:#18181b;padding:20px 24px;box-sizing:border-box;font-family:"Noto Sans TC","Microsoft JhengHei",-apple-system,BlinkMacSystemFont,sans-serif;line-height:1.65;-webkit-text-size-adjust:100%;text-size-adjust:100%;';
      container.innerHTML = bodyHtml;
      measureHost.appendChild(container);
      document.body.appendChild(measureHost);

      const measuredHeight = Math.max(
        container.scrollHeight,
        Math.ceil(container.getBoundingClientRect().height),
        200
      );

      const blockNodes = Array.from(container.children) as HTMLElement[];
      const blockHeights = blockNodes.map((el) => {
        const st = window.getComputedStyle(el);
        const mt = parseFloat(st.marginTop || '0') || 0;
        const mb = parseFloat(st.marginBottom || '0') || 0;
        return Math.ceil(el.getBoundingClientRect().height + mt + mb);
      });
      measureHost.remove();

      const buildHtml2PdfOptions = (widthPx: number, heightPx: number, scaleVal: number) => ({
        margin: [10, 10, 10, 10],
        filename: safeFilename,
        image: { type: 'jpeg', quality: 0.94 },
        pagebreak: { mode: ['css', 'legacy'] },
        html2canvas: {
          scale: scaleVal,
          useCORS: true,
          backgroundColor: '#ffffff',
          width: widthPx,
          height: heightPx,
          windowWidth: widthPx,
          windowHeight: heightPx,
          x: 0,
          y: 0,
          scrollX: 0,
          scrollY: 0,
          onclone: (clonedDoc: Document) => {
            clonedDoc.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => node.remove());
            const clonedAppRoot = clonedDoc.getElementById('root');
            if (clonedAppRoot) clonedAppRoot.style.display = 'none';
            clonedDoc.documentElement.style.cssText =
              `background:#ffffff;margin:0;padding:0;width:${widthPx}px;height:${heightPx}px;overflow:visible;-webkit-text-size-adjust:100%;text-size-adjust:100%;`;
            clonedDoc.body.style.cssText =
              `background:#ffffff;margin:0;padding:0;width:${widthPx}px;height:${heightPx}px;overflow:visible;-webkit-text-size-adjust:100%;text-size-adjust:100%;`;
            const overlay = clonedDoc.querySelector('.html2pdf__overlay') as HTMLElement | null;
            if (overlay) {
              overlay.style.cssText =
                `position:static;left:0;top:0;opacity:1;width:${widthPx}px;height:${heightPx}px;overflow:visible;margin:0;padding:0;background:#ffffff;`;
            }
            const box = clonedDoc.querySelector('.html2pdf__container') as HTMLElement | null;
            if (box) {
              box.style.cssText =
                `position:static;left:0;top:0;width:${widthPx}px;height:${heightPx}px;overflow:visible;margin:0;padding:0;background:#ffffff;`;
            }
          },
        },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
      });

      let pdfBlob: Blob;
      const contentHeight = measuredHeight + 16;

      if (contentHeight <= 3200 || blockNodes.length <= 1) {
        const safeScale = Math.max(0.75, Math.min(1.5, 3800 / contentHeight));
        const worker = html2pdf()
          .set(buildHtml2PdfOptions(718, contentHeight, safeScale))
          .from(container);
        pdfBlob = await worker.outputPdf('blob');
      } else {
        // 長文分塊渲染，避免 iOS Safari 單張 canvas 超過 4096px 產生整頁空白
        const chunkGroups: { html: string; heightPx: number }[] = [];
        let curHtmlParts: string[] = [];
        let curHeight = 48;
        const maxChunkPx = 2300;

        for (let i = 0; i < blockNodes.length; i += 1) {
          const h = Math.max(24, blockHeights[i] || 60);
          if (curHtmlParts.length > 0 && curHeight + h > maxChunkPx) {
            chunkGroups.push({ html: curHtmlParts.join(''), heightPx: curHeight + 24 });
            curHtmlParts = [];
            curHeight = 48;
          }
          curHtmlParts.push(blockNodes[i].outerHTML);
          curHeight += h;
        }
        if (curHtmlParts.length > 0) {
          chunkGroups.push({ html: curHtmlParts.join(''), heightPx: curHeight + 24 });
        }

        const makeChunkNode = (html: string) => {
          const el = document.createElement('div');
          el.style.cssText =
            'width:718px;background:#ffffff;color:#18181b;padding:16px 24px;box-sizing:border-box;font-family:"Noto Sans TC","Microsoft JhengHei",-apple-system,BlinkMacSystemFont,sans-serif;line-height:1.65;-webkit-text-size-adjust:100%;text-size-adjust:100%;';
          el.innerHTML = html;
          return el;
        };

        const firstChunk = chunkGroups[0];
        const baseDoc = await html2pdf()
          .set(buildHtml2PdfOptions(718, firstChunk.heightPx, 1.25))
          .from(makeChunkNode(firstChunk.html))
          .toPdf()
          .get('pdf');

        const marginMm = 10;
        const pageW = baseDoc.internal.pageSize.getWidth() - marginMm * 2;
        const pageH = baseDoc.internal.pageSize.getHeight() - marginMm * 2;

        for (let cIdx = 1; cIdx < chunkGroups.length; cIdx += 1) {
          const chunk = chunkGroups[cIdx];
          const canvas: HTMLCanvasElement = await html2pdf()
            .set(buildHtml2PdfOptions(718, chunk.heightPx, 1.25))
            .from(makeChunkNode(chunk.html))
            .toCanvas()
            .get('canvas');

          const pagePxH = Math.max(100, Math.floor((canvas.width * pageH) / pageW));
          let yOffset = 0;
          while (yOffset < canvas.height) {
            const sliceH = Math.min(pagePxH, canvas.height - yOffset);
            const pageCanvas = document.createElement('canvas');
            pageCanvas.width = canvas.width;
            pageCanvas.height = sliceH;
            const ctx = pageCanvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
              ctx.drawImage(canvas, 0, yOffset, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
            }
            const sliceMmH = (sliceH * pageW) / canvas.width;
            baseDoc.addPage();
            baseDoc.addImage(
              pageCanvas.toDataURL('image/jpeg', 0.94),
              'JPEG',
              marginMm,
              marginMm,
              pageW,
              sliceMmH
            );
            yOffset += sliceH;
          }
        }
        pdfBlob = baseDoc.output('blob');
      }

      if (!pdfBlob || pdfBlob.size === 0) {
        throw new Error('Generated empty PDF blob');
      }

      const pdfFile = new File([pdfBlob], safeFilename, { type: 'application/pdf' });
      const isMobileDevice = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      let shared = false;
      if (isMobileDevice && navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
        try {
          await navigator.share({
            files: [pdfFile],
          });
          shared = true;
        } catch (shareErr: any) {
          if (shareErr?.name === 'AbortError') {
            shared = true;
          }
        }
      }

      if (!shared) {
        const url = URL.createObjectURL(pdfBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = safeFilename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        showToast(`📄 已匯出 ${safeFilename}`);
      }
    } catch {
      const printWin = window.open('', '_blank', 'width=860,height=900');
      if (!printWin) {
        showToast('⚠️ 無法直接產生 PDF，請允許開啟視窗或稍後再試');
        return;
      }
      printWin.document.write(`<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(fallbackPrintTitle)}</title>
  <style>
    @page { size: A4; margin: 16mm 15mm; }
    body { font-family: "Noto Sans TC", "Microsoft JhengHei", -apple-system, sans-serif; color: #18181b; margin: 0; padding: 0; background: #ffffff; }
  </style>
</head>
<body>
  ${bodyHtml}
  <script>
    window.onload = function() {
      setTimeout(function() { window.print(); }, 250);
    };
  </script>
</body>
</html>`);
      printWin.document.close();
    } finally {
      setIsExportingPdf(false);
    }
  };

  const exportToPdf = async () => {
    const artTopic = inferTopicFromArticle(currentArticle);
    const safeFilename = buildPdfFilename(currentArticle.title, currentArticle.titleEn);
    const bodyHtml = buildPdfBodyHtml({
      article: currentArticle,
      noteText: userNotes[currentArticle.id] || '',
      capturedIds,
      vocabWords: vocabList.map((v) => v.word),
      quizAnswers: quizAnswers[currentArticle.id] || {},
      topic: artTopic,
    });
    await exportHtmlDocumentToPdf(
      bodyHtml,
      safeFilename,
      currentArticle.title || 'Freedom English 雙語精讀講義'
    );
  };

  const exportFullTextToPdf = async () => {
    const artTopic = inferTopicFromArticle(currentArticle);
    const mode = resolveFullTextPdfMode(subtitleMode);
    const safeFilename = buildFullTextPdfFilename(
      currentArticle.title,
      currentArticle.titleEn,
      mode
    );
    const bodyHtml = buildFullTextPdfBodyHtml({
      article: currentArticle,
      topic: artTopic,
      mode,
    });
    await exportHtmlDocumentToPdf(
      bodyHtml,
      safeFilename,
      currentArticle.titleEn || currentArticle.title || 'Freedom English 全文'
    );
  };

  const generateComprehensionQuiz = async (article: Article) => {
    const cleanKey = geminiKey.trim();
    if (!cleanKey) {
      showToast('⚠️ 請先在設定填入 Gemini API Key 才能生成測驗');
      setShowSettingsModal(true);
      return;
    }
    setIsGeneratingQuiz(true);
    try {
      const prompt = buildQuizPrompt(article.titleEn || article.title, article.sentences);
      let parsedQuiz: QuizQuestion[] = [];
      for (const model of GEMINI_MODELS) {
        try {
          const res = await fetchWithTimeout(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(cleanKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { responseMimeType: 'application/json' },
              }),
            },
            20000
          );
          if (!res.ok) continue;
          const data = await res.json();
          const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          const candidate = parseQuizResponse(rawText);
          if (candidate.length > 0) {
            parsedQuiz = candidate;
            break;
          }
        } catch {
          // 換下一個模型
        }
      }

      if (parsedQuiz.length > 0) {
        setArticles((prev) =>
          prev.map((a) => (a.id === article.id ? { ...a, quiz: parsedQuiz } : a))
        );
        setQuizAnswers((prev) => {
          const next = { ...prev };
          delete next[article.id];
          return next;
        });
        showToast(`✨ 已生成 ${parsedQuiz.length} 題核心理解測驗！`);
      } else {
        showToast('⚠️ 測驗生成暫時受限，請稍後再試');
      }
    } finally {
      setIsGeneratingQuiz(false);
    }
  };

  const cycleSubtitleMode = () => {
    const order: SubtitleMode[] = ['bilingual', 'en', 'blind'];
    setSubtitleMode(order[(order.indexOf(subtitleMode) + 1) % order.length]);
  };
  const cycleAudioMode = () => {
    const order: AudioMode[] = ['en_only', 'en_zh', 'zh_en'];
    setAudioMode(order[(order.indexOf(audioMode) + 1) % order.length]);
  };

  if (!authSession) {
    return (
      <div className="min-h-[100dvh] bg-zinc-950 text-zinc-100 flex flex-col items-center justify-center p-5 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-[calc(1.25rem+env(safe-area-inset-bottom))] selection:bg-amber-400/30">
        <div className="w-full max-w-md bg-zinc-900/90 border border-zinc-800/90 rounded-3xl p-7 shadow-2xl space-y-6">
          <div className="text-center space-y-2">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-amber-400/15 border border-amber-400/30 text-amber-300 text-2xl font-black tracking-tight mb-1">
              FE
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-50">
              Freedom English
            </h1>
            <p className="text-sm font-medium text-amber-300/90">雙語深度有聲書庫</p>
            <p className="text-sm text-zinc-300 leading-relaxed pt-0.5">
              設定一組專屬帳號與密碼，即可在手機與電腦之間即時同步外媒長文、語境生字庫、閱讀偏好與費曼筆記。
            </p>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium text-zinc-300 block">自訂帳號 ID（英文或數字）</label>
              <input
                type="text"
                value={authUsernameInput}
                onChange={(e) => setAuthUsernameInput(e.target.value)}
                placeholder="例如：yuting"
                autoComplete="username"
                className="w-full px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-800 text-base text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400/70"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-zinc-300 block">通行密碼</label>
              <input
                type="password"
                value={authPasswordInput}
                onChange={(e) => setAuthPasswordInput(e.target.value)}
                placeholder="輸入自訂密碼（首次輸入即自動建立帳號）"
                autoComplete="current-password"
                className="w-full px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-800 text-base text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400/70"
              />
            </div>

            {authErrorMsg && (
              <div className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-300">
                ⚠️ {authErrorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={isAuthSubmitting}
              className="w-full py-3.5 min-h-[48px] rounded-xl bg-amber-400 hover:bg-amber-300 active:scale-[0.99] text-zinc-950 font-bold text-base transition shadow-lg shadow-amber-400/10 disabled:opacity-50 cursor-pointer"
            >
              {isAuthSubmitting ? '正在開啟專屬書庫...' : '進入我的專屬書庫（自動記憶登入）'}
            </button>
          </form>

          <div className="pt-2 border-t border-zinc-800/80 flex flex-col items-center gap-2 text-center">
            <button
              type="button"
              onClick={handleGuestMode}
              className="text-sm text-zinc-300 hover:text-amber-300 transition underline underline-offset-4 cursor-pointer"
            >
              先以訪客模式體驗（免設密碼，僅存於此裝置）
            </button>
            <span className="text-xs text-zinc-400">
              登入一次後系統將自動記住此裝置，無需重複輸入密碼
            </span>
          </div>
        </div>
      </div>
    );
  }

  const subtitleLabel = { bilingual: '中英對照', en: '純英字幕', blind: '盲聽模式' }[subtitleMode];
  const audioLabel = { en_zh: '先英後中', en_only: '純英文', zh_en: '先中後英' }[audioMode];

  const formatHostname = (url: string) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return '來源網頁';
    }
  };

  const renderLyricsArea = () => {
    const lyricsClasses = getLyricsTypographyClasses(readingFontScale);
    return (
      <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-16 sm:py-24 space-y-6 scroll-smooth">
        {subtitleMode === 'blind' ? (
          <div className="flex flex-col items-center justify-center text-center py-12 space-y-4">
            <div className="w-20 h-20 rounded-full bg-amber-500/10 border border-amber-400/30 flex items-center justify-center animate-pulse">
              <Headphones className="w-9 h-9 text-amber-300" />
            </div>
            <p className="text-zinc-200 text-xl font-medium">盲聽專注模式</p>
            <p className="text-zinc-400 text-base">
              第 {currentIndex + 1} / {currentArticle.sentences.length} 句 · 閉上眼睛用耳朵接收語感
            </p>
          </div>
        ) : (
          currentArticle.sentences.map((s, idx) => {
            const isActive = idx === currentIndex;
            return (
              <div
                key={s.id}
                ref={isActive ? activeSentenceRef : null}
                onClick={() => {
                  primeActiveAudioChannels(true);
                  setShadowingResult(null);
                  jumpToSentence(idx, {
                    startPlaying: true,
                    restartFromZero: idx === 0 && !isTrackModePlayingRef.current,
                  });
                }}
                className={`transition-all duration-300 cursor-pointer rounded-2xl p-4 -mx-3.5 ${
                  isActive
                    ? 'opacity-100 bg-zinc-900/70 border border-zinc-800/90'
                    : 'opacity-60 hover:opacity-90'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p
                    className={`leading-relaxed font-medium ${
                      isActive ? lyricsClasses.activeEn : lyricsClasses.inactiveEn
                    }`}
                  >
                    {tokenizeSentence(s.en).map((word, wIdx) => {
                      const cleanLower = cleanToken(word);
                      const isKnownVocab = vocabList.some((v) => v.word === cleanLower);
                      return (
                        <span
                          key={wIdx}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleWordClick(s.en, cleanZhPrefix(s.zh), wIdx, wIdx);
                          }}
                          className={`hover:text-amber-300 hover:underline decoration-amber-400/60 underline-offset-4 mr-1.5 inline-block ${
                            isKnownVocab ? 'bg-amber-400/15 text-amber-200 px-1 rounded' : ''
                          }`}
                        >
                          {word}
                        </span>
                      );
                    })}
                  </p>
                  {isActive && loopMode !== 'off' && (
                    <span
                      className={`text-xs px-2.5 py-0.5 rounded-full shrink-0 font-medium ${
                        loopMode === 'single'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-amber-400/20 text-amber-300'
                      }`}
                    >
                      {loopMode === 'single' ? '🔂 單句循環' : '🔁 整篇循環'}
                    </span>
                  )}
                </div>

                {subtitleMode === 'bilingual' && (
                  <p
                    className={`mt-2.5 leading-relaxed ${
                      isActive ? lyricsClasses.activeZh : lyricsClasses.inactiveZh
                    }`}
                  >
                    {cleanZhPrefix(cleanZhPrefix(s.zh))}
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>
    );
  };

  const renderNotesPanel = () => {
    const quizList = currentArticle.quiz || [];
    const currentAnswers = quizAnswers[currentArticle.id] || {};
    const quizScore = scoreQuiz(quizList, currentAnswers);
    const hasPersonalNote = Boolean((userNotes[currentArticle.id] || '').trim());

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-white">費曼內化筆記</h2>
          <div className="flex items-center gap-1.5">
            <button
              onClick={exportToPdf}
              disabled={isExportingPdf}
              className="flex items-center gap-1.5 text-[13px] bg-amber-400/15 hover:bg-amber-400/25 text-amber-300 border border-amber-400/40 px-3 py-1.5 min-h-[36px] rounded-full transition disabled:opacity-50 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              {isExportingPdf ? '生成中...' : '輸出 PDF'}
            </button>
            <button
              onClick={copyNotionMarkdown}
              className="flex items-center gap-1.5 text-[13px] bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 px-3 py-1.5 min-h-[36px] rounded-full transition cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              Notion
            </button>
          </div>
        </div>

        {/* 上方：可收合 AI 概略骨架（避免做題前先暴雷） */}
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowSkeletonBox((v) => !v)}
            className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-zinc-800/40 transition cursor-pointer"
          >
            <span className="flex items-center gap-1.5 text-sm font-semibold text-amber-300">
              <Sparkles className="w-4 h-4" />
              AI 概略骨架
            </span>
            <span className="flex items-center gap-1 text-xs text-zinc-400">
              {showSkeletonBox ? '收合' : '防暴雷 · 點擊展開'}
              {showSkeletonBox ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </span>
          </button>

          {showSkeletonBox && (
            <div className="px-4 pb-4 pt-2 space-y-3 border-t border-zinc-800/80">
              <p className="text-[15px] text-zinc-200 leading-relaxed">
                <span className="text-zinc-400">一句話核心：</span>
                {currentArticle.summary}
              </p>

              <div className="flex flex-wrap gap-1.5 pt-1">
                {currentArticle.keywords.map((kw) => (
                  <span
                    key={kw}
                    className="text-[13px] px-3 py-1 rounded-full bg-amber-400/15 text-amber-300 border border-amber-400/20"
                  >
                    {kw}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 主體：3-5 題簡單英文核心理解測驗 */}
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <p className="text-base font-semibold text-white">🎯 核心理解測驗 (3–5 題)</p>
              <p className="text-[13px] text-zinc-400 mt-0.5">
                用簡單英文選擇題確認有沒有抓到文章重點
              </p>
            </div>
            {quizList.length > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="text-[13px] px-2.5 py-0.5 rounded-full bg-amber-400/15 text-amber-300 border border-amber-400/30 font-medium">
                  {quizScore.answered}/{quizScore.total} 題 · 答對 {quizScore.correct}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setQuizAnswers((prev) => {
                      const next = { ...prev };
                      delete next[currentArticle.id];
                      return next;
                    })
                  }
                  title="重新作答"
                  className="p-2 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={isGeneratingQuiz}
                  onClick={() => generateComprehensionQuiz(currentArticle)}
                  title="重新生成題目"
                  className="p-2 rounded-full bg-zinc-800 hover:bg-zinc-700 text-amber-300 transition disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${isGeneratingQuiz ? 'animate-spin' : ''}`} />
                </button>
              </div>
            )}
          </div>

          {quizList.length === 0 ? (
            <div className="bg-zinc-950/70 border border-zinc-800/80 rounded-xl p-4 text-center space-y-3">
              <p className="text-sm text-zinc-300 leading-relaxed">
                聽完或讀完這篇後，按一下由 AI 針對文章核心出 3–5 題簡單英文測驗（結果會快取在本篇，不重複扣額度）。
              </p>
              <button
                type="button"
                disabled={isGeneratingQuiz}
                onClick={() => generateComprehensionQuiz(currentArticle)}
                className="w-full py-3 min-h-[44px] rounded-full bg-amber-300 hover:bg-amber-200 text-zinc-950 font-semibold text-sm flex items-center justify-center gap-1.5 transition disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className={`w-4 h-4 ${isGeneratingQuiz ? 'animate-spin' : ''}`} />
                {isGeneratingQuiz ? 'AI 出題中...' : '✨ 生成理解測驗'}
              </button>
            </div>
          ) : (
            <div className="space-y-3.5">
              {quizList.map((q, qIdx) => {
                const picked = currentAnswers[qIdx];
                const isAnswered = typeof picked === 'number';
                return (
                  <div
                    key={qIdx}
                    className="bg-zinc-950/70 border border-zinc-800/80 rounded-xl p-3.5 space-y-2.5"
                  >
                    <p className="text-[15px] font-medium text-zinc-100 leading-relaxed">
                      <span className="text-amber-300 mr-1.5">Q{qIdx + 1}.</span>
                      {q.question}
                    </p>
                    <div className="space-y-2">
                      {q.options.map((opt, oIdx) => {
                        const isPicked = picked === oIdx;
                        const isRight = q.answerIndex === oIdx;
                        let styleClass =
                          'bg-zinc-900 border-zinc-800 text-zinc-200 hover:border-amber-400/50';
                        if (isAnswered) {
                          if (isRight) {
                            styleClass =
                              'bg-emerald-500/15 border-emerald-400/60 text-emerald-200 font-medium';
                          } else if (isPicked) {
                            styleClass = 'bg-rose-500/15 border-rose-400/60 text-rose-200';
                          } else {
                            styleClass = 'bg-zinc-900/50 border-zinc-800/60 text-zinc-500';
                          }
                        }
                        return (
                          <button
                            key={oIdx}
                            type="button"
                            disabled={isAnswered}
                            onClick={() =>
                              setQuizAnswers((prev) => ({
                                ...prev,
                                [currentArticle.id]: {
                                  ...(prev[currentArticle.id] || {}),
                                  [qIdx]: oIdx,
                                },
                              }))
                            }
                            className={`w-full text-left px-3.5 py-2.5 min-h-[42px] rounded-xl border text-sm transition flex items-start gap-2 cursor-pointer ${styleClass}`}
                          >
                            <span className="font-semibold shrink-0">{String.fromCharCode(65 + oIdx)}.</span>
                            <span>{opt}</span>
                          </button>
                        );
                      })}
                    </div>
                    {isAnswered && (
                      <p className="text-[13px] text-amber-200 bg-zinc-900/80 rounded-xl px-3 py-2.5 leading-relaxed">
                        💡 {q.explanation}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 下方：可折疊個人心得 / 口述筆記 */}
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowPersonalNoteBox((v) => !v)}
            className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-zinc-800/40 transition cursor-pointer"
          >
            <span className="text-sm font-semibold text-zinc-200 flex items-center gap-1.5">
              📝 我的重新詮釋（筆記／口述）
              {hasPersonalNote && (
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  已筆記
                </span>
              )}
            </span>
            {showPersonalNoteBox ? (
              <ChevronUp className="w-4 h-4 text-zinc-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-zinc-400" />
            )}
          </button>

          {showPersonalNoteBox && (
            <div className="px-4 pb-4 pt-1 space-y-3 border-t border-zinc-800/80">
              <textarea
                rows={4}
                value={userNotes[currentArticle.id] || ''}
                onChange={(e) =>
                  setUserNotes((prev) => ({ ...prev, [currentArticle.id]: e.target.value }))
                }
                placeholder="用自己的話把這篇文章的核心道理記下來..."
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-base text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/50"
              />
              <button
                type="button"
                onClick={handleVoiceNote}
                className={`w-full py-2.5 min-h-[44px] rounded-full font-medium text-sm flex items-center justify-center gap-2 transition cursor-pointer ${
                  isRecordingNote
                    ? 'bg-red-500 text-white animate-pulse'
                    : 'bg-amber-300 hover:bg-amber-200 text-zinc-950'
                }`}
              >
                <Mic className="w-4 h-4" />
                {isRecordingNote ? '正在聆聽你的口述...' : '用自己的話口述補充'}
              </button>
            </div>
          )}
        </div>

        {/* 最底部：🔗 原文網址（可點擊開啟與手動補上／編輯） */}
        {(() => {
          const isEditingUrl = editingSourceUrlArticleId === currentArticle.id;
          const normalizedCurrent = normalizeSourceUrlInput(currentArticle.sourceUrl || '');
          const displayUrl = normalizedCurrent.ok ? normalizedCurrent.url : undefined;
          return (
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-zinc-200 flex items-center gap-1.5">
                  <Globe className="w-4 h-4 text-amber-300 shrink-0" />
                  <span>🔗 原文網址</span>
                </span>
                {!isEditingUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSourceUrlArticleId(currentArticle.id);
                      setEditingSourceUrlValue(currentArticle.sourceUrl || '');
                    }}
                    className="text-xs px-3 py-1.5 min-h-[34px] rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    {displayUrl ? '編輯' : '補上網址'}
                  </button>
                )}
              </div>

              {isEditingUrl ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const res = normalizeSourceUrlInput(editingSourceUrlValue);
                    if (!res.ok) {
                      showToast('請輸入有效的 http:// 或 https:// 網址');
                      return;
                    }
                    const targetId = currentArticle.id;
                    setArticles((prev) =>
                      prev.map((a) => (a.id === targetId ? { ...a, sourceUrl: res.url } : a))
                    );
                    setEditingSourceUrlArticleId(null);
                    showToast(res.url ? '✅ 已更新原文網址，輸出 PDF 將附於文末' : '已清除原文網址');
                  }}
                  className="space-y-2"
                >
                  <input
                    type="text"
                    inputMode="url"
                    autoFocus
                    value={editingSourceUrlValue}
                    onChange={(e) => setEditingSourceUrlValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setEditingSourceUrlArticleId(null);
                      }
                    }}
                    placeholder="貼上原文網址（如 https://...，留空可清除）"
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/50"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingSourceUrlArticleId(null)}
                      className="px-3.5 py-1.5 rounded-full text-xs text-zinc-300 hover:text-white border border-zinc-800 hover:border-zinc-700 transition inline-flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      取消
                    </button>
                    <button
                      type="submit"
                      className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-amber-300 hover:bg-amber-200 text-zinc-950 transition inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      儲存網址
                    </button>
                  </div>
                </form>
              ) : displayUrl ? (
                <a
                  href={displayUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-sm text-amber-300/90 hover:text-amber-200 underline underline-offset-2 break-all leading-relaxed"
                >
                  {displayUrl}
                </a>
              ) : (
                <p className="text-[13px] text-zinc-400 leading-relaxed">
                  尚未填寫原文網址（補上後輸出 PDF 會自動附在文末）
                </p>
              )}
            </div>
          );
        })()}
      </div>
    );
  };

  const filteredArticles = sortArticles(
    articles.filter((a) => {
      if (libraryFilter === 'starred' && !a.isStarred) return false;
      if (libraryFilter === 'queue' && !queueIds.includes(a.id)) return false;
      const artLevel = normalizeDifficultyBadge(a.level, a.sentences || []);
      if (levelFilter !== 'all' && artLevel !== levelFilter) return false;
      const artTopic = inferTopicFromArticle(a);
      if (topicFilter !== 'all' && artTopic !== topicFilter) return false;
      if (!matchesArticleSearch({ ...a, topic: artTopic }, librarySearch)) return false;
      return true;
    }),
    librarySortOrder
  );

  const availableLibraryTopics = getAvailableLibraryTopics(articles);
  const displayedLibraryTopics =
    topicFilter !== 'all' && !availableLibraryTopics.includes(topicFilter)
      ? [...availableLibraryTopics, topicFilter]
      : availableLibraryTopics;

  const filteredVocab = vocabList.filter((v) => matchesVocabSearch(v, vocabSearch));
  const dailyDue = countDailyDueReviews(vocabList, builtinSrs, builtinListeningSrs);

  return (
    <div className="app-shell-root h-[100dvh] overflow-hidden pt-[env(safe-area-inset-top)] bg-zinc-950 text-zinc-100 flex flex-col md:flex-row selection:bg-amber-400/30">
      {toastMsg && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 md:left-auto md:translate-x-0 md:right-6 md:bottom-6 z-50 pointer-events-none w-max max-w-[calc(100vw-2rem)] sm:max-w-md bg-zinc-800/95 border border-amber-400/30 text-amber-200 text-[13px] sm:text-sm font-medium px-4 py-2 rounded-2xl text-center leading-snug shadow-2xl backdrop-blur ${
            activeTab === 'player'
              ? 'bottom-[calc(15.25rem+env(safe-area-inset-bottom))]'
              : 'bottom-[calc(4.75rem+env(safe-area-inset-bottom))]'
          }`}
        >
          {toastMsg}
        </div>
      )}

      {/* 單字快查彈窗 */}
      {selectedWord && (
        <div
          onClick={closeWordLookup}
          className="fixed inset-0 z-50 bg-black/65 flex items-end md:items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:pb-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-zinc-900 border border-zinc-800 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h3 className="text-2xl font-bold text-white [overflow-wrap:anywhere]">{selectedWord.word}</h3>
                  <button
                    onClick={() => {
                      primeActiveAudioChannels(false);
                      speakText(selectedWord.word, 'en-US', playSessionRef.current);
                    }}
                    aria-label={`播放 ${selectedWord.word}`}
                    className="p-2 rounded-full bg-amber-400/20 hover:bg-amber-400/30 text-amber-300 transition cursor-pointer"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                </div>
                {selectedWord.phonetic && (
                  <p className="text-sm text-zinc-400 mt-1">{selectedWord.phonetic}</p>
                )}
              </div>
              <button
                type="button"
                onClick={closeWordLookup}
                aria-label="關閉單字查詢"
                className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-800 transition cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {(() => {
              const tokens = tokenizeSentence(selectedWord.sentenceEn);
              const prevR = extendPhraseRange(tokens, selectedWord.start, selectedWord.end, 'prev');
              const nextR = extendPhraseRange(tokens, selectedWord.start, selectedWord.end, 'next');
              const btn =
                'flex-1 py-2 min-h-[38px] rounded-full border border-zinc-700 hover:border-amber-400/50 text-zinc-200 text-[13px] font-medium disabled:opacity-30 transition cursor-pointer';
              return (
                <div className="flex gap-2">
                  <button
                    disabled={!prevR}
                    onClick={() => prevR && handleWordClick(selectedWord.sentenceEn, selectedWord.sentenceZh, prevR.start, prevR.end)}
                    className={btn}
                  >
                    ← 加前一個字
                  </button>
                  <button
                    disabled={!nextR}
                    onClick={() => nextR && handleWordClick(selectedWord.sentenceEn, selectedWord.sentenceZh, nextR.start, nextR.end)}
                    className={btn}
                  >
                    加後一個字 →
                  </button>
                </div>
              );
            })()}
            <p className="text-lg font-medium text-amber-200 break-words">{selectedWord.meaning}</p>
            <div className="bg-zinc-950 rounded-2xl p-3.5 text-sm space-y-1.5 leading-relaxed">
              <p className="text-zinc-200">{selectedWord.sentenceEn}</p>
              <p className="text-zinc-400">{selectedWord.sentenceZh}</p>
            </div>
            <button
              onClick={addSelectedToVocab}
              className="w-full py-3 min-h-[46px] rounded-full bg-amber-300 hover:bg-amber-200 text-zinc-950 font-bold text-base transition cursor-pointer"
            >
              + 加入無壓力生字庫
            </button>
          </div>
        </div>
      )}

      {/* 抓外媒文章探索彈窗 */}
      {showFeedModal && (() => {
        const pinnedSet = new Set(pinnedFeedUrls);
        const visibleFeeds = filterFeedCatalog(RSS_FEEDS, {
          topicTab: feedTopicTab,
          levelFilter: feedLevelFilter,
          pinnedUrls: pinnedFeedUrls,
        });
        const topicCounts = TOPIC_LIST.reduce<Record<TopicCategory, number>>((acc, tp) => {
          acc[tp] = RSS_FEEDS.filter((f) => f.topic === tp).length;
          return acc;
        }, {} as Record<TopicCategory, number>);

        return (
          <div
            onClick={() => setShowFeedModal(false)}
            className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 sm:p-4"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="feed-modal-title"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-4xl h-[86dvh] md:h-[78dvh] bg-zinc-900 border border-zinc-800 rounded-3xl flex flex-col overflow-hidden shadow-2xl"
            >
              {/* 頂部標題列 */}
              <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-zinc-800/80 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Globe className="w-5 h-5 text-amber-300 shrink-0" />
                  <h3 id="feed-modal-title" className="text-lg sm:text-xl font-bold text-white truncate">
                    抓外媒文章
                  </h3>
                  <span className="hidden sm:inline text-xs text-zinc-500 shrink-0">
                    共 {RSS_FEEDS.length} 個來源
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowFeedModal(false)}
                  aria-label="關閉抓外媒彈窗"
                  className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-800 transition cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* 手機版單排橫向主題列 */}
              <div
                aria-label="外媒主題分類"
                className="md:hidden border-b border-zinc-800/80 px-4 py-2.5 flex items-center gap-1.5 overflow-x-auto shrink-0"
              >
                <button
                  type="button"
                  onClick={() => setFeedTopicTab('favorites')}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-xs border transition cursor-pointer ${
                    feedTopicTab === 'favorites'
                      ? 'bg-amber-400/20 text-amber-200 border-amber-400/50 font-semibold'
                      : 'bg-zinc-950 text-zinc-300 border-zinc-800 hover:text-white'
                  }`}
                >
                  ★ 常用{pinnedFeedUrls.length > 0 ? ` (${pinnedFeedUrls.length})` : ''}
                </button>
                <button
                  type="button"
                  onClick={() => setFeedTopicTab('all')}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-xs border transition cursor-pointer ${
                    feedTopicTab === 'all'
                      ? 'bg-amber-400/20 text-amber-200 border-amber-400/50 font-semibold'
                      : 'bg-zinc-950 text-zinc-300 border-zinc-800 hover:text-white'
                  }`}
                >
                  全部
                </button>
                {TOPIC_LIST.map((topicName) => (
                  <button
                    key={topicName}
                    type="button"
                    onClick={() => setFeedTopicTab(topicName)}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-xs border transition cursor-pointer ${
                      feedTopicTab === topicName
                        ? 'bg-amber-400/20 text-amber-200 border-amber-400/50 font-semibold'
                        : 'bg-zinc-950 text-zinc-300 border-zinc-800 hover:text-white'
                    }`}
                  >
                    {topicName}
                  </button>
                ))}
              </div>

              {/* 彈窗主體：桌面左側欄 + 右側清單 */}
              <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
                {/* 桌面版左側主題欄 */}
                <aside
                  aria-label="外媒主題側邊欄"
                  className="hidden md:flex md:flex-col w-44 shrink-0 border-r border-zinc-800/80 bg-zinc-950/50 p-3 space-y-1 overflow-y-auto"
                >
                  <button
                    type="button"
                    onClick={() => setFeedTopicTab('favorites')}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm transition cursor-pointer ${
                      feedTopicTab === 'favorites'
                        ? 'bg-amber-400/15 text-amber-200 font-semibold'
                        : 'text-zinc-300 hover:text-white hover:bg-zinc-800/70'
                    }`}
                  >
                    <span>★ 常用</span>
                    <span className="text-xs text-zinc-500 tabular-nums">{pinnedFeedUrls.length}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFeedTopicTab('all')}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm transition cursor-pointer ${
                      feedTopicTab === 'all'
                        ? 'bg-amber-400/15 text-amber-200 font-semibold'
                        : 'text-zinc-300 hover:text-white hover:bg-zinc-800/70'
                    }`}
                  >
                    <span>全部</span>
                    <span className="text-xs text-zinc-500 tabular-nums">{RSS_FEEDS.length}</span>
                  </button>
                  <div className="my-1.5 border-t border-zinc-800/80" />
                  {TOPIC_LIST.map((topicName) => (
                    <button
                      key={topicName}
                      type="button"
                      onClick={() => setFeedTopicTab(topicName)}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm transition cursor-pointer ${
                        feedTopicTab === topicName
                          ? 'bg-amber-400/15 text-amber-200 font-semibold'
                          : 'text-zinc-300 hover:text-white hover:bg-zinc-800/70'
                      }`}
                    >
                      <span>{topicName}</span>
                      <span className="text-xs text-zinc-500 tabular-nums">{topicCounts[topicName]}</span>
                    </button>
                  ))}
                </aside>

                {/* 右側難度篩選 + 頻道卡片區 */}
                <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
                  <div className="px-4 sm:px-5 py-2.5 sm:py-3 border-b border-zinc-800/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-1 sm:gap-1.5">
                      {(['all', 'Easy', 'Med', 'Hard'] as const).map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setFeedLevelFilter(lvl)}
                          className={`px-2.5 py-1 rounded-full text-xs border transition cursor-pointer ${
                            feedLevelFilter === lvl
                              ? 'bg-zinc-100 text-zinc-950 border-zinc-100 font-semibold'
                              : 'bg-zinc-950 text-zinc-300 border-zinc-800 hover:text-white'
                          }`}
                        >
                          {lvl === 'all' ? '全部' : lvl}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={fetchingFeedUrl !== null || visibleFeeds.length === 0}
                      onClick={() => handleFetchRandomFeed(visibleFeeds)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-amber-400/15 hover:bg-amber-400/25 text-amber-300 border border-amber-400/30 transition disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      <Dices className={`w-3.5 h-3.5 ${isRandomFetching ? 'animate-spin' : ''}`} />
                      {isRandomFetching ? '挑選中...' : '隨機抓一篇'}
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto p-4 sm:p-5">
                    {visibleFeeds.length === 0 ? (
                      <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center px-4 space-y-3">
                        <p className="text-sm text-zinc-300">
                          {feedTopicTab === 'favorites' && pinnedFeedUrls.length === 0
                            ? '還沒有釘選常用來源 — 點擊任一頻道卡片右側的 ☆ 即可加入常用'
                            : '目前篩選條件下沒有符合的來源'}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            if (feedTopicTab === 'favorites' && pinnedFeedUrls.length === 0) {
                              setFeedTopicTab('all');
                            } else {
                              setFeedLevelFilter('all');
                            }
                          }}
                          className="px-3.5 py-1.5 rounded-full text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition cursor-pointer"
                        >
                          {feedTopicTab === 'favorites' && pinnedFeedUrls.length === 0 ? '瀏覽全部來源' : '顯示全部難度'}
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3 content-start">
                        {visibleFeeds.map((feed) => {
                          const isLoading = fetchingFeedUrl === feed.url;
                          const isPinned = pinnedSet.has(feed.url);
                          return (
                            <div
                              key={feed.url}
                              className={`flex items-center gap-2 rounded-2xl border transition ${
                                isLoading
                                  ? 'bg-amber-400/10 border-amber-400/40'
                                  : 'bg-zinc-950/90 hover:bg-zinc-800/75 border-zinc-800 hover:border-zinc-700'
                              }`}
                            >
                              <button
                                type="button"
                                disabled={fetchingFeedUrl !== null}
                                onClick={() => handleFetchFromWeb(feed)}
                                className="flex-1 min-w-0 py-3 pl-3.5 pr-1 text-left transition disabled:opacity-50 cursor-pointer rounded-l-2xl"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="text-[15px] font-semibold text-white truncate">
                                    {feed.name}
                                  </span>
                                </div>
                                <div className="mt-0.5 flex items-center gap-1.5 min-w-0">
                                  {isLoading ? (
                                    <span className="inline-flex items-center gap-1.5 text-xs text-amber-300 font-medium">
                                      <RefreshCw className="w-3 h-3 animate-spin" />
                                      抓取中...
                                    </span>
                                  ) : (
                                    <span className="text-xs text-zinc-400 truncate">
                                      {(feedTopicTab === 'all' || feedTopicTab === 'favorites')
                                        ? `${feed.topic} · `
                                        : ''}
                                      {feed.subtitle}
                                    </span>
                                  )}
                                </div>
                              </button>
                              <div className="flex items-center gap-1.5 pr-2 shrink-0">
                                <span
                                  className={`text-[11px] px-2 py-0.5 rounded-full border font-semibold ${difficultyBadgeClass(
                                    feed.hintLevel
                                  )}`}
                                >
                                  {feed.hintLevel}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => togglePinnedFeed(feed.url)}
                                  aria-label={isPinned ? `取消釘選 ${feed.name}` : `釘選 ${feed.name} 到常用`}
                                  title={isPinned ? '從常用移除' : '釘選到常用'}
                                  className={`w-9 h-9 rounded-xl inline-flex items-center justify-center transition cursor-pointer ${
                                    isPinned
                                      ? 'text-amber-300 bg-amber-400/15 hover:bg-amber-400/25'
                                      : 'text-zinc-500 hover:text-amber-200 hover:bg-zinc-800'
                                  }`}
                                >
                                  <Star className={`w-4 h-4 ${isPinned ? 'fill-current' : ''}`} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 匯入文章彈窗 */}
      {showImportModal && (
        <div
          onClick={() => setShowImportModal(false)}
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-zinc-900 border border-zinc-800 rounded-3xl p-5 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xl font-bold text-white">貼上英文文章或網址生成雙語有聲書</h3>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                aria-label="關閉匯入文章彈窗"
                className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-800 transition cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={importTitle}
                onChange={(e) => setImportTitle(e.target.value)}
                placeholder="文章標題（選填）"
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-base text-white focus:outline-none focus:border-amber-400/50"
              />
              <select
                value={importTopic}
                onChange={(e) => setImportTopic(e.target.value as TopicCategory)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-base text-white focus:outline-none focus:border-amber-400/50"
              >
                {TOPIC_LIST.map((t) => (
                  <option key={t} value={t}>
                    主題：{t}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              rows={6}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="在這裡貼上任何英文文章內容，或直接貼上外媒網址（https://...）..."
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3.5 text-base text-white focus:outline-none focus:border-amber-400/50"
            />
            <label className="flex items-center gap-2.5 text-sm text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={simplifyLevel}
                onChange={(e) => setSimplifyLevel(e.target.checked)}
                className="accent-amber-300 w-4 h-4"
              />
              <span>AI 適度降難度改寫（改寫為 Easy 等級好懂故事）</span>
            </label>
            <button
              disabled={isImportingAI}
              onClick={handleImportArticle}
              className="w-full py-3 min-h-[46px] rounded-full bg-amber-300 hover:bg-amber-200 disabled:opacity-50 text-zinc-950 font-bold text-base transition cursor-pointer"
            >
              {isImportingAI ? '✨ 正在處理中...' : '建立雙語有聲書並開始聽'}
            </button>
          </div>
        </div>
      )}

      {/* 設定與偏好彈窗 */}
      {showSettingsModal && (
        <div
          onClick={() => setShowSettingsModal(false)}
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-zinc-900 border border-zinc-800 rounded-3xl p-5 sm:p-6 space-y-5 max-h-[90dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-bold text-white">設定與閱讀偏好</h3>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                aria-label="關閉設定"
                className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* 1. 帳號與同步狀態 */}
            <div className="rounded-2xl bg-zinc-950/70 border border-zinc-800 p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${authSession.isGuest ? 'bg-zinc-500' : 'bg-emerald-400'}`} />
                  <span className="text-sm font-semibold text-white truncate">{authSession.username}</span>
                </div>
                <p className="text-xs text-zinc-400 mt-0.5">
                  {authSession.isGuest ? '訪客模式（本機儲存）' : '雲端帳號（資料與偏好同步中）'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowSettingsModal(false);
                  handleLogout();
                }}
                className="shrink-0 px-3.5 py-2 min-h-[38px] rounded-full bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-medium text-amber-300 transition cursor-pointer"
              >
                切換帳號 / 登出
              </button>
            </div>

            {/* 2. 全站閱讀字體大小 */}
            <div className="space-y-2.5 pt-1 border-t border-zinc-800">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-zinc-200">閱讀字體大小</span>
                <span className="text-xs text-zinc-400">同步套用至精讀全文區</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'standard', label: '標準' },
                    { id: 'large', label: '大' },
                    { id: 'xlarge', label: '特大' },
                  ] as const
                ).map((opt) => {
                  const active = readingFontScale === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => updateReadingFontScale(opt.id)}
                      className={`py-2.5 min-h-[42px] rounded-xl text-sm font-semibold border transition cursor-pointer ${
                        active
                          ? 'bg-amber-300 text-zinc-950 border-amber-300'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-amber-400/50 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. 朗讀語音選擇 */}
            {(() => {
              const isAiMode = voiceEngine === 'ai';
              const enOptions = getCuratedVoiceOptions(availableVoices, 'en-US');
              const zhOptions = getCuratedVoiceOptions(availableVoices, 'zh-TW');
              const aiEnOptions = getAiVoiceOptions('en-US');
              const aiZhOptions = getAiVoiceOptions('zh-TW');
              const enInstalledCount = enOptions.filter((o) => o.installed).length;
              const zhInstalledCount = zhOptions.filter((o) => o.installed).length;
              const inspectedVoices = inspectDeviceVoices(availableVoices);
              const enSelectValue = normalizeVoicePreference(
                'en-US',
                preferredEnVoice,
                availableVoices,
                voiceEngine
              );
              const zhSelectValue = normalizeVoicePreference(
                'zh-TW',
                preferredZhVoice,
                availableVoices,
                voiceEngine
              );
              const refreshDeviceVoices = () => {
                if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
                const fresh = window.speechSynthesis.getVoices();
                if (fresh.length > 0) setAvailableVoices(fresh);
              };

              return (
                <div className="pt-3 border-t border-zinc-800 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-sm font-semibold text-zinc-200">
                      朗讀語音（{isAiMode ? 'Edge AI 高音質' : '本機高音質'}）
                    </div>
                    <div className="flex items-center gap-1 rounded-full bg-zinc-950 border border-zinc-800 p-0.5 shrink-0">
                      <button
                        type="button"
                        aria-pressed={isAiMode}
                        onClick={() => {
                          resetAiTtsCircuitBreaker();
                          setAiTtsStatus('ready');
                          updateVoiceEngine('ai');
                        }}
                        className={`px-3 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
                          isAiMode
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        AI 高音質（推薦）
                      </button>
                      <button
                        type="button"
                        aria-pressed={!isAiMode}
                        onClick={() => updateVoiceEngine('local')}
                        className={`px-3 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
                          !isAiMode
                            ? 'bg-amber-400/20 text-amber-300 border border-amber-400/40'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        僅本機語音
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-zinc-400 leading-relaxed">
                    {isAiMode
                      ? '由 Cloudflare 代理微軟 AI 真人語音（0 Gemini Token 消耗），iPhone 免裝音色包即可選男女英美腔；斷網時自動切換本機語音。'
                      : '順位：高音質 > 增強音質 > 一般音質（已過濾機械音）。若已下載高音質卻未顯示，請重開瀏覽器或選「跟隨系統預設」。'}
                  </p>

                  {isAiMode && aiTtsStatus === 'fallback' && (
                    <button
                      type="button"
                      onClick={() => {
                        resetAiTtsCircuitBreaker();
                        setAiTtsStatus('ready');
                        showToast('✅ 已重設連線狀態，下次播音將重試 AI 高音質');
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-400/30 text-xs text-amber-200 hover:bg-amber-500/15 transition cursor-pointer"
                    >
                      📶 目前因離線／連線異常暫由本機語音代唸（點此立即重試 AI 高音質）
                    </button>
                  )}

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-zinc-300">
                      <span>英文語音</span>
                      <span className="text-zinc-400">
                        {isAiMode
                          ? `AI 雲端 ${aiEnOptions.length} / ${aiEnOptions.length} 角色可用`
                          : availableVoices.length > 0
                          ? `本機可用 ${enInstalledCount} / ${enOptions.length} 角色`
                          : '偵測裝置語音中'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        aria-label="英文朗讀語音"
                        value={enSelectValue}
                        onChange={(e) => updatePreferredEnVoice(e.target.value)}
                        onFocus={refreshDeviceVoices}
                        className="flex-1 min-w-0 px-3 py-2 min-h-[42px] rounded-xl bg-zinc-950 border border-zinc-700 text-sm text-zinc-100 focus:outline-none focus:border-amber-300/60"
                      >
                        {isAiMode
                          ? aiEnOptions.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.optionText}
                              </option>
                            ))
                          : enOptions.map((opt) => (
                              <option
                                key={opt.id}
                                value={opt.id}
                                disabled={availableVoices.length > 0 && !opt.installed}
                              >
                                {opt.optionText}
                              </option>
                            ))}
                        <option value={VOICE_PREF_SYSTEM}>
                          跟隨系統預設（停用 AI、套用系統聲音）
                        </option>
                      </select>
                      <button
                        type="button"
                        onClick={() => previewVoice('en-US')}
                        className="shrink-0 px-3.5 py-2 min-h-[42px] rounded-xl text-sm font-medium bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 transition cursor-pointer"
                      >
                        試聽
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-zinc-300">
                      <span>中文語音</span>
                      <span className="text-zinc-400">
                        {isAiMode
                          ? `AI 雲端 ${aiZhOptions.length} / ${aiZhOptions.length} 角色可用`
                          : availableVoices.length > 0
                          ? `本機可用 ${zhInstalledCount} / ${zhOptions.length} 角色`
                          : '偵測裝置語音中'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        aria-label="中文朗讀語音"
                        value={zhSelectValue}
                        onChange={(e) => updatePreferredZhVoice(e.target.value)}
                        onFocus={refreshDeviceVoices}
                        className="flex-1 min-w-0 px-3 py-2 min-h-[42px] rounded-xl bg-zinc-950 border border-zinc-700 text-sm text-zinc-100 focus:outline-none focus:border-amber-300/60"
                      >
                        {isAiMode
                          ? aiZhOptions.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.optionText}
                              </option>
                            ))
                          : zhOptions.map((opt) => (
                              <option
                                key={opt.id}
                                value={opt.id}
                                disabled={availableVoices.length > 0 && !opt.installed}
                              >
                                {opt.optionText}
                              </option>
                            ))}
                        <option value={VOICE_PREF_SYSTEM}>
                          跟隨系統預設（停用 AI、套用系統聲音）
                        </option>
                      </select>
                      <button
                        type="button"
                        onClick={() => previewVoice('zh-TW')}
                        className="shrink-0 px-3.5 py-2 min-h-[42px] rounded-xl text-sm font-medium bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 transition cursor-pointer"
                      >
                        試聽
                      </button>
                    </div>
                  </div>

                  {!isAiMode && (
                    <details
                      onToggle={(e) => {
                        if (e.currentTarget.open) refreshDeviceVoices();
                      }}
                      className="pt-1 text-xs text-zinc-400"
                    >
                      <summary className="cursor-pointer select-none text-zinc-300 hover:text-white transition">
                        查看本機偵測到的語音與安裝路徑（{inspectedVoices.length} 個）
                      </summary>
                      <div className="mt-2 p-3 rounded-xl bg-zinc-950/80 border border-zinc-800 space-y-2">
                        <div className="text-xs text-zinc-400 leading-relaxed">
                          iPhone 系統限制：iOS Safari 會隱藏下載的高音質，只把預設一般音質交給本機 API；建議切回上方「AI 高音質（推薦）」即可免裝即用！
                        </div>
                        {inspectedVoices.length === 0 ? (
                          <div className="text-zinc-400">
                            尚未偵測到語音清單，可先點上方「試聽」或重新開啟瀏覽器。
                          </div>
                        ) : (
                          <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                            {inspectedVoices.map((v, idx) => (
                              <div
                                key={`${v.voiceURI || v.name}-${idx}`}
                                className="flex items-center justify-between gap-2 text-xs py-1 border-b border-zinc-800/60 last:border-b-0"
                              >
                                <div className="min-w-0 truncate text-zinc-300">
                                  <span>{v.name}</span>{' '}
                                  <span className="text-zinc-500">({v.lang})</span>
                                </div>
                                <span
                                  className={`shrink-0 px-2 py-0.5 rounded text-[11px] ${
                                    v.filteredOut
                                      ? 'bg-zinc-800 text-zinc-400'
                                      : v.qualityTier === 'premium'
                                      ? 'bg-emerald-500/20 text-emerald-300'
                                      : v.qualityTier === 'enhanced'
                                      ? 'bg-amber-500/20 text-amber-300'
                                      : 'bg-zinc-800 text-zinc-300'
                                  }`}
                                >
                                  {v.filterReason || v.qualityLabel}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </details>
                  )}
                </div>
              );
            })()}

            {/* 4. 中英文獨立語速與播放節奏 */}
            <div className="space-y-3 pt-3 border-t border-zinc-800">
              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-zinc-300 font-medium">英文朗讀語速</span>
                  <span className="text-amber-300 font-semibold">{formatRateCompact(speechRateEn)}</span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {EN_SPEECH_RATE_PRESETS.map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => updateSpeechRateEn(rate)}
                      className={`py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        speechRateEn === rate
                          ? 'bg-amber-300 text-zinc-950 border-amber-300'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-amber-400/50'
                      }`}
                    >
                      {formatRateCompact(rate)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-zinc-300 font-medium">中文朗讀語速</span>
                  <span className="text-sky-300 font-semibold">{formatRateCompact(speechRateZh)}</span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {ZH_SPEECH_RATE_PRESETS.map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => updateSpeechRateZh(rate)}
                      className={`py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        speechRateZh === rate
                          ? 'bg-sky-400 text-zinc-950 border-sky-400'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-sky-400/50'
                      }`}
                    >
                      {formatRateCompact(rate)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <div className="flex justify-between text-sm">
                  <span className="text-zinc-300">句尾呼吸留白時間</span>
                  <span className="text-amber-300 font-medium">{pauseGap} 秒</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={3}
                  step={0.3}
                  value={pauseGap}
                  onChange={(e) => updatePauseGap(parseFloat(e.target.value))}
                  className="w-full accent-amber-300"
                />
              </div>

              <div className="pt-2 border-t border-zinc-800/70 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-zinc-200">查字關閉後自動續播</div>
                  <div className="text-xs text-zinc-400 leading-snug mt-0.5">
                    查生字時會暫停朗讀；關閉查字視窗後自動續播。
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => updateAutoResumeAfterLookup(!autoResumeAfterLookup)}
                  className={`shrink-0 px-3.5 py-1.5 min-h-[38px] rounded-full text-xs font-semibold border transition cursor-pointer ${
                    autoResumeAfterLookup
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                      : 'bg-zinc-950 border-zinc-700 text-zinc-400'
                  }`}
                >
                  {autoResumeAfterLookup ? '開啟' : '維持暫停'}
                </button>
              </div>
            </div>

            {/* 5. 進階設定（摺疊收納） */}
            <details className="pt-3 border-t border-zinc-800 space-y-3">
              <summary className="cursor-pointer select-none text-sm font-semibold text-zinc-300 hover:text-white transition">
                進階設定（Gemini 金鑰、快捷鍵與詞庫授權）
              </summary>

              <div className="pt-3 space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs text-zinc-300 font-medium">Gemini API Key（AIzaSy 格式）</label>
                    <a
                      href="https://aistudio.google.com/app/apikey"
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-amber-300 underline"
                    >
                      前往申請 ↗
                    </a>
                  </div>
                  <input
                    type="password"
                    value={geminiKey}
                    onChange={(e) => setGeminiKey(e.target.value)}
                    placeholder="貼上 AIzaSy 開頭的標準金鑰"
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400/50"
                  />
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    未填金鑰時一樣可享 0.3 秒極速中文翻譯；填入標準金鑰後，系統會在背景自動進行上下文語義潤飾與語境單字對齊。
                  </p>
                </div>

                <div className="bg-zinc-950/70 border border-zinc-800 rounded-2xl p-3.5 space-y-2 text-xs text-zinc-300">
                  <div className="flex items-center gap-1.5 text-white font-semibold">
                    <Keyboard className="w-4 h-4 text-amber-300" />
                    電腦版鍵盤快捷鍵
                  </div>
                  <div className="flex justify-between"><span>播放 / 暫停</span><kbd className="text-zinc-200 font-mono">Space</kbd></div>
                  <div className="flex justify-between"><span>上一句</span><kbd className="text-zinc-200 font-mono">←</kbd></div>
                  <div className="flex justify-between"><span>下一句</span><kbd className="text-zinc-200 font-mono">→</kbd></div>
                  <div className="flex justify-between"><span>從頭播放</span><kbd className="text-zinc-200 font-mono">R</kbd></div>
                  <div className="flex justify-between"><span>切換循環模式</span><kbd className="text-zinc-200 font-mono">L</kbd></div>
                  <div className="flex justify-between"><span>切換字幕模式</span><kbd className="text-zinc-200 font-mono">M</kbd></div>
                  <div className="flex justify-between"><span>關閉視窗／選單</span><kbd className="text-zinc-200 font-mono">Esc</kbd></div>
                </div>

                <div className="space-y-1 text-xs text-zinc-400 leading-relaxed">
                  <div className="text-zinc-300 font-medium">內建單字庫資料來源與授權標註</div>
                  <p>
                    • TOEIC 雙語詞庫：
                    <a
                      href="https://huggingface.co/datasets/kknono668/toeic-vocab-tw"
                      target="_blank"
                      rel="noreferrer"
                      className="text-amber-300/90 underline"
                    >
                      kknono668/toeic-vocab-tw
                    </a>
                    （CC BY-SA 4.0）
                  </p>
                  <p>
                    • NGSL 2818 日常高頻：RealKai42/qwerty-learner · 補充例句：KyleBing/english-vocabulary
                  </p>
                </div>
              </div>
            </details>

            <button
              onClick={() => {
                setShowSettingsModal(false);
                showToast('設定已儲存');
              }}
              className="w-full py-3 min-h-[46px] rounded-full bg-amber-300 hover:bg-amber-200 text-zinc-950 font-bold text-base transition cursor-pointer"
            >
              完成
            </button>
          </div>
        </div>
      )}

      {/* 電腦版左側極簡導覽 */}
      <aside className="hidden md:flex md:w-60 lg:w-64 h-full border-r border-zinc-800/80 bg-zinc-900/40 p-4 flex-col shrink-0 overflow-y-auto">
        <div className="space-y-5">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-lg font-bold tracking-tight text-white truncate">Freedom English</span>
              <button
                onClick={() => setShowSettingsModal(true)}
                aria-label="設定"
                className="p-2 min-h-[38px] min-w-[38px] rounded-xl bg-zinc-800/80 border border-zinc-700 text-zinc-300 hover:text-amber-300 hover:border-amber-400/40 flex items-center justify-center transition cursor-pointer shrink-0"
                title="AI 與語音設定"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>

            <button
              onClick={handleLogout}
              title="點擊切換帳號或登出"
              className="w-full px-3 py-2 min-h-[38px] rounded-xl bg-zinc-900/90 border border-zinc-800 hover:border-amber-400/60 text-[13px] text-zinc-200 flex items-center justify-between gap-2 transition cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className={`w-2 h-2 rounded-full shrink-0 ${authSession.isGuest ? 'bg-zinc-500' : 'bg-emerald-400'}`} />
                <span className="truncate font-medium">{authSession.username}</span>
              </span>
              <span className="text-xs text-amber-300 shrink-0 font-medium">切換帳號</span>
            </button>
          </div>

          <nav className="space-y-1.5">
            {[
              { id: 'library', label: `文章書庫 (${articles.length})`, icon: BookOpen },
              { id: 'player', label: '精讀播放器', icon: Home },
              { id: 'vocab', label: `生字庫 (${vocabList.length})`, icon: Tag },
              { id: 'practice', label: '單字練習', icon: Sparkles },
            ].map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id as TabType)}
                  className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-[15px] font-medium transition cursor-pointer ${
                    active
                      ? 'bg-amber-400/15 text-amber-300'
                      : 'text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800/80 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-1">
              <button
                onClick={() => setQueuePanelOpen((o) => !o)}
                className="flex items-center gap-1.5 text-sm font-semibold text-emerald-300 hover:text-emerald-200 transition text-left cursor-pointer"
              >
                <span>{queuePanelOpen ? '▾' : '▸'}</span>
                <span>待播清單 ({queueIds.filter((id) => articles.some((a) => a.id === id)).length})</span>
              </button>
              <button
                onClick={() => {
                  setAutoNextArticle((v) => {
                    const next = !v;
                    showToast(next ? '🔁 已開啟自動連播' : '⏹️ 已關閉自動連播');
                    return next;
                  });
                }}
                title="播完本篇後自動跳下一篇繼續播放"
                className={`px-2.5 py-1 rounded-full text-xs font-medium border transition whitespace-nowrap cursor-pointer ${
                  autoNextArticle
                    ? 'bg-sky-500/15 border-sky-400/40 text-sky-300'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {autoNextArticle ? '🔁 連播：開' : '🔁 連播：關'}
              </button>
            </div>

            {queuePanelOpen && (
              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                {queueIds.filter((id) => articles.some((a) => a.id === id)).length === 0 ? (
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    尚未加入文章，可至「文章書庫」卡片右上「⋯」點選加入待播。
                  </p>
                ) : (
                  queueIds
                    .map((id) => articles.find((a) => a.id === id))
                    .filter((a): a is Article => Boolean(a))
                    .map((qArt, idx) => {
                      const isCur = qArt.id === currentArticle.id;
                      return (
                        <div
                          key={qArt.id}
                          className={`group flex items-center justify-between gap-1.5 px-3 py-2 rounded-xl text-[13px] transition cursor-pointer ${
                            isCur
                              ? 'bg-amber-400/15 border border-amber-400/30 text-amber-200'
                              : 'bg-zinc-950/60 hover:bg-zinc-800/80 text-zinc-300 border border-transparent'
                          }`}
                          onClick={() => {
                            setCurrentArticleId(qArt.id);
                            setCurrentIndex(0);
                            setActiveTab('player');
                          }}
                        >
                          <span className="truncate">
                            <span className="text-zinc-500 mr-1.5 font-mono">{idx + 1}.</span>
                            {qArt.title}
                          </span>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleQueueArticle(qArt.id);
                            }}
                            title="移出待播"
                            className="text-zinc-400 hover:text-rose-400 px-1 shrink-0 cursor-pointer"
                          >
                            ✕
                          </button>
                        </div>
                      );
                    })
                )}
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* 中央主工作區 */}
      <main
        className={`flex-1 flex flex-col h-full min-w-0 overflow-hidden md:pb-0 ${
          activeTab === 'practice' && (isPracticeSessionActive || isListeningFlashcardActive)
            ? 'pb-0'
            : 'pb-[calc(4.25rem+env(safe-area-inset-bottom))]'
        }`}
      >
        {!(activeTab === 'practice' && (isPracticeSessionActive || isListeningFlashcardActive)) && (
          <header
            className={`px-4 sm:px-5 py-3 border-b border-zinc-900 flex items-center justify-between gap-3 shrink-0 bg-zinc-950 z-30 ${
              activeTab === 'player' ? '' : 'md:hidden'
            }`}
          >
            {activeTab === 'player' ? (
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="text-sm sm:text-base font-semibold text-white truncate">{currentArticle.title}</span>
                <span
                  className={`hidden sm:inline-flex text-xs px-2.5 py-0.5 rounded-full border font-medium shrink-0 ${difficultyBadgeClass(normalizeDifficultyBadge(currentArticle.level, currentArticle.sentences))}`}
                >
                  {normalizeDifficultyBadge(currentArticle.level, currentArticle.sentences)}
                </span>
                <span className="text-xs sm:text-[13px] text-zinc-400 shrink-0 whitespace-nowrap">
                  {currentIndex + 1}/{currentArticle.sentences.length}
                </span>
                {loopMode !== 'off' && (
                  <button
                    type="button"
                    onClick={() => setLoopMode('off')}
                    className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border shrink-0 cursor-pointer ${
                      loopMode === 'single'
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                        : 'bg-amber-400/15 border-amber-400/40 text-amber-300'
                    }`}
                    title="點此取消循環"
                  >
                    {loopMode === 'single' ? <Repeat1 className="w-3 h-3" /> : <Repeat className="w-3 h-3" />}
                    {getLoopModeInfo(loopMode).full}
                  </button>
                )}
                {sleepTimerMode !== 'off' && (
                  <button
                    type="button"
                    onClick={() => configureSleepTimer('off')}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border bg-sky-500/15 border-sky-400/40 text-sky-300 shrink-0 cursor-pointer"
                    title="點此取消睡眠定時"
                  >
                    <Timer className="w-3 h-3" />
                    <span>
                      {sleepTimerMode === 'end_of_article'
                        ? '播完暫停'
                        : formatCountdownSeconds(sleepTimerRemainingSec ?? 0)}
                    </span>
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="text-lg font-bold tracking-tight text-white truncate">Freedom English</span>
              </div>
            )}

            <div className="relative flex items-center gap-2 shrink-0">
              {activeTab === 'player' && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowPlayerMoreMenu((v) => !v)}
                    aria-expanded={showPlayerMoreMenu}
                    aria-label="更多播放器功能"
                    className={`px-3 py-1.5 min-h-[38px] rounded-full border text-sm font-medium flex items-center gap-1.5 transition cursor-pointer ${
                      showPlayerMoreMenu || showShadowingBar || sleepTimerMode !== 'off'
                        ? 'bg-amber-400/20 border-amber-400/40 text-amber-200'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white'
                    }`}
                  >
                    <MoreHorizontal className="w-4 h-4" />
                    <span className="hidden sm:inline text-[13px]">更多</span>
                  </button>

                  {showPlayerMoreMenu && (
                    <>
                      <div
                        className="fixed inset-0 z-20"
                        onClick={() => setShowPlayerMoreMenu(false)}
                        aria-hidden="true"
                      />
                      <div className="absolute right-0 top-full mt-2 w-64 bg-zinc-900 border border-zinc-700 rounded-2xl p-2 shadow-2xl z-30 space-y-1 text-sm">
                        <button
                          type="button"
                          onClick={() => {
                            setShowPlayerMoreMenu(false);
                            toggleStarArticle(currentArticle.id);
                          }}
                          className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-zinc-800 text-zinc-200 flex items-center gap-2 cursor-pointer"
                        >
                          <Star className={`w-4 h-4 ${currentArticle.isStarred ? 'fill-amber-300 text-amber-300' : 'text-zinc-400'}`} />
                          <span>{currentArticle.isStarred ? '已收藏（點此取消）' : '收藏這篇文章'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isExportingPdf}
                          onClick={() => {
                            setShowPlayerMoreMenu(false);
                            void exportFullTextToPdf();
                          }}
                          className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-zinc-800 text-zinc-200 flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                        >
                          <FileText className="w-4 h-4 text-amber-300 shrink-0" />
                          <span>
                            {isExportingPdf
                              ? '生成全文 PDF 中...'
                              : resolveFullTextPdfMode(subtitleMode) === 'en'
                              ? '輸出全文 PDF（純英字幕）'
                              : '輸出全文 PDF（中英對照）'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowPlayerMoreMenu(false);
                            const resetSentences = currentArticle.sentences.map((s) => ({
                              ...s,
                              zh: '⏳ 正在重新排隊翻譯...',
                            }));
                            setArticles((prev) =>
                              prev.map((a) => (a.id === currentArticle.id ? { ...a, sentences: resetSentences } : a))
                            );
                            streamTranslateArticle(currentArticle.id, resetSentences);
                          }}
                          className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-zinc-800 text-amber-200 flex items-center gap-2 cursor-pointer"
                        >
                          <RefreshCw className="w-4 h-4" />
                          <span>重新翻譯文章</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowPlayerMoreMenu(false);
                            setShowShadowingBar((s) => !s);
                          }}
                          className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-zinc-800 text-zinc-200 flex items-center gap-2 cursor-pointer"
                        >
                          <Mic className={`w-4 h-4 ${showShadowingBar ? 'text-amber-300' : 'text-zinc-400'}`} />
                          <span>{showShadowingBar ? '關閉跟讀發音評分' : '開啟跟讀發音評分'}</span>
                        </button>
                        {currentArticle.sourceUrl && (
                          <a
                            href={currentArticle.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() => setShowPlayerMoreMenu(false)}
                            className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-zinc-800 text-amber-300 flex items-center gap-2"
                          >
                            <Globe className="w-4 h-4 shrink-0" />
                            <span className="truncate">原文（{formatHostname(currentArticle.sourceUrl)}）</span>
                          </a>
                        )}

                        <div className="pt-2 mt-1 border-t border-zinc-800 px-2 pb-1 space-y-2">
                          <div className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
                            <Timer className="w-3.5 h-3.5 text-amber-300" />
                            <span>睡眠／通勤定時暫停</span>
                          </div>
                          <div className="grid grid-cols-4 gap-1">
                            {(
                              [
                                { id: 'off', label: '關閉' },
                                { id: '15m', label: '15分' },
                                { id: '30m', label: '30分' },
                                { id: 'end_of_article', label: '播完' },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  configureSleepTimer(opt.id);
                                  setShowPlayerMoreMenu(false);
                                }}
                                className={`py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                                  sleepTimerMode === opt.id
                                    ? 'bg-sky-500/20 border-sky-400/50 text-sky-300'
                                    : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </>
                  )}

                  {!desktopNotesOpen && (
                    <button
                      type="button"
                      onClick={() => setDesktopNotesOpen(true)}
                      className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-full border text-[13px] font-medium bg-amber-400/15 border-amber-400/40 text-amber-200 hover:bg-amber-400/25 transition cursor-pointer"
                    >
                      <PanelRightOpen className="w-4 h-4" />
                      <span>展開筆記</span>
                    </button>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={() => setShowSettingsModal(true)}
                aria-label="設定"
                className="md:hidden p-2 min-h-[38px] min-w-[38px] rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-amber-300 flex items-center justify-center cursor-pointer"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </header>
        )}

        {/* 視圖 1：精讀播放器 */}
        {activeTab === 'player' && (
          <div className="flex-1 flex flex-col min-h-0 max-w-2xl w-full mx-auto">
            {renderLyricsArea()}

            {showShadowingBar && (
              <div className="mx-4 sm:mx-5 mb-2 bg-zinc-900 border border-zinc-800 rounded-2xl p-3.5 space-y-2.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-amber-300 flex items-center gap-1.5">
                    <Award className="w-4 h-4" /> 跟讀發音評分 (Shadowing)
                  </span>
                  <button
                    onClick={startShadowing}
                    className={`px-3.5 py-1.5 min-h-[36px] rounded-full text-[13px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                      isShadowing
                        ? 'bg-red-500 text-white animate-pulse'
                        : 'bg-amber-300 text-zinc-950'
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5" />
                    {isShadowing ? '請念出當前英文句...' : '開始跟讀這一句'}
                  </button>
                </div>
                {shadowingResult && (
                  <div className="bg-zinc-950 rounded-xl p-3 text-sm space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-300">辨識：{shadowingResult.spoken}</span>
                      <span className="text-emerald-400 font-bold text-base shrink-0">
                        {shadowingResult.score} 分
                      </span>
                    </div>
                    {shadowingResult.missedWords.length > 0 && (
                      <p className="text-[13px] text-amber-300/90">
                        可加強發音：{shadowingResult.missedWords.join(', ')}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {(() => {
              const loopInfo = getLoopModeInfo(loopMode);
              return (
                <div className="relative px-3 sm:px-5 pt-2.5 pb-3 bg-zinc-950/95 border-t border-zinc-900 space-y-2.5 select-none shrink-0 z-20">
                  {showRatePopover && (
                    <>
                      <div
                        className="fixed inset-0 z-20"
                        onClick={() => setShowRatePopover(false)}
                        aria-hidden="true"
                      />
                      <div
                        role="dialog"
                        aria-label="獨立中英文語速設定"
                        className="absolute bottom-full left-3 right-3 sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-md mb-2 bg-zinc-900 border border-zinc-700/80 rounded-2xl p-4 shadow-2xl z-30 space-y-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-bold text-white">獨立語速設定</h3>
                            <p className="text-xs text-zinc-400">分別調整英文與中文的朗讀速度</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowRatePopover(false)}
                            className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 transition cursor-pointer"
                          >
                            完成
                          </button>
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-[13px]">
                            <span className="font-medium text-amber-200">英文語速</span>
                            <span className="font-semibold text-white">{formatRateCompact(speechRateEn)}</span>
                          </div>
                          <div className="grid grid-cols-5 gap-1.5">
                            {EN_SPEECH_RATE_PRESETS.map((rate) => {
                              const active = speechRateEn === rate;
                              return (
                                <button
                                  key={rate}
                                  type="button"
                                  onClick={() => updateSpeechRateEn(rate)}
                                  className={`py-2 min-h-[40px] rounded-xl text-[13px] font-semibold border transition cursor-pointer ${
                                    active
                                      ? 'bg-amber-300 text-zinc-950 border-amber-300'
                                      : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-amber-400/50 hover:text-white'
                                  }`}
                                >
                                  {formatRateCompact(rate)}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-[13px]">
                            <span className="font-medium text-sky-200">中文語速</span>
                            <span className="font-semibold text-white">{formatRateCompact(speechRateZh)}</span>
                          </div>
                          <div className="grid grid-cols-5 gap-1.5">
                            {ZH_SPEECH_RATE_PRESETS.map((rate) => {
                              const active = speechRateZh === rate;
                              return (
                                <button
                                  key={rate}
                                  type="button"
                                  onClick={() => updateSpeechRateZh(rate)}
                                  className={`py-2 min-h-[40px] rounded-xl text-[13px] font-semibold border transition cursor-pointer ${
                                    active
                                      ? 'bg-sky-400 text-zinc-950 border-sky-400'
                                      : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-sky-400/50 hover:text-white'
                                  }`}
                                >
                                  {formatRateCompact(rate)}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </>
                  )}

                  {/* 全篇互動進度條：載入音軌後顯示真實 mm:ss / mm:ss 時間軸並支援即時拖曳跳播 */}
                  {(() => {
                    const totalSentences = Math.max(1, currentArticle.sentences.length);
                    const clampedIdx = Math.min(Math.max(0, currentIndex), totalSentences - 1);
                    const hasTimeline =
                      Boolean(activeTrackInfo) &&
                      activeTrackMetaRef.current?.articleId === currentArticle.id &&
                      (activeTrackInfo?.totalDurationMs ?? 0) > 0;
                    const pct = computeArticleProgressPercent(clampedIdx, totalSentences);

                    if (hasTimeline && activeTrackInfo) {
                      const totalMs = Math.max(1000, activeTrackInfo.totalDurationMs);
                      const curMs = Math.min(totalMs, Math.max(0, trackPositionMs));
                      return (
                        <div className="space-y-1 px-0.5">
                          <div className="flex items-center justify-between text-xs text-zinc-400">
                            <span>
                              第 {clampedIdx + 1} / {totalSentences} 句
                            </span>
                            <span className="font-medium text-amber-300/90 tabular-nums">
                              {formatTrackTimeMmSs(curMs)} / {formatTrackTimeMmSs(totalMs)}
                            </span>
                          </div>
                          <input
                            type="range"
                            aria-label="音檔時間軸進度"
                            min={0}
                            max={totalMs}
                            step={250}
                            value={curMs}
                            onChange={(e) => {
                              const targetMs = Number(e.target.value);
                              if (!Number.isFinite(targetMs)) return;
                              primeActiveAudioChannels(isPlaying);
                              seekTrackByMs(targetMs);
                            }}
                            className="w-full h-1.5 accent-amber-300 cursor-pointer"
                          />
                        </div>
                      );
                    }

                    return (
                      <div className="space-y-1 px-0.5">
                        <div className="flex items-center justify-between text-xs text-zinc-400">
                          <span>
                            第 {clampedIdx + 1} / {totalSentences} 句
                          </span>
                          <span className="font-medium text-amber-300/90">{pct}%</span>
                        </div>
                        <input
                          type="range"
                          aria-label="文章閱讀進度"
                          min={0}
                          max={Math.max(0, totalSentences - 1)}
                          step={1}
                          value={clampedIdx}
                          onChange={(e) => {
                            const targetIdx = Number(e.target.value);
                            if (!Number.isFinite(targetIdx)) return;
                            primeActiveAudioChannels(isPlaying);
                            setLoopMode((m) => (m === 'single' ? 'off' : m));
                            setShadowingResult(null);
                            jumpToSentence(Math.min(Math.max(0, targetIdx), totalSentences - 1), {
                              startPlaying: isPlaying,
                            });
                          }}
                          className="w-full h-1.5 accent-amber-300 cursor-pointer"
                        />
                      </div>
                    );
                  })()}

                  {/* 播放器上方單排：字幕 · 播音 · 語速 */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-wrap">
                      <button
                        type="button"
                        onClick={cycleSubtitleMode}
                        className="px-3 py-1.5 min-h-[38px] rounded-full text-[13px] font-medium bg-zinc-900 border border-zinc-800 text-zinc-200 hover:border-amber-400/40 transition cursor-pointer whitespace-nowrap"
                      >
                        {subtitleLabel}
                      </button>
                      <button
                        type="button"
                        onClick={cycleAudioMode}
                        className="px-3 py-1.5 min-h-[38px] rounded-full text-[13px] font-medium bg-zinc-900 border border-zinc-800 text-zinc-200 hover:border-amber-400/40 transition cursor-pointer whitespace-nowrap"
                      >
                        {audioLabel}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowRatePopover((v) => !v)}
                      aria-expanded={showRatePopover}
                      aria-label="設定中英文語速"
                      className={`px-3 py-1.5 min-h-[38px] rounded-full text-[13px] font-medium border transition cursor-pointer whitespace-nowrap shrink-0 ${
                        showRatePopover
                          ? 'bg-amber-400/20 border-amber-400/50 text-amber-200'
                          : 'bg-zinc-900 border-zinc-800 text-amber-200/90 hover:border-amber-400/40'
                      }`}
                    >
                      {audioMode === 'en_only'
                        ? `語速 英 ${formatRateCompact(speechRateEn)}`
                        : `語速 英 ${formatRateCompact(speechRateEn)} · 中 ${formatRateCompact(speechRateZh)}`}
                    </button>
                  </div>

                  {/* 標準五鍵底部播放列：從頭 · 上一句 · 播放/暫停 · 下一句 · 循環 */}
                  <div className="flex items-center justify-between gap-1.5 sm:gap-2.5">
                    <button
                      type="button"
                      onClick={restartArticlePlayback}
                      aria-label="從頭播放"
                      title="從第一句從頭播放"
                      className="flex-1 min-h-[48px] py-2 px-1.5 sm:px-3 rounded-2xl sm:rounded-full border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 active:scale-95 transition cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4 shrink-0" />
                      <span className="text-xs sm:text-sm font-medium whitespace-nowrap">從頭</span>
                    </button>

                    <button
                      type="button"
                      onClick={triggerSmartPrev}
                      aria-label="上一句"
                      title="上一句"
                      className="flex-1 min-h-[48px] py-2 px-1.5 sm:px-3 rounded-2xl sm:rounded-full border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 active:scale-95 transition cursor-pointer"
                    >
                      <SkipBack className="w-4 h-4 shrink-0" />
                      <span className="text-xs sm:text-sm font-medium whitespace-nowrap">上一句</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!isPlaying) primeActiveAudioChannels(true);
                        setIsPlaying(!isPlaying);
                      }}
                      className="flex-[1.35] sm:flex-[1.5] min-h-[50px] py-2.5 px-3 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 text-[15px] sm:text-base font-bold flex items-center justify-center gap-1.5 shadow-lg active:scale-95 transition cursor-pointer whitespace-nowrap"
                    >
                      {isPlaying && isPreparingArticleAudio ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                          <span>準備語音...</span>
                        </>
                      ) : isPlaying ? (
                        <>
                          <Pause className="w-5 h-5 fill-current shrink-0" />
                          <span>暫停</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-5 h-5 fill-current shrink-0" />
                          <span>播放</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={triggerNextSentence}
                      aria-label="下一句"
                      title="下一句"
                      className="flex-1 min-h-[48px] py-2 px-1.5 sm:px-3 rounded-2xl sm:rounded-full border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 active:scale-95 transition cursor-pointer"
                    >
                      <SkipForward className="w-4 h-4 shrink-0" />
                      <span className="text-xs sm:text-sm font-medium whitespace-nowrap">下一句</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleCycleLoopMode}
                      aria-label="切換循環模式"
                      title={loopInfo.full}
                      className={`flex-1 min-h-[48px] py-2 px-1.5 sm:px-3 rounded-2xl sm:rounded-full border flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 active:scale-95 transition cursor-pointer ${
                        loopMode === 'single'
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                          : loopMode === 'article'
                            ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                            : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-300'
                      }`}
                    >
                      {loopMode === 'single' ? (
                        <Repeat1 className="w-4 h-4 shrink-0" />
                      ) : (
                        <Repeat className="w-4 h-4 shrink-0" />
                      )}
                      <span className="hidden sm:inline text-sm font-medium whitespace-nowrap">
                        {loopMode === 'off' ? '循環' : loopInfo.full}
                      </span>
                      <span className="sm:hidden text-xs font-medium whitespace-nowrap">{loopInfo.short}</span>
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* 視圖 2：獨立文章書庫分頁（新增文章與雙軸篩選） */}
        {activeTab === 'library' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-3xl w-full mx-auto space-y-4">
            {/* 書庫頂部新增文章操作列 */}
            <div className="flex items-center justify-between gap-2.5 flex-wrap">
              <div>
                <h2 className="text-xl font-bold text-white">文章書庫</h2>
                <p className="text-sm text-zinc-400 mt-0.5">點擊卡片立即開始精讀與雙語跟聽</p>
              </div>
              <div className="w-full sm:w-auto flex items-center gap-2 sm:shrink-0">
                <button
                  type="button"
                  onClick={openFeedModal}
                  className="flex-1 sm:flex-initial justify-center px-5 py-3 min-h-[48px] rounded-full text-[15px] font-bold bg-amber-300 hover:bg-amber-200 text-zinc-950 shadow-[0_0_24px_rgba(252,211,77,0.22)] inline-flex items-center gap-2 transition cursor-pointer"
                >
                  <Globe className="w-[18px] h-[18px] shrink-0" />
                  抓外媒文章
                </button>
                <button
                  type="button"
                  onClick={() => setShowImportModal(true)}
                  className="shrink-0 px-3.5 py-2.5 min-h-[42px] rounded-full text-sm font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  貼上文章
                </button>
              </div>
            </div>

            {/* 輕量「繼續閱讀」快捷條：一鍵回到目前載入文章與上次句子 */}
            {articles.some((a) => a.id === currentArticleId) && currentArticle && (
              <div className="bg-zinc-900/90 border border-amber-400/30 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[13px] text-amber-300/90 font-medium">
                    繼續閱讀 · 第 {Math.min(currentIndex + 1, Math.max(1, currentArticle.sentences.length))} /{' '}
                    {currentArticle.sentences.length} 句
                  </div>
                  <div className="text-sm sm:text-base font-semibold text-white truncate mt-0.5">
                    {currentArticle.title}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('player')}
                  className="shrink-0 px-4 py-2 min-h-[40px] rounded-full bg-amber-300 hover:bg-amber-200 text-zinc-950 font-semibold text-sm inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  繼續閱讀
                </button>
              </div>
            )}

            {/* 今日待複習與書庫關鍵字搜尋 */}
            {(dailyDue.totalDue > 0 || dailyDue.spellingFresh > 0 || dailyDue.listeningFresh > 0) && (
              <div className="bg-zinc-900/75 border border-zinc-800 rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
                <div className="text-sm text-zinc-300 flex items-center gap-2 flex-wrap">
                  <span className="text-xs px-2 py-0.5 rounded-full bg-amber-400/15 text-amber-300 border border-amber-400/30 font-semibold">
                    今日複習
                  </span>
                  <span>
                    {dailyDue.totalDue > 0
                      ? `到期：拼字 ${dailyDue.spellingDue} 字 · 聽力 ${dailyDue.listeningDue} 字`
                      : `尚無到期字 · 待測新收藏：拼字 ${dailyDue.spellingFresh} · 聽力 ${dailyDue.listeningFresh}`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('practice')}
                  className="text-xs sm:text-[13px] font-semibold text-amber-300 hover:text-amber-200 transition cursor-pointer whitespace-nowrap"
                >
                  前往單字練習 →
                </button>
              </div>
            )}

            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="搜尋文章"
                value={librarySearch}
                onChange={(e) => setLibrarySearch(e.target.value)}
                placeholder="搜尋文章標題、英文名稱或關鍵字..."
                className="w-full bg-zinc-900 border border-zinc-800 focus:border-amber-400/60 rounded-2xl pl-10 pr-10 py-2.5 min-h-[44px] text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
              />
              {librarySearch && (
                <button
                  type="button"
                  onClick={() => setLibrarySearch('')}
                  aria-label="清除文章搜尋"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
              <div className="flex flex-wrap items-center gap-4 sm:gap-5 w-full">
                <button
                  onClick={() => setLibraryFilter('all')}
                  className={`text-[15px] font-semibold pb-3 -mb-3.5 border-b-2 transition cursor-pointer ${
                    libraryFilter === 'all'
                      ? 'border-amber-300 text-amber-300'
                      : 'border-transparent text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  全部 ({articles.length})
                </button>
                <button
                  onClick={() => setLibraryFilter('starred')}
                  className={`text-[15px] font-semibold pb-3 -mb-3.5 border-b-2 transition cursor-pointer ${
                    libraryFilter === 'starred'
                      ? 'border-amber-300 text-amber-300'
                      : 'border-transparent text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  已收藏 ({articles.filter((a) => a.isStarred).length})
                </button>
                <button
                  onClick={() => setLibraryFilter('queue')}
                  className={`text-[15px] font-semibold pb-3 -mb-3.5 border-b-2 transition whitespace-nowrap cursor-pointer ${
                    libraryFilter === 'queue'
                      ? 'border-emerald-400 text-emerald-300'
                      : 'border-transparent text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  待播清單 ({queueIds.filter((id) => articles.some((a) => a.id === id)).length})
                </button>
                <button
                  type="button"
                  onClick={() => setShowLibraryFilters((v) => !v)}
                  aria-expanded={showLibraryFilters}
                  className={`ml-auto px-3 py-1.5 min-h-[38px] rounded-full text-[13px] font-medium border flex items-center gap-1.5 transition cursor-pointer ${
                    showLibraryFilters || levelFilter !== 'all' || topicFilter !== 'all' || autoNextArticle
                      ? 'bg-amber-400/15 border-amber-400/40 text-amber-200'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>篩選・排序</span>
                </button>
              </div>
            </div>

            {showLibraryFilters && (
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4 space-y-3 text-[13px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-zinc-400 font-medium w-14 shrink-0">排列：</span>
                  <button
                    onClick={() => {
                      setLibrarySortOrder((prev) => (prev === 'newest' ? 'oldest' : 'newest'));
                    }}
                    className="px-3 py-1.5 min-h-[36px] rounded-full font-medium border border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-amber-400/40 flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <ArrowUpDown className="w-3.5 h-3.5 text-amber-300" />
                    {librarySortOrder === 'newest' ? '最新優先' : '最舊優先'}
                  </button>
                  <button
                    onClick={() => {
                      setAutoNextArticle((v) => {
                        const next = !v;
                        showToast(next ? '🔁 已開啟播完自動連播下一篇' : '⏹️ 已關閉自動連播');
                        return next;
                      });
                    }}
                    className={`px-3 py-1.5 min-h-[36px] rounded-full font-medium border transition cursor-pointer ${
                      autoNextArticle
                        ? 'bg-sky-500/15 border-sky-400/40 text-sky-300'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {autoNextArticle ? '🔁 自動連播：開' : '🔁 自動連播：關'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-zinc-400 font-medium w-14 shrink-0">難度：</span>
                  {(['all', 'Easy', 'Med', 'Hard'] as const).map((lv) => (
                    <button
                      key={lv}
                      onClick={() => setLevelFilter(lv)}
                      className={`px-3 py-1.5 min-h-[36px] rounded-full border transition cursor-pointer ${
                        levelFilter === lv
                          ? 'bg-amber-300 text-zinc-950 border-amber-300 font-semibold'
                          : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:text-white'
                      }`}
                    >
                      {lv === 'all' ? '全部難度' : lv}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-zinc-400 font-medium w-14 shrink-0">主題：</span>
                  <button
                    onClick={() => setTopicFilter('all')}
                    className={`px-3 py-1.5 min-h-[36px] rounded-full border transition cursor-pointer ${
                      topicFilter === 'all'
                        ? 'bg-amber-400/20 text-amber-200 border-amber-400/50 font-semibold'
                        : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:text-white'
                    }`}
                  >
                    全部主題
                  </button>
                  {displayedLibraryTopics.map((tp) => (
                    <button
                      key={tp}
                      onClick={() => setTopicFilter(tp)}
                      className={`px-3 py-1.5 min-h-[36px] rounded-full border transition cursor-pointer ${
                        topicFilter === tp
                          ? 'bg-amber-400/20 text-amber-200 border-amber-400/50 font-semibold'
                          : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:text-white'
                      }`}
                    >
                      {tp}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {filteredArticles.length === 0 ? (
              <div className="text-center py-16 text-zinc-400 text-base space-y-2.5">
                <p>目前沒有符合搜尋或篩選條件的文章</p>
                <button
                  onClick={() => {
                    setLibraryFilter('all');
                    setLevelFilter('all');
                    setTopicFilter('all');
                    setLibrarySearch('');
                  }}
                  className="text-sm text-amber-300 underline cursor-pointer"
                >
                  重設搜尋與篩選條件
                </button>
              </div>
            ) : (
              <div className="space-y-3.5">
                {filteredArticles.map((article) => {
                  const isCurrent = article.id === currentArticleId;
                  const isEditing = editingArticleId === article.id;
                  const isMenuOpen = openArticleMenuId === article.id;
                  const isQueued = queueIds.includes(article.id);
                  const artLevel = normalizeDifficultyBadge(article.level, article.sentences || []);
                  const artTopic = inferTopicFromArticle(article);
                  const remainingDays = getRemainingDays(article);

                  return (
                    <div
                      key={article.id}
                      onClick={() => {
                        if (isEditing) return;
                        setOpenArticleMenuId(null);
                        setCurrentArticleId(article.id);
                        setCurrentIndex(0);
                        setLoopMode((m) => (m === 'single' ? 'off' : m));
                        setActiveTab('player');
                      }}
                      className={`relative group bg-zinc-900/90 hover:bg-zinc-800/80 border rounded-2xl p-4 sm:p-5 cursor-pointer transition space-y-2.5 ${
                        isCurrent ? 'border-amber-400/50' : 'border-zinc-800'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[13px] px-2.5 py-0.5 rounded-full bg-zinc-800 text-amber-200/90 font-medium">
                            {artTopic}
                          </span>
                          <span className={`text-[13px] px-2.5 py-0.5 rounded-full border font-semibold ${difficultyBadgeClass(artLevel)}`}>
                            {artLevel}
                          </span>
                          <span className="text-[13px] text-zinc-400">
                            {article.duration} · {article.sentences.length} 句
                          </span>
                          {isQueued && (
                            <span className="text-[13px] px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 font-medium">
                              待播 #{queueIds.indexOf(article.id) + 1}
                            </span>
                          )}
                          {isCurrent && (
                            <span className="text-[13px] px-2.5 py-0.5 rounded-full bg-amber-400/20 text-amber-300 font-medium">
                              目前載入
                            </span>
                          )}
                        </div>

                        <div onClick={(e) => e.stopPropagation()} className="relative flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => toggleStarArticle(article.id)}
                            aria-label={article.isStarred ? '取消收藏' : '收藏文章'}
                            className={`px-2.5 py-1.5 min-h-[36px] rounded-xl text-[13px] font-medium flex items-center gap-1 transition whitespace-nowrap cursor-pointer ${
                              article.isStarred
                                ? 'bg-amber-400/20 text-amber-300 border border-amber-400/30'
                                : 'bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 hover:text-amber-200'
                            }`}
                          >
                            <Star className={`w-3.5 h-3.5 ${article.isStarred ? 'fill-current' : ''}`} />
                            <span className="hidden sm:inline">{article.isStarred ? '已收藏' : '收藏'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setOpenArticleMenuId((cur) => (cur === article.id ? null : article.id))}
                            aria-label="更多文章操作"
                            className="p-2 min-h-[36px] min-w-[36px] rounded-xl bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center transition cursor-pointer"
                          >
                            <MoreHorizontal className="w-4 h-4" />
                          </button>

                          {isMenuOpen && (
                            <>
                              <div
                                className="fixed inset-0 z-20"
                                onClick={() => setOpenArticleMenuId(null)}
                                aria-hidden="true"
                              />
                              <div className="absolute right-0 top-full mt-1.5 w-48 bg-zinc-900 border border-zinc-700 rounded-2xl p-1.5 shadow-2xl z-30 space-y-1 text-sm">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenArticleMenuId(null);
                                    startRenameArticle(article);
                                  }}
                                  className="w-full text-left px-3 py-2 rounded-xl hover:bg-zinc-800 text-zinc-200 flex items-center gap-2 cursor-pointer"
                                >
                                  <Pencil className="w-4 h-4 text-zinc-400" />
                                  重新命名
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenArticleMenuId(null);
                                    toggleQueueArticle(article.id);
                                  }}
                                  className="w-full text-left px-3 py-2 rounded-xl hover:bg-zinc-800 text-zinc-200 flex items-center gap-2 cursor-pointer"
                                >
                                  <span>{isQueued ? '✓ 移出待播清單' : '+ 加入待播清單'}</span>
                                </button>
                                {article.sourceUrl && (
                                  <a
                                    href={article.sourceUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    onClick={() => setOpenArticleMenuId(null)}
                                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-zinc-800 text-amber-300 flex items-center gap-2"
                                  >
                                    <span>🔗 原文（{formatHostname(article.sourceUrl)}）</span>
                                  </a>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenArticleMenuId(null);
                                    deleteArticle(article.id);
                                  }}
                                  className="w-full text-left px-3 py-2 rounded-xl hover:bg-rose-500/20 text-rose-300 flex items-center gap-2 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                  刪除文章
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      </div>

                      {isEditing ? (
                        <div onClick={(e) => e.stopPropagation()} className="flex items-center gap-2 pt-1">
                          <input
                            type="text"
                            autoFocus
                            value={editingTitleValue}
                            onChange={(e) => setEditingTitleValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') saveRenameArticle(article.id);
                              if (e.key === 'Escape') setEditingArticleId(null);
                            }}
                            className="flex-1 bg-zinc-950 border border-amber-400/60 rounded-xl px-3 py-2 text-base text-white focus:outline-none"
                          />
                          <button
                            onClick={() => saveRenameArticle(article.id)}
                            className="px-3.5 py-2 rounded-xl bg-amber-300 text-zinc-950 text-sm font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-4 h-4" /> 儲存
                          </button>
                          <button
                            onClick={() => setEditingArticleId(null)}
                            className="px-3 py-2 rounded-xl bg-zinc-800 text-zinc-300 text-sm cursor-pointer"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <div>
                          <h3 className="text-lg font-semibold text-white leading-snug">{article.title}</h3>
                          {article.titleEn && article.titleEn !== article.title && (
                            <p className="text-sm text-zinc-400 mt-0.5 line-clamp-1">{article.titleEn}</p>
                          )}
                        </div>
                      )}

                      <p className="text-sm text-zinc-300 line-clamp-2 leading-relaxed">{article.summary}</p>

                      {remainingDays !== null && (
                        <p className="text-xs text-zinc-500">
                          未收藏剩 {remainingDays} 天後自動清理 · 點選右上方收藏可永久保留
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 視圖 3：生字庫分頁（純淨自建生字管理） */}
        {activeTab === 'vocab' && (
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 max-w-2xl w-full mx-auto space-y-5">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h2 className="text-xl font-bold text-white">生字庫</h2>
                <p className="text-sm text-zinc-400 mt-0.5">
                  自建 {vocabList.length} 字 · 內建詞庫已排程 {Object.keys(builtinSrs).length} 字
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('practice')}
                className="text-sm bg-amber-300 hover:bg-amber-200 text-zinc-950 font-semibold px-4 py-2.5 min-h-[42px] rounded-full inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                前往單字練習 →
              </button>
            </div>

            {vocabList.length > 0 && (
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  aria-label="搜尋生字"
                  value={vocabSearch}
                  onChange={(e) => setVocabSearch(e.target.value)}
                  placeholder="搜尋單字、音標、中文釋義或例句..."
                  className="w-full bg-zinc-900 border border-zinc-800 focus:border-amber-400/60 rounded-2xl pl-10 pr-10 py-2.5 min-h-[44px] text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                />
                {vocabSearch && (
                  <button
                    type="button"
                    onClick={() => setVocabSearch('')}
                    aria-label="清除生字搜尋"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}

            {vocabList.length === 0 ? (
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 text-center text-sm text-zinc-400">
                尚未收藏自建生字。在閱讀文章時點擊任何單字，即可查字並收藏到這裡。
              </div>
            ) : filteredVocab.length === 0 ? (
              <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-6 text-center space-y-2.5">
                <p className="text-sm text-zinc-300">找不到符合「{vocabSearch}」的生字</p>
                <button
                  type="button"
                  onClick={() => setVocabSearch('')}
                  className="text-sm text-amber-300 underline cursor-pointer"
                >
                  清除搜尋條件
                </button>
              </div>
            ) : (
              <div className="space-y-3.5">
                {filteredVocab.map((v) => (
                  <div
                    key={v.id}
                    className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-3 transition"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xl font-bold text-white min-w-0 [overflow-wrap:anywhere]">{v.word}</span>
                          <button
                            onClick={() => {
                              primeActiveAudioChannels(false);
                              speakText(v.word, 'en-US', playSessionRef.current);
                            }}
                            aria-label={`播放 ${v.word}`}
                            className="p-2 rounded-full bg-amber-400/20 hover:bg-amber-400/30 text-amber-300 transition cursor-pointer"
                          >
                            <Volume2 className="w-4 h-4" />
                          </button>
                          <span
                            className={`text-[13px] px-2.5 py-0.5 rounded-full border ${
                              v.isTested && v.nextReviewAt
                                ? 'bg-sky-500/10 border-sky-400/30 text-sky-300'
                                : 'bg-zinc-800 border-zinc-700 text-zinc-300'
                            }`}
                          >
                            {v.isTested && v.nextReviewAt
                              ? `SRS 間隔 ${v.intervalDays || 1} 天 · ${formatRelativeReviewTime(v.nextReviewAt)}`
                              : '尚未測驗'}
                          </span>
                        </div>
                        {v.phonetic && <p className="text-sm text-zinc-400 [overflow-wrap:anywhere]">{v.phonetic}</p>}
                        <p className="text-base text-amber-200 font-medium break-words">{v.meaning}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                        <button
                          onClick={() => removeFromVocab(v.id, v.word)}
                          title="從生字庫移出"
                          className="px-3 py-1.5 min-h-[38px] rounded-lg bg-zinc-800/80 hover:bg-rose-500/20 border border-zinc-700/80 hover:border-rose-400/40 text-zinc-300 hover:text-rose-200 text-[13px] transition cursor-pointer"
                        >
                          ✕ 移出
                        </button>
                      </div>
                    </div>

                    <button
                      onClick={() => {
                        primeActiveAudioChannels(false);
                        speakText(v.sentenceEn, 'en-US', playSessionRef.current);
                      }}
                      className="text-[13px] bg-zinc-800 hover:bg-zinc-700 text-zinc-200 px-3 py-1.5 rounded-full inline-flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5" /> 聽原句原音
                    </button>

                    <div className="space-y-1 pt-0.5">
                      <p className="text-base text-zinc-200 leading-relaxed">{v.sentenceEn}</p>
                      <p className="text-sm text-zinc-400 leading-relaxed">{v.sentenceZh}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 視圖 4：獨立單字練習分頁（專注寬敞模式） */}
        {activeTab === 'practice' && (
          <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">
            {!(isPracticeSessionActive || isListeningFlashcardActive) && (
              <div className="max-w-2xl w-full mx-auto px-5 sm:px-8 pt-4 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                <div className="px-3 py-1.5 rounded-full bg-zinc-900/90 border border-zinc-800 text-[13px] text-zinc-300 flex items-center gap-2">
                  <span className="text-amber-300 font-semibold">今日複習</span>
                  <span>
                    拼字到期 <strong className="text-white">{dailyDue.spellingDue}</strong> · 聽力到期{' '}
                    <strong className="text-white">{dailyDue.listeningDue}</strong>
                  </span>
                </div>
                <div className="ml-auto flex items-center gap-1 rounded-full bg-zinc-900 border border-zinc-800 p-1">
                  {(
                    [
                      ['spelling', '拼字'],
                      ['listening', '聽力'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPracticeType(id)}
                      aria-pressed={practiceType === id}
                      disabled={practiceType !== id && (isPracticeSessionActive || isAudioQuizActive)}
                      className={`text-sm font-medium px-4 py-1.5 min-h-[38px] rounded-full cursor-pointer transition disabled:opacity-40 disabled:cursor-default ${
                        practiceType === id ? 'bg-amber-400/15 text-amber-300' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {practiceType === 'spelling' ? (
              <VocabClozeQuiz
                mode={vocabPracticeMode}
                onModeChange={setVocabPracticeMode}
                questionCount={vocabQuizCount}
                onQuestionCountChange={setVocabQuizCount}
                userVocab={vocabList}
                builtinSrs={builtinSrs}
                onRecordAnswer={handleRecordQuizAnswer}
                onSaveToUserVocab={savePracticeWordToUserVocab}
                onSpeakText={(text, rateOverride) => {
                  primeActiveAudioChannels(false);
                  return speakText(text, 'en-US', playSessionRef.current, rateOverride);
                }}
                onStopSpeaking={() => {
                  ++playSessionRef.current;
                  stopSharedTtsAudio();
                  cancelSpeechIfBusy(typeof window !== 'undefined' ? window.speechSynthesis : null);
                }}
                onSessionActiveChange={setIsPracticeSessionActive}
              />
            ) : (
              <AudioQuiz
                key={currentScope}
                mode={vocabPracticeMode}
                onModeChange={setVocabPracticeMode}
                questionCount={vocabQuizCount}
                onQuestionCountChange={setVocabQuizCount}
                vocabList={vocabList}
                builtinSrs={builtinSrs}
                builtinListeningSrs={builtinListeningSrs}
                onRecordListeningAnswer={handleRecordListeningAnswer}
                onSaveToUserVocab={(c) => savePracticeWordToUserVocab(c)}
                speakText={speakText}
                prefetchSpeech={prefetchSpeech}
                playSessionRef={playSessionRef}
                showToast={showToast}
                isPlaying={isPlaying}
                isAiAudioActive={voiceEngine === 'ai' && aiTtsStatus !== 'fallback'}
                stopArticle={stopArticleForQuiz}
                onActiveChange={setIsAudioQuizActive}
                onFlashcardActiveChange={setIsListeningFlashcardActive}
                onHandsFreePlayingChange={setIsHandsFreeQuizPlaying}
              />
            )}
          </div>
        )}

        {/* 視圖 5：手機版筆記分頁 */}
        {activeTab === 'notes' && (
          <div className="flex-1 overflow-y-auto p-5 max-w-2xl w-full mx-auto">{renderNotesPanel()}</div>
        )}
      </main>

      {/* 電腦版右側費曼筆記欄（僅於閱讀器分頁顯示，預設展開且可收合） */}
      {activeTab === 'player' && desktopNotesOpen && (
        <aside className="hidden lg:flex lg:flex-col lg:w-96 h-full border-l border-zinc-800/80 bg-zinc-900/30 shrink-0">
          <div className="flex items-center justify-between px-5 pt-4 pb-2.5 border-b border-zinc-800/60 shrink-0">
            <span className="text-[13px] font-medium text-zinc-400">費曼筆記與測驗</span>
            <button
              type="button"
              onClick={() => setDesktopNotesOpen(false)}
              className="inline-flex items-center gap-1.5 text-[13px] text-zinc-300 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 px-2.5 py-1.5 rounded-lg transition cursor-pointer"
              title="收合右側筆記欄"
            >
              <PanelRightClose className="w-3.5 h-3.5" />
              收合筆記
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-5">{renderNotesPanel()}</div>
        </aside>
      )}

      {/* 手機版底部五分頁導覽列（單字練習作答中隱藏，釋放空間給鍵盤與等高面板） */}
      {!(activeTab === 'practice' && (isPracticeSessionActive || isListeningFlashcardActive)) && (
        <nav className="md:hidden fixed bottom-0 inset-x-0 bg-zinc-950/95 backdrop-blur-md border-t border-zinc-900 px-2 pt-1.5 pb-[calc(0.5rem+env(safe-area-inset-bottom))] flex justify-around items-center z-40">
          {[
            { id: 'library', label: '書庫', icon: BookOpen },
            { id: 'player', label: '閱讀', icon: Home },
            { id: 'vocab', label: '生字', icon: Tag },
            { id: 'practice', label: '練習', icon: Sparkles },
            { id: 'notes', label: '筆記', icon: FileText },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as TabType)}
                className={`flex flex-col items-center justify-center gap-1 py-1.5 px-3 min-h-[44px] ${
                  active ? 'text-amber-300' : 'text-zinc-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-xs font-medium">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}


































