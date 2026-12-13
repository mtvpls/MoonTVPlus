'use client';

import TVCinemaHero from '@/components/tv/TVCinemaHero';
import { loadCinemaSections } from '@/lib/tv-cinema.client';
import { HOME_CINEMA_KEYS, cinemaCatalogue } from '@/lib/tv-cinema-catalogue';

import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  deletePlayRecords,
  Favorite,
  getAllFavorites,
  getAllPlayRecords,
  PlayRecord,
  subscribeToDataUpdates,
} from '@/lib/db.client';

import { TVCardMenuHandler } from '@/components/tv/TVCard';
import TVLayout from '@/components/tv/TVLayout';
import TVRecordMenu from '@/components/tv/TVRecordMenu';
import TVRow from '@/components/tv/TVRow';
import { TVItem, TVSection } from '@/components/tv/types';

function hrefFromKey(
  key: string,
  item: { title: string; year?: string; origin?: 'vod' | 'live' },
  page: 'play' | 'detail' = 'play'
) {
  const plus = key.indexOf('+');
  if (plus > 0) {
    const source = key.slice(0, plus);
    const id = key.slice(plus + 1);
    if (item.origin === 'live') {
      return `/tv/live/play?source=${encodeURIComponent(
        source.replace(/^live_/, '')
      )}&id=${encodeURIComponent(id.replace(/^live_/, ''))}`;
    }
    return `/tv/${page}?source=${encodeURIComponent(
      source
    )}&id=${encodeURIComponent(id)}&title=${encodeURIComponent(item.title)}${
      item.year ? `&year=${encodeURIComponent(item.year)}` : ''
    }`;
  }
  return `/tv/${page}?title=${encodeURIComponent(item.title)}${
    item.year ? `&year=${encodeURIComponent(item.year)}` : ''
  }`;
}

function recordToItem([key, record]: [string, PlayRecord]): TVItem {
  const currentEpisode = Math.max(1, record.index || 1);
  return {
    id: key,
    title: record.title,
    poster: record.cover,
    year: record.year,
    ...(record.origin !== 'live' && record.total_episodes > 1 && {
      currentEpisode,
      totalEpisodes: Math.max(currentEpisode, record.total_episodes || 1),
    }),
    origin: record.origin,
    rate: record.total_time
      ? `${Math.max(
          1,
          Math.round((record.play_time / record.total_time) * 100)
        )}%`
      : '继续',
    href: hrefFromKey(key, record),
    detailHref: hrefFromKey(key, record, 'detail'),
  };
}

function recordsToItems(records: Record<string, PlayRecord>): TVItem[] {
  return Object.entries(records)
    .filter(([id, record]) => record.origin !== 'live' && !/^(?:live_|xiaoya\+|tvbox:)/.test(id))
    .sort((a, b) => (b[1].save_time || 0) - (a[1].save_time || 0))
    .slice(0, 20)
    .map(recordToItem);
}

function favoriteToItem([key, favorite]: [string, Favorite]): TVItem {
  return {
    id: key,
    title: favorite.title,
    poster: favorite.cover,
    year: favorite.year,
    rate: favorite.is_invalid ? undefined : '收藏',
    isInvalid: favorite.is_invalid,
    href: favorite.is_invalid ? undefined : hrefFromKey(key, favorite),
  };
}

// Public recommendations only. Continue-watching and favorites are fetched
// using the active account and never persisted in this shared cache.
const HOME_CACHE_KEY = '4utv_cinema_home_v1';
const isPublicSection = (section: TVSection) => Boolean(section.category);
function readHomeCache(): TVSection[] {
  try {
    const cached = JSON.parse(localStorage.getItem(HOME_CACHE_KEY) || 'null');
    if (!cached || Date.now() - cached.at > 7 * 86400000 || !Array.isArray(cached.sections)) return [];
    return cached.sections.filter((section: TVSection) =>
      isPublicSection(section) && Array.isArray(section.items) && typeof section.updatedAt === 'number' && Date.now() - section.updatedAt < 7 * 86400000);
  } catch { return []; }
}

export default function TVHomeClient() {
  const [sections, setSections] = useState<TVSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<TVItem>();
  const [catalogueUnavailable, setCatalogueUnavailable] = useState(false);
  const previewTimer = useRef<number | null>(null);
  const onPreview = useCallback((item: TVItem) => {
    // The feature banner scrolls away. Do not fetch hidden backdrops while browsing lower shelves.
    const hero = document.querySelector('[data-tv-cinema-hero]');
    if (!item.backdrop || !hero || hero.getBoundingClientRect().bottom < 60) return;
    if (previewTimer.current !== null) window.clearTimeout(previewTimer.current);
    previewTimer.current = window.setTimeout(() => {
      if (hero.isConnected && hero.getBoundingClientRect().bottom >= 60) setPreview(item);
    }, 260);
  }, []);
  useEffect(() => () => { if (previewTimer.current !== null) window.clearTimeout(previewTimer.current); }, []);
  const lastRefresh = useRef(0);
  const [clearingHistory, setClearingHistory] = useState(false);
  const clearingHistoryRef = useRef(false);
  const [historyNotice, setHistoryNotice] = useState('');
  const historyNoticeTimer = useRef<number | null>(null);
  useEffect(() => () => {
    if (historyNoticeTimer.current !== null) window.clearTimeout(historyNoticeTimer.current);
  }, []);

  const clearRecentHistory = useCallback(async (trigger: HTMLButtonElement) => {
    if (clearingHistoryRef.current) return;
    clearingHistoryRef.current = true;
    setClearingHistory(true);
    let notice = '';
    try {
      const records = await getAllPlayRecords();
      const keys = Object.entries(records)
        .sort((a, b) => (b[1].save_time || 0) - (a[1].save_time || 0))
        .slice(0, 20)
        .map(([id]) => id);
      if (keys.length) {
        await deletePlayRecords(keys);
        notice = '已清理 ' + keys.length + ' 条最近播放记录';
      } else {
        notice = '没有需要清理的播放记录';
      }
    } catch {
      notice = '清理失败，请稍后重试';
    } finally {
      clearingHistoryRef.current = false;
      setClearingHistory(false);
      setHistoryNotice(notice);
      if (historyNoticeTimer.current !== null) window.clearTimeout(historyNoticeTimer.current);
      historyNoticeTimer.current = window.setTimeout(() => setHistoryNotice(''), 3500);
      window.requestAnimationFrame(() => {
        if (document.activeElement && document.activeElement !== document.body && document.activeElement !== trigger) return;
        const target = trigger.isConnected ? trigger : document.querySelector<HTMLElement>('[data-tv-focus-id="cinema-clean-history"]');
        target?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
      });
    }
  }, []);
  const [recordMenu, setRecordMenu] = useState<{
    item: TVItem;
    trigger: HTMLButtonElement;
    neighbors: HTMLButtonElement[];
    openingEvent?: KeyboardEvent;
  } | null>(null);

  useEffect(() => {
    let alive = true;
    let latestRecords: Record<string, PlayRecord> | null = null;
    const unsubscribe = subscribeToDataUpdates<Record<string, PlayRecord>>(
      'playRecordsUpdated',
      (records) => {
        if (!alive) return;
        latestRecords = records;
        setSections((current) =>
          [
            {
              title: '继续观看',
              subtitle: '最近 20 条播放记录',
              items: recordsToItems(records),
            },
            ...current.filter((section) => section.title !== '继续观看'),
          ].filter((section) => section.items.length > 0)
        );
      }
    );
    let refreshing = false;
    const cached = readHomeCache();
    let memoryRows = cached;
    if (cached.length) {
      setSections(cached);
      setLoading(false);
    }
    async function load() {
      if (refreshing) return;
      refreshing = true;
      const prior = memoryRows.filter(row => typeof row.updatedAt === 'number' && Date.now() - row.updatedAt < 7 * 86400000);
      const due = HOME_CINEMA_KEYS.filter(key => {
        const row = prior.find(s => s.category === key);
        return !row || Date.now() - (row.updatedAt || 0) >= (cinemaCatalogue(key)?.ttl || 3600) * 1000;
      });
      const [records, favorites, recommendations] = await Promise.all([
        getAllPlayRecords().catch(() => ({})),
        getAllFavorites().catch(() => ({})),
        loadCinemaSections(due),
      ]);
      if (!alive) return;

      const playItems = recordsToItems(latestRecords || records);
      const favoriteItems = Object.entries(favorites)
        .filter(([id, favorite]) => favorite.origin !== 'live' && !/^(?:live_|xiaoya\+|tvbox:)/.test(id))
        .sort((a, b) => (b[1].save_time || 0) - (a[1].save_time || 0))
        .slice(0, 30)
        .map(favoriteToItem);

      const next: TVSection[] = [
        { title: '继续观看', subtitle: '最近 20 条播放记录', items: playItems },
        { title: '我的收藏', items: favoriteItems },
      ].filter(section => section.items.length > 0);
      // Merge by category, retaining original data timestamps on failures.
      const publicSections = HOME_CINEMA_KEYS.flatMap(key => {
        const row = recommendations.find(s => s.category === key) || prior.find(s => s.category === key);
        return row ? [row] : [];
      });
      memoryRows = publicSections;
      const focusedCategory = document.activeElement?.closest('[data-tv-cinema-category]')?.getAttribute('data-tv-cinema-category');
      setSections(current => [
        ...next,
        ...publicSections.map(row => row.category === focusedCategory
          ? current.find(old => old.category === row.category) || row
          : row),
      ]);
      setCatalogueUnavailable(publicSections.length === 0);
      try {
        if (publicSections.length) localStorage.setItem(HOME_CACHE_KEY, JSON.stringify({
          at: Date.now(), sections: publicSections
        }));
      } catch { /* storage unavailable */ }
      setLoading(false);
      lastRefresh.current = Date.now();
      refreshing = false;
    }
    const refresh = () => {
      if (!document.hidden && Date.now() - lastRefresh.current >= 5 * 60000) void load();
    };
    void load();
    window.addEventListener('4utv:foreground', refresh);
    const interval = window.setInterval(refresh, 5 * 60000);
    return () => {
      alive = false;
      window.removeEventListener('4utv:foreground', refresh);
      window.clearInterval(interval);
      unsubscribe();
    };
  }, []);

  const openRecordMenu = useCallback<TVCardMenuHandler>(
    (item, trigger, openingEvent) => {
      const cards = Array.from(
        trigger
          .closest('[data-tv-focus-row]')
          ?.querySelectorAll<HTMLButtonElement>('[data-tv-record-key]') || []
      );
      const index = cards.indexOf(trigger);
      setRecordMenu({
        item,
        trigger,
        neighbors: [
          ...cards.slice(index + 1),
          ...cards.slice(0, index).reverse(),
        ],
        openingEvent,
      });
    },
    []
  );

  const closeRecordMenu = useCallback(
    (restoreFocus = true) => {
      setRecordMenu(null);
      if (!restoreFocus || !recordMenu) return;
      window.requestAnimationFrame(() => {
        const target =
          [recordMenu.trigger, ...recordMenu.neighbors].find(
            (element) => element.isConnected
          ) ||
          document.querySelector<HTMLElement>(
            '[data-tv-focus-row="horizontal"] button'
          ) ||
          document.querySelector<HTMLElement>('[data-tv-home-nav="true"]');
        target?.focus({ preventScroll: true });
        if (target && !target.closest('header')) {
          target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      });
    },
    [recordMenu]
  );

  const removeRecord = async (item: TVItem) => {
    await deletePlayRecords([item.id]);
    setSections((current) =>
      current
        .map((section) =>
          section.title === '继续观看'
            ? {
                ...section,
                items: section.items.filter((record) => record.id !== item.id),
              }
            : section
        )
        .filter((section) => section.items.length > 0)
    );
  };

  const empty = useMemo(
    () => !loading && sections.length === 0,
    [loading, sections.length]
  );

  const featured = preview || sections.find(s => s.category)?.items.find(item => item.backdrop);
  return (
    <TVLayout>
      <TVCinemaHero item={featured} onCleanHistory={clearRecentHistory} clearingHistory={clearingHistory} />
      {catalogueUnavailable && <p role='status' className='mt-4 text-sm text-neutral-400'>TMDB 暂时不可用，请检查后台 TMDB API 配置；如有缓存则继续显示。</p>}
      {loading ? (
        <div
          role='status'
          className='mt-12 flex items-center justify-center gap-3 text-xl text-[#a1a1a6]'
        >
          <Loader2
            className='h-6 w-6 animate-spin motion-reduce:animate-none'
            strokeWidth={1.5}
            aria-hidden='true'
          />{' '}
          正在加载影片
        </div>
      ) : empty ? (
        <div
          role='status'
          className='rounded-2xl border border-white/[0.08] bg-[#19191b] p-8 text-xl text-[#a1a1a6]'
        >
          暂无首页内容，可以使用搜索选片
        </div>
      ) : (
        sections.map((section) => (
          <TVRow
            key={section.title}
            section={section}
            onPreview={onPreview}
            onCleanHistory={section.title === '继续观看' ? clearRecentHistory : undefined}
            clearingHistory={clearingHistory}
            onItemMenu={
              section.title === '继续观看' ? openRecordMenu : undefined
            }
          />
        ))
      )}
      <p className='mt-12 text-sm text-neutral-400'>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
      {historyNotice && <div role='status' className='pointer-events-none fixed bottom-8 left-1/2 z-[80] -translate-x-1/2 rounded-xl border border-white/15 bg-[#202731]/95 px-6 py-3 text-xl font-medium text-white shadow-xl'>{historyNotice}</div>}
      {recordMenu && (
        <TVRecordMenu
          key={recordMenu.item.id}
          item={recordMenu.item}
          openingEvent={recordMenu.openingEvent}
          onClose={closeRecordMenu}
          onDelete={() => removeRecord(recordMenu.item)}
        />
      )}
    </TVLayout>
  );
}
