'use client';
import { Loader2 } from 'lucide-react';
import { useEffect, useState, useRef, useCallback } from 'react';
import { loadCinemaSections } from '@/lib/tv-cinema.client';
import type { CinemaKey } from '@/lib/tv-cinema-catalogue';
import TVLayout from './TVLayout';
import TVRow from './TVRow';
import TVCinemaHero from './TVCinemaHero';
import type { TVItem, TVSection } from './types';

export default function TVBrowsePage({ title, sections }: { title: string; sections: CinemaKey[] }) {
  const [rows, setRows] = useState<TVSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<TVItem>();
  const timer = useRef<number | null>(null);
  const onPreview = useCallback((item: TVItem) => {
    // The feature banner scrolls away. Do not fetch hidden backdrops while browsing lower shelves.
    const hero = document.querySelector('[data-tv-cinema-hero]');
    if (!item.backdrop || !hero || hero.getBoundingClientRect().bottom < 60) return;
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (hero.isConnected && hero.getBoundingClientRect().bottom >= 60) setPreview(item);
    }, 260);
  }, []);
  const key = sections.join(',');
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setPreview(undefined);
    void loadCinemaSections(key.split(',') as CinemaKey[]).then(result => {
      if (alive) { setRows(result); setLoading(false); }
    });
    return () => { alive = false; if (timer.current !== null) window.clearTimeout(timer.current); };
  }, [key]);
  return (
    <TVLayout>
      <p className='mb-3 text-xl font-semibold text-neutral-300'>{title}</p>
      <TVCinemaHero item={preview || rows[0]?.items.find(item => item.backdrop)} />
      {loading ? <div role='status' className='mt-10 flex items-center justify-center gap-3 text-xl text-neutral-400'><Loader2 className='h-6 w-6 animate-spin' />加载 TMDB 推荐…</div>
      : rows.length ? rows.map(section => <TVRow key={section.category} section={section} onPreview={onPreview} />)
      : <p role='status' className='mt-8 rounded-xl bg-white/5 p-6 text-xl'>暂无 TMDB 推荐，请检查后台 TMDB API 配置或稍后重试。</p>}
      <p className='mt-12 text-sm text-neutral-400'>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
    </TVLayout>
  );
}
