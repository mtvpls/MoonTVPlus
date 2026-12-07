import { NextRequest, NextResponse } from 'next/server';

import { getAuthInfoFromCookie } from '@/lib/auth';
import { getDuanjuSources } from '@/lib/duanju';
import { discoverBridgeDuanjuSources } from '@/lib/duanju-bridge.server';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const user = getAuthInfoFromCookie(request)?.username;
  if (!user)
    return NextResponse.json(
      { code: 401, message: '请先登录' },
      { status: 401 }
    );
  const offset = Number(request.nextUrl.searchParams.get('offset') || 0);
  if (!Number.isSafeInteger(offset) || offset < 0) {
    return NextResponse.json(
      { code: 400, message: '无效的起始位置' },
      { status: 400 }
    );
  }
  try {
    const [cms, bridge] = await Promise.all([
      offset === 0 ? getDuanjuSources(user) : [],
      discoverBridgeDuanjuSources(user, offset),
    ]);
    return NextResponse.json(
      {
        code: 200,
        data: [...cms, ...bridge.sources],
        nextOffset: bridge.nextOffset,
        failed: bridge.failed,
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch {
    return NextResponse.json(
      { code: 502, message: '读取短剧来源失败' },
      { status: 502 }
    );
  }
}
