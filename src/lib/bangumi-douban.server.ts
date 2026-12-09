import { fetchDoubanData } from './douban';

// BangumiExtLinker, CC BY 4.0: https://github.com/Rhilip/BangumiExtLinker
// Keep just the ID pairs and year on the server. Never send the index to browsers.
type Link = { id: string; year: string };
let links = new Map<string, Link>();
let refreshAfter = 0;
let refreshing: Promise<void> | undefined;

async function refreshLinks() {
  const response = await fetch('https://raw.githubusercontent.com/Rhilip/BangumiExtLinker/master/data/anime_map.json', {
    signal: AbortSignal.timeout(2400),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('动画条目对照表暂时不可用');
  const rows: { bgm_id: string; douban_id?: string; date?: string }[] = await response.json();
  const next = new Map<string, Link>();
  for (const row of rows) {
    const year = row.date?.slice(0, 4);
    if (year && /^\d{4}$/.test(year) && row.douban_id && /^\d+$/.test(row.douban_id)) {
      next.set(row.bgm_id, { id: row.douban_id, year });
    }
  }
  if (!next.size) throw new Error('动画条目对照表为空');
  links = next;
  refreshAfter = Date.now() + 86400000;
}

export async function getLinkedDoubanAnime(id: string) {
  if (Date.now() >= refreshAfter) {
    refreshing ??= refreshLinks()
      .catch(() => { refreshAfter = Date.now() + 60000; })
      .finally(() => { refreshing = undefined; });
    if (!links.size) await refreshing;
  }
  const link = links.get(id);
  if (!link) return;
  const detail = await fetchDoubanData<{
    id: string; title: string; year: string; subtype: string; genres: string[];
  }>(`https://m.douban.com/rexxar/api/v2/subject/${link.id}`, 1600);
  if (String(detail.id) !== link.id || String(detail.year) !== link.year ||
      !detail.genres?.includes('动画') || !detail.title?.trim()) return;
  return { title: detail.title.trim(), type: detail.subtype };
}
