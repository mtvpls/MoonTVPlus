import { createHash, randomUUID } from 'node:crypto';

// Server-only adapter for an independently authorized TV client.
// Never embed credentials or borrow another application's device identity.
const API = 'https://open-api-drive.quark.cn';
const VIDEO = /\.(mp4|mkv|avi|m3u8|flv|ts|mov|wmv|webm|m4v|rmvb|mpg|mpeg|3gp|m2ts|vob)$/i;
const REQUIRED = ['QUARK_TV_CLIENT_ID','QUARK_TV_SIGN_KEY','QUARK_TV_DEVICE_ID','QUARK_TV_ACCESS_TOKEN'] as const;
function settings() {
  const values = {
    QUARK_TV_CLIENT_ID: process.env.QUARK_TV_CLIENT_ID || '',
    QUARK_TV_SIGN_KEY: process.env.QUARK_TV_SIGN_KEY || '',
    QUARK_TV_DEVICE_ID: process.env.QUARK_TV_DEVICE_ID || '',
    QUARK_TV_ACCESS_TOKEN: process.env.QUARK_TV_ACCESS_TOKEN || '',
  };
  return {enabled:process.env.QUARK_TV_ENABLED==='true',values,missing:REQUIRED.filter(key=>!values[key])};
}
export function quarkTVStatus() {
  const {enabled,missing}=settings();
  return {enabled,configured:missing.length===0,missing};
}
type TVResponse = {status?:number;errno?:number;data?:unknown};
async function request(path:'/file'|'/user', query:Record<string,string>) {
  const {enabled,values,missing}=settings();
  if(!enabled || missing.length) throw new Error('TV_MODE_NOT_CONFIGURED');
  const tm=String(Date.now());
  const sign=createHash('sha256').update('GET&'+path+'&'+tm+'&'+values.QUARK_TV_SIGN_KEY).digest('hex');
  // No hard-coded vendor device models or borrowed official application keys.
  const qs=new URLSearchParams({...query,req_id:randomUUID(),access_token:values.QUARK_TV_ACCESS_TOKEN,device_id:values.QUARK_TV_DEVICE_ID,platform:'tv'});
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),8000);
  try {
    const res=await fetch(API+path+'?'+qs.toString(),{headers:{Accept:'application/json','x-pan-tm':tm,'x-pan-token':sign,'x-pan-client-id':values.QUARK_TV_CLIENT_ID},signal:controller.signal,cache:'no-store',redirect:'error'});
    const result=await res.json() as TVResponse;
    if(res.status===401 || res.status===403 || result.errno===10001 || result.errno===11001) throw new Error('TV_AUTH_REJECTED');
    if(!res.ok || (result.errno!==undefined&&result.errno!==0) || (result.status!==undefined&&result.status>=400)) throw new Error('TV_API_FAILED');
    return result.data;
  } finally {clearTimeout(timer);}
}
export async function listQuarkTVFolder(id:string,page:number) {
  const size=60;
  const data=await request('/file',{method:'list',parent_fid:id,order_by:'1',desc:'0',category:'',source:'',ex_source:'',list_all:'0',page_size:String(size),page_index:String(page-1)}) as {files?:Array<{fid?:string;filename?:string;isdir?:number;size?:number}>;total_count?:number}|undefined;
  if(!data || !Array.isArray(data.files))throw new Error('TV_API_FAILED');
  const files=data.files;
  const items=files.map(f=>({id:String(f.fid||''),name:String(f.filename||''),folder:Number(f.isdir)===1,size:Number(f.size||0)})).filter(f=>f.id&&(f.folder||VIDEO.test(f.name)));
  const total=Number(data.total_count);
  return {items,nextPage:Number.isFinite(total)?page*size<total?page+1:null:files.length>=size?page+1:null,mode:'tv'};
}
function validLink(value:unknown):value is string {
  if(typeof value!=='string')return false;
  try {const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}
}
export async function getQuarkTVLinks(id:string) {
  const base={group_by:'source',fid:id,resolution:'low,normal,high,super,2k,4k'};
  const candidates:Array<{url:string;mediaType:'file'|'hls';label:string}>=[];
  let authError=false;
  try{
    const data=await request('/file',{...base,method:'download'}) as {download_url?:string}|undefined;
    const url=data?.download_url;
    if(validLink(url))candidates.push({url,mediaType:'file',label:'TV 原画'});
  }catch(error){authError=error instanceof Error&&error.message==='TV_AUTH_REJECTED';}
  if(authError)throw new Error('TV_AUTH_REJECTED');
  try{
    const data=await request('/file',{...base,method:'streaming'}) as {video_info?:Array<{url?:string;resolution?:string}>}|undefined;
    const videoInfo=data?.video_info;
    const entries=Array.isArray(videoInfo)?videoInfo:[];
    for(const entry of entries){
      const url=entry?.url;
      if(validLink(url)&&!candidates.some(x=>x.url===url))candidates.push({url,mediaType:/\.m3u8(?:[?#]|$)/i.test(url)?'hls':'file',label:'TV '+(entry.resolution||'转码')});
    }
  }catch(error){if(!candidates.length)throw error;}
  if(!candidates.length)throw new Error('TV_API_FAILED');
  return candidates;
}
