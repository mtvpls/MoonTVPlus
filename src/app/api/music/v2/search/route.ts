import { NextRequest, NextResponse } from 'next/server';

import { isMusicSource, lxGetJson, LxServerSong, normalizeLxSong, unwrapLxArray } from '@/lib/music-v2';
import { badRequest, internalError } from '@/lib/music-v2-api';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const q = searchParams.get('q')?.trim() || '';
    const source = searchParams.get('source') || 'kw';
    const type = searchParams.get('type') || 'song';
    const page = Number(searchParams.get('page') || '1');
    const limit = Number(searchParams.get('limit') || '20');

    if (!q) return badRequest('缺少搜索关键词');
    if (!isMusicSource(source)) return badRequest('不支持的音源');
    if (!['song', 'singer', 'album'].includes(type)) return badRequest('不支持的搜索类型');
    if ((type === 'singer' || type === 'album') && source !== 'wy' && source !== 'tx') {
      return badRequest('当前音源不支持歌手/专辑搜索');
    }

    const payload = await lxGetJson<{ hasMore?: boolean } | unknown[]>(
      `/api/music/search?name=${encodeURIComponent(q)}&source=${source}&type=${type}&page=${page}&limit=${limit}`,
      'none'
    );
    const list = unwrapLxArray<LxServerSong>(payload);

    return NextResponse.json(
      {
        success: true,
        data: {
          list: type === 'song' ? list.map(normalizeLxSong) : list,
          type,
          page,
          limit,
          hasMore: (!Array.isArray(payload) ? payload?.hasMore : undefined) ?? (list.length >= limit),
        },
      },
      {
        headers: {
          'Cache-Control': 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=3600',
        },
      }
    );
  } catch (error) {
    return internalError('搜索歌曲失败', (error as Error).message);
  }
}
