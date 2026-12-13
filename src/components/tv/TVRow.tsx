'use client';

import { ChevronRight, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { loadCinemaPage } from '@/lib/tv-cinema.client';

import TVCard, { TVCardMenuHandler } from './TVCard';
import { TVSection } from './types';

// Only remember how many base cards were revealed, not unbounded image data.
const revealedRows = new Map<string, number>();

export default function TVRow({
  section,
  onItemMenu,
  onPreview,
  onCleanHistory,
  clearingHistory = false,
}: {
  section: TVSection;
  onItemMenu?: TVCardMenuHandler;
  onPreview?: (item: import('./types').TVItem) => void;
  onCleanHistory?: (trigger: HTMLButtonElement) => void;
  clearingHistory?: boolean;
}) {
  const pathname = usePathname();
  const rowKey = pathname + ':' + (section.category || section.title);
  const trackRef = useRef<HTMLDivElement>(null);
  const pendingMoreFocus = useRef<number | null>(null);
  const [extra, setExtra] = useState<import('./types').TVItem[]>([]);
  const [nextPage, setNextPage] = useState(section.nextPage);
  const [visibleCount, setVisibleCount] = useState(12);
  const [loadingMore, setLoadingMore] = useState(false);
  const busy = useRef(false);
  const generation = useRef(0);
  useEffect(() => {
    generation.current++;
    busy.current = false;
    setExtra([]);
    setNextPage(section.nextPage);
    const previouslyRevealed = revealedRows.get(rowKey) || 12;
    setVisibleCount(n => Math.max(12, Math.min(Math.max(n, previouslyRevealed), section.items.length)));
    setLoadingMore(false);
    return () => { generation.current++; };
  }, [rowKey, section.updatedAt, section.nextPage, section.items.length]);
  const items = [...section.items, ...extra].filter((item, index, list) => list.findIndex(x => x.id === item.id) === index);
  useEffect(() => {
    revealedRows.set(rowKey, Math.min(visibleCount, section.items.length));
    if (revealedRows.size > 200) { const first = revealedRows.keys().next().value; if (first !== undefined) revealedRows.delete(first); }
  }, [rowKey, visibleCount, section.items.length]);
  useEffect(() => {
    const index = pendingMoreFocus.current;
    if (index === null || loadingMore) return;
    pendingMoreFocus.current = null;
    const active = document.activeElement;
    const track = trackRef.current;
    if (!track || (active !== document.body && !active?.matches('[data-tv-more]'))) return;
    const cards = Array.from(track.querySelectorAll<HTMLButtonElement>('[data-tv-card-id]:not(:disabled)'));
    const target = cards[index] || (!track.querySelector('[data-tv-more]') ? cards[cards.length - 1] : undefined);
    if (target) { target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' }); }
  }, [visibleCount, items.length, loadingMore]);
  const showMore = async () => {
    if (visibleCount < items.length) {
      setVisibleCount(n => Math.min(n + 12, items.length));
      return;
    }
    if (!section.category || !nextPage || busy.current) return;
    const token = generation.current;
    busy.current = true;
    setLoadingMore(true);
    try {
      const result = await loadCinemaPage(section.category, nextPage);
      if (token !== generation.current) return;
      setExtra(current => [...current, ...result.items]);
      setNextPage(result.nextPage);
      setVisibleCount(n => n + 12);
    } catch { /* Leave the retry button available. */ }
    finally {
      if (token === generation.current) {
        busy.current = false;
        setLoadingMore(false);
      }
    }
  };
  return (
    <section data-tv-cinema-category={section.category} data-tv-shelf={section.category || section.title} className='cinema-shelf mt-5 first:mt-0'>
      <div className='mb-2 flex items-end justify-between gap-4'>
        <div>
          <h2 className='text-xl font-semibold leading-7 text-[#ededed] lg:text-2xl'>
            {section.title}
          </h2>
          {section.subtitle && (
            <p className='mt-1 text-lg text-[#a1a1a6]'>{section.subtitle}</p>
          )}
        </div>
        {onCleanHistory && <button type='button' data-tv-shelf-action='true' data-tv-focus-id='shelf-clean-history' aria-disabled={clearingHistory} aria-label='一键清理最近20条播放记录' onClick={event => { if (!clearingHistory) onCleanHistory(event.currentTarget); }} className='tv-focusable flex shrink-0 items-center gap-2 rounded-lg bg-white/10 px-4 py-2 text-lg text-white'><Trash2 className='h-5 w-5' aria-hidden='true' />{clearingHistory ? '正在清理…' : '清理记录'}</button>}
        {(section.category || section.href) && (
          <Link
            href={section.category ? '/tv/category/' + encodeURIComponent(section.category) : section.href!}
            data-tv-shelf-action='true'
            data-tv-focus-id={'category:' + (section.category || section.title)}
            className='tv-focusable flex shrink-0 cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-lg text-[#a1a1a6] outline-none hover:bg-[#232325] hover:text-[#ededed]'
          >
            查看全部{' '}
            <ChevronRight
              className='h-[18px] w-[18px]'
              strokeWidth={1.5}
              aria-hidden='true'
            />
          </Link>
        )}
      </div>
      <div
        ref={trackRef}
        data-tv-focus-row='horizontal'
        className='cinema-shelf-track -mx-2 flex gap-3 overflow-x-auto overscroll-x-contain p-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
      >
        {section.category && <Link href={'/tv/category/' + encodeURIComponent(section.category)} data-tv-focus-id={'category-first:' + section.category} className='tv-focusable flex w-36 shrink-0 flex-col items-center justify-center gap-3 rounded-xl border border-white/20 text-xl text-white'><ChevronRight className='h-10 w-10' />查看全部</Link>}
        {items.slice(0, section.category ? visibleCount : items.length).map((item, index) => (
          <TVCard
            key={`${section.title}-${item.id}`}
            item={item}
            focusId={(section.category || section.title) + ':' + item.id}
            onMenu={onItemMenu}
            onPreview={(selected) => {
              onPreview?.(selected);
              if (section.category && index >= Math.min(visibleCount, items.length) - 3) void showMore();
            }}
          />
        ))}
        {section.category && (visibleCount < items.length || nextPage) && (
          <button type='button' aria-label='加载更多影片' onClick={() => { pendingMoreFocus.current = Math.min(visibleCount, items.length); void showMore(); }} data-tv-more='true' className='tv-focusable min-h-44 w-36 shrink-0 self-center rounded-xl bg-white/10 p-4 text-xl text-white'>
            {loadingMore ? '加载中…' : '更多影片 →'}
          </button>
        )}
      </div>
    </section>
  );
}
