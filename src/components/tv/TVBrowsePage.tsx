'use client';
import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { loadCinemaSections } from '@/lib/tv-cinema.client';
import type { CinemaKey } from '@/lib/tv-cinema-catalogue';
import TVLayout from './TVLayout';
import TVRow from './TVRow';
import type { TVSection } from './types';

export default function TVBrowsePage({ title, sections }: { title: string; sections: CinemaKey[] }) {
  const [rows, setRows] = useState<TVSection[]>([]);
  const [loading, setLoading] = useState(true);
  const key = sections.join(',');
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setRows([]);
    void loadCinemaSections(key.split(',') as CinemaKey[], result => { if (alive) { setRows(result); setLoading(false); } }, () => alive).then(result => {
      if (alive) { setRows(result); setLoading(false); }
    });
    return () => { alive = false; };
  }, [key]);
  return (
    <TVLayout>
      <p className='mb-3 text-xl font-semibold text-neutral-300'>{title}</p>
      {loading ? <div role='status' className='mt-10 flex items-center justify-center gap-3 text-xl text-neutral-400'><Loader2 className='h-6 w-6 animate-spin' />加载影视推荐…</div>
      : rows.length ? rows.map(section => <TVRow key={section.category} section={section} />)
      : <p role='status' className='mt-8 rounded-xl bg-white/5 p-6 text-xl'>暂无影视推荐，请稍后重试。</p>}
      <p className='mt-12 text-sm text-neutral-400'>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
    </TVLayout>
  );
}
