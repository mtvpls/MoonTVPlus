import type { TVItem, TVSection } from '@/components/tv/types';
import { cinemaCatalogue, type CinemaKey } from './tv-cinema-catalogue';

type Page = { items: TVItem[]; nextPage: number | null; updatedAt: number };
export async function loadCinemaPage(category: string, page = 1): Promise<Page> {
  const res = await fetch('/api/tv/cinema?category=' + encodeURIComponent(category) + '&page=' + page);
  const data = await res.json();
  if (!res.ok || !Array.isArray(data.items)) throw new Error(data.error || 'TMDB 推荐暂时不可用');
  return data as Page;
}

export async function loadCinemaSection(key: CinemaKey): Promise<TVSection> {
  const spec = cinemaCatalogue(key);
  if (!spec) throw new Error('Invalid catalogue');
  const data = await loadCinemaPage(key);
  return { title: spec.title, category: key, ...data };
}

// Bound concurrent requests for webOS and Cloudflare. Individual failures
// do not hide the rest of the homepage.
export async function loadCinemaSections(keys: CinemaKey[]): Promise<TVSection[]> {
  const rows: TVSection[] = [];
  for (let i = 0; i < keys.length; i += 4) {
    const results = await Promise.allSettled(keys.slice(i, i + 4).map(loadCinemaSection));
    for (const result of results) {
      if (result.status === 'fulfilled' && result.value.items.length) rows.push(result.value);
    }
  }
  return rows;
}
