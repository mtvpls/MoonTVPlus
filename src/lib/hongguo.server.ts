import { unstable_cache } from 'next/cache';
import { z } from 'zod';

import type { HongguoCatalog, HongguoCategory } from './hongguo';
import { parseJsonLosslessIntegers } from './json';

const id = z.string().regex(/^\d+$/);
const title = z.string().trim().min(1);
const count = z.number().int().nonnegative();
const poster = z
  .string()
  .optional()
  .transform((url) => (/^https?:\/\//i.test(url || '') ? url! : ''));
const pagination = z.object({
  pageNum: z.number().int().positive(),
  totalPages: count,
});
const genre = z.object({
  selector_item_id: z.string().regex(/^[a-z0-9-]+$/),
  show_name: title,
});

const categoryData = z.object({
  isSuccess: z.literal(true),
  categoryRoute: z.object({ canonicalPath: z.string() }),
  recommendList: z.array(
    z.object({
      series_id: id,
      series_name: title,
      series_cover: poster,
      episode_cnt: count,
      series_intro: z.string().optional(),
      rating: z.union([z.number(), z.string()]).optional(),
    })
  ),
  selectorList: z.array(z.object({ items: z.array(genre) })),
  pagination,
});
const rankData = z.object({
  isSuccess: z.literal(true),
  rankList: z.array(
    z.object({
      seriesId: id,
      title,
      cover: poster,
      episodeCount: count,
      description: z.string().optional(),
      scoreText: z.string().optional(),
    })
  ),
  pagination,
});

function hongguoCatalogPath(kind: HongguoCategory, genreSlug: string) {
  return kind === 'hot'
    ? '/rank/hot-drama'
    : `/category/${kind}${genreSlug ? '/' + genreSlug : ''}`;
}

/** Read the JSON delivered with Hongguo's public category/ranking page. Never execute page scripts. */
export function parseHongguoCatalog(
  html: string,
  kind: HongguoCategory,
  path: string
): HongguoCatalog {
  const script = html.match(
    /<script\b[^>]*>\s*(?:window\.)?_ROUTER_DATA\s*=\s*([\s\S]*?)\s*;?\s*<\/script>/i
  );
  if (!script) throw new Error('红果目录暂未返回数据');
  // The JSON assignment can be followed by bootstrap functions in the same script.
  // A semicolon inside a quoted title or description belongs to the JSON.
  let end = 0;
  let quoted = false;
  for (; end < script[1].length; end++) {
    const ch = script[1][end];
    if (quoted && ch === '\\') end++;
    else if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === ';') break;
  }
  const router = parseJsonLosslessIntegers<{
    loaderData: Record<string, { content?: unknown } | null>;
  }>(script[1].slice(0, end));
  if (kind === 'hot') {
    const data = rankData.parse(
      router.loaderData['rank_hot-drama/page']?.content
    );
    return {
      items: data.rankList.map((r) => ({
        id: r.seriesId,
        title: r.title,
        poster: r.cover,
        episodes: r.episodeCount,
        description: r.description || '',
        rating: r.scoreText?.replace(/分$/, '') || '',
      })),
      genres: [],
      page: data.pagination.pageNum,
      totalPages: data.pagination.totalPages,
    };
  }
  const data = categoryData.parse(router.loaderData['category_$']);
  if (data.categoryRoute.canonicalPath !== path)
    throw new Error('红果未返回所选分类');
  return {
    items: data.recommendList.map((r) => ({
      id: r.series_id,
      title: r.series_name,
      poster: r.series_cover,
      episodes: r.episode_cnt,
      description: r.series_intro || '',
      rating: r.rating ? String(r.rating) : '',
    })),
    genres: data.selectorList.flatMap((row) =>
      row.items.map((i) => ({ value: i.selector_item_id, label: i.show_name }))
    ),
    page: data.pagination.pageNum,
    totalPages: data.pagination.totalPages,
  };
}

export const getHongguoCatalog = unstable_cache(
  async (kind: HongguoCategory, genreSlug: string, page: number) => {
    const path = hongguoCatalogPath(kind, genreSlug);
    const url = new URL(path, 'https://hongguoduanju.com');
    if (page > 1) url.searchParams.set('page', String(page));
    const response = await fetch(url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(9000),
    });
    if (!response.ok) throw new Error(`红果目录返回 HTTP ${response.status}`);
    const catalog = parseHongguoCatalog(await response.text(), kind, path);
    if (catalog.page !== page) throw new Error('红果未返回所选页码');
    return catalog;
  },
  ['hongguo-public-catalog-v1'],
  { revalidate: 900 }
);
