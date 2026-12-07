'use client';

import type {
  BangumiCalendarData,
  BangumiScheduleData,
  BangumiScheduleDay,
  BangumiScheduleItem,
} from './bangumi.client';

const ANILIST_URL = 'https://graphql.anilist.co';
const CACHE_KEY = 'anilist-week-schedule-v2';
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const BEIJING_OFFSET_MS = 8 * HOUR_MS;
const TITLE_SEPARATORS = new RegExp('[\\s\\p{P}]', 'gu');
const TITLE_END_SEPARATORS = new RegExp('[\\s\\p{P}]+$', 'u');
const ROMAN_SEASONS = 'I II III IV V VI VII VIII IX X'.split(' ');
const CHINESE_SEASONS = Array.from('一二三四五六七八九十');

const WEEKDAYS = [
  { en: 'Mon', cn: '周一' },
  { en: 'Tue', cn: '周二' },
  { en: 'Wed', cn: '周三' },
  { en: 'Thu', cn: '周四' },
  { en: 'Fri', cn: '周五' },
  { en: 'Sat', cn: '周六' },
  { en: 'Sun', cn: '周日' },
];

const QUERY = `
  query ($from: Int!, $to: Int!, $page: Int!) {
    Page(page: $page, perPage: 50) {
      pageInfo { hasNextPage }
      airingSchedules(airingAt_greater: $from, airingAt_lesser: $to, sort: TIME) {
        id
        airingAt
        episode
        media {
          title { native romaji english }
          synonyms
          coverImage { large medium }
          averageScore
          startDate { year }
        }
      }
    }
  }
`;

interface AiringSchedule {
  id: number;
  airingAt: number;
  episode: number;
  media: {
    title: {
      native: string | null;
      romaji: string | null;
      english: string | null;
    } | null;
    synonyms: (string | null)[] | null;
    coverImage: { large: string | null; medium: string | null } | null;
    averageScore: number | null;
    startDate: { year: number | null } | null;
  } | null;
}

interface AniListResponse {
  data?: {
    Page?: {
      pageInfo: { hasNextPage: boolean };
      airingSchedules: (AiringSchedule | null)[];
    } | null;
  } | null;
  errors?: unknown[];
}

interface ScheduleCache {
  data: BangumiScheduleData;
  expiresAt: number;
}

type BangumiTitleMatch = Pick<
  BangumiCalendarData['items'][number],
  'id' | 'name_cn'
>;

export type BangumiTitleIndex = ReadonlyMap<string, BangumiTitleMatch | null>;

function normalizeTitle(title: string): string {
  return title.normalize('NFKC').toLowerCase().replace(TITLE_SEPARATORS, '');
}

function getSeasonTitle(title: string) {
  const normalized = title.normalize('NFKC').replace(TITLE_END_SEPARATORS, '');
  const match =
    normalized.match(/(?:第\s*)?(\d+|[一二两兩三四五六七八九十]+)\s*[期季]$/) ??
    normalized.match(/\bseason\s*(\d+)$/i) ??
    normalized.match(/\b(\d+)(?:st|nd|rd|th)\s*season$/i) ??
    normalized.match(/\b(I{1,3}|IV|VI{0,3}|IX|X)$/);
  if (match?.index === undefined) return;

  const label = match[1];
  const season =
    Number(label) ||
    ROMAN_SEASONS.indexOf(label) + 1 ||
    CHINESE_SEASONS.indexOf(label.replace(/[两兩]/, '二')) + 1;
  const base = normalizeTitle(normalized.slice(0, match.index));
  if (base && Number.isSafeInteger(season) && season > 0) {
    return { key: `${base}:${season}`, season };
  }
}

export function indexBangumiTitles(
  calendar: BangumiCalendarData[]
): BangumiTitleIndex {
  const index = new Map<string, BangumiTitleMatch | null>();
  for (const day of calendar) {
    for (const item of day.items) {
      const entry = { id: item.id, name_cn: item.name_cn?.trim() || '' };
      for (const title of [item.name, entry.name_cn]) {
        if (!title) continue;
        for (const key of [normalizeTitle(title), getSeasonTitle(title)?.key]) {
          if (!key) continue;
          const existing = index.get(key);
          index.set(
            key,
            existing === undefined || existing?.id === entry.id ? entry : null
          );
        }
      }
    }
  }
  return index;
}

export function findBangumiTitleMatch(
  item: BangumiScheduleItem,
  index: BangumiTitleIndex
): BangumiTitleMatch | undefined {
  const primarySeason = getSeasonTitle(item.name)?.season;
  for (const title of [item.name, ...(item.alternateTitles ?? [])]) {
    const seasonTitle = getSeasonTitle(title);
    if (primarySeason !== undefined && seasonTitle?.season !== primarySeason) {
      continue;
    }
    const match =
      index.get(normalizeTitle(title)) ??
      (seasonTitle && index.get(seasonTitle.key));
    if (match) return match;
  }
}

function toBeijingDate(timestamp: number): Date {
  return new Date(timestamp + BEIJING_OFFSET_MS);
}

async function fetchAniListWeek(
  now: number,
  weekStart: number
): Promise<BangumiScheduleData> {
  const days: BangumiScheduleDay[] = WEEKDAYS.map((day, index) => ({
    ...day,
    date: toBeijingDate(weekStart + index * DAY_MS)
      .toISOString()
      .slice(0, 10),
    slots: [],
    unknown: [],
  }));
  const from = weekStart / 1000 - 1;
  const to = (weekStart + 7 * DAY_MS) / 1000;
  const signal = AbortSignal.timeout(30000);

  for (let page = 1; ; page++) {
    const response = await fetch(ANILIST_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query: QUERY, variables: { from, to, page } }),
      cache: 'no-store',
      credentials: 'omit',
      signal,
    });
    if (!response.ok) {
      throw new Error(`AniList 时刻表请求失败: ${response.status}`);
    }

    const result = (await response.json()) as AniListResponse;
    const pageData = result.data?.Page;
    if (result.errors?.length || !pageData) {
      throw new Error('AniList 未返回有效的时刻表数据');
    }

    for (const airing of pageData.airingSchedules) {
      if (!airing?.media) continue;
      const { id, airingAt, episode, media } = airing;
      const [name, ...alternateTitles] = [
        media.title?.native,
        media.title?.romaji,
        media.title?.english,
        ...(media.synonyms ?? []),
      ].filter((title): title is string => Boolean(title));
      const weekday = Math.floor((airingAt * 1000 - weekStart) / DAY_MS);
      const day = days[weekday];
      if (!day || !name) continue;

      const time = toBeijingDate(airingAt * 1000)
        .toISOString()
        .slice(11, 16);
      let slot = day.slots.find((entry) => entry.time === time);
      if (!slot) {
        slot = { time, items: [] };
        day.slots.push(slot);
      }
      slot.items.push({
        id: String(id),
        name,
        name_cn: '',
        alternateTitles,
        weekday,
        time,
        airingAt,
        episode,
        rating:
          media.averageScore == null
            ? undefined
            : (media.averageScore / 10).toFixed(1),
        air_date: media.startDate?.year
          ? String(media.startDate.year)
          : undefined,
        images: {
          large: media.coverImage?.large ?? undefined,
          medium: media.coverImage?.medium ?? undefined,
        },
      });
    }

    if (!pageData.pageInfo.hasNextPage) break;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }

  const today = toBeijingDate(now);
  const seasons = ['winter', 'spring', 'summer', 'fall'];
  return {
    generatedAt: Math.floor(now / 1000),
    season: seasons[Math.floor(today.getUTCMonth() / 3)],
    year: today.getUTCFullYear(),
    days,
    unknown: [],
  };
}

export async function GetAniListScheduleData(): Promise<ScheduleCache> {
  const now = Date.now();
  const dayStart =
    Math.floor((now + BEIJING_OFFSET_MS) / DAY_MS) * DAY_MS - BEIJING_OFFSET_MS;
  const dayEnd = dayStart + DAY_MS;
  const weekday = (toBeijingDate(now).getUTCDay() + 6) % 7;
  const weekStart = dayStart - weekday * DAY_MS;

  let cached: ScheduleCache | null;
  try {
    cached = JSON.parse(
      localStorage.getItem(CACHE_KEY) ?? 'null'
    ) as ScheduleCache | null;
  } catch {
    cached = null;
  }
  if (
    cached?.data &&
    cached.data.generatedAt * 1000 >= dayStart &&
    cached.expiresAt > now &&
    cached.expiresAt <= dayEnd
  ) {
    return cached;
  }

  const data = await fetchAniListWeek(now, weekStart);
  if (Date.now() >= dayEnd) return GetAniListScheduleData();

  const entry = { data, expiresAt: Math.min(now + 12 * HOUR_MS, dayEnd) };
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(entry));
  } catch {
    return entry;
  }
  return entry;
}
