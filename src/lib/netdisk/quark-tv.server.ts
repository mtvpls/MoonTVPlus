import { createHash, randomUUID } from 'node:crypto';
import { fetchQuarkAuth, quarkAuthFCEnabled } from './quark-auth-fc';
import { hasTVStorage,tvStorageKind,readTVState,writeTVState,type Snapshot,type TVState } from './quark-tv.store';

const API='https://open-api-drive.quark.cn';
const BROKER='https://api.extscreen.com/quarkdrive/token';
const HTTP_BROKER='http://api.extscreen.com/quarkdrive/token';
// Public interoperability profile documented by OpenList QuarkTV and OpenList-Worker.
// These application-level protocol parameters are not user credentials.
// Account access still requires explicit QR authorization; no device limits are bypassed.
// See docs/quark-tv.md for the source references and compatibility limitations.
const TV_COMPAT={clientId:"d3194e61504e493eb6222857bccfed94",signKey:"kw2dvtd7p4t3pjl2d9ed9yc8yej8kw2d",appVer:"1.8.2.2",channel:"GENERAL"};
function isCompatibilityProfile(state:TVState){
  return state.clientId===TV_COMPAT.clientId&&state.signKey===TV_COMPAT.signKey;
}
function deviceQuery(state:TVState):Record<string,string>{
  const base={device_id:state.deviceId,platform:'tv'};
  if(!isCompatibilityProfile(state))return base;
  return {...base,app_ver:TV_COMPAT.appVer,channel:TV_COMPAT.channel,device_brand:'Xiaomi',device_name:'M2004J7AC',device_model:'M2004J7AC',build_device:'M2004J7AC',build_product:'M2004J7AC',device_gpu:'Adreno (TM) 550',activity_rect:'{}'};
}
function requestId(state:TVState,tm:string){
  return isCompatibilityProfile(state)?createHash('md5').update(state.deviceId+tm).digest('hex'):randomUUID();
}
function compatibilityState():TVState{
  return {enabled:false,clientId:TV_COMPAT.clientId,signKey:TV_COMPAT.signKey,deviceId:randomUUID().replace(/-/g,'')};
}
const VIDEO = /\.(mp4|mkv|avi|m3u8|flv|ts|mov|wmv|webm|m4v|rmvb|mpg|mpeg|3gp|m2ts|vob)$/i;
type TVResponse={status?:number;errno?:number;data?:unknown;qr_data?:string;query_token?:string;code?:string};
// The broker may return a successful HTTP/envelope status but a failed upstream payload.
function numericStatus(value:unknown):number|undefined{
  const n=typeof value==='string'&&/^-?\d{1,9}$/.test(value)?Number(value):value;
  return typeof n==='number'&&Number.isSafeInteger(n)&&Math.abs(n)<=999999999?n:undefined;
}
// Only return fixed diagnostic labels, never provider text or credentials.
function providerHint(payload:unknown):string{
  if(!payload||typeof payload!=='object')return 'NO_MESSAGE';
  const p=payload as Record<string,unknown>;
  const nested=p.data&&typeof p.data==='object'?p.data as Record<string,unknown>:{};
  const parts=[p.error_info,p.message,p.msg,p.error_description,nested.error_info,nested.message,nested.msg].filter((x):x is string=>typeof x==='string'&&x.length>0).map(x=>x.slice(0,512));
  if(!parts.length)return 'NO_MESSAGE';
  const m=parts.join(' ');
  if(/\bip\b|地域|地区限制|网络环境|region|geo.?restrict/i.test(m))return 'NETWORK_POLICY';
  if(/风控|风险|risk|security|安全|blocked|forbidden|禁止|拒绝/i.test(m))return 'SECURITY_POLICY';
  if(/签名|signature|sign_key|x-pan-token|时间戳|timestamp/i.test(m))return 'SIGNATURE';
  if(/设备|device|client.?id|客户端|platform|平台/i.test(m))return 'CLIENT_DEVICE';
  if(/权限|permission|scope|授权范围/i.test(m))return 'PERMISSION';
  if(/token|令牌|登录|login|认证|credential/i.test(m))return 'TOKEN_AUTH';
  if(/参数|parameter|argument|格式|format/i.test(m))return 'PARAMETER';
  if(/频繁|频率|rate.limit|too many/i.test(m))return 'RATE_LIMIT';
  return 'OTHER_MESSAGE';
}
function recoveryFailure(phase:'TOKEN'|'USER',error:unknown){
  const code=error instanceof Error?error.message:'';
  const safe=/^TV_(?:TOKEN(?:_HTTP)?|USER)_(?:NETWORK|TIMEOUT|INVALID_RESPONSE|REJECTED|PAYLOAD_REJECTED(?:_-?\d{1,9})?|HTTP_\d{3}(?:_(?:JSON|HTML|TEXT|OTHER)(?:_CODE_-?\d{1,9})?)?|RESPONSE_-?\d{1,9})$/.test(code)||code==='TV_AUTH_REJECTED';
  return Error('TV_RECOVERY_'+phase+'_'+(safe?code:'TV_UNKNOWN'));
}
function legacy():TVState{
  return {enabled:process.env.QUARK_TV_ENABLED==='true',clientId:process.env.QUARK_TV_CLIENT_ID||'',signKey:process.env.QUARK_TV_SIGN_KEY||'',deviceId:process.env.QUARK_TV_DEVICE_ID||'',accessToken:process.env.QUARK_TV_ACCESS_TOKEN||''};
}
async function current(){const stored=await readTVState();return {stored,state:stored?.state||legacy()};}
export async function quarkTVStatus(){
  const {state}=await current();
  const configured=Boolean(state.clientId&&state.signKey&&state.deviceId);
  const compatibilityAvailable=!state.clientId&&!state.signKey;
  return {enabled:state.enabled,configured:configured&&Boolean(state.accessToken||state.refreshToken),clientConfigured:configured,compatibilityAvailable,profile:configured?(isCompatibilityProfile(state)?'compatibility':'custom'):compatibilityAvailable?'compatibility':'custom',authorized:Boolean(state.accessToken||state.refreshToken),pending:Boolean(state.queryToken&&(state.pendingUntil||0)>Date.now()),allowHttpBroker:state.allowHttpBroker===true,lastBrokerProtocol:state.lastBrokerProtocol||null,storageAvailable:hasTVStorage(),storageKind:tvStorageKind(),deviceId:state.deviceId||'',missing:[] as string[]};
}
function validInput(s:unknown,max:number):s is string{return typeof s==='string'&&s.trim().length>0&&s.length<=max&&!/[\x00-\x1f\x7f]/.test(s);}
export async function configureTV(clientId:unknown,signKey:unknown){
  if(!validInput(clientId,256)||!validInput(signKey,512))throw Error('TV_INVALID_INPUT');
  const old=await readTVState();
  const oldState=old?.state;
  if((oldState?.refreshLockUntil||0)>Date.now())throw Error('TV_BUSY');
  const unchanged=oldState?.clientId===clientId.trim()&&oldState?.signKey===signKey.trim();
  if(unchanged&&oldState)return;
  await writeTVState(old,{enabled:false,clientId:clientId.trim(),signKey:signKey.trim(),deviceId:oldState?.deviceId||randomUUID().replace(/-/g,''),allowHttpBroker:oldState?.allowHttpBroker===true});
}
// Owner-only opt-in, persisted separately from the account tokens.
export async function setTVHttpFallback(allow:boolean){
  const old=await readTVState();
  if((old?.state.refreshLockUntil||0)>Date.now())throw Error('TV_BUSY');
  const env=legacy();
  const state=old?.state||(env.clientId||env.signKey?{...env,deviceId:env.deviceId||randomUUID().replace(/-/g,'')}:compatibilityState());
  await writeTVState(old,{...state,allowHttpBroker:allow});
}

// Diagnostic codes contain only a stage and numeric HTTP status; never include
// request URLs, raw headers, response bodies, account tokens or upstream error text.
// For confirmation and user validation, retain only bounded numeric codes and response format.
async function json(url:string,init:RequestInit){
  const stage=url===HTTP_BROKER?'TOKEN_HTTP':url===BROKER?'TOKEN':url.startsWith(API+'/oauth/authorize?')?'QR':url.startsWith(API+'/oauth/code?')?'CONFIRM':url.startsWith(API+'/user?')?'USER':'API';
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),quarkAuthFCEnabled()&&stage!=='API'?15000:8000);
  try{
    let res:Response;
    try{res=await fetchQuarkAuth(url,{...init,signal:controller.signal,cache:'no-store',redirect:'manual'});}
    catch(error){if(error instanceof Error&&/^TV_FC_(?:CONFIG|TIMEOUT|NETWORK|INVALID|HTTP_\d{3})$/.test(error.message))throw error;throw Error('TV_'+stage+(controller.signal.aborted?'_TIMEOUT':'_NETWORK'));}
    // Fail closed on redirects, including on older Workers runtimes where
    // redirect:'error' is unsupported. Never forward credentials to a redirect.
    if(res.status>=300&&res.status<400){try{await res.body?.cancel();}catch{}throw Error('TV_'+stage+'_HTTP_'+res.status);}
    if((stage==='API'||stage==='USER')&&(res.status===401||res.status===403))throw Error('TV_AUTH_REJECTED');
    if(!res.ok){
      if(stage==='CONFIRM'||stage==='USER'){
        const mime=(res.headers.get('content-type')||'').toLowerCase();
        const format=mime.includes('json')?'JSON':mime.includes('html')?'HTML':mime.includes('text/plain')?'TEXT':'OTHER';
        let suffix='';
        // Never expose arbitrary provider strings or credential-bearing bodies.
        // Read at most 4096 bytes of JSON to extract a numeric business code.
        if(format==='JSON'&&res.body){
          const reader=res.body.getReader();const chunks:Uint8Array[]=[];let total=0;
          try{
            while(true){const part=await reader.read();if(part.done)break;total+=part.value.byteLength;if(total>4096)throw Error('too large');chunks.push(part.value);}
            const parsed=JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const code=[parsed?.errno,parsed?.code,parsed?.error_code,parsed?.data?.errno,parsed?.data?.code,parsed?.status].map(v=>typeof v==='string'&&/^-?\d{1,9}$/.test(v)?Number(v):v).find(v=>typeof v==='number'&&Number.isSafeInteger(v)&&Math.abs(v)<=999999999&&v!==0);
            if(code!==undefined)suffix='_CODE_'+code;
            if(stage==='USER'&&code===32009)suffix+='_HINT_'+providerHint(parsed);
          }catch{/* Keep the format even if the body is invalid or too large. */}finally{try{await reader.cancel();}catch{}reader.releaseLock();}
        }else{try{await res.body?.cancel();}catch{}}
        throw Error('TV_'+stage+'_HTTP_'+res.status+'_'+format+suffix);
      }
      throw Error('TV_'+stage+'_HTTP_'+res.status);
    }
    let body:unknown;
    try{body=await res.json();}catch{throw Error('TV_'+stage+'_INVALID_RESPONSE');}
    if(!body||typeof body!=='object')throw Error('TV_'+stage+'_INVALID_RESPONSE');
    return body;
  }finally{clearTimeout(timer);}
}
async function signedRequest(state:TVState,path:string,query:Record<string,string>,pending=false){
  if(!state.clientId||!state.signKey||!state.deviceId)throw Error('TV_MODE_NOT_CONFIGURED');
  const tm=String(Date.now());
  const sign=createHash('sha256').update('GET&'+path+'&'+tm+'&'+state.signKey).digest('hex');
  const qs=new URLSearchParams({...query,req_id:requestId(state,tm),access_token:state.accessToken||'',...deviceQuery(state)});
  const data=await json(API+path+'?'+qs.toString(),{headers:{Accept:'application/json','x-pan-tm':tm,'x-pan-token':sign,'x-pan-client-id':state.clientId,...(isCompatibilityProfile(state)?{'User-Agent':'Mozilla/5.0 (Linux; U; Android 13; zh-cn; M2004J7AC Build/UKQ1.231108.001) AppleWebKit/533.1 (KHTML, like Gecko) Mobile Safari/533.1'}:{})}}) as TVResponse;
  if(!pending){
    if(path!=='/oauth/authorize'&&(data.errno===10001||data.errno===11001))throw Error('TV_AUTH_REJECTED');
    if((data.errno!==undefined&&data.errno!==0)||(data.status!==undefined&&data.status>=400)){
      const stage=path==='/oauth/authorize'?'QR':path==='/user'?'USER':'API';
      const code=typeof data.errno==='number'&&Number.isSafeInteger(data.errno)&&data.errno!==0?data.errno:typeof data.status==='number'&&Number.isSafeInteger(data.status)?data.status:0;
      throw Error('TV_'+stage+'_RESPONSE_'+code);
    }
  }
  return data;
}
// Test transport without credentials. A rejection of a real authorization
// is never retried over HTTP. Do not retry a possibly consumed code.
async function selectBroker(state:TVState):Promise<typeof BROKER|typeof HTTP_BROKER>{
  if(quarkAuthFCEnabled()||!state.allowHttpBroker)return BROKER;
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),4000);
  try{
    const response=await fetch(BROKER,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',signal:controller.signal,cache:'no-store',redirect:'manual'});
    const status=response.status;
    try{await response.body?.cancel();}catch{}
    // An ordinary auth/validation response means HTTPS is reachable.
    // Redirects and 401/403 never trigger a plaintext fallback.
    return [404,405,501].includes(status)?HTTP_BROKER:BROKER;
  }catch{return HTTP_BROKER;}
  finally{clearTimeout(timer);}
}
async function exchange(state:TVState,value:string,refresh:boolean){
  const broker=await selectBroker(state);
  const body={req_id:requestId(state,String(Date.now())),...deviceQuery(state),...(!isCompatibilityProfile(state)?{client_id:state.clientId}:{}),...(refresh?{refresh_token:value}:{code:value})};
  const result=await json(broker,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}) as {code?:number;data?:{access_token?:string;refresh_token?:string;expires_in?:number;status?:number|string;errno?:number|string}};
  const data=result.data;
  if(result.code!==200||!data||!validInput(data.access_token,8192))throw Error('TV_TOKEN_REJECTED');
  const errno=numericStatus(data.errno),status=numericStatus(data.status);
  if((data.errno!==undefined&&errno===undefined)||(data.status!==undefined&&status===undefined))throw Error('TV_TOKEN_PAYLOAD_REJECTED');
  if((errno!==undefined&&errno!==0)||(status!==undefined&&(status<0||status>=400)))throw Error('TV_TOKEN_PAYLOAD_REJECTED_'+(errno||status||0));
  const refreshToken=validInput(data.refresh_token,8192)?data.refresh_token:refresh?state.refreshToken:undefined;
  if(!refreshToken)throw Error('TV_TOKEN_REJECTED');
  const seconds=Number(data.expires_in);
  return {...state,lastBrokerProtocol:broker===HTTP_BROKER?'http' as const:'https' as const,accessToken:data.access_token,refreshToken,expiresAt:Number.isFinite(seconds)&&seconds>0?Date.now()+seconds*1000:undefined,queryToken:undefined,pendingUntil:undefined,refreshLockUntil:undefined};
}
export async function beginTVAuthorization(){
  let old=await readTVState();
  if(!old){
    const env=legacy();
    if(env.clientId||env.signKey){
      if(!env.clientId||!env.signKey)throw Error('TV_MODE_NOT_CONFIGURED');
      old=await writeTVState(null,{...env,deviceId:env.deviceId||randomUUID().replace(/-/g,'')});
    }else old=await writeTVState(null,compatibilityState());
  }else if(!old.state.clientId&&!old.state.signKey){
    old=await writeTVState(old,{...compatibilityState(),deviceId:old.state.deviceId||randomUUID().replace(/-/g,''),allowHttpBroker:old.state.allowHttpBroker===true});
  }
  if((old.state.refreshLockUntil||0)>Date.now())throw Error('TV_BUSY');
  const response=await signedRequest({...old.state,accessToken:undefined},'/oauth/authorize',{auth_type:'code',client_id:old.state.clientId,scope:'netdisk',qrcode:'1',qr_width:'460',qr_height:'460'});
  const qr=response.qr_data,query=response.query_token;
  if(typeof qr!=='string'||qr.length>512000||!(/^[A-Za-z0-9+/=\r\n]+$/).test(qr)||!validInput(query,8192))throw Error('TV_QR_UNAVAILABLE');
  const bytes=Buffer.from(qr,'base64');
  const jpeg=bytes[0]===255&&bytes[1]===216;const png=bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71;
  if(!jpeg&&!png)throw Error('TV_QR_UNAVAILABLE');
  await writeTVState(old,{...old.state,queryToken:query,pendingUntil:Date.now()+180000});
  return {qr:'data:image/'+(jpeg?'jpeg':'png')+';base64,'+bytes.toString('base64')};
}
export async function finishTVAuthorization(){
  const old=await readTVState();
  if(!old||!old.state.queryToken||(old.state.pendingUntil||0)<=Date.now())throw Error('TV_QR_EXPIRED');
  if((old.state.refreshLockUntil||0)>Date.now())throw Error('TV_BUSY');
  const response=await signedRequest({...old.state,accessToken:undefined},'/oauth/code',{client_id:old.state.clientId,scope:'netdisk',query_token:old.state.queryToken},true);
  if(!validInput(response.code,8192))return {pending:true};
  const locked=await writeTVState(old,{...old.state,refreshLockUntil:Date.now()+(quarkAuthFCEnabled()?90000:45000)});
  try{
    let next=await exchange(locked.state,response.code,false);
    try{
      await signedRequest(next,'/user',{method:'user_info'});
    }catch(error){
      // A newly exchanged access token may be unusable. Try one standard
      // refresh using the issued refresh token, never replay the QR code.
      // Repeated online 32009 persisted after refresh; do not retry that denial.
      const message=error instanceof Error?error.message:'';
      if(!next.refreshToken||next.lastBrokerProtocol!=='https'||
        message!=='TV_AUTH_REJECTED')throw error;
      // Keep recovery on HTTPS; never downgrade account credentials.
      let refreshed:Awaited<ReturnType<typeof exchange>>;
      try{refreshed=await exchange({...next,allowHttpBroker:false},next.refreshToken,true);}
      catch(error){throw recoveryFailure('TOKEN',error);}
      next={...refreshed,allowHttpBroker:next.allowHttpBroker};
      try{await signedRequest(next,'/user',{method:'user_info'});}
      catch(error){throw recoveryFailure('USER',error);}
    }
    await writeTVState(locked,{...next,enabled:true});
    return {pending:false};
  }catch(e){try{await writeTVState(locked,{...locked.state,refreshLockUntil:undefined,queryToken:undefined,pendingUntil:undefined});}catch{}throw e;}
}
export async function setTVEnabled(enabled:boolean,disconnect=false){
  const old=await readTVState();
  if(!old){
    const state=legacy();
    if(enabled&&(!state.clientId||!state.signKey||!state.deviceId||!state.accessToken))throw Error('TV_MODE_NOT_CONFIGURED');
    await writeTVState(null,{...state,enabled,...(disconnect?{accessToken:undefined,refreshToken:undefined,queryToken:undefined}: {})});return;
  }
  if((old.state.refreshLockUntil||0)>Date.now())throw Error('TV_BUSY');
  if(enabled&&!old.state.accessToken&&!old.state.refreshToken)throw Error('TV_MODE_NOT_CONFIGURED');
  await writeTVState(old,{...old.state,enabled, ...(disconnect?{accessToken:undefined,refreshToken:undefined,queryToken:undefined,pendingUntil:undefined,expiresAt:undefined}: {})});
}
async function refresh(old:Snapshot):Promise<TVState>{
  if(!old.state.refreshToken)throw Error('TV_AUTH_REJECTED');
  if((old.state.refreshLockUntil||0)>Date.now())throw Error('TV_BUSY');
  const locked=await writeTVState(old,{...old.state,refreshLockUntil:Date.now()+(quarkAuthFCEnabled()?90000:45000)});
  try{const state=await exchange(locked.state,old.state.refreshToken,true);await writeTVState(locked,state);return state;}
  catch(e){try{await writeTVState(locked,{...locked.state,refreshLockUntil:undefined});}catch{}throw e;}
}
async function request(path:'/file'|'/user',query:Record<string,string>){
  let {stored,state}=await current();
  if(!state.enabled)throw Error('TV_MODE_NOT_CONFIGURED');
  if(stored&&(!state.accessToken||(state.expiresAt!==undefined&&state.expiresAt<Date.now()+30000))){
    state=await refresh(stored);stored=await readTVState();
  }
  try{return (await signedRequest(state,path,query)).data;}
  catch(e){
    if(!(e instanceof Error)||e.message!=='TV_AUTH_REJECTED'||!stored?.state.refreshToken)throw e;
    const updated=await refresh(stored);
    return (await signedRequest(updated,path,query)).data;
  }
}
export async function listQuarkTVFolder(id:string,page:number,sort:'name'|'newest'|'oldest'='name') {
  const size=60;
  const data=await request('/file',{method:'list',parent_fid:id,order_by:sort==='name'?'1':'3',desc:sort==='newest'?'1':'0',category:'',source:'',ex_source:'',list_all:'0',page_size:String(size),page_index:String(page-1)}) as {files?:Array<{fid?:string;filename?:string;isdir?:number;size?:number;created_at?:number|string;updated_at?:number}>;total_count?:number}|undefined;
  if(!data || !Array.isArray(data.files))throw new Error('TV_API_FAILED');
  const files=data.files;
  const entries=files.map(f=>({id:String(f.fid||''),name:String(f.filename||''),folder:Number(f.isdir)===1,size:Number(f.size||0),createdAt:Number(f.created_at||0),updatedAt:Number(f.updated_at||0)})).filter(f=>f.id);
  const items=entries.filter(f=>f.folder||VIDEO.test(f.name));
  const subtitles=entries.filter(f=>!f.folder&&/\.(srt|vtt)$/i.test(f.name)&&f.size>0&&f.size<=1048576);
  const total=Number(data.total_count);
  return {items,subtitles,nextPage:Number.isFinite(total)?page*size<total?page+1:null:files.length>=size?page+1:null,mode:'tv'};
}
function validLink(value:unknown):value is string {
  if(typeof value!=='string')return false;
  try {const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}
}
export async function getQuarkTVLinks(id:string) {
  const base={group_by:'source',fid:id,resolution:'low,normal,high,super,2k,4k',support:'dolby_vision'};
  const candidates:Array<{url:string;mediaType:'file'|'hls';label:string}>=[];
  let authError=false;
  try{
    const data=await request('/file',{...base,method:'download'}) as {download_url?:string}|undefined;
    const url=data?.download_url;
    if(validLink(url))candidates.push({url,mediaType:'file',label:'TV 原画'});
  }catch(error){authError=error instanceof Error&&error.message==='TV_AUTH_REJECTED';}
  if(authError)throw new Error('TV_AUTH_REJECTED');
  try{
    const data=await request('/file',{...base,method:'streaming'}) as {video_info?:Array<{url?:string;resolution?:string;format?:string;accessable?:number;trans_status?:string}>}|undefined;
    const videoInfo=data?.video_info;
    const entries=Array.isArray(videoInfo)?videoInfo:[];
    for(const entry of entries){
      const url=entry?.url;
      if(validLink(url)&&!candidates.some(x=>x.url===url)){
        const hls=/m3u8|mpegurl|\bhls\b/i.test(entry.format||'')||/\.m3u8(?:[?#]|$)/i.test(url);
        candidates.push({url,mediaType:hls?'hls':'file',label:'TV '+(entry.resolution||'转码')});
      }
    }
  }catch(error){if(!candidates.length)throw error;}
  if(!candidates.length)throw new Error('TV_API_FAILED');
  return candidates;
}

// Local diagnostic only: a tiny range request to the provider-issued URL.
// No account headers, no redirect following, no video relay, no signed URL logging.
export async function diagnoseQuarkTVLinks(id:string){
  const candidates=await getQuarkTVLinks(id);
  return Promise.all(candidates.slice(0,4).map(async candidate=>{
    const url=new URL(candidate.url);
    const host=url.hostname;
    const label=candidate.label;
    if(!/(^|\.)quark\.cn$/i.test(host)||url.port&&url.port!=='443')return {label,host,result:'非夸克域名，跳过服务端检测'};
    const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),6000);
    try{
      const response=await fetch(candidate.url,{method:'GET',headers:{Range:'bytes=0-1'},redirect:'manual',signal:controller.signal,cache:'no-store'});
      const mime=(response.headers.get('content-type')||'未知').split(';')[0].replace(/[^a-zA-Z0-9+./_-]/g,'').slice(0,80)||'未知';
      const status=response.status;
      const range=response.headers.get('content-range')||'';
      const length=response.headers.get('content-length')||'';
      const validRange=/^bytes 0-1\/\d+$/.test(range)&&length==='2';
      try{await response.body?.cancel();}catch{}
      return {label,host,result:'HTTP '+status+' · '+mime+(status===206?(validRange?' · 双字节 Range 响应头正常':' · Range 响应头异常或不完整'):status===403?' · CDN 拒绝访问':status>=300&&status<400?' · 重定向（未跟随）':'')};
    }catch{return {label,host,result:controller.signal.aborted?'请求超时':'网络连接失败'};}
    finally{clearTimeout(timer);}
  }));
}

// Retrieve only a verified small text subtitle from a listed personal-drive folder.
// Never accept an arbitrary URL or relay video. No credential forwarding or redirects.
export async function readQuarkTVSubtitle(folder:string,id:string){
  let page:number|null=1;
  let entry:{id:string;name:string;size:number}|undefined;
  for(let i=0;i<5&&page;i++){
    const result: Awaited<ReturnType<typeof listQuarkTVFolder>> = await listQuarkTVFolder(folder,page);
    entry=result.subtitles.find(x=>x.id===id);
    if(entry)break;
    page=result.nextPage;
  }
  if(!entry)throw Error('TV_SUBTITLE_NOT_FOUND');
  const data=await request('/file',{method:'download',fid:id,group_by:'source'}) as {download_url?:string}|undefined;
  const link=data?.download_url;
  if(!validLink(link))throw Error('TV_SUBTITLE_UNAVAILABLE');
  const url=new URL(link);
  if(!/(^|\.)quark\.cn$/i.test(url.hostname)||(url.port&&url.port!=='443'))throw Error('TV_SUBTITLE_UNAVAILABLE');
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),8000);
  try{
    const response=await fetch(link,{signal:controller.signal,redirect:'manual',cache:'no-store'});
    if(!response.ok||!response.body)throw Error('TV_SUBTITLE_UNAVAILABLE');
    const mime=(response.headers.get('content-type')||'').toLowerCase();
    if(/^(video|audio|image)\//.test(mime)||mime.includes('text/html')||Number(response.headers.get('content-length'))>1048576){await response.body.cancel();throw Error('TV_SUBTITLE_UNAVAILABLE');}
    const reader=response.body.getReader(),chunks:Uint8Array[]=[];let total=0;
    try{while(true){const result=await reader.read();if(result.done)break;total+=result.value.byteLength;if(total>1048576)throw Error('TV_SUBTITLE_UNAVAILABLE');chunks.push(result.value);}}
    finally{try{await reader.cancel();}catch{}}
    const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    const encoding=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8';
    const text=new TextDecoder(encoding).decode(bytes);
    if(!text.includes('-->')||text.includes('\0'))throw Error('TV_SUBTITLE_UNAVAILABLE');
    return {name:entry.name,text};
  }finally{clearTimeout(timer);}
}
