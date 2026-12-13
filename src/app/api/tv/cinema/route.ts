import { NextRequest, NextResponse } from 'next/server';
import { getAuthInfoFromCookie } from '@/lib/auth';
import { getConfig } from '@/lib/config';
import { getTVCinemaPage, getTMDBImageUrl, getGenreNames } from '@/lib/tmdb.client';
import { cinemaCatalogue } from '@/lib/tv-cinema-catalogue';
import type { TVItem } from '@/components/tv/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Payload = { items: TVItem[]; nextPage: number | null; updatedAt: number };
const cache = new Map<string, { value: Payload; expires: number }>();
const pending = new Map<string, Promise<Payload>>();

export async function GET(request: NextRequest) {
  const auth = getAuthInfoFromCookie(request);
  if (!auth?.username) return NextResponse.json({ error: '未授权' }, { status: 401 });
  const key = request.nextUrl.searchParams.get('category') || '';
  const category = cinemaCatalogue(key);
  const page = Number(request.nextUrl.searchParams.get('page') || '1');
  if (!category || !Number.isInteger(page) || page < 1 || page > 49 || page % 2 !== 1) {
    return NextResponse.json({ error: '无效的推荐分类或页码' }, { status: 400 });
  }
  const cacheKey = key + ':' + page;
  const hit = cache.get(cacheKey);
  const reply = (value: Payload) => NextResponse.json(value, {
    headers: { 'Cache-Control': 'private, max-age=60' },
  });
  if (hit && hit.expires > Date.now()) return reply(hit.value);
  try {
    let task = pending.get(cacheKey);
    if (!task) {
      task = (async () => {
        const { SiteConfig: site } = await getConfig();
        const apiKey = site.TMDBApiKey;
        if (!apiKey) throw new Error('TMDB API Key 未配置');
        const params = { ...category.params };
        if (key === 'newAnime') {
          const recent = new Date();
          recent.setDate(recent.getDate() - 120);
          params['first_air_date.gte'] = recent.toISOString().slice(0, 10);
          params['first_air_date.lte'] = new Date().toISOString().slice(0, 10);
        }
        const fetchPage = (n: number) => getTVCinemaPage(apiKey, category.path, params, n, site.TMDBProxy, site.TMDBReverseProxy);
        const first = await fetchPage(page);
        const second = page < first.total_pages ? await fetchPage(page + 1) : null;
        const seen = new Set<string>();
        const items: TVItem[] = [];
        for (const item of [...first.results, ...(second?.results || [])]) {
          const kind = category.kind === 'all' ? item.media_type : category.kind;
          if ((kind !== 'movie' && kind !== 'tv') || item.adult || !item.id || !item.poster_path) continue;
          const title = kind === 'movie' ? item.title : item.name;
          if (typeof title !== 'string' || !title.trim()) continue;
          const id = 'tmdb-' + kind + '-' + item.id;
          if (seen.has(id)) continue;
          seen.add(id);
          const date = kind === 'movie' ? item.release_date : item.first_air_date;
          const year = typeof date === 'string' ? date.slice(0, 4) : '';
          items.push({
            id, title, type: kind, year,
            poster: getTMDBImageUrl(item.poster_path, 'w342'),
            backdrop: getTMDBImageUrl(item.backdrop_path || null, 'w1280'),
            overview: typeof item.overview === 'string' ? item.overview : '',
            genres: getGenreNames(Array.isArray(item.genre_ids) ? item.genre_ids : [], 3),
            rate: Number(item.vote_average) > 0 ? Number(item.vote_average).toFixed(1) : undefined,
            href: '/tv/detail?title=' + encodeURIComponent(title) + '&stype=' + kind + (year ? '&year=' + encodeURIComponent(year) : ''),
          });
        }
        const value: Payload = {
          items, nextPage: page + 2 <= Math.min(first.total_pages, 49) ? page + 2 : null,
          updatedAt: Date.now(),
        };
        if (cache.size >= 120) {
          const oldest = cache.keys().next().value;
          if (oldest !== undefined) cache.delete(oldest);
        }
        cache.set(cacheKey, { value, expires: Date.now() + (category.ttl || 3600) * 1000 });
        return value;
      })();
      pending.set(cacheKey, task);
      void task.then(() => pending.delete(cacheKey), () => pending.delete(cacheKey));
    }
    return reply(await task);
  } catch (error) {
    if (hit && Date.now() - hit.value.updatedAt < 7 * 86400000) return reply(hit.value);
    const message = error instanceof Error && error.message === 'TMDB API Key 未配置' ? error.message : 'TMDB 推荐暂时不可用';
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
