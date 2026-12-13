import { NextRequest,NextResponse } from 'next/server';
import { getAuthInfoFromCookie } from '@/lib/auth';
import { requireFeaturePermission } from '@/lib/permissions';
import { quarkTVStatus,configureTV,beginTVAuthorization,finishTVAuthorization,setTVEnabled } from '@/lib/netdisk/quark-tv.server';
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
    return reply({error:messages[code]||'授权服务暂不可用，请检查 HTTPS 接口及存储配置'},400);
  }
}
