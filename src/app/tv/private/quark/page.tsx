'use client';
import { Folder, Film, Loader2 } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import TVLayout from '@/components/tv/TVLayout';

type Entry={id:string;name:string;folder:boolean;size:number};
function QuarkBrowser(){
  const router=useRouter();
  const params=useSearchParams();
  const id=params.get('id')||'0', title=params.get('title')||'我的夸克网盘';
  const [items,setItems]=useState<Entry[]>([]);
  const [next,setNext]=useState<number|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [page,setPage]=useState(1);
  const [mode,setMode]=useState('');
  useEffect(()=>{setItems([]);setPage(1);setNext(null);},[id]);
  useEffect(()=>{
    const controller=new AbortController();
    setLoading(true);setError('');
    fetch('/api/netdisk/quark/personal?id='+encodeURIComponent(id)+'&page='+page,{signal:controller.signal,cache:'no-store'}).then(async res=>{
      const data=await res.json();
      if(!res.ok)throw Error(data.error||'加载失败');
      if(!controller.signal.aborted){setItems(old=>page===1?data.items:[...old,...data.items]);setNext(data.nextPage);setMode(data.mode||'');}
    }).catch(e=>{if(!controller.signal.aborted)setError(e.message);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[id,page]);
  return <TVLayout><h1 className='mb-3 text-3xl font-semibold'>夸克网盘 / {title}</h1><p className='mb-5 text-lg text-neutral-400'>{mode==='tv'?'QuarkTV 授权模式':mode==='pc'?'Quark PC Cookie 模式':'夸克网盘'} · 原画直链优先 · 遥控器返回上级</p>
  {error&&<p role='alert' className='p-4 text-xl text-rose-300'>{error}</p>}
  <div data-tv-focus-grid='true' className='grid grid-cols-2 gap-4 lg:grid-cols-3'>{items.map(item=><button key={item.id} className='tv-focusable flex min-h-24 items-center gap-4 rounded-xl bg-white/10 p-4 text-left text-xl focus:bg-[#405d75]' onClick={()=>router.push(item.folder?'/tv/private/quark?id='+encodeURIComponent(item.id)+'&title='+encodeURIComponent(item.name):'/tv/play?source=quark-personal&id='+encodeURIComponent(item.id)+'&title='+encodeURIComponent(item.name.replace(/\.[^.]+$/,'')))}>{item.folder?<Folder className='h-9 w-9 shrink-0 text-amber-400'/>:<Film className='h-9 w-9 shrink-0'/>}<span className='break-all'>{item.name}</span></button>)}</div>
  {loading&&<p role='status' className='mt-5 flex gap-2 text-xl'><Loader2 className='animate-spin'/>正在读取目录…</p>}
  {!loading&&!error&&!items.length&&<p className='mt-5 text-xl'>暂无视频或文件夹</p>}
  {next&&!loading&&<button className='tv-focusable mt-5 rounded-xl bg-white/10 p-4 text-xl' onClick={()=>setPage(next)}>加载更多</button>}</TVLayout>;
}
export default function Page(){return <Suspense fallback={null}><QuarkBrowser/></Suspense>}
