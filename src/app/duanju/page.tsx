'use client';

import { Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';

import {
  hongguoCategories,
  isHongguoCategory,
  type HongguoCatalog,
} from '@/lib/hongguo';
import CapsuleSwitch from '@/components/CapsuleSwitch';
import HongguoDramaCard from '@/components/HongguoDramaCard';
import PageLayout from '@/components/PageLayout';

function DuanjuCatalog() {
  const params = useSearchParams();
  const router = useRouter();
  const requested = params.get('kind') ?? '';
  const kind = isHongguoCategory(requested) ? requested : 'real-drama';
  const genre = kind === 'hot' ? '' : params.get('genre') || '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const query = new URLSearchParams({
    kind,
    genre,
    page: String(page),
  }).toString();
  const [result, setResult] = useState<{
    query: string;
    data: HongguoCatalog;
  } | null>(null);
  const [failure, setFailure] = useState<{
    query: string;
    message: string;
  } | null>(null);
  const [retry, setRetry] = useState(0);
  const data = result?.query === query ? result.data : undefined;
  const error = failure?.query === query ? failure.message : '';

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch('/api/duanju/catalog?' + query, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('短剧目录暂时不可用');
        const catalog: HongguoCatalog = await response.json();
        if (!controller.signal.aborted) setResult({ query, data: catalog });
      } catch {
        if (!controller.signal.aborted)
          setFailure({ query, message: '短剧目录暂时不可用' });
      }
    }
    setFailure(null);
    void load();
    return () => controller.abort();
  }, [query, retry]);

  const navigate = (category: string, topic = '', number = 1) => {
    const next = new URLSearchParams({ kind: category });
    if (topic) next.set('genre', topic);
    if (number > 1) next.set('page', String(number));
    router.push('/duanju?' + next.toString(), { scroll: true });
  };

  return (
    <PageLayout activePath='/duanju'>
      <div className='px-4 py-4 sm:px-10 sm:py-8 md:pt-16'>
        <div className='mb-6 flex items-center justify-between gap-4'>
          <h1 className='text-2xl font-bold text-gray-800 dark:text-gray-200'>
            短剧
          </h1>
          <Link
            href='/duanju/sources'
            className='text-sm text-gray-600 dark:text-gray-300'
          >
            按采集源浏览
          </Link>
        </div>
        <div className='mb-6 space-y-3'>
          <CapsuleSwitch
            options={[...hongguoCategories]}
            active={kind}
            onChange={(v) => navigate(v)}
          />
          {!!data?.genres.length && (
            <CapsuleSwitch
              options={[{ value: '', label: '全部题材' }, ...data.genres]}
              active={genre}
              onChange={(v) => navigate(kind, v)}
            />
          )}
        </div>
        {error ? (
          <div role='status' className='py-12 text-center'>
            {error}。
            <button
              className='text-blue-600'
              onClick={() => setRetry((n) => n + 1)}
            >
              重试
            </button>
          </div>
        ) : !data ? (
          <div role='status' className='flex justify-center gap-2 py-12'>
            <Loader2 className='h-5 w-5 animate-spin' />
            正在加载短剧片单…
          </div>
        ) : (
          <>
            {data.items.length ? (
              <div className='grid grid-cols-3 gap-x-2 gap-y-14 sm:grid-cols-[repeat(auto-fill,_minmax(11rem,_1fr))] sm:gap-y-20'>
                {data.items.map((drama) => (
                  <div key={drama.id} className='w-full'>
                    <HongguoDramaCard drama={drama} />
                  </div>
                ))}
              </div>
            ) : (
              <p className='py-12 text-center'>此分类暂无短剧</p>
            )}
            {data.totalPages > 1 && (
              <nav
                aria-label='短剧分页'
                className='mt-16 flex items-center justify-center gap-5 text-sm'
              >
                <button
                  disabled={page <= 1}
                  className='disabled:opacity-40'
                  onClick={() => navigate(kind, genre, page - 1)}
                >
                  上一页
                </button>
                <span>
                  {data.page} / {data.totalPages}
                </span>
                <button
                  disabled={page >= data.totalPages}
                  className='disabled:opacity-40'
                  onClick={() => navigate(kind, genre, page + 1)}
                >
                  下一页
                </button>
              </nav>
            )}
          </>
        )}
      </div>
    </PageLayout>
  );
}

export default function DuanjuPage() {
  return (
    <Suspense>
      <DuanjuCatalog />
    </Suspense>
  );
}
