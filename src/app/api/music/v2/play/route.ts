import { NextRequest, NextResponse } from 'next/server';

import { buildMusicStreamUrl } from '@/lib/music/playback';
import {
  type MusicQuality,
  EMPTY_MUSIC_LYRIC,
  getMusicPlaybackLyric,
  getMusicV2Config,
  normalizeMusicQuality,
  normalizeSong,
} from '@/lib/music-v2';
import { badRequest, getMusicV2Username, internalError } from '@/lib/music-v2-api';
import { MusicPlaybackError, resolveMusicPlayback } from '@/lib/music-v2-fallback';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const requestedQuality = ((body?.quality || '320k') as MusicQuality);
    const quality = normalizeMusicQuality(requestedQuality);
    const includeUrl = body?.includeUrl !== false;
    const includeLyric = body?.includeLyric !== false;
    const song = normalizeSong(body?.song || {});
    const config = includeUrl ? await getMusicV2Config() : undefined;
    const proxy = body?.proxy === true;

    if (!song.songId || !song.source) {
      return badRequest(`歌曲信息不完整: songId=${song.songId || ''}, source=${song.source || ''}`);
    }

    const fallbackEnabled = Boolean(config?.enabled && config.crossPlatformFallback && song.name && song.artist);
    const originalLyric = includeLyric
      ? getMusicPlaybackLyric(song, request.signal, { forPlayback: includeUrl })
      : EMPTY_MUSIC_LYRIC;
    const playback = includeUrl && !proxy
      ? await resolveMusicPlayback(song, quality, {
        canSwitch: fallbackEnabled && Boolean(await getMusicV2Username(request)),
        proxy: false,
        signal: request.signal,
      })
      : undefined;

    const playbackSong = playback?.song ?? song;
    const result = playback?.result;
    let lyric = await originalLyric;
    if (includeLyric && !lyric.lyric.trim() && playbackSong.source !== song.source) {
      const fallbackLyric = await getMusicPlaybackLyric(playbackSong, request.signal);
      if (fallbackLyric.lyric.trim()) lyric = fallbackLyric;
    }

    const url = result?.url ?? (includeUrl ? buildMusicStreamUrl(playbackSong, quality) : '');
    const resolveUrl = proxy && fallbackEnabled
      ? `${url}&resolve=1${includeLyric && !lyric.lyric.trim() ? '&includeFallbackLyric=1' : ''}`
      : undefined;
    const play = includeUrl
      ? {
        url,
        ...(resolveUrl ? { resolveUrl } : {}),
        ...(result ? { directUrl: result.url } : {}),
        quality: result?.type || quality,
        requestedQuality,
        source: playbackSong.source,
        ...(playbackSong.source !== song.source && playbackSong.cover ? { cover: playbackSong.cover } : {}),
      }
      : undefined;

    return NextResponse.json({
      success: true,
      data: {
        song,
        ...(play ? { play } : {}),
        lyric,
        meta: {
          attempts: result?.attempts || [],
          includeUrl,
        },
      },
    });
  } catch (error) {
    if (error instanceof MusicPlaybackError) {
      return NextResponse.json({
        success: false,
        error: { code: error.code, message: error.message },
      }, { status: error.status });
    }
    if (!request.signal.aborted) console.error('[music-v2] play route error:', error);
    return internalError('获取播放信息失败', (error as Error).message);
  }
}
