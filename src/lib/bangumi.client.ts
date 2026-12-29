'use client';

import { useBangumiMirror } from '@/hooks/useBangumiMirror';

import {
  BANGUMI_FALLBACK_MIRROR,
  BANGUMI_OFFICIAL_IMAGE_BASE_URL,
  BANGUMI_OFFICIAL_SITE_URL,
} from './bangumi-mirrors';
import { loadBangumiMirrors } from './bangumi-mirrors.client';

export type AnimeDataSource =
  | 'direct'
  | 'server-proxy'
  | 'custom-baseurl'
  | 'sakura';

export function isValidAnimeDataSource(
  value: string | null | undefined
): value is AnimeDataSource {
  return (
    value === 'direct' ||
    value === 'server-proxy' ||
    value === 'custom-baseurl' ||
    value === 'sakura'
  );
}

export interface BangumiCalendarData {
  weekday: {
    en: string;
  };
  items: {
    id: number;
    name: string;
    name_cn: string;
    rating: {
      score: number;
    };
    air_date: string;
    images: {
      large: string;
      common: string;
      medium: string;
      small: string;
      grid: string;
    };
  }[];
}

export interface BangumiSubjectData {
  id?: number;
  name: string;
  name_cn?: string;
  date?: string;
  images?: {
    large?: string;
    common?: string;
    medium?: string;
    small?: string;
    grid?: string;
  };
  rating?: {
    score: number;
    total: number;
  };
  summary?: string;
  tags?: { name: string }[];
  eps?: number;
}

// 时刻表（每日放送）数据结构 —— 对应 /api/bangumi/schedule
export interface BangumiScheduleItem {
  id: string;
  name: string;
  name_cn: string;
  alternateTitles?: string[];
  /** BGM 星期约定：0=周一 .. 6=周日。未知放送时间的条目也带星期 */
  weekday: number;
  /** 北京时间 HH:MM，仅匹配到精确放送时刻的条目有 */
  time?: string;
  scheduleLabel?: string;
  airingAt?: number;
  episode?: number;
  /** 评分文本（一位小数），如 "8.1" */
  rating?: string;
  air_date?: string;
  images?: {
    large?: string;
    common?: string;
    medium?: string;
    small?: string;
    grid?: string;
  };
}

export interface BangumiScheduleSlot {
  time: string;
  items: BangumiScheduleItem[];
}

export interface BangumiScheduleDay {
  en: string;
  cn: string;
  date?: string;
  slots: BangumiScheduleSlot[];
  /** 该日未知放送时间（BGM 有星期但匹配不到精确时刻）的条目 */
  unknown: BangumiScheduleItem[];
}

export interface BangumiScheduleData {
  generatedAt: number;
  season: string;
  year: number;
  days: BangumiScheduleDay[];
  /** 未知放送时间（匹配不到 LiveChart 的条目），展示在最底部 */
  unknown: BangumiScheduleItem[];
  online?: BangumiScheduleItem[];
}

const BANGUMI_OFFICIAL_BASE_URL = 'https://api.bgm.tv';
const SERVER_PROXY_BASE_URL = '/api/bangumi';

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

function getRuntimeConfig() {
  if (typeof window === 'undefined') return {} as any;
  return (window as any).RUNTIME_CONFIG || {};
}

function getPrimaryAnimeDataSource(): AnimeDataSource {
  if (typeof window === 'undefined') return 'direct';

  const saved = localStorage.getItem(
    'animeDataSource'
  ) as AnimeDataSource | null;
  if (isValidAnimeDataSource(saved)) {
    return saved;
  }

  const runtimeValue = getRuntimeConfig().BANGUMI_DATA_SOURCE as
    | AnimeDataSource
    | undefined;
  if (isValidAnimeDataSource(runtimeValue)) {
    return runtimeValue;
  }

  return 'direct';
}

function getBackupAnimeDataSource(
  primary: AnimeDataSource
): AnimeDataSource | null {
  if (typeof window === 'undefined')
    return primary === 'server-proxy' ? null : 'server-proxy';

  const saved = localStorage.getItem(
    'animeDataSourceBackup'
  ) as AnimeDataSource | null;
  const backup = isValidAnimeDataSource(saved) ? saved : 'server-proxy';

  return backup === primary ? null : backup;
}

function getCustomAnimeBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  const localBaseUrl = normalizeBaseUrl(
    localStorage.getItem('animeCustomBaseUrl') || ''
  );
  return localBaseUrl || getRuntimeConfig().BANGUMI_CUSTOM_BASE_URL || '';
}

function buildBangumiUrl(
  source: Exclude<AnimeDataSource, 'sakura'>,
  path: string
): string {
  switch (source) {
    case 'server-proxy':
      return `${SERVER_PROXY_BASE_URL}${path}`;
    case 'custom-baseurl': {
      const customBaseUrl = normalizeBaseUrl(getCustomAnimeBaseUrl());
      return `${customBaseUrl || BANGUMI_OFFICIAL_BASE_URL}${path}`;
    }
    case 'direct':
    default:
      return `${BANGUMI_OFFICIAL_BASE_URL}${path}`;
  }
}

export function useBangumiSubjectUrl(id?: string | number): string | undefined {
  const mirror = useBangumiMirror(
    id !== undefined && getPrimaryAnimeDataSource() === 'sakura'
  );
  if (id === undefined) return undefined;
  const base = mirror
    ? mirror.siteUrl ?? BANGUMI_FALLBACK_MIRROR.siteUrl
    : BANGUMI_OFFICIAL_SITE_URL;
  return `${base}/subject/${encodeURIComponent(String(id))}`;
}

async function fetchBangumiJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    throw new Error(`Bangumi 请求失败: ${response.status}`);
  }

  return response.json() as Promise<T>;
}

class BangumiMirrorFetchError extends Error {
  cause: unknown;

  constructor(cause: unknown) {
    super('Bangumi 镜像 API 跨域或网络请求失败');
    this.name = 'BangumiMirrorFetchError';
    this.cause = cause;
  }
}

function normalizeMirrorImages(
  item: { images?: BangumiSubjectData['images'] | null },
  lainBase: URL
): void {
  const { images } = item;
  if (!images) return;

  const basePath = lainBase.pathname.replace(/\/+$/, '');
  for (const size of ['large', 'common', 'medium', 'small', 'grid'] as const) {
    const image = images[size];
    if (!image) continue;

    try {
      const url = new URL(image, lainBase);
      if (url.host !== lainBase.host) continue;
      const path = url.pathname.startsWith(`${basePath}/`)
        ? url.pathname.slice(basePath.length)
        : url.pathname;
      images[size] = `${BANGUMI_OFFICIAL_IMAGE_BASE_URL}${path}${url.search}`;
    } catch {
      continue;
    }
  }
}

async function fetchBangumiFromSource<T>(
  source: AnimeDataSource,
  path: string,
  applyMirrorImages: (data: T, lainBase: URL) => void
): Promise<T> {
  if (source !== 'sakura') {
    return fetchBangumiJson<T>(buildBangumiUrl(source, path));
  }

  const mirrors = await loadBangumiMirrors();
  let lastError: unknown = new Error('没有可用的 Bangumi 镜像站');
  let mirrorFetchError: unknown;

  for (const mirror of mirrors) {
    try {
      const data = await fetchBangumiJson<T>(`${mirror.apiUrl}${path}`);
      applyMirrorImages(data, new URL(mirror.lainUrl));
      return data;
    } catch (error) {
      lastError = error;
      // 浏览器会将 CORS 拒绝和部分网络错误统一表现为 TypeError。
      // 继续尝试其他镜像；若都失败，再让调用方临时切到本站 API 路由。
      if (error instanceof TypeError) mirrorFetchError = error;
    }
  }

  if (mirrorFetchError) throw new BangumiMirrorFetchError(mirrorFetchError);
  throw lastError;
}

async function requestWithFallback<T>(
  path: string,
  applyMirrorImages: (data: T, lainBase: URL) => void
): Promise<T> {
  const primary = getPrimaryAnimeDataSource();
  const backup = getBackupAnimeDataSource(primary);

  try {
    return await fetchBangumiFromSource(primary, path, applyMirrorImages);
  } catch (primaryError) {
    if (primary === 'sakura' && primaryError instanceof BangumiMirrorFetchError) {
      try {
        // 仅 API 临时走本站服务器代理；图片 URL 仍按原有的本地设置处理。
        return await fetchBangumiFromSource(
          'server-proxy',
          path,
          applyMirrorImages
        );
      } catch (serverProxyError) {
        if (!backup || backup === 'server-proxy') throw serverProxyError;
      }
    }

    if (!backup) throw primaryError;

    try {
      return await fetchBangumiFromSource(backup, path, applyMirrorImages);
    } catch (backupError) {
      console.error('Bangumi 主源与备用源均请求失败:', {
        primary,
        backup,
        primaryError,
        backupError,
      });
      throw backupError;
    }
  }
}

// 日历缓存：复用首页「新番放送」的 localStorage 缓存（homepage_bangumi），
// 首页 / tv 动漫更新时间表 / 豆瓣每日放送 共用同一份数据，避免重复请求 Bangumi。
const BANGUMI_CALENDAR_CACHE_KEY = 'homepage_bangumi';
const BANGUMI_CALENDAR_CACHE_TTL = 60 * 60 * 1000; // 1 小时，与首页保持一致

function readBangumiCalendarCache(): BangumiCalendarData[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(BANGUMI_CALENDAR_CACHE_KEY);
    if (!raw) return null;
    const { data, timestamp } = JSON.parse(raw);
    if (!Array.isArray(data) || data.length === 0) return null;
    if (Date.now() - timestamp > BANGUMI_CALENDAR_CACHE_TTL) return null;
    return data;
  } catch {
    return null;
  }
}

function writeBangumiCalendarCache(data: BangumiCalendarData[]): void {
  if (typeof window === 'undefined') return;
  if (!Array.isArray(data) || data.length === 0) return;
  try {
    localStorage.setItem(
      BANGUMI_CALENDAR_CACHE_KEY,
      JSON.stringify({ data, timestamp: Date.now() })
    );
  } catch {
    // localStorage 不可用时忽略
  }
}

/** 获取 BGM 日历（首页新番放送 / tv 每日放送 / 豆瓣每日放送共用），带 1 小时 localStorage 缓存 */
export async function GetBangumiCalendarData(): Promise<BangumiCalendarData[]> {
  const cached = readBangumiCalendarCache();
  if (cached) return cached;

  const data = await requestWithFallback<BangumiCalendarData[]>(
    '/calendar',
    (calendar, lainBase) => {
      for (const day of calendar) {
        for (const item of day.items) {
          normalizeMirrorImages(item, lainBase);
        }
      }
    }
  );
  writeBangumiCalendarCache(data);
  return data;
}

/**
 * 获取「每日放送」时刻表数据（周一到周日 + 未知放送时间）。
 * Bangumi + LiveChart 和 YUC 分别走同站服务端路由。
 */
export async function GetBangumiScheduleData(
  source: 'bangumi' | 'yuc' = 'bangumi'
): Promise<BangumiScheduleData> {
  const response = await fetch(`/api/${source}/schedule`, {
    signal: AbortSignal.timeout(30000),
  });

  if (!response.ok) {
    throw new Error(`${source} 时刻表请求失败: ${response.status}`);
  }

  return response.json() as Promise<BangumiScheduleData>;
}

export async function getBangumiSubject(
  id: number | string
): Promise<BangumiSubjectData> {
  return requestWithFallback<BangumiSubjectData>(
    `/v0/subjects/${encodeURIComponent(String(id))}`,
    normalizeMirrorImages
  );
}
