import type { TVItem, TVSection } from '@/components/tv/types';
import { cinemaCatalogue, type CinemaKey } from './tv-cinema-catalogue';
import { getDoubanCategories } from './douban.client';

type Page = { items: TVItem[]; nextPage: number | null; updatedAt: number };
const cache = new Map<string,{ value: Page; expires: number }>();
const pending = new Map<string,Promise<Page>>();
async function fetchPage(category: string,page: number): Promise<Page> {
  const spec = cinemaCatalogue(category);
  if (!spec) throw new Error('Invalid catalogue');
  if (spec.douban && spec.kind !== 'all') {
    const limit = 20;
    const result = await getDoubanCategories({kind:spec.kind, ...spec.douban,pageLimit:limit,pageStart:(page-1)*limit});
    if (result.code !== 200 || !Array.isArray(result.list)) throw new Error('豆瓣推荐暂时不可用');
    const items: TVItem[] = result.list.filter(item=>item.id && item.title && item.poster).map(item=>({
      id:'douban-'+item.id,title:item.title,poster:item.poster,year:item.year,rate:item.rate,type:spec.kind as 'movie'|'tv',
      href:'/tv/detail?title='+encodeURIComponent(item.title)+'&stype='+spec.kind+(item.year?'&year='+encodeURIComponent(item.year):''),
    }));
    return {items,nextPage:result.list.length>=limit?page+1:null,updatedAt:Date.now()};
  }
  const res=await fetch('/api/tv/cinema?category='+encodeURIComponent(category)+'&page='+page);
  const data=await res.json();
  if(!res.ok || !Array.isArray(data.items)) throw new Error(data.error||'TMDB 推荐暂时不可用');
  return data as Page;
}
export async function loadCinemaPage(category:string,page=1):Promise<Page>{
  const key=category+':'+page;
  const hit=cache.get(key);
  if(hit && hit.expires>Date.now()) return hit.value;
  const existing=pending.get(key);
  if(existing) return existing;
  const task=fetchPage(category,page).then(value=>{
    if(cache.size>=100){const oldest=cache.keys().next().value;if(oldest!==undefined)cache.delete(oldest);}
    cache.set(key,{value,expires:Date.now()+10*60000});
    return value;
  }).finally(()=>pending.delete(key));
  pending.set(key,task);
  return task;
}
export async function loadCinemaSection(key:CinemaKey):Promise<TVSection>{
  const spec=cinemaCatalogue(key);
  if(!spec)throw new Error('Invalid catalogue');
  return {title:spec.title,category:key,...await loadCinemaPage(key)};
}
export async function loadCinemaSections(keys:CinemaKey[],onProgress?:(rows:TVSection[])=>void):Promise<TVSection[]>{
  const rows:TVSection[]=[];
  for(let i=0;i<keys.length;i+=4){
    await Promise.allSettled(keys.slice(i,i+4).map(async key=>{
      const row=await loadCinemaSection(key);
      if(row.items.length){rows.push(row);rows.sort((a,b)=>keys.indexOf(a.category as CinemaKey)-keys.indexOf(b.category as CinemaKey));onProgress?.([...rows]);}
    }));
  }
  return rows;
}
