import { NextRequest, NextResponse } from 'next/server';

import { buildMusicStreamUrl } from '@/lib/music/playback';
import {
  getMusicPlaybackLyric,
  getMusicV2Config,
  isMusicSource,
  musicRequestSignal,
  normalizeMusicQuality,
  normalizeSong,
} from '@/lib/music-v2';
import { badRequest, getMusicV2Username } from '@/lib/music-v2-api';
import { MusicPlaybackError, resolveMusicPlayback } from '@/lib/music-v2-fallback';
import { fetchMusicStream, invalidateMusicStreamUrl, resolveMusicStreamUrl } from '@/lib/music-v2-stream';

export const runtime = 'nodejs';

function fetchUpstreamAudio(request: NextRequest, url: string) {
  return fetchMusicStream(url, request.headers.get('range'), musicRequestSignal(90_000, request.signal));
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const source = searchParams.get('source') || '';
    const songId = searchParams.get('songId') || '';
    const quality = normalizeMusicQuality(searchParams.get('quality') || '320k');
    const resolveOnly = searchParams.get('resolve') === '1';
    const resolved = searchParams.get('resolved') === '1';
    const durationSec = Number(searchParams.get('durationSec'));

    if (!isMusicSource(source)) return badRequest('不支持的音源');
    if (!songId) return badRequest('缺少歌曲ID');

    const song = normalizeSong({
      songId,
      source,
      songmid: searchParams.get('songmid') || undefined,
      name: searchParams.get('name') || '',
      artist: searchParams.get('artist') || '',
      album: searchParams.get('album') || undefined,
      durationSec: Number.isFinite(durationSec) && durationSec > 0 ? durationSec : undefined,
      durationText: searchParams.get('durationText') || undefined,
      hash: searchParams.get('hash') || undefined,
      copyrightId: searchParams.get('copyrightId') || undefined,
      albumId: searchParams.get('albumId') || undefined,
      lrcUrl: searchParams.get('lrcUrl') || undefined,
      mrcUrl: searchParams.get('mrcUrl') || undefined,
      trcUrl: searchParams.get('trcUrl') || undefined,
    });

    const config = resolved ? undefined : await getMusicV2Config();
    const canSwitch = Boolean(config?.enabled && config.crossPlatformFallback && song.name && song.artist &&
      await getMusicV2Username(request));
    const playback = resolveOnly || canSwitch
      ? await resolveMusicPlayback(song, quality, { canSwitch, proxy: true, signal: request.signal })
      : undefined;

    if (playback) {
      const switched = playback.song.source !== source;
      const url = buildMusicStreamUrl(playback.song, quality, { resolved: true });
      if (resolveOnly) {
        const lyric = switched && searchParams.get('includeFallbackLyric') === '1'
          ? await getMusicPlaybackLyric(playback.song, request.signal)
          : undefined;
        return NextResponse.json({
          success: true,
          data: {
            play: {
              url,
              source: playback.song.source,
              ...(switched && playback.song.cover ? { cover: playback.song.cover } : {}),
            },
            ...(lyric?.lyric.trim() ? { lyric } : {}),
          },
        }, { headers: { 'Cache-Control': 'no-store' } });
      }
      if (switched) {
        return new NextResponse(null, {
          status: 307,
          headers: { Location: url, 'Cache-Control': 'no-store' },
        });
      }
    }

    let upstreamUrl = playback?.result.url ?? await resolveMusicStreamUrl(song, quality);

    let upstream: Response;
    try {
      upstream = await fetchUpstreamAudio(request, upstreamUrl);
    } catch (error) {
      request.signal.throwIfAborted();
      invalidateMusicStreamUrl(song, quality, upstreamUrl);
      upstreamUrl = await resolveMusicStreamUrl(song, quality);
      upstream = await fetchUpstreamAudio(request, upstreamUrl);
      console.warn('[music-v2/stream] upstream fetch failed once, retried with refreshed URL', {
        source,
        songId,
        quality,
        range: request.headers.get('range'),
        reason: (error as Error).message,
      });
    }

    if (!upstream.ok && upstream.status !== 206) {
      if (upstream.status === 401 || upstream.status === 403 || upstream.status === 404) {
        invalidateMusicStreamUrl(song, quality, upstreamUrl);
      }
      return NextResponse.json({ success: false, error: { code: 'STREAM_FAILED', message: '获取音频流失败' } }, { status: upstream.status });
    }

    const responseHeaders = new Headers();
    responseHeaders.set('Content-Type', upstream.headers.get('content-type') || 'audio/mpeg');
    responseHeaders.set('Cache-Control', 'public, max-age=31536000, immutable');
    responseHeaders.set('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
    responseHeaders.set('Access-Control-Allow-Origin', '*');

    const copyHeaders = ['content-range', 'etag', 'last-modified'];
    if (!upstream.headers.has('content-encoding')) copyHeaders.push('content-length');
    for (const header of copyHeaders) {
      const value = upstream.headers.get(header);
      if (value) responseHeaders.set(header, value);
    }

    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch (error) {
    if (error instanceof MusicPlaybackError) {
      return NextResponse.json({
        success: false,
        error: { code: error.code, message: error.message },
      }, { status: error.status });
    }
    if (error instanceof Error && error.name === 'TimeoutError') {
      return NextResponse.json({
        success: false,
        error: { code: 'STREAM_TIMEOUT', message: '获取音频流超时' },
      }, { status: 504 });
    }
    return NextResponse.json({ success: false, error: { code: 'STREAM_FAILED', message: (error as Error).message } }, { status: 400 });
  }
}
