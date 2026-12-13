type Settings={Enabled:boolean;URL:string;Timeout:number};
export type LocalEntry={name:string;path:string;folder:boolean;size:number};
const VIDEO=/\.(mp4|mkv|avi|m3u8|flv|ts|mov|wmv|webm|m4v|rmvb|mpg|mpeg|3gp|m2ts|vob)$/i;
function cleanPath(path:string){
  if(!path.startsWith('/')||path.includes('\\')||path.split('/').some(x=>x==='..'||x==='.')||/[\x00-\x1f]/.test(path))throw Error('无效路径');
  return path.replace(/\/+$/,'')||'/';
}
async function config(){
  const res=await fetch('/api/openlist/local-config',{cache:'no-store'});
  if(!res.ok)throw Error('无法读取本地 AList 配置');
  const data=await res.json() as Settings;
  if(!data.Enabled)throw Error('请先在后台启用本地 AList');
  const base=new URL(data.URL);
  if(base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash)throw Error('本地 AList 地址无效');
  return {base:base.origin,timeout:Math.max(1000,Math.min(10000,Number(data.Timeout)||2000))};
}
async function api(endpoint:string,path:string,page?:number){
  const {base,timeout}=await config();
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),timeout);
  try{
    const res=await fetch(base+endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:cleanPath(path),password:'',...(page?{page,per_page:60,refresh:false}:{})}),credentials:'omit',signal:controller.signal,cache:'no-store'});
    const result=await res.json();
    if(!res.ok||result.code!==200||!result.data)throw Error('本地 AList 拒绝访问，请检查访客权限');
    return {base,data:result.data};
  }catch(e){if(e instanceof Error&&e.message.includes('AList'))throw e;throw Error('手机 AList 连接失败，请检查局域网、HTTPS 证书及 CORS');}finally{clearTimeout(timer);}
}
export async function listLocalAlist(path:string,page:number){
  const {data}=await api('/api/fs/list',path,page);
  const rows=Array.isArray(data.content)?data.content:[];
  const items:LocalEntry[]=rows.filter((f:{name?:unknown;is_dir?:boolean})=>typeof f.name==='string'&&!f.name.includes('/')&&f.name!=='.'&&f.name!=='..'&&(f.is_dir||VIDEO.test(f.name))).map((f:{name:string;is_dir?:boolean;size?:number})=>({name:f.name,path:cleanPath(path==='/'?'/'+f.name:path+'/'+f.name),folder:Boolean(f.is_dir),size:Number(f.size||0)}));
  return {items,nextPage:Number(data.total)>page*60?page+1:null};
}
export async function getLocalAlistPlayback(path:string){
  const {base,data}=await api('/api/fs/get',path);
  if(data.is_dir)throw Error('请选择视频文件');
  const encoded=cleanPath(path).split('/').map(encodeURIComponent).join('/');
  return {url:base+'/d'+encoded+(data.sign?'?sign='+encodeURIComponent(data.sign):''),mediaType:/\.m3u8$/i.test(path)?'hls' as const:'file' as const,refresh14m:false as const};
}
// Legacy playback records can only resolve on the phone, never fall back to a cloud proxy.
export async function resolveLocalAlistPlayback(lazyUrl:string){
  if(typeof window==='undefined'||!lazyUrl.startsWith('/api/openlist/play?'))return null;
  const params=new URL(lazyUrl,window.location.origin).searchParams;
  const folder=params.get('folder'),file=params.get('fileName');
  if(!folder||!file)return null;
  return getLocalAlistPlayback(folder.replace(/\/+$/,'')+'/'+file);
}
