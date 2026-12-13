import { NextRequest, NextResponse } from 'next/server';
import { getAuthInfoFromCookie } from '@/lib/auth';
import { getConfig } from '@/lib/config';
import { requireFeaturePermission } from '@/lib/permissions';
import { listQuarkPersonalFolder, getQuarkPlayUrls } from '@/lib/netdisk/quark.client';
import { quarkTVStatus, listQuarkTVFolder, getQuarkTVLinks } from '@/lib/netdisk/quark-tv.server';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:NextRequest){
  const auth=getAuthInfoFromCookie(request);
  // A personal drive cookie belongs to the site owner, not every registered viewer.
  if(!auth?.username || auth.username!==process.env.USERNAME) return NextResponse.json({error:'仅站长可访问个人夸克网盘'},{status:403});
  const permission=await requireFeaturePermission(request,'private_library');
  if(permission instanceof NextResponse)return permission;
  const q=request.nextUrl.searchParams;
  const tv=await quarkTVStatus().catch(()=>null);
  if(q.get('action')==='status')return tv?NextResponse.json(tv,{headers:{'Cache-Control':'private, no-store'}}):NextResponse.json({error:'QuarkTV 存储暂不可用，请检查数据库迁移或密钥'},{status:503});
  // An unavailable experimental authorization store must not break the existing PC library.
  const tvEnabled=tv?.enabled===true;
  if(tvEnabled&&!tv?.configured)return NextResponse.json({error:'QuarkTV 尚未配置合法设备授权凭据'},{status:503});
  const config=await getConfig();
  const quark=config.NetDiskConfig?.Quark;
  if(!tvEnabled&&(!quark?.Enabled||!quark.Cookie))return NextResponse.json({error:'请先启用并校验后台夸克配置'},{status:400});
  const id=q.get('id')||'0';
  if(!/^[a-zA-Z0-9_-]{1,128}$/.test(id))return NextResponse.json({error:'无效文件编号'},{status:400});
  const headers={'Cache-Control':'private, no-store'};
  try{
    if(q.get('action')==='play'){
      if(id==='0')return NextResponse.json({error:'请选择视频文件'},{status:400});
      if(tvEnabled){const candidates=await getQuarkTVLinks(id);return NextResponse.json({...candidates[0],alternatives:candidates.slice(1),mode:'tv'},{headers});}
      const urls=await getQuarkPlayUrls(quark!.Cookie,id,'direct_first');
      const candidates=urls.filter(x=>/^https:\/\//i.test(x.url)).map(x=>({url:x.url,mediaType:x.name==='原画'?'file':/\.m3u8(?:[?#]|$)/i.test(x.url)?'hls':'file',label:x.name}));
      if(!candidates.length)return NextResponse.json({error:'未获取 HTTPS 播放地址'},{status:502});
      return NextResponse.json({...candidates[0],alternatives:candidates.slice(1)},{headers});
    }
    const page=Number(q.get('page')||'1');
    if(!Number.isInteger(page)||page<1||page>200)return NextResponse.json({error:'无效页码'},{status:400});
    return NextResponse.json(tvEnabled?await listQuarkTVFolder(id,page):{...await listQuarkPersonalFolder(quark!.Cookie,id,page),mode:'pc'},{headers});
  }catch(error){const message=error instanceof Error?error.message:'';return NextResponse.json({error:tvEnabled?(message==='TV_AUTH_REJECTED'?'QuarkTV 授权被拒绝或已失效，请重新授权':'QuarkTV 接口暂不可用，请检查授权配置'):'夸克接口失败，请校验 Cookie 或稍后重试'},{status:502});}
}
