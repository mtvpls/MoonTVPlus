// Metadata only, never cache signed playback URLs or credentials.
export type QuarkSort='name'|'newest'|'oldest';
export type QuarkEntry={id:string;name:string;folder:boolean;size:number;updatedAt?:number};
export type QuarkFolderPage={items:QuarkEntry[];subtitles?:QuarkEntry[];nextPage:number|null;mode:string};
const cache=new Map<string,{until:number;data:QuarkFolderPage}>();
export async function readQuarkFolder(id:string,page=1,sort:QuarkSort='name'):Promise<QuarkFolderPage>{
  const key=id+':'+sort+':'+page;
  const hit=cache.get(key);
  if(hit&&hit.until>Date.now())return hit.data;
  const response=await fetch('/api/netdisk/quark/personal?id='+encodeURIComponent(id)+'&page='+page+'&sort='+sort,{cache:'no-store'});
  const data=await response.json();
  if(!response.ok||!Array.isArray(data.items))throw Error(data.error||'目录读取失败');
  if(cache.size>=80)cache.delete(cache.keys().next().value!);
  cache.set(key,{until:Date.now()+60000,data});return data;
}
export async function quarkFolderMedia(id:string){
  const files:QuarkEntry[]=[],subtitles:QuarkEntry[]=[];
  let page:number|null=1;
  for(let i=0;i<5&&page;i++){
    const data=await readQuarkFolder(id,page);
    files.push(...data.items.filter(x=>!x.folder));
    subtitles.push(...(data.subtitles||[]));page=data.nextPage;
  }
  const unique=(list:QuarkEntry[])=>Array.from(new Map(list.map(x=>[x.id,x])).values()).sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:'base'}));
  return {files:unique(files),subtitles:unique(subtitles),limited:page!==null};
}
export function matchingQuarkSubtitles(name:string,entries:QuarkEntry[]){
  const base=name.replace(/\.[^.]+$/,'').toLowerCase();
  return entries.filter(x=>{const sub=x.name.replace(/\.[^.]+$/,'').toLowerCase();return sub===base||sub.startsWith(base+'.')||sub.startsWith(base+'-')||sub.startsWith(base+'_');});
}
export function subtitleToVtt(text:string,name:string){
  const clean=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  if(/\.vtt$/i.test(name)&&/^WEBVTT(?:\s|$)/.test(clean))return clean;
  if(/\.srt$/i.test(name)){
    const blocks=clean.trim().split(/\n\s*\n/).map(block=>block.split('\n').filter((line,i)=>i!==0||!/^\d+$/.test(line.trim())).join('\n').replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g,'$1.$2')).filter(block=>block.includes('-->'));
    if(blocks.length)return 'WEBVTT\n\n'+blocks.join('\n\n')+'\n';
  }
  throw Error('仅支持有效的 SRT / WebVTT 文本字幕');
}
