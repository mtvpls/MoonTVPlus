'use strict';
const {createHmac,timingSafeEqual}=require('node:crypto');
const API='https://open-api-drive.quark.cn';
const BROKER='https://api.extscreen.com/quarkdrive/token';
const PATHS=Object.freeze({qr:'/oauth/authorize',confirm:'/oauth/code',user:'/user'});
const HEADERS=new Set(['accept','x-pan-tm','x-pan-token','x-pan-client-id','user-agent','content-type']);
const MAX_REQUEST=65536,MAX_RESPONSE=768*1024;
function reply(statusCode,data){
  return {statusCode,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store'},isBase64Encoded:false,body:JSON.stringify(data)};
}
async function handle(event){
  const secret=process.env.QUARK_AUTH_FC_SECRET;
  if(!secret||!(/^[a-f0-9]{64}$/i).test(secret))return reply(503,{error:'CONFIG'});
  let request;
  try{request=JSON.parse(Buffer.isBuffer(event)?event.toString('utf8'):event);}catch{return reply(400,{error:'EVENT'});}
  if(!request||request.requestContext?.http?.method!=='POST'||typeof request.body!=='string'||request.body.length>MAX_REQUEST*2)return reply(400,{error:'REQUEST'});
  const headers=Object.fromEntries(Object.entries(request.headers||{}).map(([k,v])=>[k.toLowerCase(),v]));
  const raw=request.isBase64Encoded?Buffer.from(request.body,'base64'):Buffer.from(request.body,'utf8');
  if(raw.length>MAX_REQUEST)return reply(413,{error:'SIZE'});
  const time=headers['x-samtv-time'],mac=headers['x-samtv-mac'];
  if(typeof time!=='string'||!/^\d{13}$/.test(time)||Math.abs(Date.now()-Number(time))>30000||typeof mac!=='string'||!(/^[a-f0-9]{64}$/).test(mac))return reply(403,{error:'AUTH'});
  const expected=createHmac('sha256',secret).update(time+'\n').update(raw).digest();
  if(!timingSafeEqual(expected,Buffer.from(mac,'hex')))return reply(403,{error:'AUTH'});
  let input;
  try{input=JSON.parse(raw.toString('utf8'));}catch{return reply(400,{error:'JSON'});}
  if(!input||typeof input.op!=='string'||typeof input.query!=='string'||input.query.length>32768||!input.headers||typeof input.headers!=='object'||Array.isArray(input.headers))return reply(400,{error:'INPUT'});
  const token=input.op==='token';
  if(!token&&!Object.hasOwn(PATHS,input.op))return reply(400,{error:'OP'});
  if(token?(input.query!==''||typeof input.body!=='string'||input.body.length>32768):(input.body!==undefined))return reply(400,{error:'BODY'});
  const outgoing={};
  for(const [name,value] of Object.entries(input.headers)){
    if(!HEADERS.has(name)||typeof value!=='string'||value.length>1024||/[\r\n]/.test(value))return reply(400,{error:'HEADER'});
    outgoing[name]=value;
  }
  if(token){
    let payload;
    try{payload=JSON.parse(input.body);}catch{return reply(400,{error:'TOKEN_BODY'});}
    if(!payload||typeof payload!=='object'||Array.isArray(payload)||((typeof payload.code==='string')===(typeof payload.refresh_token==='string')))return reply(400,{error:'TOKEN_BODY'});
    outgoing['content-type']='application/json';
  }else{
    const params=new URLSearchParams(input.query);
    if(input.op==='user'&&params.get('method')!=='user_info')return reply(400,{error:'OP'});
  }
  // Existing authorized requests only. Fixed HTTPS destinations, no redirects.
  const target=token?BROKER:API+PATHS[input.op]+'?'+input.query;
  try{
    const upstream=await fetch(target,{method:token?'POST':'GET',headers:outgoing,body:token?input.body:undefined,redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(8000)});
    const contentType=(upstream.headers.get('content-type')||'application/octet-stream').slice(0,200);
    const reader=upstream.body?.getReader(),chunks=[];let total=0;
    if(reader){try{while(true){const part=await reader.read();if(part.done)break;total+=part.value.byteLength;if(total>MAX_RESPONSE)return reply(502,{error:'UPSTREAM_SIZE'});chunks.push(part.value);}}finally{try{await reader.cancel();}catch{}reader.releaseLock();}}
    return reply(200,{status:upstream.status,contentType,body:Buffer.concat(chunks).toString('utf8')});
  }catch{return reply(502,{error:'UPSTREAM'});}
}
exports.handler=async(event)=>{try{return await handle(event);}catch{return reply(500,{error:'INTERNAL'});}};
