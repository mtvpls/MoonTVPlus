import { NextRequest,NextResponse } from 'next/server';
import { getAuthInfoFromCookie } from '@/lib/auth';
import { requireFeaturePermission } from '@/lib/permissions';
import { quarkTVStatus,configureTV,beginTVAuthorization,finishTVAuthorization,setTVEnabled,setTVHttpFallback } from '@/lib/netdisk/quark-tv.server';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store'};
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers});
async function authorize(request:NextRequest){
  const auth=getAuthInfoFromCookie(request);
  if(!auth?.username||auth.username!==process.env.USERNAME)return reply({error:'仅站长可操作'},403);
  const permission=await requireFeaturePermission(request,'private_library');
  return permission instanceof NextResponse?permission:null;
}
export async function GET(request:NextRequest){
  const denied=await authorize(request);if(denied)return denied;
  try{return reply(await quarkTVStatus());}catch{return reply({error:'授权存储不可用，请检查现有数据库连接或加密密钥'},503);}
}
export async function POST(request:NextRequest){
  const denied=await authorize(request);if(denied)return denied;
  const origin=request.headers.get('origin');
  if(!origin||origin!==request.nextUrl.origin)return reply({error:'请求来源无效'},403);
  try{
    const body=await request.json();
    if(body.action==='configure')await configureTV(body.clientId,body.signKey);
    else if(body.action==='http-fallback'&&typeof body.allow==='boolean')await setTVHttpFallback(body.allow);
    else if(body.action==='start')return reply(await beginTVAuthorization());
    else if(body.action==='confirm')return reply(await finishTVAuthorization());
    else if(body.action==='enable')await setTVEnabled(true);
    else if(body.action==='disable')await setTVEnabled(false);
    else if(body.action==='disconnect')await setTVEnabled(false,true);
    else return reply({error:'未知操作'},400);
    return reply(await quarkTVStatus());
  }catch(e){
    const code=e instanceof Error?e.message:'';
    const messages:Record<string,string>={TV_INVALID_INPUT:'请填写有效的客户端授权参数',TV_MODE_NOT_CONFIGURED:'请先配置独立客户端授权参数',TV_QR_EXPIRED:'二维码已过期，请重新生成',TV_AUTH_REJECTED:'授权被拒绝，请检查客户端权限或重新扫码',TV_BUSY:'授权处理中，请稍后再试',TV_STATE_CHANGED:'授权状态已改变，请刷新页面',TV_QR_UNAVAILABLE:'服务未返回有效二维码，请确认客户端支持扫码授权',TV_STORAGE_UNAVAILABLE:'未检测到 D1 或 Upstash Redis 存储'};
    const storage:Record<string,string>={
      TV_STORAGE_READ_FAILED:'授权存储读取失败，请检查 Redis/D1 连接及加密密钥',
      TV_STORAGE_WRITE_FAILED:'授权存储写入失败，请检查 Redis/D1 写权限及加密运行环境',
      TV_STORAGE_KEY_MISSING:'缺少服务端加密密钥',
      TV_STORAGE_INVALID:'已保存的授权记录格式无效',
      TV_TOKEN_REJECTED:'令牌交换未返回有效授权，请确认服务支持当前客户端'
    };
    const payload=/^TV_TOKEN_PAYLOAD_REJECTED(?:_(-?\d{1,9}))?$/.exec(code);
    const recovery=/^TV_RECOVERY_(TOKEN|USER)_(TV_(?:(?:TOKEN(?:_HTTP)?|USER)_(?:NETWORK|TIMEOUT|INVALID_RESPONSE|REJECTED|PAYLOAD_REJECTED(?:_-?\d{1,9})?|HTTP_\d{3}(?:_(?:JSON|HTML|TEXT|OTHER)(?:_CODE_-?\d{1,9})?)?|RESPONSE_-?\d{1,9})|AUTH_REJECTED|UNKNOWN))$/.exec(code);
    const provider=/^TV_USER_HTTP_(\d{3})_JSON_CODE_32009_HINT_(NETWORK_POLICY|SECURITY_POLICY|SIGNATURE|CLIENT_DEVICE|PERMISSION|TOKEN_AUTH|PARAMETER|RATE_LIMIT|NO_MESSAGE|OTHER_MESSAGE)$/.exec(code);
    const authHttp=/^TV_(CONFIRM|USER)_HTTP_(\d{3})_(JSON|HTML|TEXT|OTHER)(?:_CODE_(-?\d{1,9}))?$/.exec(code);
    const match=/^TV_(QR|TOKEN_HTTP|TOKEN|CONFIRM|API|USER)_(NETWORK|TIMEOUT|INVALID_RESPONSE|HTTP_\d{3}|RESPONSE_-?\d+)$/.exec(code);
    const stages:Record<string,string>={QR:'夸克二维码接口',TOKEN:'HTTPS 令牌交换接口',TOKEN_HTTP:'HTTP 备用令牌交换接口',CONFIRM:'扫码确认接口',API:'夸克接口',USER:'扫码后账户校验（令牌交换已完成）'};
    let detail='';
    if(/^TV_FC_(?:CONFIG|TIMEOUT|NETWORK|INVALID|HTTP_\d{3})$/.test(code)){
      detail='阿里云认证服务连接失败 · '+code;
    }else if(provider){
      const hints:Record<string,string>={NETWORK_POLICY:'网络或地区相关提示',SECURITY_POLICY:'安全策略相关提示',SIGNATURE:'签名或时间戳相关提示',CLIENT_DEVICE:'客户端或设备相关提示',PERMISSION:'权限相关提示',TOKEN_AUTH:'令牌或认证相关提示',PARAMETER:'请求参数相关提示',RATE_LIMIT:'请求频率相关提示',NO_MESSAGE:'服务未返回可分类的错误说明',OTHER_MESSAGE:'服务返回其他错误说明，尚不能分类'};
      detail='扫码后账户校验失败：HTTP '+provider[1]+' · 32009 · '+hints[provider[2]]+'（服务端提示分类，非已确认根因）';
    }else if(payload){
      detail='令牌交换返回内层业务错误'+(payload[1]?' · 服务代码 '+payload[1]:'');
    }else if(recovery){
      detail='初次账户校验失败，'+(recovery[1]==='TOKEN'?'HTTPS 令牌刷新失败':'HTTPS 令牌刷新已完成，二次账户校验失败')+' · '+recovery[2];
    }else if(authHttp){
      detail=stages[authHttp[1]]+'：HTTP '+authHttp[2]+' · '+authHttp[3]+(authHttp[4]?' · 服务代码 '+authHttp[4]:'');
    }else if(match){
      const reason=match[2];
      const explanation=reason==='NETWORK'?'连接失败（可能为 DNS、TLS、网络或重定向）':reason==='TIMEOUT'?'请求超时':reason==='INVALID_RESPONSE'?'响应不是有效的 JSON':reason.startsWith('HTTP_')?'HTTP '+reason.slice(5):'服务返回代码 '+reason.slice(9);
      detail=stages[match[1]]+'：'+explanation;
    }
    const known=messages[code]||storage[code]||detail;
    return reply({error:known||'授权操作失败（未分类错误）',diagnostic:known?code:'TV_UNKNOWN'},400);
  }
}
