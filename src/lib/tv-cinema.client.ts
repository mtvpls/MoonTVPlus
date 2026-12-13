import type { TVItem, TVSection } from '@/components/tv/types';
import { cinemaCatalogue, type CinemaKey } from './tv-cinema-catalogue';

type Page = { items: TVItem[]; nextPage: number | null; updatedAt: number };
// Limit matching requests across all shelves, not per shelf.
let running = 0;
const queue: (()=>void)[] = [];
async function limited<T>(work: ()=>Promise<T>): Promise<T> {
  if(running>=3) await new Promise<void>(resolve=>queue.push(resolve));
  running++;
  try { return await work(); } finally { running--; queue.shift()?.(); }
}
async function matchItems(items: TVItem[]): Promise<TVItem[]> {
  const batches: TVItem[][] = [];
  for(let i=0;i<items.length;i+=4) batches.push(items.slice(i,i+4));
  const results = await Promise.all(batches.map(batch=>limited(async()=>{
    const res = await fetch('/api/tv/cinema/match',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({items:batch.map(({id,title,year,type})=>({id,title,year,type}))})});
    if(!res.ok) throw new Error('片源预匹配暂时不可用');
    const data = await res.json();
    if(!Array.isArray(data.matched)) throw new Error('无效片源匹配结果');
    const ids = new Set<string>(data.matched);
    return batch.filter(item=>ids.has(item.id));
  })));
  return results.flat();
}
export async function loadCinemaPage(category: string, page = 1): Promise<Page> {
  const res = await fetch('/api/tv/cinema?category=' + encodeURIComponent(category) + '&page=' + page);
  const data = await res.json();
  if (!res.ok || !Array.isArray(data.items)) throw new Error(data.error || 'TMDB 推荐暂时不可用');
  return { ...data, items: await matchItems(data.items) } as Page;
}

export async function loadCinemaSection(key: CinemaKey): Promise<TVSection> {
  const spec = cinemaCatalogue(key);
  if (!spec) throw new Error('Invalid catalogue');
  let data = await loadCinemaPage(key);
  if (!data.items.length && data.nextPage) data = await loadCinemaPage(key, data.nextPage);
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
