'use client';
import { Folder, Film } from 'lucide-react';
import { useRouter,useSearchParams } from 'next/navigation';
import { Suspense,useEffect,useState } from 'react';
import TVLayout from '@/components/tv/TVLayout';
import { listLocalAlist,type LocalEntry } from '@/lib/local-alist.client';
function Browser(){
  const router=useRouter(),params=useSearchParams(),path=params.get('id')||'/';
  const [items,setItems]=useState<LocalEntry[]>([]),[next,setNext]=useState<number|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState('');
  useEffect(()=>{let active=true;setBusy(true);setError('');setItems([]);setNext(null);listLocalAlist(path,1).then(d=>{if(active){setItems(d.items);setNext(d.nextPage);}}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setBusy(false);});return()=>{active=false;};},[path]);
  const more=async()=>{if(!next||busy)return;setBusy(true);try{const d=await listLocalAlist(path,next);setItems(old=>[...old,...d.items]);setNext(d.nextPage);}catch(e){setError(e instanceof Error?e.message:'加载失败');}finally{setBusy(false);}};
  return <TVLayout><h1 className='text-3xl mb-3'>本地 AList / {path}</h1><p className='text-lg text-neutral-400 mb-5'>直接连接手机 · 不使用远程 OpenList</p>{error&&<p role='alert' className='text-rose-300 text-xl mb-4'>{error}</p>}
  <div data-tv-focus-grid='true' className='grid grid-cols-2 lg:grid-cols-3 gap-4'>{items.map(f=><button key={f.path} className='tv-focusable flex items-center gap-4 min-h-24 rounded-xl bg-white/10 p-4 text-left text-xl focus:bg-[#405d75]' onClick={()=>router.push(f.folder?'/tv/private/alist?id='+encodeURIComponent(f.path):'/tv/play?source=local-alist&id='+encodeURIComponent(f.path)+'&title='+encodeURIComponent(f.name.replace(/\.[^.]+$/,'')))}>{f.folder?<Folder className='w-9 h-9 shrink-0 text-amber-400'/>:<Film className='w-9 h-9 shrink-0'/>}<span className='break-all'>{f.name}</span></button>)}</div>
  {busy&&<p className='mt-4 text-xl'>正在读取手机目录…</p>}{!busy&&!error&&!items.length&&<p className='mt-4 text-xl'>暂无视频或文件夹</p>}{next&&!busy&&<button className='tv-focusable mt-4 rounded-lg bg-white/10 p-4 text-xl' onClick={()=>void more()}>加载更多</button>}</TVLayout>;
}
export default function Page(){return <Suspense fallback={null}><Browser/></Suspense>;}
