import type { QuizQuestion } from '../lib/comprehensionQuiz';

export interface Sentence {
  id: string;
  en: string;
  zh: string;
}

export interface Article {
  id: string;
  title: string;
  titleEn: string;
  sourceUrl?: string;
  duration: string;
  level: string;
  isStarred: boolean;
  expiresInDays?: number;
  createdAt?: number;
  publishedAt?: number;
  summary: string;
  keywords: string[];
  sentences: Sentence[];
  quiz?: QuizQuestion[];
}

export interface VocabItem {
  id: string;
  word: string;
  phonetic: string;
  meaning: string;
  sentenceEn: string;
  sentenceZh: string;
  seenCount: number;
  isTested?: boolean;
  intervalDays?: number;
  nextReviewAt?: number;
  srsUpdatedAt?: number;
  listening_stage?: number;
  listening_next_review_at?: number;
  listening_updated_at?: number;
}

export const INITIAL_ARTICLES: Article[] = [
  {
    id: 'art-1',
    title: '每天給自己無意義的十分鐘',
    titleEn: 'Ten Meaningless Minutes Every Day',
    duration: '3 分鐘',
    level: 'B1',
    isStarred: true,
    summary: '停止對每件事強求意義，每天留十分鐘純粹放空能修復心理內耗。',
    keywords: ['meaning', 'burden', 'accumulate', 'numb'],
    sentences: [
      {
        id: 's1',
        en: 'In this world, we seem to look for meaning in everything.',
        zh: '在這個世界上，我們好像對於任何的事情，都要去找尋它的意義。',
      },
      {
        id: 's2',
        en: 'This burden accumulates over time and slowly wears us down.',
        zh: '這份擔子積少成多，隨著時間慢慢把我們壓垮。',
      },
      {
        id: 's3',
        en: 'An office worker lived on autopilot—waking up, working, and sleeping until he felt completely numb.',
        zh: '有位上班族日復一日過著自動導航般的生活——起床、工作、睡覺，直到他覺得自己已經麻木了。',
      },
      {
        id: 's4',
        en: 'His counselor gave him a simple prescription: spend ten minutes every day doing absolutely nothing.',
        zh: '他的諮商師給了他一個簡單的處方：每天花十分鐘，純粹什麼事都不做。',
      },
      {
        id: 's5',
        en: 'Just sit by the window, brew a cup of tea, and let your mind wander without any purpose.',
        zh: '只是坐在窗邊泡杯茶，讓思緒沒有任何目的地自由漫遊。',
      },
    ],
  },
  {
    id: 'art-2',
    title: '為何睡眠能清理大腦毒素',
    titleEn: 'Why Sleep Clears Brain Toxins',
    duration: '2 分鐘',
    level: 'B1',
    isStarred: false,
    expiresInDays: 6,
    summary: '深層睡眠時大腦會啟動類淋巴系統，像洗碗機一樣沖走白天累積的代謝廢物。',
    keywords: ['metabolic', 'flush', 'resilience', 'subtle'],
    sentences: [
      {
        id: 'b1',
        en: 'While you sleep, your brain is far from inactive.',
        zh: '當你睡覺時，你的大腦其實一點也沒有閒著。',
      },
      {
        id: 'b2',
        en: 'Cerebrospinal fluid flows through brain tissue to flush out metabolic waste accumulated during the day.',
        zh: '腦脊髓液會流過腦組織，沖走白天累積下來的代謝廢物。',
      },
      {
        id: 'b3',
        en: 'Building mental resilience starts with giving your brain enough time to clean itself.',
        zh: '建立心理韌性，就從給大腦足夠的時間自我清潔開始。',
      },
    ],
  },
];

export const INITIAL_VOCAB: VocabItem[] = [
  {
    id: 'v1',
    word: 'accumulate',
    phonetic: '/əˈkjuː.mjə.leɪt/',
    meaning: '累積、積聚',
    sentenceEn: 'This burden accumulates over time and slowly wears us down.',
    sentenceZh: '這份擔子積少成多，隨著時間慢慢把我們壓垮。',
    seenCount: 2,
  },
  {
    id: 'v2',
    word: 'resilience',
    phonetic: '/rɪˈzɪl.jəns/',
    meaning: '韌性、恢復力',
    sentenceEn: 'Building mental resilience starts with giving your brain enough time to clean itself.',
    sentenceZh: '建立心理韌性，就從給大腦足夠的時間自我清潔開始。',
    seenCount: 1,
  },
];

export const QUICK_DICTIONARY: Record<string, { phonetic: string; meaning: string }> = {
  meaning: { phonetic: '/ˈmiː.nɪŋ/', meaning: '意義、含義' },
  burden: { phonetic: '/ˈbɜː.dən/', meaning: '負擔、重擔' },
  accumulates: { phonetic: '/əˈkjuː.mjə.leɪts/', meaning: '累積（accumulate 第三人稱單數）' },
  numb: { phonetic: '/nʌm/', meaning: '麻木的、失去感覺的' },
  counselor: { phonetic: '/ˈkaʊn.səl.ər/', meaning: '諮商師、顧問' },
  prescription: { phonetic: '/prɪˈskrɪp.ʃən/', meaning: '處方、建議方案' },
  wander: { phonetic: '/ˈwɒn.dər/', meaning: '漫遊、走神' },
  metabolic: { phonetic: '/ˌmet.əˈbɒl.ɪk/', meaning: '新陳代謝的' },
  flush: { phonetic: '/flʌʃ/', meaning: '沖洗、清除' },
  resilience: { phonetic: '/rɪˈzɪl.jəns/', meaning: '韌性、恢復力' },
};

