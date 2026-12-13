import { createHmac } from 'node:crypto';

// Authentication transport only. No file or video requests, arbitrary URLs or HTTP.
const API='https://open-api-drive.quark.cn';
const BROKER='https://api.extscreen.com/quarkdrive/token';
const OPS:Record<string,string>={'/oauth/authorize':'qr','/oauth/code':'confirm','/user':'user'};
const HEADER_NAMES=['accept','x-pan-tm','x-pan-token','x-pan-client-id','user-agent','content-type'];
const MAX_REPLY=2*1024*1024;

function config(){
  const endpoint=process.env.QUARK_AUTH_FC_URL;
  const secret=process.env.QUARK_AUTH_FC_SECRET;
  if(!endpoint&&!secret)return null;
  if(!endpoint||!secret||!(/^[a-f0-9]{64}$/i).test(secret))throw Error('TV_FC_CONFIG');
  let u:URL;
  try{u=new URL(endpoint);}catch{throw Error('TV_FC_CONFIG');}
  if(u.protocol!=='https:'||!u.hostname.endsWith('.fcapp.run')||u.username||u.password||u.port||u.search||u.hash||u.pathname!=='/')throw Error('TV_FC_CONFIG');
  return {endpoint:u.href,secret};
}

export function quarkAuthFCEnabled(){return Boolean(process.env.QUARK_AUTH_FC_URL||process.env.QUARK_AUTH_FC_SECRET);}

export async function fetchQuarkAuth(url:string,init:RequestInit):Promise<Response>{
  const u=new URL(url);
  const op=u.origin===API?OPS[u.pathname]:url===BROKER?'token':undefined;
  if(!op)return fetch(url,init);
  const cfg=config();
  if(!cfg)return fetch(url,init);
  const headers=new Headers(init.headers);
  const selected:Record<string,string>={};
  for(const name of HEADER_NAMES){const value=headers.get(name);if(value!==null)selected[name]=value;}
  const body=JSON.stringify({op,query:u.search.slice(1),headers:selected,body:typeof init.body==='string'?init.body:undefined});
  const timestamp=String(Date.now());
  const mac=createHmac('sha256',cfg.secret).update(timestamp+'\n'+body).digest('hex');
  let response:Response;
  try{response=await fetch(cfg.endpoint,{method:'POST',headers:{Authorization:'Bearer '+cfg.secret,'Content-Type':'application/json','X-SamTV-Time':timestamp,'X-SamTV-MAC':mac},body,signal:init.signal,cache:'no-store',redirect:'manual'});}
  catch{throw Error(init.signal?.aborted?'TV_FC_TIMEOUT':'TV_FC_NETWORK');}
  if(!response.ok){try{await response.body?.cancel();}catch{}throw Error('TV_FC_HTTP_'+response.status);}
  if(!response.body)throw Error('TV_FC_INVALID');
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let total=0;
  try{
    while(true){const part=await reader.read();if(part.done)break;total+=part.value.byteLength;if(total>MAX_REPLY)throw Error('TV_FC_INVALID');chunks.push(part.value);}
  }catch{throw Error('TV_FC_INVALID');}finally{try{await reader.cancel();}catch{}reader.releaseLock();}
  let envelope:{status?:unknown;contentType?:unknown;body?:unknown};
  try{envelope=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw Error('TV_FC_INVALID');}
  if(!envelope||typeof envelope.status!=='number'||!Number.isInteger(envelope.status)||envelope.status<200||envelope.status>599||typeof envelope.body!=='string'||typeof envelope.contentType!=='string'||envelope.contentType.length>200||/[\r\n]/.test(envelope.contentType))throw Error('TV_FC_INVALID');
  return new Response([204,205,304].includes(envelope.status)?null:envelope.body,{status:envelope.status,headers:{'Content-Type':envelope.contentType,'Cache-Control':'no-store'}});
}
