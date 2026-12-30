import { fetchDoubanData } from './douban';
import { animeTitleKey, sameAnimeEdition } from './mainland-anime-title';

interface SearchHit {
  layout: string;
  target?: { id: string; title: string; year: string };
}

interface DoubanAnime {
  id: string;
  title: string;
  year: string;
  original_title?: string;
  subtype: string;
  genres: string[];
}

// Search results can mix seasons, movies and live-action adaptations. Verify the
// actual subject before accepting a different localized title.
export async function findDoubanAnimeTitle(
  query: string,
  original: string,
  year: string,
  movie: boolean | undefined
) {
  if (!query || !original || !/^\d{4}$/.test(year)) return;
  const url = `https://m.douban.com/rexxar/api/v2/search/movie?q=${encodeURIComponent(query)}&count=8`;
  const data = await fetchDoubanData<{ items: SearchHit[] }>(url, 4500);
  const candidates = new Set<string>();
  for (const { layout, target } of data.items) {
    if (layout !== 'subject' || !target || !/^\d+$/.test(target.id)) continue;
    if (String(target.year) !== year || !target.title || !sameAnimeEdition(query, target.title)) continue;
    candidates.add(target.id);
    if (candidates.size === 3) break;
  }

  const matches = await Promise.all(Array.from(candidates, async id => {
    const detail = await fetchDoubanData<DoubanAnime>(
      `https://m.douban.com/rexxar/api/v2/subject/${id}`, 4500
    ).catch(() => undefined);
    if (!detail || String(detail.id) !== id || String(detail.year) !== year ||
        !detail.genres?.includes('动画') || !['movie', 'tv'].includes(detail.subtype) ||
        (movie !== undefined && detail.subtype !== (movie ? 'movie' : 'tv')) ||
        !detail.title?.trim() || !sameAnimeEdition(query, detail.title)) return;
    if (!detail.original_title || animeTitleKey(detail.original_title) !== animeTitleKey(original)) return;
    return detail.title.trim();
  }));
  const verified = matches.filter((name): name is string => !!name);
  if (verified.length === 1) return verified[0];
}
