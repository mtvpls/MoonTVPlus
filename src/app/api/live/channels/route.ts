import { NextRequest, NextResponse } from 'next/server';

import { getCachedLiveChannels, LivePlaylistHttpError } from '@/lib/live';
import { requireFeaturePermission } from '@/lib/permissions';

export const runtime = 'nodejs';
export const maxDuration = 240;

export async function GET(request: NextRequest) {
  try {
    const authResult = await requireFeaturePermission(request, 'live', '无权限访问电视直播');
    if (authResult instanceof NextResponse) return authResult;
    const { searchParams } = new URL(request.url);
    const sourceKey = searchParams.get('source');

    if (!sourceKey) {
      return NextResponse.json({ error: '缺少直播源参数' }, { status: 400 });
    }

    const channelData = await getCachedLiveChannels(sourceKey);

    if (!channelData) {
      return NextResponse.json({ error: '频道信息未找到' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      data: channelData.channels
    });
  } catch (error) {
    console.error('[live/channels] error:', error);
    if (error instanceof LivePlaylistHttpError) {
      return NextResponse.json({ error: error.message }, { status: 502 });
    }
    if (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name)) {
      return NextResponse.json({ error: '读取直播源的频道列表超时' }, { status: 504 });
    }
    return NextResponse.json(
      { error: '获取频道信息失败' },
      { status: 500 }
    );
  }
}
