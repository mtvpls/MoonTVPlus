import { NextResponse } from 'next/server';

import { getBangumiMirrors } from '@/lib/bangumi-mirrors.server';
import { getConfig } from '@/lib/config';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { SiteConfig } = await getConfig();
  const directory = await getBangumiMirrors(SiteConfig.BangumiProxy);
  const headers = { 'Cache-Control': 'no-store' };
  if (!directory.mirrors.length) {
    return NextResponse.json(
      { error: '没有可用的 Bangumi 镜像站' },
      { status: 503, headers }
    );
  }

  return NextResponse.json(directory, { headers });
}
