import { NextRequest, NextResponse } from 'next/server';

import { getAuthInfoFromCookie } from '@/lib/auth';
import { isHongguoCategory } from '@/lib/hongguo';
import { getHongguoCatalog } from '@/lib/hongguo.server';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  if (!getAuthInfoFromCookie(request)?.username) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 });
  }
  const params = request.nextUrl.searchParams;
  const kind = params.get('kind') ?? 'real-drama';
  const genre = params.get('genre') ?? '';
  const page = Number(params.get('page') ?? '1');
  if (
    !isHongguoCategory(kind) ||
    (genre && (kind === 'hot' || !/^[a-z0-9-]{1,48}$/.test(genre))) ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > 200
  ) {
    return NextResponse.json({ error: '短剧分类或页码无效' }, { status: 400 });
  }
  try {
    return NextResponse.json(await getHongguoCatalog(kind, genre, page), {
      headers: { 'Cache-Control': 'private, max-age=60' },
    });
  } catch {
    return NextResponse.json(
      { error: '红果目录暂时不可用，可重试或按采集源浏览。' },
      { status: 502 }
    );
  }
}
