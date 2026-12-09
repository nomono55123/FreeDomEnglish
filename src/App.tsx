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
  isUsableTranslation,
  parseTranslationBatchResponse,
} from './lib/articleTranslate';
import { nextArticleAnnouncement, shouldAnnounceTitle } from './lib/announce';
import { isEasyEnglishSource, filterFeedItems } from './lib/easyEnglish';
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
  formatRelativeReviewTime,
  normalizeVocabTermKey,
  type ListeningSrsRecord,
  type QuizCandidate,
  type SrsRecord,
  type VocabPracticeMode,
} from './lib/vocabSrs';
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
  cancelSpeechIfBusy,
  computePreSpeakDelayMs,
  ensureAudioChannelWarm,
  markRealSpeechStarted,
  primeSpeechChannelsSync,
} from './lib/speechWarmup';
import {
  canAttemptAiTts,
  clearActiveFetchAbort,
  createActiveFetchAbort,
  fetchEdgeTtsBlob,
  playTtsBlobOnSharedAudio,
  prefetchEdgeTtsAudio,
  resetAiTtsCircuitBreaker,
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
  mergeSyncState,
  mergeVocabList,
} from './lib/syncMerge';
import { VocabClozeQuiz } from './components/VocabClozeQuiz';
import { AudioQuiz } from './components/AudioQuiz';
import {
  buildPdfFilename,
  buildPdfBodyHtml,
  buildNotionMarkdown,
  escapeHtml,
} from './lib/pdfExport';
import {
  Play,
  Pause,
  SkipBack,
  Lightbulb,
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
type DifficultyLevel = 'Easy' | 'Med' | 'Hard';
type TopicCategory = '心理人性' | '科學大腦' | '金融經濟' | '國際物語' | '國際時事' | '簡易英文';

interface FeedSource {
  name: string;
  url: string;
  topic: TopicCategory;
  hintLevel: DifficultyLevel;
}

const RSS_FEEDS: FeedSource[] = [
  // 🧠 心理與人性思辨
  {
    name: 'NPR Health & Life（身心健康、習慣與生活心理）',
    url: 'https://feeds.npr.org/1128/rss.xml',
    topic: '心理人性',
    hintLevel: 'Easy',
  },
  {
    name: 'Aeon Essays（深度哲學、心理學與人性長文）',
    url: 'https://aeon.co/feed.rss',
    topic: '心理人性',
    hintLevel: 'Hard',
  },
  // 🔬 科學與大腦奧秘
  {
    name: 'ScienceDaily — Mind & Brain（大腦與行為科學）',
    url: 'https://www.sciencedaily.com/rss/mind_brain.xml',
    topic: '科學大腦',
    hintLevel: 'Med',
  },
  {
    name: 'ScienceDaily — Strange & Offbeat（新奇科學發現）',
    url: 'https://www.sciencedaily.com/rss/strange_offbeat.xml',
    topic: '科學大腦',
    hintLevel: 'Med',
  },
  // 📈 金融、經濟與市場心理
  {
    name: 'NPR Business（商業趨勢、職場與經濟故事）',
    url: 'https://feeds.npr.org/1006/rss.xml',
    topic: '金融經濟',
    hintLevel: 'Easy',
  },
  {
    name: 'The Conversation（學者剖析經濟、金融與社會趨勢）',
    url: 'https://theconversation.com/us/articles.atom',
    topic: '金融經濟',
    hintLevel: 'Hard',
  },
  // 🌍 國際視野與文化物語
  {
    name: 'NPR Stories（深度人物與文化故事）',
    url: 'https://feeds.npr.org/1001/rss.xml',
    topic: '國際物語',
    hintLevel: 'Med',
  },
  {
    name: 'BBC News（全球深度文字報導）',
    url: 'https://feeds.bbci.co.uk/news/world/rss.xml',
    topic: '國際物語',
    hintLevel: 'Med',
  },
  // 🌐 國際時事（全球地緣政治、能源石油、世界股市）
  {
    name: 'Al Jazeera World（全球地緣政治、俄烏與能源局勢）',
    url: 'https://www.aljazeera.com/xml/rss/all.xml',
    topic: '國際時事',
    hintLevel: 'Med',
  },
  {
    name: 'CNBC World Markets（世界股市、原油與全球總經）',
    url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100727362',
    topic: '國際時事',
    hintLevel: 'Med',
  },
  // 🌱 簡易英文
  {
    name: 'VOA Learning English - All About America（美國之音慢速簡易英文）',
    url: 'https://learningenglish.voanews.com/api/zbmroml-vomx-tpeqboo_',
    topic: '簡易英文',
    hintLevel: 'Easy',
  },
  {
    name: 'Breaking News English（分級時事英文）',
    url: 'https://breakingnewsenglish.com/rss.xml',
    topic: '簡易英文',
    hintLevel: 'Easy',
  },
  {
    name: 'News in Levels（分級新聞，僅 Level 1）',
    url: 'https://www.newsinlevels.com/feed/',
    topic: '簡易英文',
    hintLevel: 'Easy',
  },
];
const TOPIC_LIST: TopicCategory[] = ['心理人性', '科學大腦', '金融經濟', '國際物語', '國際時事', '簡易英文'];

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

// 依文章內容與來源推斷四大興趣主題標籤
const inferTopicFromArticle = (art: Article, fallbackTopic?: TopicCategory): TopicCategory => {
  if (fallbackTopic) return fallbackTopic;
  if (isEasyEnglishSource(art.sourceUrl)) return '簡易英文';
  const rawText = `${art.title || ''} ${art.sourceUrl || ''}`.toLowerCase();
  if (/aljazeera|ukraine|russia|oil|crude|opec|global market|geopolitic|nato|tariff|gaza|israel|iran|world economy/.test(rawText)) {
    return '國際時事';
  }
  const existing = (art as any).topic as TopicCategory | undefined;
  if (existing && TOPIC_LIST.includes(existing)) return existing;

  const text = `${art.title} ${art.titleEn || ''} ${art.summary} ${art.sourceUrl || ''}`.toLowerCase();
  if (/brain|sleep|memory|neuro|science|quantum|climate|oscillation|el nino|cell|基因|大腦|睡眠|科學|氣候/.test(text)) {
    return '科學大腦';
  }
  if (/market|economy|economic|bank|stock|trade|finance|inflation|投資|經濟|金融|市場/.test(text)) {
    return '金融經濟';
  }
  if (/mind|psych|habit|meaning|human|emotion|behavior|哲學|心理|人性|習慣|意義/.test(text)) {
    return '心理人性';
  }
  return '國際物語';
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
  const [isLooping, setIsLooping] = useState<boolean>(false);
  const [subtitleMode, setSubtitleMode] = useState<SubtitleMode>('bilingual');
  const [audioMode, setAudioMode] = useState<AudioMode>('en_only');
  const [speechRate, setSpeechRate] = useState<number>(0.8);
  const [pauseGap, setPauseGap] = useState<number>(1.2);
  const [autoResumeAfterLookup, setAutoResumeAfterLookup] = useState<boolean>(
    () => localStorage.getItem('hydrogen_auto_resume_lookup') !== '0'
  );

  // 書庫雙軸篩選與排序
  const [libraryFilter, setLibraryFilter] = useState<'all' | 'starred' | 'queue'>('all');
  const [levelFilter, setLevelFilter] = useState<'all' | DifficultyLevel>('all');
  const [topicFilter, setTopicFilter] = useState<'all' | TopicCategory>('all');
  const [librarySortOrder, setLibrarySortOrder] = useState<'newest' | 'oldest'>('newest');

  const [editingArticleId, setEditingArticleId] = useState<string | null>(null);
  const [editingTitleValue, setEditingTitleValue] = useState<string>('');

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
  const [importTopic, setImportTopic] = useState<TopicCategory>('心理人性');
  const [simplifyLevel, setSimplifyLevel] = useState(false);
  const [isImportingAI, setIsImportingAI] = useState(false);
  const [fetchingFeedUrl, setFetchingFeedUrl] = useState<string | null>(null);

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

  const activeTabRef = useRef<TabType>(activeTab);
  activeTabRef.current = activeTab;
  const voiceEngineRef = useRef<VoiceEngineMode>(voiceEngine);
  voiceEngineRef.current = voiceEngine;
  const preferredEnVoiceRef = useRef<string>(preferredEnVoice);
  preferredEnVoiceRef.current = preferredEnVoice;
  const preferredZhVoiceRef = useRef<string>(preferredZhVoice);
  preferredZhVoiceRef.current = preferredZhVoice;
  const sentenceStartTimeRef = useRef<number>(0);
  const playSessionRef = useRef<number>(0);
  const speechAttemptRef = useRef<number>(0);
  const lastAudioActiveAtRef = useRef<number>(0);
  const lastAiFallbackToastAtRef = useRef<number>(0);
  const articleSequenceRef = useRef<boolean>(false);
  const wasPlayingBeforeLookupRef = useRef<boolean>(false);
  const isLookupOpenRef = useRef<boolean>(false);
  const pendingTitleAnnounceRef = useRef<string | null>(null);
  const prevBtnTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef<boolean>(false);
  const activeSentenceRef = useRef<HTMLDivElement | null>(null);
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
        geminiKey,
      });
    }, 5000);
    return () => clearTimeout(timer);
  }, [articles, vocabList, capturedIds, userNotes, fetchedHistory, quizAnswers, builtinSrs, builtinListeningSrs, geminiKey, authSession?.username, currentScope]);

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

  const prefetchSpeech = (
    text: string,
    lang: 'en-US' | 'zh-TW',
    rateOverride?: number
  ) => {
    const cleanText = text.trim();
    if (!cleanText || voiceEngineRef.current !== 'ai' || !canAttemptAiTts()) return;
    const voicePref =
      lang === 'en-US' ? preferredEnVoiceRef.current : preferredZhVoiceRef.current;
    const aiVoice = resolveAiVoiceForRole(lang, voicePref);
    if (!aiVoice) return;
    prefetchEdgeTtsAudio({
      text: cleanText,
      voice: aiVoice.shortName,
      rate: rateOverride ?? speechRate,
    });
  };

  const speakText = (
    text: string,
    lang: 'en-US' | 'zh-TW',
    sessionId: number,
    rateOverride?: number
  ): Promise<void> => {
    const cleanText = text.trim();
    if (!cleanText || playSessionRef.current !== sessionId || typeof window === 'undefined') {
      return Promise.resolve();
    }

    const attemptId = ++speechAttemptRef.current;
    const rate = rateOverride ?? speechRate;
    const voicePref =
      lang === 'en-US' ? preferredEnVoiceRef.current : preferredZhVoiceRef.current;
    const aiVoice = voiceEngineRef.current === 'ai' ? resolveAiVoiceForRole(lang, voicePref) : null;
    const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;

    stopSharedTtsAudio();
    const didCancel = cancelSpeechIfBusy(synth);
    const delayMs = computePreSpeakDelayMs({
      lastActiveAt: lastAudioActiveAtRef.current,
      nowMs: Date.now(),
      didCancelBusySpeech: didCancel,
    });

    const speakLocalFallback = (): Promise<void> =>
      new Promise((resolve) => {
        if (
          !synth ||
          playSessionRef.current !== sessionId ||
          speechAttemptRef.current !== attemptId
        ) {
          resolve();
          return;
        }

        const utterance = new SpeechSynthesisUtterance(cleanText);
        utterance.lang = lang;
        utterance.rate = rate;

        const voices = synth.getVoices();
        const preferred = resolveVoicePreference(voices, lang, voicePref);
        if (preferred) {
          utterance.voice = preferred;
          if (preferred.lang) utterance.lang = preferred.lang;
        }

        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          lastAudioActiveAtRef.current = Date.now();
          resolve();
        };
        utterance.onend = finish;
        utterance.onerror = finish;
        lastAudioActiveAtRef.current = Date.now();
        markRealSpeechStarted();
        synth.speak(utterance);
      });

    if (aiVoice && canAttemptAiTts()) {
      const fetchCtrl = createActiveFetchAbort();
      const warmupPromise =
        delayMs >= SPEECH_WARMUP_DELAY_MS
          ? (primeSpeechChannelsSync(), ensureAudioChannelWarm(delayMs))
          : delayMs > 0
          ? new Promise<boolean>((resolve) => {
              window.setTimeout(() => resolve(true), delayMs);
            })
          : Promise.resolve(true);

      return (async () => {
        try {
          const [{ blob }] = await Promise.all([
            fetchEdgeTtsBlob({
              text: cleanText,
              voice: aiVoice.shortName,
              rate,
              signal: fetchCtrl.signal,
            }),
            warmupPromise,
          ]);
          clearActiveFetchAbort(fetchCtrl);

          if (
            playSessionRef.current !== sessionId ||
            speechAttemptRef.current !== attemptId
          ) {
            return;
          }

          setAiTtsStatus('ready');
          lastAudioActiveAtRef.current = Date.now();
          const outcome = await playTtsBlobOnSharedAudio(blob, {
            signal: fetchCtrl.signal,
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
          await warmupPromise.catch(() => {});
          if (
            playSessionRef.current !== sessionId ||
            speechAttemptRef.current !== attemptId
          ) {
            return;
          }
          if (!canAttemptAiTts()) {
            setAiTtsStatus('fallback');
            if (Date.now() - lastAiFallbackToastAtRef.current > 30_000) {
              lastAiFallbackToastAtRef.current = Date.now();
              showToast('📶 語音服務暫時忙碌／離線，已自動切換本機語音保底');
            }
          }
          await speakLocalFallback();
        }
      })();
    }

    if (delayMs >= SPEECH_WARMUP_DELAY_MS) {
      primeSpeechChannelsSync();
      return ensureAudioChannelWarm(delayMs).then(speakLocalFallback, speakLocalFallback);
    }
    if (delayMs > 0) {
      return new Promise<void>((resolve) => {
        window.setTimeout(() => {
          void speakLocalFallback().then(resolve);
        }, delayMs);
      });
    }
    return speakLocalFallback();
  };

  const previewVoice = (lang: 'en-US' | 'zh-TW') => {
    if (typeof window === 'undefined') return;
    const voicePref = lang === 'en-US' ? preferredEnVoice : preferredZhVoice;
    const usesAi =
      voiceEngine === 'ai' && resolveAiVoiceForRole(lang, voicePref) !== null;
    if (!usesAi && !('speechSynthesis' in window)) {
      showToast('此瀏覽器不支援語音朗讀');
      return;
    }
    primeSpeechChannelsSync();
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
        ? 'Hello, this is a voice preview for Hydrogen.'
        : '你好，這是 Hydrogen 的中文語音試聽。';
    void speakText(sampleText, lang, sessionId);
  };

  const waitMs = (ms: number, sessionId: number) =>
    new Promise<void>((resolve) => {
      setTimeout(() => {
        if (playSessionRef.current === sessionId) resolve();
      }, ms);
    });

  useEffect(() => {
    const wasArticlePlaying = articleSequenceRef.current;
    articleSequenceRef.current = isPlaying;
    if (!isPlaying) {
      pendingTitleAnnounceRef.current = null;
      // 文章本來就沒在播：playSessionRef 可能正被隨堂考等朗讀使用，不可打斷
      if (!wasArticlePlaying) return;
    }

    stopSharedTtsAudio();
    cancelSpeechIfBusy(typeof window !== 'undefined' ? window.speechSynthesis : null);
    const sessionId = ++playSessionRef.current;
    if (!isPlaying) return;

    sentenceStartTimeRef.current = Date.now();
    const sentence = currentArticle.sentences[currentIndex];
    if (!sentence) {
      pendingTitleAnnounceRef.current = null;
      setIsPlaying(false);
      return;
    }

    const upcomingSentence = currentArticle.sentences[currentIndex + 1];

    const runSequence = async () => {
      const announceTitle = shouldAnnounceTitle(pendingTitleAnnounceRef.current, currentArticle.id, currentIndex);
      pendingTitleAnnounceRef.current = null;
      if (announceTitle) {
        if (audioMode !== 'zh_en') {
          prefetchSpeech(sentence.en, 'en-US');
        } else {
          prefetchSpeech(sentence.zh, 'zh-TW');
        }
        await speakText(nextArticleAnnouncement(currentArticle.titleEn, currentArticle.title), 'en-US', sessionId);
        await waitMs(1000, sessionId);
        if (playSessionRef.current !== sessionId) return;
      }

      if (upcomingSentence) {
        prefetchSpeech(upcomingSentence.en, 'en-US');
        if (audioMode !== 'en_only') {
          prefetchSpeech(upcomingSentence.zh, 'zh-TW');
        }
      }

      if (audioMode === 'en_only') {
        await speakText(sentence.en, 'en-US', sessionId);
      } else if (audioMode === 'en_zh') {
        prefetchSpeech(sentence.zh, 'zh-TW');
        await speakText(sentence.en, 'en-US', sessionId);
        await waitMs(450, sessionId);
        await speakText(sentence.zh, 'zh-TW', sessionId);
      } else {
        prefetchSpeech(sentence.en, 'en-US');
        await speakText(sentence.zh, 'zh-TW', sessionId);
        await waitMs(450, sessionId);
        await speakText(sentence.en, 'en-US', sessionId);
      }

      if (playSessionRef.current !== sessionId) return;
      await waitMs(pauseGap * 1000, sessionId);

      if (playSessionRef.current !== sessionId) return;
      if (isLooping) {
        setIsPlaying(false);
        setTimeout(() => setIsPlaying(true), 40);
      } else if (currentIndex < currentArticle.sentences.length - 1) {
        setCurrentIndex((prev) => prev + 1);
      } else if (autoNextRef.current && articlesRef.current.length > 1) {
        const validQueue = queueIdsRef.current.filter((qid) => articlesRef.current.some((a) => a.id === qid));
        const playlist = validQueue.length > 0 ? validQueue : articlesRef.current.map((a) => a.id);
        const curPos = playlist.indexOf(currentArticle.id);
        const nextId = curPos >= 0 ? playlist[(curPos + 1) % playlist.length] : playlist[0];
        if (nextId && nextId !== currentArticle.id) {
          stopSharedTtsAudio();
          cancelSpeechIfBusy(typeof window !== 'undefined' ? window.speechSynthesis : null);
          setCurrentIndex(0);
          pendingTitleAnnounceRef.current = nextId;
          setCurrentArticleId(nextId);
          showToast('⏭️ 自動連播下一篇...');
        } else {
          setIsPlaying(false);
          showToast('🎉 待播清單全部聽讀完成！');
        }
      } else {
        setIsPlaying(false);
        showToast('🎉 本篇聽讀完成！');
      }
    };

    runSequence();

    return () => {
      stopSharedTtsAudio();
      cancelSpeechIfBusy(typeof window !== 'undefined' ? window.speechSynthesis : null);
    };
  }, [isPlaying, currentIndex, currentArticleId, audioMode, pauseGap, speechRate, isLooping, autoNextArticle, queueIds]);

  // 隨堂考開始前同步停文章：flushSync 讓播放 effect 的 cleanup 在返回前跑完，不會切掉隨堂考的第一句
  const stopArticleForQuiz = () => {
    articleSequenceRef.current = false;
    pendingTitleAnnounceRef.current = null;
    flushSync(() => setIsPlaying(false));
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (activeTabRef.current === 'practice') return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        primeSpeechChannelsSync();
        setIsPlaying((p) => !p);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        triggerSmartPrev();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        setIsLooping(false);
        setCurrentIndex((prev) => Math.min(currentArticle.sentences.length - 1, prev + 1));
      } else if (e.key.toLowerCase() === 'b') {
        toggleCapture(currentSentence.id);
      } else if (e.key.toLowerCase() === 'm') {
        cycleSubtitleMode();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentIndex, currentArticle, subtitleMode]);

  const triggerSmartPrev = () => {
    primeSpeechChannelsSync();
    const elapsed = (Date.now() - sentenceStartTimeRef.current) / 1000;
    stopSharedTtsAudio();
    cancelSpeechIfBusy(typeof window !== 'undefined' ? window.speechSynthesis : null);
    if (elapsed > 1.5 || currentIndex === 0) {
      sentenceStartTimeRef.current = Date.now();
      setIsPlaying(false);
      setTimeout(() => setIsPlaying(true), 40);
      showToast('↺ 重聽本句');
    } else {
      setIsLooping(false);
      setCurrentIndex((prev) => Math.max(0, prev - 1));
      setIsPlaying(true);
      showToast('⏮ 回到上一句');
    }
  };

  const handlePrevPointerDown = () => {
    primeSpeechChannelsSync();
    longPressTriggeredRef.current = false;
    prevBtnTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setIsLooping((prev) => {
        const next = !prev;
        showToast(next ? '🔒 已開啟單句無限循環' : '🔓 已解除單句循環');
        return next;
      });
      setIsPlaying(true);
    }, 550);
  };

  const handlePrevPointerUp = () => {
    if (prevBtnTimerRef.current) {
      clearTimeout(prevBtnTimerRef.current);
      prevBtnTimerRef.current = null;
    }
    if (!longPressTriggeredRef.current) {
      triggerSmartPrev();
    }
  };

  const toggleCapture = (sentenceId: string) => {
    setCapturedIds((prev) => {
      const exists = prev.includes(sentenceId);
      if (exists) {
        showToast('已取消靈感標記');
        return prev.filter((id) => id !== sentenceId);
      } else {
        showToast('💡 已標記靈感上下文');
        return [...prev, sentenceId];
      }
    });
  };

  const [queuePanelOpen, setQueuePanelOpen] = useState(true);
  const [pocketMode, setPocketMode] = useState(false);
  const wakeLockRef = useRef<any>(null);

  useEffect(() => {
    let active = true;
    const requestWakeLock = async () => {
      if (!pocketMode) {
        if (wakeLockRef.current) {
          try { await wakeLockRef.current.release(); } catch {}
          wakeLockRef.current = null;
        }
        return;
      }
      try {
        if ('wakeLock' in navigator && active) {
          wakeLockRef.current = await (navigator as any).wakeLock.request('screen');
        }
      } catch {}
    };

    requestWakeLock();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && pocketMode) {
        requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (wakeLockRef.current) {
        try { wakeLockRef.current.release(); } catch {}
        wakeLockRef.current = null;
      }
    };
  }, [pocketMode]);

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
      primeSpeechChannelsSync();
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
    topic: TopicCategory = '國際物語',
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

  const handleFetchFromWeb = async (feed: FeedSource) => {
    setFetchingFeedUrl(feed.url);
    try {
      showToast(`📡 正在抓取【${feed.topic}】最新完整報導...`);
      const res = await fetchWithTimeout(`/api/news?url=${encodeURIComponent(feed.url)}`, {}, 10000);
      const data = await res.json();

      const feedItems: any[] = data.ok && Array.isArray(data.items) ? filterFeedItems(feed.url, data.items) : [];
      if (feedItems.length > 0) {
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
          showToast(
            `⚠️ 此來源暫無可抓的新文章（略過 ${skippedDup} 篇已讀、${skippedTopic} 篇相似題材、${skippedQuality} 篇非完整正文）`
          );
          return;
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
      } else {
        showToast(`⚠️ 無法取得該頻道內容（${data.error || '請稍後再試'}）`);
      }
    } catch {
      showToast('⚠️ 抓取發生異常，請確認伺服器是否正在運行');
    } finally {
      setFetchingFeedUrl(null);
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
    const artTopic = (currentArticle as any).topic || '國際物語';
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

  const exportToPdf = async () => {
    if (isExportingPdf) return;
    setIsPlaying(false);
    try { window.speechSynthesis.cancel(); } catch {}

    const artTopic = (currentArticle as any).topic || '國際物語';
    const safeFilename = buildPdfFilename(currentArticle.title, currentArticle.titleEn);
    const bodyHtml = buildPdfBodyHtml({
      article: currentArticle,
      noteText: userNotes[currentArticle.id] || '',
      capturedIds,
      vocabWords: vocabList.map((v) => v.word),
      quizAnswers: quizAnswers[currentArticle.id] || {},
      topic: artTopic,
    });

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
      measureHost.remove();
      const contentHeight = measuredHeight + 16;
      const safeScale = Math.max(0.8, Math.min(1.5, 4000 / contentHeight));

      const worker = html2pdf()
        .set({
          margin: [10, 10, 10, 10],
          filename: safeFilename,
          image: { type: 'jpeg', quality: 0.94 },
          html2canvas: {
            scale: safeScale,
            useCORS: true,
            backgroundColor: '#ffffff',
            width: 718,
            height: contentHeight,
            windowWidth: 718,
            windowHeight: contentHeight,
            x: 0,
            y: 0,
            scrollX: 0,
            scrollY: 0,
            onclone: (clonedDoc: Document) => {
              clonedDoc.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => node.remove());
              const clonedAppRoot = clonedDoc.getElementById('root');
              if (clonedAppRoot) clonedAppRoot.style.display = 'none';
              clonedDoc.documentElement.style.cssText =
                `background:#ffffff;margin:0;padding:0;width:718px;height:${contentHeight}px;overflow:visible;-webkit-text-size-adjust:100%;text-size-adjust:100%;`;
              clonedDoc.body.style.cssText =
                `background:#ffffff;margin:0;padding:0;width:718px;height:${contentHeight}px;overflow:visible;-webkit-text-size-adjust:100%;text-size-adjust:100%;`;
              const overlay = clonedDoc.querySelector('.html2pdf__overlay') as HTMLElement | null;
              if (overlay) {
                overlay.style.cssText =
                  `position:static;left:0;top:0;opacity:1;width:718px;height:${contentHeight}px;overflow:visible;margin:0;padding:0;background:#ffffff;`;
              }
              const box = clonedDoc.querySelector('.html2pdf__container') as HTMLElement | null;
              if (box) {
                box.style.cssText =
                  `position:static;left:0;top:0;width:718px;height:${contentHeight}px;overflow:visible;margin:0;padding:0;background:#ffffff;`;
              }
            },
          },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        })
        .from(container);

      const pdfBlob: Blob = await worker.outputPdf('blob');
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
  <title>${escapeHtml(currentArticle.title || 'Hydrogen 雙語精讀講義')}</title>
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
  const cycleSpeechRate = () => {
    const rates = [0.75, 0.85, 1.0, 1.15];
    const next = rates[(rates.indexOf(speechRate) + 1) % rates.length];
    setSpeechRate(next);
    showToast(`語速切換為 ${next.toFixed(2)}x`);
  };

  if (!authSession) {
    return (
      <div className="min-h-[100dvh] bg-zinc-950 text-zinc-100 flex flex-col items-center justify-center p-5 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-[calc(1.25rem+env(safe-area-inset-bottom))] selection:bg-amber-400/30">
        <div className="w-full max-w-md bg-zinc-900/90 border border-zinc-800/90 rounded-3xl p-7 shadow-2xl space-y-6">
          <div className="text-center space-y-2">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-amber-400/15 border border-amber-400/30 text-amber-300 text-xl font-bold mb-1">
              H₂
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-50">
              雙語深度有聲書庫
            </h1>
            <p className="text-xs text-zinc-400 leading-relaxed">
              設定一組專屬帳號與密碼，即可在手機與電腦之間即時同步外媒長文、語境生字庫與費曼筆記。
            </p>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-400 block">自訂帳號 ID（英文或數字）</label>
              <input
                type="text"
                value={authUsernameInput}
                onChange={(e) => setAuthUsernameInput(e.target.value)}
                placeholder="例如：yuting"
                autoComplete="username"
                className="w-full px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400/70"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-400 block">通行密碼</label>
              <input
                type="password"
                value={authPasswordInput}
                onChange={(e) => setAuthPasswordInput(e.target.value)}
                placeholder="輸入自訂密碼（首次輸入即自動建立帳號）"
                autoComplete="current-password"
                className="w-full px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400/70"
              />
            </div>

            {authErrorMsg && (
              <div className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                ⚠️ {authErrorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={isAuthSubmitting}
              className="w-full py-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 active:scale-[0.99] text-zinc-950 font-bold text-sm transition shadow-lg shadow-amber-400/10 disabled:opacity-50 cursor-pointer"
            >
              {isAuthSubmitting ? '正在開啟專屬書庫...' : '進入我的專屬書庫（自動記憶登入）'}
            </button>
          </form>

          <div className="pt-2 border-t border-zinc-800/80 flex flex-col items-center gap-2 text-center">
            <button
              type="button"
              onClick={handleGuestMode}
              className="text-xs text-zinc-400 hover:text-amber-300 transition underline underline-offset-4 cursor-pointer"
            >
              先以訪客模式體驗（免設密碼，僅存於此裝置）
            </button>
            <span className="text-[11px] text-zinc-900">
              登入一次後系統將自動記住此裝置，無需重複輸入密碼
            </span>
          </div>
        </div>
      </div>
    );
  }

  const subtitleLabel = { bilingual: '中英對照', en: '純英字幕', blind: '盲聽模式' }[subtitleMode];
  const audioLabel = { en_zh: '先英後中', en_only: '純英文', zh_en: '先中後英' }[audioMode];
  const capturedForCurrent = currentArticle.sentences.filter((s) => capturedIds.includes(s.id));

  const formatHostname = (url: string) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return '來源網頁';
    }
  };

  const renderLyricsArea = () => (
    <div className="flex-1 overflow-y-auto px-6 py-24 space-y-6 scroll-smooth">
      {subtitleMode === 'blind' ? (
        <div className="flex flex-col items-center justify-center text-center py-12 space-y-4">
          <div className="w-20 h-20 rounded-full bg-amber-500/10 border border-amber-400/30 flex items-center justify-center animate-pulse">
            <Headphones className="w-9 h-9 text-amber-300" />
          </div>
          <p className="text-zinc-300 text-lg font-medium">盲聽專注模式</p>
          <p className="text-zinc-500 text-sm">
            第 {currentIndex + 1} / {currentArticle.sentences.length} 句 · 閉上眼睛用耳朵接收語感
          </p>
        </div>
      ) : (
        currentArticle.sentences.map((s, idx) => {
          const isActive = idx === currentIndex;
          const isCaptured = capturedIds.includes(s.id);
          return (
            <div
              key={s.id}
              ref={isActive ? activeSentenceRef : null}
              onClick={() => {
                primeSpeechChannelsSync();
                setCurrentIndex(idx);
                setShadowingResult(null);
                setIsPlaying(true);
              }}
              className={`transition-all duration-300 cursor-pointer rounded-2xl p-3.5 -mx-3.5 ${
                isActive
                  ? 'opacity-100 bg-zinc-900/60 border border-zinc-800/80'
                  : 'opacity-35 hover:opacity-75'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <p
                  className={`leading-relaxed font-medium ${
                    isActive ? 'text-xl md:text-2xl text-white' : 'text-base text-zinc-400'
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
                <div className="flex items-center gap-1 shrink-0">
                  {isActive && isLooping && (
                    <span className="text-xs bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full">
                      🔒 循環
                    </span>
                  )}
                  {isCaptured && (
                    <span className="text-xs bg-amber-400/20 text-amber-300 px-2 py-0.5 rounded-full">
                      💡
                    </span>
                  )}
                </div>
              </div>

              {subtitleMode === 'bilingual' && (
                <p
                  className={`mt-2 leading-relaxed ${
                    isActive ? 'text-base md:text-lg text-amber-200/90' : 'text-sm text-zinc-500'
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

  const renderNotesPanel = () => {
    const quizList = currentArticle.quiz || [];
    const currentAnswers = quizAnswers[currentArticle.id] || {};
    const quizScore = scoreQuiz(quizList, currentAnswers);
    const hasPersonalNote = Boolean((userNotes[currentArticle.id] || '').trim());

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">費曼內化筆記</h2>
          <div className="flex items-center gap-1.5">
            <button
              onClick={exportToPdf}
              disabled={isExportingPdf}
              className="flex items-center gap-1 text-xs bg-amber-400/15 hover:bg-amber-400/25 text-amber-300 border border-amber-400/40 px-2.5 py-1.5 rounded-full transition disabled:opacity-50 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              {isExportingPdf ? '生成 PDF 中...' : '輸出 PDF'}
            </button>
            <button
              onClick={copyNotionMarkdown}
              className="flex items-center gap-1 text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 px-2.5 py-1.5 rounded-full transition cursor-pointer"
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
            className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-zinc-800/40 transition cursor-pointer"
          >
            <span className="flex items-center gap-1.5 text-xs font-medium text-amber-300">
              <Sparkles className="w-4 h-4" />
              AI 概略骨架
              {capturedForCurrent.length > 0 && (
                <span className="text-[11px] text-zinc-400 font-normal">
                  （含 {capturedForCurrent.length} 句金句）
                </span>
              )}
            </span>
            <span className="flex items-center gap-1 text-[11px] text-zinc-400">
              {showSkeletonBox ? '收合' : '防暴雷 · 點擊展開'}
              {showSkeletonBox ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </span>
          </button>

          {showSkeletonBox && (
            <div className="px-4 pb-4 pt-1 space-y-3 border-t border-zinc-800/80">
              <p className="text-sm text-zinc-200 leading-relaxed">
                <span className="text-zinc-400">一句話核心：</span>
                {currentArticle.summary}
              </p>

              {capturedForCurrent.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-zinc-800/80">
                  <p className="text-xs text-zinc-400">你標記的靈感金句：</p>
                  {capturedForCurrent.map((s) => (
                    <div key={s.id} className="text-xs bg-zinc-950/70 p-2.5 rounded-xl text-zinc-300">
                      <p>{cleanZhPrefix(cleanZhPrefix(s.zh))}</p>
                      <p className="text-zinc-500 mt-0.5">{s.en}</p>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-1.5 pt-1">
                {currentArticle.keywords.map((kw) => (
                  <span
                    key={kw}
                    className="text-xs px-2.5 py-0.5 rounded-full bg-amber-400/15 text-amber-300 border border-amber-400/20"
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
              <p className="text-sm font-semibold text-white">🎯 核心理解測驗 (3–5 題)</p>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                用簡單英文選擇題確認有沒有抓到文章重點
              </p>
            </div>
            {quizList.length > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-400/15 text-amber-300 border border-amber-400/30 font-medium">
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
                  className="p-1.5 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={isGeneratingQuiz}
                  onClick={() => generateComprehensionQuiz(currentArticle)}
                  title="重新生成題目"
                  className="p-1.5 rounded-full bg-zinc-800 hover:bg-zinc-700 text-amber-300 transition disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isGeneratingQuiz ? 'animate-spin' : ''}`} />
                </button>
              </div>
            )}
          </div>

          {quizList.length === 0 ? (
            <div className="bg-zinc-950/70 border border-zinc-800/80 rounded-xl p-4 text-center space-y-3">
              <p className="text-xs text-zinc-400 leading-relaxed">
                聽完或讀完這篇後，按一下由 AI 針對文章核心出 3–5 題簡單英文測驗（結果會快取在本篇，不重複扣額度）。
              </p>
              <button
                type="button"
                disabled={isGeneratingQuiz}
                onClick={() => generateComprehensionQuiz(currentArticle)}
                className="w-full py-2.5 rounded-full bg-amber-300 hover:bg-amber-200 text-zinc-950 font-semibold text-sm flex items-center justify-center gap-1.5 transition disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className={`w-4 h-4 ${isGeneratingQuiz ? 'animate-spin' : ''}`} />
                {isGeneratingQuiz ? 'AI 出題中...' : '✨ 生成理解測驗'}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {quizList.map((q, qIdx) => {
                const picked = currentAnswers[qIdx];
                const isAnswered = typeof picked === 'number';
                return (
                  <div
                    key={qIdx}
                    className="bg-zinc-950/70 border border-zinc-800/80 rounded-xl p-3 space-y-2"
                  >
                    <p className="text-xs font-medium text-zinc-100 leading-relaxed">
                      <span className="text-amber-300 mr-1.5">Q{qIdx + 1}.</span>
                      {q.question}
                    </p>
                    <div className="space-y-1.5">
                      {q.options.map((opt, oIdx) => {
                        const isPicked = picked === oIdx;
                        const isRight = q.answerIndex === oIdx;
                        let styleClass =
                          'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-amber-400/50';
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
                            className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition flex items-start gap-2 ${styleClass}`}
                          >
                            <span className="font-semibold shrink-0">{String.fromCharCode(65 + oIdx)}.</span>
                            <span>{opt}</span>
                          </button>
                        );
                      })}
                    </div>
                    {isAnswered && (
                      <p className="text-[11px] text-amber-200/90 bg-zinc-900/80 rounded-lg px-2.5 py-2 leading-relaxed">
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
            className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-zinc-800/40 transition cursor-pointer"
          >
            <span className="text-xs font-medium text-zinc-200 flex items-center gap-1.5">
              📝 我的重新詮釋（筆記／口述）
              {hasPersonalNote && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  已筆記
                </span>
              )}
            </span>
            {showPersonalNoteBox ? (
              <ChevronUp className="w-3.5 h-3.5 text-zinc-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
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
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/50"
              />
              <button
                type="button"
                onClick={handleVoiceNote}
                className={`w-full py-2.5 rounded-full font-medium text-sm flex items-center justify-center gap-2 transition ${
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
                <span className="text-xs font-medium text-zinc-200 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>🔗 原文網址</span>
                </span>
                {!isEditingUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSourceUrlArticleId(currentArticle.id);
                      setEditingSourceUrlValue(currentArticle.sourceUrl || '');
                    }}
                    className="text-[11px] px-2.5 py-1 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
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
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-400/50"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingSourceUrlArticleId(null)}
                      className="px-3 py-1.5 rounded-full text-xs text-zinc-400 hover:text-zinc-200 border border-zinc-800 hover:border-zinc-700 transition inline-flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                      取消
                    </button>
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-full text-xs font-medium bg-amber-300 hover:bg-amber-200 text-zinc-950 transition inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                      儲存網址
                    </button>
                  </div>
                </form>
              ) : displayUrl ? (
                <a
                  href={displayUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-xs text-amber-300/90 hover:text-amber-200 underline underline-offset-2 break-all leading-relaxed"
                >
                  {displayUrl}
                </a>
              ) : (
                <p className="text-xs text-zinc-500 leading-relaxed">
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
      return true;
    }),
    librarySortOrder
  );

  return (
    <div className="h-[100dvh] overflow-hidden pt-[env(safe-area-inset-top)] bg-zinc-950 text-zinc-100 flex flex-col md:flex-row selection:bg-amber-400/30">
      {toastMsg && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 bg-zinc-800/95 border border-amber-400/30 text-amber-200 text-xs px-4 py-2 rounded-full shadow-xl backdrop-blur">
          {toastMsg}
        </div>
      )}

      {/* 單字快查彈窗 */}
      {selectedWord && (
        <div
          onClick={closeWordLookup}
          className="fixed inset-0 z-50 bg-black/60 flex items-end md:items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:pb-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-zinc-900 border border-zinc-800 rounded-3xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-xl font-bold text-white">{selectedWord.word}</h3>
                  <button
                    onClick={() => {
                      primeSpeechChannelsSync();
                      speakText(selectedWord.word, 'en-US', playSessionRef.current);
                    }}
                    className="p-1.5 rounded-full bg-amber-400/20 text-amber-300"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-xs text-zinc-400 mt-0.5">{selectedWord.phonetic}</p>
              </div>
              <button onClick={closeWordLookup} className="text-zinc-500 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            {(() => {
              const tokens = tokenizeSentence(selectedWord.sentenceEn);
              const prevR = extendPhraseRange(tokens, selectedWord.start, selectedWord.end, 'prev');
              const nextR = extendPhraseRange(tokens, selectedWord.start, selectedWord.end, 'next');
              const btn = 'flex-1 py-1.5 rounded-full border border-zinc-700 text-zinc-300 text-xs disabled:opacity-30';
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
            <p className="text-base text-amber-200">{selectedWord.meaning}</p>
            <div className="bg-zinc-950 rounded-xl p-3 text-xs space-y-1">
              <p className="text-zinc-300">{selectedWord.sentenceEn}</p>
              <p className="text-zinc-500">{selectedWord.sentenceZh}</p>
            </div>
            <button
              onClick={addSelectedToVocab}
              className="w-full py-2.5 rounded-full bg-amber-300 text-zinc-950 font-semibold text-sm"
            >
              + 加入無壓力生字庫
            </button>
          </div>
        </div>
      )}

      {/* 四大興趣主題抓外媒彈窗 */}
      {showFeedModal && (
        <div
          onClick={() => setShowFeedModal(false)}
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg md:max-w-4xl bg-zinc-900 border border-zinc-800 rounded-3xl p-5 md:p-6 space-y-4 max-h-[85dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white flex items-center gap-2">
                <Globe className="w-5 h-5 text-amber-300" />
                依興趣主題抓取英文長文
              </h3>
              <button onClick={() => setShowFeedModal(false)} className="text-zinc-500">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              依你的六大興趣分組，抓入後會自動依句長與用字算出 <span className="text-emerald-300 font-medium">Easy</span> / <span className="text-amber-300 font-medium">Med</span> / <span className="text-rose-300 font-medium">Hard</span> 難度標籤。
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {TOPIC_LIST.map((topicName) => {
                const feedsInTopic = RSS_FEEDS.filter((f) => f.topic === topicName);
                return (
                  <div key={topicName} className="space-y-1.5">
                    <div className="text-xs font-semibold text-amber-300/90 px-1">{topicName}</div>
                    <div className="space-y-1.5">
                      {feedsInTopic.map((feed) => {
                        const isLoading = fetchingFeedUrl === feed.url;
                        return (
                          <button
                            key={feed.url}
                            disabled={fetchingFeedUrl !== null}
                            onClick={() => handleFetchFromWeb(feed)}
                            className="w-full flex items-center justify-between gap-2 p-3 rounded-2xl bg-zinc-950 hover:bg-zinc-800/80 border border-zinc-800 text-left transition disabled:opacity-50 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-medium text-white truncate md:whitespace-normal md:leading-snug">{feed.name}</p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className={`text-[11px] px-2 py-0.5 rounded-full border font-medium ${difficultyBadgeClass(feed.hintLevel)}`}>
                                {feed.hintLevel}
                              </span>
                              <span className="text-xs px-2.5 py-1 rounded-full bg-amber-400/15 text-amber-300 flex items-center gap-1">
                                <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
                                {isLoading ? '抓取中...' : '抓一篇'}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 匯入文章彈窗 */}
      {showImportModal && (
        <div
          onClick={() => setShowImportModal(false)}
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-zinc-900 border border-zinc-800 rounded-3xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">貼上英文文章或網址生成雙語有聲書</h3>
              <button onClick={() => setShowImportModal(false)} className="text-zinc-500">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={importTitle}
                onChange={(e) => setImportTitle(e.target.value)}
                placeholder="文章標題（選填）"
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400/50"
              />
              <select
                value={importTopic}
                onChange={(e) => setImportTopic(e.target.value as TopicCategory)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400/50"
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
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3.5 text-sm text-white focus:outline-none focus:border-amber-400/50"
            />
            <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer">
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
              className="w-full py-3 rounded-full bg-amber-300 hover:bg-amber-200 disabled:opacity-50 text-zinc-950 font-semibold text-sm"
            >
              {isImportingAI ? '✨ 正在處理中...' : '建立雙語有聲書並開始聽'}
            </button>
          </div>
        </div>
      )}

      {/* 設定與 API Key 彈窗 */}
      {showSettingsModal && (
        <div
          onClick={() => setShowSettingsModal(false)}
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-zinc-900 border border-zinc-800 rounded-3xl p-5 space-y-4 max-h-[90dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">AI 引擎與播放微調</h3>
              <button onClick={() => setShowSettingsModal(false)} className="text-zinc-500">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs text-zinc-300 font-medium">Gemini API Key（AIzaSy 格式）</label>
                <a
                  href="https://aistudio.google.com/app/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-amber-300 underline"
                >
                  前往 Google AI Studio 申請 ↗
                </a>
              </div>
              <input
                type="password"
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                placeholder="貼上 AIzaSy 開頭的標準金鑰"
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400/50"
              />
              <p className="text-[11px] text-zinc-500 leading-relaxed">
                未填金鑰時一樣可享 0.3 秒極速中文翻譯；填入標準金鑰後，系統會在背景自動進行上下文語義潤飾與語境單字對齊。
              </p>
            </div>

            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <div className="flex justify-between text-xs">
                <span className="text-zinc-400">句尾呼吸留白時間</span>
                <span className="text-amber-300 font-medium">{pauseGap} 秒</span>
              </div>
              <input
                type="range"
                min={0}
                max={3}
                step={0.3}
                value={pauseGap}
                onChange={(e) => setPauseGap(parseFloat(e.target.value))}
                className="w-full accent-amber-300"
              />
            </div>

            <div className="pt-2 border-t border-zinc-800 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-zinc-200">查字關閉後自動續播</div>
                <div className="text-[11px] text-zinc-500 leading-snug">
                  查生字時會立刻暫停朗讀；關閉查字視窗時自動接續播放（關閉則維持暫停）。
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAutoResumeAfterLookup((v) => !v)}
                className={`shrink-0 px-3 py-1 rounded-full text-xs font-medium border transition cursor-pointer ${
                  autoResumeAfterLookup
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                    : 'bg-zinc-950 border-zinc-700 text-zinc-400'
                }`}
              >
                {autoResumeAfterLookup ? '開啟' : '維持暫停'}
              </button>
            </div>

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
                <div className="pt-2 border-t border-zinc-800 space-y-2.5">
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-200">
                        朗讀語音選擇（{isAiMode ? 'Edge AI 高音質 · 免下載' : '本機高音質優先'}）
                      </div>
                    </div>
                    <div className="flex items-center gap-1 rounded-full bg-zinc-950 border border-zinc-800 p-0.5 shrink-0">
                      <button
                        type="button"
                        aria-pressed={isAiMode}
                        onClick={() => {
                          resetAiTtsCircuitBreaker();
                          setAiTtsStatus('ready');
                          setVoiceEngine('ai');
                        }}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition cursor-pointer ${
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
                        onClick={() => setVoiceEngine('local')}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition cursor-pointer ${
                          !isAiMode
                            ? 'bg-amber-400/20 text-amber-300 border border-amber-400/40'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        僅本機語音
                      </button>
                    </div>
                  </div>

                  <div className="text-[11px] text-zinc-500 leading-snug">
                    {isAiMode
                      ? '由 Cloudflare 代理微軟 AI 真人語音（0 Gemini Token 消耗），iPhone 免裝音色包即可選男女英美腔；斷網或逾時 4.5 秒會自動無痛切換本機語音。'
                      : '順位：高音質 > 增強音質 > 一般音質（已過濾搞怪與機械音）。若已下載高音質卻仍顯示一般音質，請滑掉瀏覽器重開或改選「跟隨系統預設」。'}
                  </div>

                  {isAiMode && aiTtsStatus === 'fallback' && (
                    <button
                      type="button"
                      onClick={() => {
                        resetAiTtsCircuitBreaker();
                        setAiTtsStatus('ready');
                        showToast('✅ 已重設連線狀態，下次播音將重試 AI 高音質');
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-400/30 text-[11px] text-amber-200 hover:bg-amber-500/15 transition cursor-pointer"
                    >
                      📶 目前因離線／連線異常暫由本機語音代唸（點此立即重試 AI 高音質）
                    </button>
                  )}

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span>英文語音</span>
                      <span className="text-zinc-500">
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
                        onChange={(e) => setPreferredEnVoice(e.target.value)}
                        onFocus={refreshDeviceVoices}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-xs text-zinc-100 focus:outline-none focus:border-amber-300/60"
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
                        className="shrink-0 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 transition cursor-pointer"
                      >
                        試聽
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span>中文語音</span>
                      <span className="text-zinc-500">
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
                        onChange={(e) => setPreferredZhVoice(e.target.value)}
                        onFocus={refreshDeviceVoices}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-xs text-zinc-100 focus:outline-none focus:border-amber-300/60"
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
                        className="shrink-0 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 transition cursor-pointer"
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
                      className="pt-1 text-[11px] text-zinc-400"
                    >
                      <summary className="cursor-pointer select-none text-zinc-400 hover:text-zinc-200 transition">
                        查看本機偵測到的語音與安裝路徑（{inspectedVoices.length} 個）
                      </summary>
                      <div className="mt-2 p-2.5 rounded-lg bg-zinc-950/80 border border-zinc-800 space-y-2">
                        <div className="text-[11px] text-zinc-500 leading-relaxed">
                          iPhone 系統限制：iOS Safari 會隱藏下載的高音質，只把預設一般音質交給本機 API；建議切回上方「AI 高音質（推薦）」即可免裝即用！
                        </div>
                        {inspectedVoices.length === 0 ? (
                          <div className="text-zinc-500">
                            尚未偵測到語音清單，可先點上方「試聽」或重新開啟瀏覽器。
                          </div>
                        ) : (
                          <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                            {inspectedVoices.map((v, idx) => (
                              <div
                                key={`${v.voiceURI || v.name}-${idx}`}
                                className="flex items-center justify-between gap-2 text-[11px] py-0.5 border-b border-zinc-800/60 last:border-b-0"
                              >
                                <div className="min-w-0 truncate text-zinc-300">
                                  <span>{v.name}</span>{' '}
                                  <span className="text-zinc-500">({v.lang})</span>
                                </div>
                                <span
                                  className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] ${
                                    v.filteredOut
                                      ? 'bg-zinc-800 text-zinc-500'
                                      : v.qualityTier === 'premium'
                                      ? 'bg-emerald-500/20 text-emerald-300'
                                      : v.qualityTier === 'enhanced'
                                      ? 'bg-amber-500/20 text-amber-300'
                                      : 'bg-zinc-800 text-zinc-400'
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

            <div className="pt-2 border-t border-zinc-800 space-y-1 text-[11px] text-zinc-500 leading-relaxed">
              <div className="text-zinc-300 font-medium">內建單字庫資料來源與授權標註</div>
              <p>
                • TOEIC 雙語詞庫：
                <a
                  href="https://huggingface.co/datasets/kknono668/toeic-vocab-tw"
                  target="_blank"
                  rel="noreferrer"
                  className="text-amber-300/80 underline"
                >
                  kknono668/toeic-vocab-tw
                </a>
                （CC BY-SA 4.0）
              </p>
              <p>
                • NGSL 2818 日常高頻：RealKai42/qwerty-learner · 補充例句：KyleBing/english-vocabulary
              </p>
            </div>

            <button
              onClick={() => {
                setShowSettingsModal(false);
                showToast('設定已儲存');
              }}
              className="w-full py-2.5 rounded-full bg-amber-300 text-zinc-950 font-semibold text-sm"
            >
              完成
            </button>
          </div>
        </div>
      )}

      {/* 電腦版左側極簡導覽 */}
      <aside className="hidden md:flex md:w-60 lg:w-64 h-full border-r border-zinc-800/80 bg-zinc-900/40 p-4 flex-col justify-between shrink-0">
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xl font-bold tracking-tight text-white">Hydrogen</span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={handleLogout}
                title="點擊切換帳號或登出"
                className="px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-700 hover:border-amber-400 text-xs text-zinc-200 flex items-center gap-1.5 transition cursor-pointer shrink-0 whitespace-nowrap"
              >
                <span className={`w-2 h-2 rounded-full ${authSession.isGuest ? 'bg-zinc-500' : 'bg-emerald-400'}`} />
                <span className="max-w-[56px] truncate font-medium">{authSession.username}</span>
                <span className="text-[10px] text-amber-400">切換</span>
              </button>
              <button
                onClick={() => setShowSettingsModal(true)}
                className="p-1.5 rounded-lg bg-zinc-800/80 border border-zinc-700 text-zinc-300 hover:text-amber-300"
                title="AI 與語音設定"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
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
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition ${
                    active
                      ? 'bg-amber-400/15 text-amber-300'
                      : 'text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800/80 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-1">
              <button
                onClick={() => setQueuePanelOpen((o) => !o)}
                className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300 hover:text-emerald-200 transition text-left"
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
                className={`px-2 py-0.5 rounded-full text-[11px] font-medium border transition whitespace-nowrap ${
                  autoNextArticle
                    ? 'bg-sky-500/15 border-sky-400/40 text-sky-300'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {autoNextArticle ? '🔁 連播：開' : '🔁 連播：關'}
              </button>
            </div>

            {queuePanelOpen && (
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                {queueIds.filter((id) => articles.some((a) => a.id === id)).length === 0 ? (
                  <p className="text-[11px] text-zinc-500 leading-relaxed">
                    尚未加入文章，可至「文章書庫」點選 <span className="text-zinc-300">+ 待播</span> 排隊。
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
                          className={`group flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl text-xs transition cursor-pointer ${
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
                            className="text-zinc-500 hover:text-rose-400 px-1 shrink-0"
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

        <div className="bg-zinc-900/80 border border-zinc-800 rounded-xl p-3 space-y-1.5 text-[11px] text-zinc-400">
          <div className="flex items-center gap-1.5 text-zinc-300 font-medium">
            <Keyboard className="w-3.5 h-3.5 text-amber-300" />
            鍵盤快捷鍵
          </div>
          <div className="flex justify-between"><span>播放 / 暫停</span><kbd className="text-zinc-300">Space</kbd></div>
          <div className="flex justify-between"><span>智慧上一句</span><kbd className="text-zinc-300">←</kbd></div>
          <div className="flex justify-between"><span>靈感捕手標記</span><kbd className="text-zinc-300">B</kbd></div>
        </div>
      </aside>

      {/* 中央主工作區 */}
      <main
        className={`flex-1 flex flex-col h-full min-w-0 overflow-hidden md:pb-0 ${
          activeTab === 'practice' && (isPracticeSessionActive || isListeningFlashcardActive)
            ? 'pb-0'
            : 'pb-[calc(4rem+env(safe-area-inset-bottom))]'
        }`}
      >
        {!(activeTab === 'practice' && (isPracticeSessionActive || isListeningFlashcardActive)) && (
        <header className="px-5 py-3 border-b border-zinc-900 flex flex-col gap-2.5 shrink-0 bg-zinc-950 z-10">
          <div className="flex items-center justify-between gap-2">
            <div className="md:hidden flex items-center gap-2">
              <span className="text-lg font-bold text-white">Hydrogen</span>
              <button
                onClick={handleLogout}
                title="點擊切換帳號或登出"
                className="px-2 py-0.5 rounded-full bg-zinc-900 border border-zinc-700 text-[11px] text-zinc-200 flex items-center gap-1 shrink-0 whitespace-nowrap"
              >
                <span className={`w-1.5 h-1.5 rounded-full ${authSession.isGuest ? 'bg-zinc-500' : 'bg-emerald-400'}`} />
                <span className="max-w-[60px] truncate">{authSession.username}</span>
                <span className="text-amber-400">切換</span>
              </button>
              {!(activeTab === 'practice' && practiceType === 'listening') && (
              <button
                onClick={() => {
                  if (!isPlaying) primeSpeechChannelsSync();
                  setPocketMode(true);
                  if (!isPlaying) setIsPlaying(true);
                  showToast('🌙 已進入口袋省電防誤觸模式（雙擊螢幕退出）');
                }}
                title="純黑省電＋螢幕不休眠＋防誤觸"
                className="md:hidden px-3.5 py-3 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-xs font-medium flex items-center gap-1.5 transition shrink-0"
              >
                🌙 口袋
              </button>
              )}
            </div>
            <div className="hidden md:flex items-center gap-2 min-w-0">
              <span className="text-sm font-medium text-white truncate">{currentArticle.title}</span>
              <span className={`text-[11px] px-2 py-0.5 rounded-full border font-medium shrink-0 ${difficultyBadgeClass(normalizeDifficultyBadge(currentArticle.level, currentArticle.sentences))}`}>
                {normalizeDifficultyBadge(currentArticle.level, currentArticle.sentences)}
              </span>
              <span className="text-xs text-zinc-500 shrink-0">
                ({currentIndex + 1} / {currentArticle.sentences.length} 句)
              </span>
              {currentArticle.sourceUrl && (
                <a
                  href={currentArticle.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] px-2.5 py-0.5 rounded-full bg-zinc-900 border border-zinc-800 text-amber-300/90 hover:text-amber-200 hover:border-amber-400/40 shrink-0 transition"
                  title={currentArticle.sourceUrl}
                >
                  🔗 {formatHostname(currentArticle.sourceUrl)} ↗
                </a>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {activeTab !== 'practice' && (
                <button
                  onClick={() => setShowFeedModal(true)}
                  className="px-3 py-1.5 rounded-full text-xs font-medium bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-amber-300 flex items-center gap-1.5 transition"
                >
                  <Globe className="w-3.5 h-3.5" />
                  抓外媒文章
                </button>
              )}
              {activeTab === 'player' && (
                <button
                  onClick={() => setShowShadowingBar((s) => !s)}
                  className={`px-2.5 py-1.5 rounded-full text-xs border flex items-center gap-1 transition ${
                    showShadowingBar
                      ? 'bg-amber-400/20 border-amber-400/40 text-amber-300'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">跟讀評分</span>
                </button>
              )}
              <button
                onClick={() => setShowSettingsModal(true)}
                className="md:hidden p-1.5 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400"
              >
                <Settings className="w-4 h-4" />
              </button>

              {activeTab !== 'practice' && (
                <button
                  onClick={() => setShowImportModal(true)}
                  className="text-xs bg-amber-300 hover:bg-amber-200 text-zinc-950 font-semibold px-3 py-1.5 rounded-full flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  貼上文章
                </button>
              )}
            </div>
          </div>

          {activeTab === 'player' && (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={cycleSubtitleMode}
                className="px-3 py-1 rounded-full text-xs font-medium bg-zinc-900 border border-zinc-800 text-zinc-200 hover:border-amber-400/40"
              >
                {subtitleLabel}
              </button>
              <button
                onClick={cycleAudioMode}
                className="px-3 py-1 rounded-full text-xs font-medium bg-zinc-900 border border-zinc-800 text-zinc-200 hover:border-amber-400/40"
              >
                {audioLabel}
              </button>
              <button
                onClick={cycleSpeechRate}
                className="px-3 py-1 rounded-full text-xs font-medium bg-zinc-900 border border-zinc-800 text-amber-200/90 hover:border-amber-400/40"
              >
                語速 {speechRate.toFixed(2)}x
              </button>
              <button
                onClick={() => toggleStarArticle(currentArticle.id)}
                className={`px-3 py-1 rounded-full text-xs font-medium border flex items-center gap-1 whitespace-nowrap shrink-0 ${
                  currentArticle.isStarred
                    ? 'bg-amber-400/15 border-amber-400/40 text-amber-300'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                }`}
              >
                <Star className="w-3 h-3 fill-current" />
                {currentArticle.isStarred ? '已收藏' : '收藏'}
              </button>
              <button
                onClick={() => {
                  const resetSentences = currentArticle.sentences.map((s) => ({
                    ...s,
                    zh: '⏳ 正在重新排隊翻譯...',
                  }));
                  setArticles((prev) =>
                    prev.map((a) => (a.id === currentArticle.id ? { ...a, sentences: resetSentences } : a))
                  );
                  streamTranslateArticle(currentArticle.id, resetSentences);
                }}
                className="px-3 py-1 rounded-full text-xs font-medium bg-zinc-900 border border-zinc-800 text-amber-300/90 hover:border-amber-400/40 flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" /> 重新翻譯
              </button>

              {isLooping && (
                <button
                  onClick={() => setIsLooping(false)}
                  className="px-3 py-1 rounded-full text-xs font-medium bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 flex items-center gap-1"
                >
                  <Repeat className="w-3 h-3" /> 單句循環中（點此解除）
                </button>
              )}
            </div>
          )}
        </header>
        )}

        {/* 視圖 1：精讀播放器 */}
        {activeTab === 'player' && (
          <div className="flex-1 flex flex-col min-h-0 max-w-2xl w-full mx-auto">
            <div className="md:hidden px-5 pt-2 flex items-center justify-between gap-2 text-xs text-zinc-500 shrink-0">
              <span className="truncate">
                {currentArticle.title} ({currentIndex + 1}/{currentArticle.sentences.length})
              </span>
              {currentArticle.sourceUrl && (
                <a
                  href={currentArticle.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-amber-300 shrink-0 underline"
                >
                  🔗 原文 ↗
                </a>
              )}
            </div>

            {renderLyricsArea()}

            {showShadowingBar && (
              <div className="mx-5 mb-2 bg-zinc-900 border border-zinc-800 rounded-2xl p-3 space-y-2 shrink-0">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-amber-300 flex items-center gap-1.5">
                    <Award className="w-4 h-4" /> 跟讀發音評分 (Shadowing)
                  </span>
                  <button
                    onClick={startShadowing}
                    className={`px-3 py-1 rounded-full text-xs font-semibold flex items-center gap-1.5 ${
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
                  <div className="bg-zinc-950 rounded-xl p-2.5 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">辨識：{shadowingResult.spoken}</span>
                      <span className="text-emerald-400 font-bold text-sm">
                        {shadowingResult.score} 分
                      </span>
                    </div>
                    {shadowingResult.missedWords.length > 0 && (
                      <p className="text-amber-300/90">
                        可加強發音：{shadowingResult.missedWords.join(', ')}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="px-5 py-3.5 bg-zinc-950 border-t border-zinc-900 flex items-center justify-between gap-3 select-none shrink-0">
              <button
                onPointerDown={handlePrevPointerDown}
                onPointerUp={handlePrevPointerUp}
                onPointerLeave={() => {
                  if (prevBtnTimerRef.current) clearTimeout(prevBtnTimerRef.current);
                }}
                className={`flex-1 py-3 rounded-full border text-sm font-medium flex items-center justify-center gap-1.5 active:scale-95 transition ${
                  isLooping
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                    : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-200'
                }`}
              >
                <SkipBack className="w-4 h-4" />
                {isLooping ? '循環中' : '上一句'}
              </button>

              <button
                onClick={() => {
                  if (!isPlaying) primeSpeechChannelsSync();
                  setIsPlaying(!isPlaying);
                }}
                className="flex-[1.3] py-3.5 rounded-full bg-white hover:bg-zinc-100 text-zinc-950 text-base font-bold flex items-center justify-center gap-2 shadow-lg active:scale-95 transition"
              >
                {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current" />}
                {isPlaying ? '暫停' : '播放'}
              </button>

              <button
                onClick={() => toggleCapture(currentSentence.id)}
                className={`flex-1 py-3 rounded-full text-sm font-semibold flex items-center justify-center gap-1.5 active:scale-95 transition ${
                  capturedIds.includes(currentSentence.id)
                    ? 'bg-amber-300 text-zinc-950'
                    : 'bg-amber-400/20 text-amber-300 border border-amber-400/30'
                }`}
              >
                <Lightbulb className="w-4 h-4" />
                靈感捕手
              </button>
            </div>
          </div>
        )}

        {/* 視圖 2：獨立文章書庫分頁（支援難度與興趣主題雙軸篩選） */}
        {activeTab === 'library' && (
          <div className="flex-1 overflow-y-auto p-6 max-w-3xl w-full mx-auto space-y-4">
            {/* 輕量「繼續閱讀」快捷條：一鍵回到目前載入文章與上次句子 */}
            {articles.some((a) => a.id === currentArticleId) && currentArticle && (
              <div className="bg-zinc-900/90 border border-amber-400/30 rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] text-amber-300/90 font-medium">
                    繼續閱讀 · 第 {Math.min(currentIndex + 1, Math.max(1, currentArticle.sentences.length))} /{' '}
                    {currentArticle.sentences.length} 句
                  </div>
                  <div className="text-xs sm:text-sm font-semibold text-white truncate">
                    {currentArticle.title}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('player')}
                  className="shrink-0 px-3.5 py-1.5 rounded-full bg-amber-300 hover:bg-amber-200 text-zinc-950 font-semibold text-xs inline-flex items-center gap-1 transition cursor-pointer"
                >
                  <Play className="w-3 h-3 fill-current" />
                  繼續閱讀
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
              <div className="flex flex-wrap items-center gap-3 sm:gap-5 w-full">
                <button
                  onClick={() => setLibraryFilter('all')}
                  className={`text-sm font-semibold pb-3 -mb-3.5 border-b-2 transition ${
                    libraryFilter === 'all'
                      ? 'border-amber-300 text-amber-300'
                      : 'border-transparent text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  全部文章 ({articles.length})
                </button>
                <button
                  onClick={() => setLibraryFilter('starred')}
                  className={`text-sm font-semibold pb-3 -mb-3.5 border-b-2 transition ${
                    libraryFilter === 'starred'
                      ? 'border-amber-300 text-amber-300'
                      : 'border-transparent text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  已收藏 (⭐ {articles.filter((a) => a.isStarred).length})
                </button>
                <button
                  onClick={() => setLibraryFilter('queue')}
                  className={`text-sm font-semibold pb-3 -mb-3.5 border-b-2 transition whitespace-nowrap ${
                    libraryFilter === 'queue'
                      ? 'border-emerald-400 text-emerald-300'
                      : 'border-transparent text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  待播清單 ({queueIds.filter((id) => articles.some((a) => a.id === id)).length})
                </button>
                <div className="ml-auto flex items-center gap-2">
                  <button
                    onClick={() => {
                      setLibrarySortOrder((prev) => (prev === 'newest' ? 'oldest' : 'newest'));
                    }}
                    title="切換文章排列順序"
                    className="px-2.5 py-1 rounded-full text-xs font-medium border border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-amber-400/40 flex items-center gap-1 transition whitespace-nowrap cursor-pointer"
                  >
                    <ArrowUpDown className="w-3 h-3 text-amber-300" />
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
                    className={`px-3 py-1 rounded-full text-xs font-medium border transition whitespace-nowrap ${
                      autoNextArticle
                        ? 'bg-sky-500/15 border-sky-400/40 text-sky-300'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {autoNextArticle ? '🔁 自動連播：開' : '🔁 自動連播：關'}
                  </button>
                </div>
              </div>
            </div>

            {/* 難度與主題雙軸獨立兩行過濾 */}
            <div className="space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-zinc-400 font-medium w-11 shrink-0">難度：</span>
                {(['all', 'Easy', 'Med', 'Hard'] as const).map((lv) => (
                <button
                  key={lv}
                  onClick={() => setLevelFilter(lv)}
                  className={`px-2.5 py-1 rounded-full border transition cursor-pointer ${
                    levelFilter === lv
                      ? 'bg-amber-300 text-zinc-950 border-amber-300 font-semibold'
                      : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                  }`}
                >
                  {lv === 'all' ? '全部難度' : lv}
                </button>
              ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-zinc-400 font-medium w-11 shrink-0">主題：</span>
                <button
                onClick={() => setTopicFilter('all')}
                className={`px-2.5 py-1 rounded-full border transition cursor-pointer ${
                  topicFilter === 'all'
                    ? 'bg-amber-400/20 text-amber-300 border-amber-400/50 font-semibold'
                    : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                }`}
              >
                全部主題
              </button>
              {TOPIC_LIST.map((tp) => (
                <button
                  key={tp}
                  onClick={() => setTopicFilter(tp)}
                  className={`px-2.5 py-1 rounded-full border transition cursor-pointer ${
                    topicFilter === tp
                      ? 'bg-amber-400/20 text-amber-300 border-amber-400/50 font-semibold'
                      : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                  }`}
                >
                  {tp}
                </button>
              ))}
              </div>
            </div>

            {filteredArticles.length === 0 ? (
              <div className="text-center py-16 text-zinc-500 text-sm space-y-2">
                <p>目前沒有符合篩選條件的文章</p>
                <button
                  onClick={() => {
                    setLibraryFilter('all');
                    setLevelFilter('all');
                    setTopicFilter('all');
                  }}
                  className="text-xs text-amber-300 underline cursor-pointer"
                >
                  重設所有篩選條件
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredArticles.map((article) => {
                  const isCurrent = article.id === currentArticleId;
                  const isEditing = editingArticleId === article.id;
                  const artLevel = normalizeDifficultyBadge(article.level, article.sentences || []);
                  const artTopic = inferTopicFromArticle(article);
                  const remainingDays = getRemainingDays(article);
                  const pubLabel = article.publishedAt
                    ? new Date(article.publishedAt).toLocaleDateString('zh-TW', {
                        month: '2-digit',
                        day: '2-digit',
                      })
                    : null;

                  return (
                    <div
                      key={article.id}
                      onClick={() => {
                        if (isEditing) return;
                        setCurrentArticleId(article.id);
                        setCurrentIndex(0);
                        setIsLooping(false);
                        setActiveTab('player');
                      }}
                      className={`group bg-zinc-900/90 hover:bg-zinc-800/80 border rounded-2xl p-4 cursor-pointer transition space-y-2.5 ${
                        isCurrent ? 'border-amber-400/50' : 'border-zinc-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs px-2.5 py-0.5 rounded-full bg-zinc-800 text-amber-200/90 font-medium">
                            {artTopic}
                          </span>
                          <span className={`text-xs px-2.5 py-0.5 rounded-full border font-semibold ${difficultyBadgeClass(artLevel)}`}>
                            {artLevel}
                          </span>
                          <span className="text-xs px-2.5 py-0.5 rounded-full bg-zinc-800 text-zinc-400">
                            {article.duration} · {article.sentences.length} 句
                          </span>
                          {pubLabel && (
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-zinc-800/80 text-zinc-400">
                              發布 {pubLabel}
                            </span>
                          )}
                          {remainingDays !== null && (
                            <span
                              title="未收藏文章超過 7 天會自動清理，點右側收藏即可永久保留"
                              className="text-[11px] px-2 py-0.5 rounded-full bg-zinc-800/80 text-zinc-400"
                            >
                              未收藏剩 {remainingDays} 天
                            </span>
                          )}
                          {isCurrent && (
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 font-medium">
                              目前載入
                            </span>
                          )}
                        </div>

                        <div onClick={(e) => e.stopPropagation()} className="flex items-center gap-1.5">
                          <button
                            onClick={() => startRenameArticle(article)}
                            className="p-1.5 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-white transition"
                            title="重新命名"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>

                          <button
                            onClick={() => toggleStarArticle(article.id)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 transition whitespace-nowrap shrink-0 ${
                              article.isStarred
                                ? 'bg-amber-400/20 text-amber-300 border border-amber-400/30'
                                : 'bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-amber-200'
                            }`}
                          >
                            <Star className={`w-3.5 h-3.5 ${article.isStarred ? 'fill-current' : ''}`} />
                            {article.isStarred ? '已收藏' : '收藏'}
                          </button>
                          <button
                            onClick={() => toggleQueueArticle(article.id)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 transition whitespace-nowrap shrink-0 ${
                              queueIds.includes(article.id)
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                                : 'bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-emerald-200'
                            }`}
                          >
                            {queueIds.includes(article.id)
                              ? `✓ 待播 #${queueIds.indexOf(article.id) + 1}`
                              : '+ 待播'}
                          </button>

                          <button
                            onClick={() => deleteArticle(article.id)}
                            className="p-1.5 rounded-lg bg-zinc-800/80 hover:bg-red-500/20 text-zinc-400 hover:text-red-400 transition"
                            title="刪除文章"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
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
                            className="flex-1 bg-zinc-950 border border-amber-400/60 rounded-xl px-3 py-1.5 text-sm text-white focus:outline-none"
                          />
                          <button
                            onClick={() => saveRenameArticle(article.id)}
                            className="px-3 py-1.5 rounded-xl bg-amber-300 text-zinc-950 text-xs font-semibold flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" /> 儲存
                          </button>
                          <button
                            onClick={() => setEditingArticleId(null)}
                            className="px-2.5 py-1.5 rounded-xl bg-zinc-800 text-zinc-400 text-xs"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <div>
                          <h3 className="text-base font-semibold text-white leading-snug">{article.title}</h3>
                          {article.titleEn && article.titleEn !== article.title && (
                            <p className="text-xs text-zinc-500 mt-0.5">{article.titleEn}</p>
                          )}
                        </div>
                      )}

                      <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">{article.summary}</p>

                      {article.sourceUrl && (
                        <a
                          href={article.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-[11px] text-amber-300/80 hover:text-amber-300 underline decoration-amber-400/40 truncate max-w-full"
                        >
                          🔗 原文出處：{article.sourceUrl}
                        </a>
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
          <div className="flex-1 overflow-y-auto p-6 max-w-2xl w-full mx-auto space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h2 className="text-lg font-bold text-white">生字庫</h2>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  自建 {vocabList.length} 字 · 內建詞庫已排程 {Object.keys(builtinSrs).length} 字
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('practice')}
                className="text-xs bg-amber-300 hover:bg-amber-200 text-zinc-950 font-semibold px-3.5 py-2 rounded-full inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                前往單字練習 →
              </button>
            </div>

            <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl px-3.5 py-2 text-xs text-zinc-400">
              自建生字收藏清單（{vocabList.length} 字）· 新文章出現舊單字時會自動微亮標記
            </div>

            <div className="space-y-3">
              {vocabList.map((v) => (
                <div
                  key={v.id}
                  className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 space-y-2.5 transition"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-lg font-bold text-white min-w-0 [overflow-wrap:anywhere]">{v.word}</span>
                        <button
                          onClick={() => {
                            primeSpeechChannelsSync();
                            speakText(v.word, 'en-US', playSessionRef.current);
                          }}
                          className="p-1 rounded-full bg-amber-400/20 text-amber-300"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full border ${
                            v.isTested && v.nextReviewAt
                              ? 'bg-sky-500/10 border-sky-400/30 text-sky-300'
                              : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                          }`}
                        >
                          {v.isTested && v.nextReviewAt
                            ? `SRS 間隔 ${v.intervalDays || 1} 天 · ${formatRelativeReviewTime(v.nextReviewAt)}`
                            : '尚未測驗'}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-500 [overflow-wrap:anywhere]">{v.phonetic}</p>
                      <p className="text-sm text-amber-200 font-medium break-words">{v.meaning}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                      <button
                        onClick={() => removeFromVocab(v.id, v.word)}
                        title="從生字庫移出"
                        className="px-2 py-1 rounded-lg bg-zinc-800/80 hover:bg-rose-500/20 border border-zinc-700/80 hover:border-rose-400/40 text-zinc-400 hover:text-rose-300 text-xs transition"
                      >
                        ✕ 移出
                      </button>
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      primeSpeechChannelsSync();
                      speakText(v.sentenceEn, 'en-US', playSessionRef.current);
                    }}
                    className="text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-2.5 py-1 rounded-full inline-flex items-center gap-1"
                  >
                    <Volume2 className="w-3 h-3" /> 聽原句原音
                  </button>

                  <div className="text-sm space-y-1 pt-1">
                    <p className="text-zinc-200">{v.sentenceEn}</p>
                    <p className="text-zinc-400 text-xs">{v.sentenceZh}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 視圖 4：獨立單字練習分頁（專注寬敞模式） */}
        {activeTab === 'practice' && (
          <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">
            {!(isPracticeSessionActive || isListeningFlashcardActive) && (
              <div className="max-w-2xl w-full mx-auto px-5 sm:px-8 pt-4 flex justify-end shrink-0">
                <div className="flex items-center gap-1 rounded-full bg-zinc-900 border border-zinc-800 p-1">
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
                      className={`text-xs px-3.5 py-1 rounded-full cursor-pointer disabled:opacity-40 disabled:cursor-default ${
                        practiceType === id ? 'bg-amber-400/15 text-amber-300 font-medium' : 'text-zinc-400'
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
                  primeSpeechChannelsSync();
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
                stopArticle={stopArticleForQuiz}
                onActiveChange={setIsAudioQuizActive}
                onFlashcardActiveChange={setIsListeningFlashcardActive}
              />
            )}
          </div>
        )}

        {/* 視圖 5：手機版筆記分頁 */}
        {activeTab === 'notes' && (
          <div className="flex-1 overflow-y-auto p-5 max-w-2xl w-full mx-auto">{renderNotesPanel()}</div>
        )}
      </main>

      {/* 電腦版右側費曼筆記欄（單字練習分頁時自動隱藏以提供更大專注空間） */}
      {activeTab !== 'practice' && (
        <aside className="hidden lg:block lg:w-96 h-full border-l border-zinc-800/80 bg-zinc-900/30 p-5 overflow-y-auto shrink-0">
          {renderNotesPanel()}
        </aside>
      )}

      {/* 手機版底部五分頁導覽列（單字練習作答中隱藏，釋放空間給鍵盤與等高面板） */}
      {!(activeTab === 'practice' && (isPracticeSessionActive || isListeningFlashcardActive)) && (
        <nav className="md:hidden fixed bottom-0 inset-x-0 bg-zinc-950/95 border-t border-zinc-900 px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] flex justify-around items-center z-40">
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
                className={`flex flex-col items-center gap-1 py-1 px-2.5 ${
                  active ? 'text-amber-300' : 'text-zinc-500'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] font-medium">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {pocketMode && (
        <div
          onDoubleClick={() => {
            setPocketMode(false);
            showToast('☀️ 已退出省電防誤觸模式');
          }}
          className="fixed inset-0 z-[9999] bg-black text-zinc-900 flex flex-col items-center justify-between p-8 select-none touch-manipulation"
        >
          <div className="text-xs tracking-widest uppercase text-zinc-900">
            OLED 省電防誤觸模式 · 螢幕保持常亮
          </div>

          <div className="text-center max-w-sm space-y-3 pointer-events-none">
            <p className="text-sm font-medium text-zinc-800 line-clamp-2">
              {currentArticle.title}
            </p>
            <p className="text-xs text-zinc-900">
              第 {currentIndex + 1} / {currentArticle.sentences.length} 句 · {isPlaying ? '▶ 朗讀中' : '⏸ 已暫停'}
            </p>
          </div>

          <div className="flex flex-col items-center gap-4">
            <button
              onClick={(e) => {
                e.stopPropagation();
                if (!isPlaying) primeSpeechChannelsSync();
                setIsPlaying((p) => !p);
              }}
              className="px-6 py-2.5 rounded-full border border-zinc-900 text-zinc-800 text-xs active:bg-zinc-900"
            >
              {isPlaying ? '暫停朗讀' : '繼續朗讀'}
            </button>
            <p className="text-xs text-zinc-900">
              雙擊畫面任意處即可退出省電模式
            </p>
          </div>
        </div>
      )}    </div>
  );
}


































