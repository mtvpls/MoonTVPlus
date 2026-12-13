import { NextRequest, NextResponse } from 'next/server';
import { getAuthInfoFromCookie } from '@/lib/auth';
import { getConfig } from '@/lib/config';
import { requireFeaturePermission } from '@/lib/permissions';
import { listQuarkPersonalFolder, getQuarkPlayUrls } from '@/lib/netdisk/quark.client';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:NextRequest){
  const auth=getAuthInfoFromCookie(request);
  // A personal drive cookie belongs to the site owner, not every registered viewer.
  if(!auth?.username || auth.username!==process.env.USERNAME) return NextResponse.json({error:'仅站长可访问个人夸克网盘'},{status:403});
  const permission=await requireFeaturePermission(request,'private_library');
  if(permission instanceof NextResponse)return permission;
  const config=await getConfig();
  const quark=config.NetDiskConfig?.Quark;
  if(!quark?.Enabled||!quark.Cookie)return NextResponse.json({error:'请先启用并校验后台夸克配置'},{status:400});
  const q=request.nextUrl.searchParams;
  const id=q.get('id')||'0';
  if(!/^[a-zA-Z0-9_-]{1,128}$/.test(id))return NextResponse.json({error:'无效文件编号'},{status:400});
  const headers={'Cache-Control':'private, no-store'};
  try{
    if(q.get('action')==='play'){
      if(id==='0')return NextResponse.json({error:'请选择视频文件'},{status:400});
      const urls=await getQuarkPlayUrls(quark.Cookie,id,'direct_first');
      const candidates=urls.filter(x=>/^https:\/\//i.test(x.url)).map(x=>({url:x.url,mediaType:x.name==='原画'?'file':/\.m3u8(?:[?#]|$)/i.test(x.url)?'hls':'file',label:x.name}));
      if(!candidates.length)return NextResponse.json({error:'未获取 HTTPS 播放地址'},{status:502});
      return NextResponse.json({...candidates[0],alternatives:candidates.slice(1)},{headers});
    }
    const page=Number(q.get('page')||'1');
    if(!Number.isInteger(page)||page<1||page>200)return NextResponse.json({error:'无效页码'},{status:400});
    return NextResponse.json(await listQuarkPersonalFolder(quark.Cookie,id,page),{headers});
  }catch{return NextResponse.json({error:'夸克接口失败，请校验 Cookie 或稍后重试'},{status:502});}
}
