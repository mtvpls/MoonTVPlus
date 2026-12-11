import { NextResponse } from 'next/server';

import { fetchYucSchedule } from '@/lib/yuc-schedule.server';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return NextResponse.json(await fetchYucSchedule(), {
      headers: { 'Cache-Control': 'public, max-age=3600' },
    });
  } catch (error) {
    console.error('获取 YUC 时刻表失败:', error);
    return NextResponse.json({ error: '获取 YUC 时刻表失败' }, { status: 502 });
  }
}
