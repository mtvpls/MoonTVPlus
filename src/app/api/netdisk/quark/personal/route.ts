import { NextRequest, NextResponse } from 'next/server';
import { getAuthInfoFromCookie } from '@/lib/auth';
import { requireFeaturePermission } from '@/lib/permissions';
import { quarkTVStatus, listQuarkTVFolder, getQuarkTVLinks, diagnoseQuarkTVLinks, readQuarkTVSubtitle } from '@/lib/netdisk/quark-tv.server';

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
  if(!tv?.enabled||!tv.configured)return NextResponse.json({error:'请先在管理后台完成夸克扫码登录'},{status:503,headers:{'Cache-Control':'private, no-store'}});
  const id=q.get('id')||'0';
  if(!/^[a-zA-Z0-9_-]{1,128}$/.test(id))return NextResponse.json({error:'无效文件编号'},{status:400});
  const headers={'Cache-Control':'private, no-store'};
  try{
    if(q.get('action')==='subtitle'){
      const folder=q.get('folder')||'';
      if(!/^[a-zA-Z0-9_-]{1,128}$/.test(folder)||id==='0')return NextResponse.json({error:'无效字幕编号'},{status:400,headers});
      try{return NextResponse.json(await readQuarkTVSubtitle(folder,id),{headers});}catch{return NextResponse.json({error:'字幕读取失败，仅支持同目录 1 MB 内 SRT / VTT 字幕'},{status:502,headers});}
    }
    if(q.get('action')==='diagnose'){
      if(process.env.NODE_ENV!=='development'||process.env.SAMTV_LOCAL_DEV!=='1')return NextResponse.json({error:'仅本地开发环境支持直连检测'},{status:403,headers});
      if(id==='0')return NextResponse.json({error:'请选择视频文件'},{status:400,headers});
      return NextResponse.json({lines:await diagnoseQuarkTVLinks(id)},{headers});
    }
    if(q.get('action')==='play'){
      if(id==='0')return NextResponse.json({error:'请选择视频文件'},{status:400});
      const candidates=await getQuarkTVLinks(id);return NextResponse.json({...candidates[0],alternatives:candidates.slice(1),mode:'tv'},{headers});
    }
    const page=Number(q.get('page')||'1');
    if(!Number.isInteger(page)||page<1||page>200)return NextResponse.json({error:'无效页码'},{status:400});
    const sort=q.get('sort')||'name';
    if(sort!=='name'&&sort!=='newest'&&sort!=='oldest')return NextResponse.json({error:'无效排序'},{status:400,headers});
    return NextResponse.json(await listQuarkTVFolder(id,page,sort),{headers});
  }catch(error){const message=error instanceof Error?error.message:'';return NextResponse.json({error:message==='TV_AUTH_REJECTED'?'QuarkTV 授权被拒绝或已失效，请重新授权':/^TV_(?:API|TOKEN|TOKEN_HTTP)_(?:HTTP_\d{3}|RESPONSE_-?\d+|NETWORK|TIMEOUT|INVALID_RESPONSE|REJECTED)$/.test(message)?'夸克取流接口失败：'+message:'QuarkTV 接口暂不可用，请检查授权配置'},{status:502});}
}
