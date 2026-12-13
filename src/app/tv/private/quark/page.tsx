'use client';
import { Folder, Film, Loader2, ArrowDownUp } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import TVLayout from '@/components/tv/TVLayout';
import { readQuarkFolder,quarkEntryTimeLabel,type QuarkEntry,type QuarkSort } from '@/lib/quark-tv-library.client';
const orders:Array<{value:QuarkSort;label:string}>=[{value:'newest',label:'最新更新'},{value:'oldest',label:'最早更新'},{value:'name',label:'名称'}];
function directoryURL(id:string,title:string,sort:QuarkSort){return '/tv/private/quark?'+new URLSearchParams({id,title,sort}).toString();}
function Directory({id,title,sort}:{id:string;title:string;sort:QuarkSort}){
  const router=useRouter();
  const [items,setItems]=useState<QuarkEntry[]>([]),[next,setNext]=useState<number|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[page,setPage]=useState(1);
  useEffect(()=>{let active=true;setLoading(true);setError('');readQuarkFolder(id,page,sort).then(data=>{if(active){setItems(old=>page===1?data.items:Array.from(new Map([...old,...data.items].map(x=>[x.id,x])).values()));setNext(data.nextPage);}}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[id,page,sort]);
  const cycleSort=()=>router.replace(directoryURL(id,title,orders[(orders.findIndex(o=>o.value===sort)+1)%orders.length].value));
  return <TVLayout><div className='mb-5 flex items-center justify-between gap-4'><h1 className='min-w-0 break-words text-3xl font-semibold'>{id==='0'?'夸克':'夸克 / '+title}</h1><button type='button' className='tv-focusable flex shrink-0 items-center gap-2 rounded-lg bg-white/10 px-4 py-3 text-lg' onClick={cycleSort} aria-label={'排序：'+orders.find(o=>o.value===sort)?.label+'，点击切换'}><ArrowDownUp className='h-5 w-5'/>{orders.find(o=>o.value===sort)?.label}</button></div>
  {error&&<p role='alert' className='p-4 text-xl text-rose-300'>{error}</p>}
  <div data-tv-focus-grid='true' className='grid grid-cols-2 gap-4 lg:grid-cols-3'>{items.map(item=><button key={item.id} className='tv-focusable flex min-h-28 items-center gap-4 rounded-xl bg-white/10 p-4 text-left text-xl focus:bg-[#405d75]' onClick={()=>router.push(item.folder?directoryURL(item.id,item.name,sort):'/tv/play?source=quark-personal&id='+encodeURIComponent(item.id)+'&folder='+encodeURIComponent(id)+'&title='+encodeURIComponent(item.name.replace(/\.[^.]+$/,'')))}>{item.folder?<Folder className='h-9 w-9 shrink-0 text-amber-400'/>:<Film className='h-9 w-9 shrink-0'/>}<span className='min-w-0 flex-1'><span className='block break-words leading-snug'>{item.name}</span><span className='mt-2 block text-base leading-tight tabular-nums text-white/[0.65]'>{quarkEntryTimeLabel(item)}</span></span></button>)}</div>
  {loading&&<p role='status' className='mt-5 flex gap-2 text-xl'><Loader2 className='animate-spin'/>正在读取目录…</p>}{!loading&&!error&&!items.length&&<p className='mt-5 text-xl'>暂无视频或文件夹</p>}{next&&!loading&&<button className='tv-focusable mt-5 rounded-xl bg-white/10 p-4 text-xl' onClick={()=>setPage(next)}>加载更多</button>}</TVLayout>;
}
function QuarkBrowser(){const params=useSearchParams();const id=params.get('id')||'0',title=params.get('title')||'夸克';const requested=params.get('sort');const sort:QuarkSort=requested==='name'||requested==='oldest'?requested:'newest';return <Directory key={id+':'+sort} id={id} title={title} sort={sort}/>;}
export default function Page(){return <Suspense fallback={null}><QuarkBrowser/></Suspense>}
