'use client';
import { Play } from 'lucide-react';
import Link from 'next/link';
import type { TVItem } from './types';

export default function TVCinemaHero({ item }: { item?: TVItem }) {
  const backdrop = item?.backdrop || item?.poster;
  const href = item?.href || '/tv/search';
  return (
    <section className='relative isolate flex min-h-[330px] items-end overflow-hidden rounded-2xl bg-[#111217] lg:min-h-[440px] 2xl:min-h-[510px]'>
      {backdrop && <img key={backdrop} src={backdrop} alt='' aria-hidden='true' className='pointer-events-none absolute inset-0 -z-20 h-full w-full object-cover object-[center_30%]' />}
      <div aria-hidden='true' className='pointer-events-none absolute inset-0 -z-10 bg-gradient-to-r from-[#08090c] via-[#08090c]/85 to-transparent' />
      <div aria-hidden='true' className='pointer-events-none absolute inset-0 -z-10 bg-gradient-to-t from-[#08090c] via-transparent to-black/10' />
      <div className='w-full max-w-[740px] px-7 pb-10 pt-16 lg:px-12'>
        <p className='mb-3 text-base font-semibold tracking-[0.22em] text-cyan-300'>4UTV · CINEMA</p>
        <h1 className='line-clamp-2 text-4xl font-bold leading-tight text-white lg:text-5xl 2xl:text-6xl'>{item?.title || '发现下一部好片'}</h1>
        {item && <p className='mt-3 flex flex-wrap gap-3 text-lg font-medium text-neutral-300'>
          {item.year && <span>{item.year}</span>}
          <span>{item.type === 'movie' ? '电影' : '剧集'}</span>
          {item.rate && <span className='text-cyan-300'>TMDB {item.rate}</span>}
          {item.genres?.length ? <span>{item.genres.join(' · ')}</span> : null}
        </p>}
        <p className='mt-4 line-clamp-3 max-w-2xl text-lg leading-relaxed text-neutral-200 lg:text-xl'>{item?.overview || '浏览全球热门电影和剧集，选择影片查找可用播放线路。'}</p>
        <Link href={href} className='tv-focusable tv-focusable-light mt-6 inline-flex min-h-14 items-center gap-3 rounded-lg bg-white px-6 py-3 text-xl font-bold text-black'>
          <Play className='h-6 w-6 fill-current' aria-hidden='true' />{item ? '查看并播放' : '搜索影片'}
        </Link>
      </div>
    </section>
  );
}
