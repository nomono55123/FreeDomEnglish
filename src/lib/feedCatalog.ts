import { isEasyEnglishSource } from './easyEnglish.ts';

export type DifficultyLevel = 'Easy' | 'Med' | 'Hard';

export const TOPIC_LIST = ['入門', '國際', '財經', '科技', '科學', '健康', '影視', '人文'] as const;
export type TopicCategory = (typeof TOPIC_LIST)[number];
export type FeedTopicTab = 'favorites' | 'all' | TopicCategory;

export const PINNED_FEEDS_STORAGE_KEY = 'hydrogen_pinned_feeds_v1';

export interface FeedSource {
  name: string;
  subtitle: string;
  url: string;
  topic: TopicCategory;
  hintLevel: DifficultyLevel;
}

export const RSS_FEEDS: readonly FeedSource[] = [
  // 入門
  {
    name: 'VOA 慢速英文',
    subtitle: '美式慢速時事報導',
    url: 'https://learningenglish.voanews.com/api/zbmroml-vomx-tpeqboo_',
    topic: '入門',
    hintLevel: 'Easy',
  },
  {
    name: 'Breaking News English',
    subtitle: '分級時事短文精選',
    url: 'https://breakingnewsenglish.com/rss.xml',
    topic: '入門',
    hintLevel: 'Easy',
  },
  {
    name: 'News in Levels',
    subtitle: '基礎字彙分級新聞',
    url: 'https://www.newsinlevels.com/feed/',
    topic: '入門',
    hintLevel: 'Easy',
  },

  // 國際
  {
    name: 'BBC World',
    subtitle: '全球深度新聞報導',
    url: 'https://feeds.bbci.co.uk/news/world/rss.xml',
    topic: '國際',
    hintLevel: 'Med',
  },
  {
    name: 'Al Jazeera',
    subtitle: '地緣政治與能源局勢',
    url: 'https://www.aljazeera.com/xml/rss/all.xml',
    topic: '國際',
    hintLevel: 'Med',
  },
  {
    name: 'NPR Stories',
    subtitle: '人物與社會文化故事',
    url: 'https://feeds.npr.org/1001/rss.xml',
    topic: '國際',
    hintLevel: 'Med',
  },

  // 財經
  {
    name: 'NPR Business',
    subtitle: '商業趨勢與職場故事',
    url: 'https://feeds.npr.org/1006/rss.xml',
    topic: '財經',
    hintLevel: 'Easy',
  },
  {
    name: 'BBC Business',
    subtitle: '國際產業與市場動態',
    url: 'https://feeds.bbci.co.uk/news/business/rss.xml',
    topic: '財經',
    hintLevel: 'Med',
  },
  {
    name: 'CNBC Markets',
    subtitle: '全球股市與總經觀察',
    url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100727362',
    topic: '財經',
    hintLevel: 'Med',
  },
  {
    name: 'The Conversation',
    subtitle: '學者剖析經濟與社會',
    url: 'https://theconversation.com/us/articles.atom',
    topic: '財經',
    hintLevel: 'Hard',
  },

  // 科技
  {
    name: 'The Verge',
    subtitle: '消費科技與數位生活',
    url: 'https://www.theverge.com/rss/index.xml',
    topic: '科技',
    hintLevel: 'Easy',
  },
  {
    name: 'TechCrunch',
    subtitle: 'AI 與矽谷新創動態',
    url: 'https://techcrunch.com/feed/',
    topic: '科技',
    hintLevel: 'Med',
  },
  {
    name: 'Ars Technica',
    subtitle: '深度硬體、軟體與太空',
    url: 'https://feeds.arstechnica.com/arstechnica/index',
    topic: '科技',
    hintLevel: 'Hard',
  },

  // 科學
  {
    name: 'ScienceDaily 大腦',
    subtitle: '大腦認知與行為科學',
    url: 'https://www.sciencedaily.com/rss/mind_brain.xml',
    topic: '科學',
    hintLevel: 'Med',
  },
  {
    name: 'ScienceDaily 新奇',
    subtitle: '趣味自然與科學發現',
    url: 'https://www.sciencedaily.com/rss/strange_offbeat.xml',
    topic: '科學',
    hintLevel: 'Med',
  },
  {
    name: 'Aeon Essays',
    subtitle: '深度哲學與人性思辨',
    url: 'https://aeon.co/feed.rss',
    topic: '科學',
    hintLevel: 'Hard',
  },

  // 健康
  {
    name: 'NPR Health',
    subtitle: '身心習慣與生活心理',
    url: 'https://feeds.npr.org/1128/rss.xml',
    topic: '健康',
    hintLevel: 'Easy',
  },
  {
    name: 'BBC Sport',
    subtitle: '國際體壇與運動故事',
    url: 'https://feeds.bbci.co.uk/sport/rss.xml',
    topic: '健康',
    hintLevel: 'Easy',
  },
  {
    name: 'ScienceDaily 醫療',
    subtitle: '睡眠、營養與醫學新知',
    url: 'https://www.sciencedaily.com/rss/health_medicine.xml',
    topic: '健康',
    hintLevel: 'Med',
  },

  // 影視
  {
    name: 'NPR Pop Culture',
    subtitle: '影劇音樂與流行文化',
    url: 'https://feeds.npr.org/1048/rss.xml',
    topic: '影視',
    hintLevel: 'Easy',
  },
  {
    name: 'Guardian Culture',
    subtitle: '藝文焦點與娛樂話題',
    url: 'https://www.theguardian.com/culture/rss',
    topic: '影視',
    hintLevel: 'Med',
  },
  {
    name: 'Guardian Film',
    subtitle: '深度影評與新作觀察',
    url: 'https://www.theguardian.com/film/rss',
    topic: '影視',
    hintLevel: 'Med',
  },

  // 人文
  {
    name: 'NPR Food',
    subtitle: '飲食文化與日常風味',
    url: 'https://feeds.npr.org/1053/rss.xml',
    topic: '人文',
    hintLevel: 'Easy',
  },
  {
    name: 'Atlas Obscura',
    subtitle: '世界秘境與地理奇聞',
    url: 'https://www.atlasobscura.com/feeds/latest',
    topic: '人文',
    hintLevel: 'Med',
  },
  {
    name: 'Smithsonian',
    subtitle: '歷史故事與考古文明',
    url: 'https://www.smithsonianmag.com/rss/latest_articles/',
    topic: '人文',
    hintLevel: 'Med',
  },
];

const VALID_FEED_URLS = new Set<string>(RSS_FEEDS.map((f) => f.url));

const LEGACY_TOPIC_ALIAS: Record<string, TopicCategory> = {
  簡易英文: '入門',
  國際物語: '國際',
  國際時事: '國際',
  金融經濟: '財經',
  科學大腦: '科學',
  心理人性: '健康',
};

export function normalizeTopicCategory(raw: unknown): TopicCategory | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if ((TOPIC_LIST as readonly string[]).includes(trimmed)) {
    return trimmed as TopicCategory;
  }
  return LEGACY_TOPIC_ALIAS[trimmed] || null;
}

export interface TopicInferArticleLike {
  title?: string;
  titleEn?: string;
  summary?: string;
  sourceUrl?: string;
  topic?: unknown;
}

export function inferTopicFromArticle(
  art: TopicInferArticleLike,
  fallbackTopic?: unknown
): TopicCategory {
  const explicitFallback = normalizeTopicCategory(fallbackTopic);
  if (explicitFallback) return explicitFallback;

  if (isEasyEnglishSource(art.sourceUrl)) return '入門';

  const sourceLower = (art.sourceUrl || '').toLowerCase();
  const titleAndUrl = `${art.title || ''} ${sourceLower}`.toLowerCase();

  if (/(?:techcrunch\.com|theverge\.com|arstechnica\.com)/.test(sourceLower)) {
    return '科技';
  }
  if (/(?:aeon\.co|sciencedaily\.com\/releases)/.test(sourceLower)) {
    return '科學';
  }
  if (/(?:theguardian\.com\/(?:film|culture|tv-and-radio|music)|npr\.org\/.*pop-culture)/.test(sourceLower)) {
    return '影視';
  }
  if (/(?:atlasobscura\.com|smithsonianmag\.com)/.test(sourceLower)) {
    return '人文';
  }
  if (/(?:bbc\.com\/sport|bbc\.co\.uk\/sport|npr\.org\/sections\/health)/.test(sourceLower)) {
    return '健康';
  }
  if (
    /(?:aljazeera|ukraine|russia|oil|crude|opec|global market|geopolitic|nato|tariff|gaza|israel|iran|world economy)/.test(
      titleAndUrl
    )
  ) {
    return '國際';
  }

  const normalizedExisting = normalizeTopicCategory(art.topic);
  if (normalizedExisting) return normalizedExisting;

  const text = `${art.title || ''} ${art.titleEn || ''} ${art.summary || ''} ${sourceLower}`.toLowerCase();
  if (/\b(?:ai|software|apple|google|nvidia|openai|chip|robot|cyber|startup)\b|人工智慧|科技|晶片/.test(text)) {
    return '科技';
  }
  if (/\b(?:brain|sleep|memory|neuro|science|quantum|climate|oscillation|el nino|cell)\b|基因|大腦|睡眠|科學|氣候/.test(text)) {
    return '科學';
  }
  if (/\b(?:market|economy|economic|bank|stock|trade|finance|inflation|career|business)\b|投資|經濟|金融|市場|職場/.test(text)) {
    return '財經';
  }
  if (/\b(?:health|sport|fitness|diet|mind|habit|mental|therapy|nutrition)\b|心理|健康|習慣|內耗|運動/.test(text)) {
    return '健康';
  }
  if (/\b(?:movie|film|cinema|netflix|music|album|actor|series)\b|電影|影劇|音樂/.test(text)) {
    return '影視';
  }
  if (/\b(?:history|museum|ancient|archaeolog|travel|cuisine|food|recipe)\b|歷史|考古|旅遊|飲食/.test(text)) {
    return '人文';
  }
  return '國際';
}

export function normalizePinnedFeedUrls(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const url = item.trim();
    if (!url || seen.has(url) || !VALID_FEED_URLS.has(url)) continue;
    seen.add(url);
    out.push(url);
  }
  return out;
}

export function filterFeedCatalog(
  feeds: readonly FeedSource[],
  options: {
    topicTab: FeedTopicTab;
    levelFilter: 'all' | DifficultyLevel;
    pinnedUrls: readonly string[];
  }
): FeedSource[] {
  const pinnedSet = new Set(options.pinnedUrls);
  return feeds.filter((feed) => {
    if (options.topicTab === 'favorites') {
      if (!pinnedSet.has(feed.url)) return false;
    } else if (options.topicTab !== 'all') {
      if (feed.topic !== options.topicTab) return false;
    }
    if (options.levelFilter !== 'all' && feed.hintLevel !== options.levelFilter) {
      return false;
    }
    return true;
  });
}

export function pickShuffledFeeds(
  feeds: readonly FeedSource[],
  rand: () => number = Math.random
): FeedSource[] {
  const copy = [...feeds];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.min(i, Math.max(0, Math.floor(rand() * (i + 1))));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function getAvailableLibraryTopics(
  articles: ReadonlyArray<TopicInferArticleLike>
): TopicCategory[] {
  const present = new Set<TopicCategory>();
  for (const art of articles) {
    present.add(inferTopicFromArticle(art));
  }
  return TOPIC_LIST.filter((topic) => present.has(topic));
}
