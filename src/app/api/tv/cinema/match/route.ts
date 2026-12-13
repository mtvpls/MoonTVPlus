import { NextRequest, NextResponse } from 'next/server';
import { getAuthInfoFromCookie } from '@/lib/auth';
import { getAvailableApiSites, getConfig } from '@/lib/config';
import { searchFirstPageFromApi } from '@/lib/downstream';
import { selectTVSearchSources } from '@/lib/tv-search';
import { yellowWords } from '@/lib/yellow';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Candidate = { id: string; title: string; year?: string; type: 'movie'|'tv' };
const cache = new Map<string,{ matched: boolean; expires: number }>();
const pending = new Map<string,Promise<boolean>>();
export async function POST(request: NextRequest) {
  const auth = getAuthInfoFromCookie(request);
  if (!auth?.username) return NextResponse.json({error:'未授权'},{status:401});
  const body = await request.json().catch(()=>null);
  if (!Array.isArray(body?.items) || body.items.length > 4 || body.items.length === 0) return NextResponse.json({error:'无效匹配请求'},{status:400});
  const items = (body.items as Candidate[]).filter(item=>item && typeof item.id==='string' && item.id.length<=80 && typeof item.title==='string' && item.title.length<=160 && (item.type==='movie'||item.type==='tv') && (!item.year || typeof item.year==='string'));
  const config = await getConfig();
  const sites = (await getAvailableApiSites(auth.username)).sort((a,b)=>(config.SourceConfig.find(s=>s.key===b.key)?.weight || 0)-(config.SourceConfig.find(s=>s.key===a.key)?.weight || 0)).slice(0,6);
  const signature = JSON.stringify([auth.username, config.SiteConfig.DisableYellowFilter, sites.map(s=>[s.key,s.api])]);
  const matched = await Promise.all(items.map(async item=>{
    const key = signature + JSON.stringify([item.id,item.title,item.year,item.type]);
    const hit = cache.get(key);
    if(hit && hit.expires>Date.now()) return hit.matched ? item.id : null;
    let task = pending.get(key);
    if(!task) {
      task = (async()=>{
        for(let i=0;i<sites.length;i+=3) {
          const results = (await Promise.all(sites.slice(i,i+3).map(site=>searchFirstPageFromApi(site,item.title).catch(()=>[])))).flat();
          const usable = results.filter(r=>r.episodes?.some(url=>typeof url==='string' && /^https?:\/\//i.test(url)) && (config.SiteConfig.DisableYellowFilter || !yellowWords.some(word=>(r.type_name||'').includes(word))));
          if(selectTVSearchSources(usable,{title:item.title,year:item.year,stype:item.type}).length) return true;
        }
        return false;
      })();
      pending.set(key,task);
      void task.then(()=>pending.delete(key),()=>pending.delete(key));
    }
    const ok = await task;
    if(cache.size>=2000){const oldest=cache.keys().next().value;if(oldest!==undefined)cache.delete(oldest);}
    cache.set(key,{matched:ok,expires:Date.now()+(ok?30:5)*60000});
    return ok?item.id:null;
  }));
  return NextResponse.json({matched:matched.filter(Boolean)},{headers:{'Cache-Control':'private, no-store'}});
}
