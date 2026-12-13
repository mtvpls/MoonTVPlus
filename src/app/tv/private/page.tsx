'use client';
import { Cloud, Smartphone } from 'lucide-react';
import { useRouter } from 'next/navigation';
import TVLayout from '@/components/tv/TVLayout';
export default function TVPrivatePage(){
  const router=useRouter();
  return <TVLayout><h1 className='text-4xl font-semibold mb-4'>私人影库</h1><p className='text-xl text-neutral-400 mb-8'>仅保留原生夸克 TV 和手机本地 AList，不经云端中转视频。</p><div data-tv-focus-grid='true' className='grid grid-cols-2 gap-6'>
  <button className='tv-focusable rounded-2xl bg-white/10 p-8 text-left focus:bg-[#405d75]' onClick={()=>router.push('/tv/private/quark')}><Cloud className='w-12 h-12 mb-4'/><h2 className='text-3xl'>QuarkTV</h2><p className='text-lg mt-3 text-neutral-400'>原生授权 · CDN 直连</p></button>
  <button className='tv-focusable rounded-2xl bg-white/10 p-8 text-left focus:bg-[#405d75]' onClick={()=>router.push('/tv/private/alist')}><Smartphone className='w-12 h-12 mb-4'/><h2 className='text-3xl'>本地 AList</h2><p className='text-lg mt-3 text-neutral-400'>手机在线 · 局域网播放</p></button>
  </div></TVLayout>;
}
