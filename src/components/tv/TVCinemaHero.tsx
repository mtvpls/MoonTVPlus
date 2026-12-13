'use client';
import { Play, Trash2 } from 'lucide-react';
import Link from 'next/link';
import type { TVItem } from './types';

export default function TVCinemaHero({ item, onCleanHistory, clearingHistory = false }: { item?: TVItem; onCleanHistory?: (trigger: HTMLButtonElement) => void; clearingHistory?: boolean }) {
  const backdrop = item?.backdrop || item?.poster;
  const href = item?.href || '/tv/search';
  return (
    <section data-tv-cinema-hero className='cinema-hero relative isolate flex items-end overflow-hidden rounded-2xl bg-[#111217]'>
      {backdrop && <img key={backdrop} src={backdrop} alt='' aria-hidden='true' className='pointer-events-none absolute inset-0 -z-20 h-full w-full object-cover object-[center_30%]' />}
      <div aria-hidden='true' className='pointer-events-none absolute inset-0 -z-10 bg-gradient-to-r from-[#08090c] via-[#08090c]/85 to-transparent' />
      <div aria-hidden='true' className='pointer-events-none absolute inset-0 -z-10 bg-gradient-to-t from-[#08090c] via-transparent to-black/10' />
      <div className='cinema-hero-copy w-full max-w-[740px] px-7 pb-6 pt-6 lg:px-12'>
        <p className='mb-2 text-sm font-semibold tracking-[0.22em] text-cyan-300'>4UTV · CINEMA</p>
        <h1 className='line-clamp-2 text-2xl font-bold leading-tight text-white lg:text-4xl'>{item?.title || '发现下一部好片'}</h1>
        {item && <p className='mt-3 flex flex-wrap gap-3 text-lg font-medium text-neutral-300'>
          {item.year && <span>{item.year}</span>}
          <span>{item.type === 'movie' ? '电影' : '剧集'}</span>
          {item.rate && <span className='text-cyan-300'>TMDB {item.rate}</span>}
          {item.genres?.length ? <span>{item.genres.join(' · ')}</span> : null}
        </p>}
        <p className='cinema-hero-overview mt-2 line-clamp-2 max-w-2xl text-base leading-relaxed text-neutral-200'>{item?.overview || '浏览全球热门电影和剧集，选择影片查找可用播放线路。'}</p>
        <div data-tv-focus-row='horizontal' className='mt-3 flex flex-wrap items-center gap-3'>
        <Link href={href} data-tv-focus-id='cinema-featured' className='tv-focusable tv-focusable-light inline-flex min-h-12 items-center gap-3 rounded-lg bg-white px-5 py-2 text-lg font-bold text-black'>
          <Play className='h-6 w-6 fill-current' aria-hidden='true' />{item ? '查看并播放' : '搜索影片'}
        </Link>
        {onCleanHistory && <button type='button' data-tv-focus-id='cinema-clean-history' aria-disabled={clearingHistory} aria-label='一键清理最近20条播放记录' onClick={event => { if (!clearingHistory) onCleanHistory(event.currentTarget); }} className='tv-focusable inline-flex min-h-12 items-center gap-3 rounded-lg bg-white/15 px-5 py-2 text-lg font-bold text-white'><Trash2 className='h-6 w-6' aria-hidden='true' />{clearingHistory ? '正在清理…' : '清理最近播放'}</button>}
        </div>
      </div>
    </section>
  );
}
