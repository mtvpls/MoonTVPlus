import type { Song } from '@/lib/music/types';
import type { MusicLyric, MusicSource, MusicV2Song } from '@/lib/music-v2';

export type PlaybackSong = Omit<MusicV2Song, 'source'> & { source: string };

export function toPlaybackSong(song: Omit<Song, 'platform'> & { platform: string }): PlaybackSong {
  return {
    songId: song.id,
    source: song.platform,
    songmid: song.songmid,
    name: song.name,
    artist: song.artist,
    album: song.album,
    cover: song.pic,
    durationSec: song.duration,
    durationText: song.durationText,
  };
}

export function buildMusicStreamUrl(song: PlaybackSong, quality: string, options?: { resolved?: boolean }) {
  const params = new URLSearchParams({
    songId: song.songId,
    source: song.source,
    quality,
    name: song.name,
    artist: song.artist,
  });

  for (const key of ['songmid', 'album', 'durationText', 'hash', 'copyrightId', 'albumId', 'lrcUrl', 'mrcUrl', 'trcUrl'] as const) {
    const value = song[key];
    if (value) params.set(key, value);
  }
  if (song.durationSec) params.set('durationSec', String(song.durationSec));
  if (options?.resolved) params.set('resolved', '1');
  return `/api/music/v2/stream?${params}`;
}

type MusicPlaybackTarget = {
  url: string;
  directUrl?: string;
  resolveUrl?: string;
  source: MusicSource;
  cover?: string;
};

export type MusicPlayData = {
  song: MusicV2Song;
  lyric: MusicLyric;
  play?: MusicPlaybackTarget;
};

type MusicStreamResolution = {
  play: MusicPlaybackTarget;
  lyric?: MusicLyric;
};

type MusicPlayResponse<T> = {
  success?: boolean;
  data?: T;
  error?: { code?: string; message?: string };
};

async function readMusicPlayResponse<T>(response: Response): Promise<T> {
  const result: MusicPlayResponse<T> | undefined = await response.json().catch(() => undefined);
  if (!response.ok || !result?.success || !result.data) {
    const code = result?.error?.code ?? (response.status === 408 || response.status === 504 ? 'MUSIC_PLAY_TIMEOUT' : undefined);
    const message = result?.error?.message || (code === 'MUSIC_PLAY_TIMEOUT' ? '获取播放地址超时' : '获取播放信息失败');
    throw Object.assign(new Error(message), { code });
  }
  return result.data;
}

export async function requestMusicPlay(
  song: PlaybackSong,
  quality: string,
  options: { signal: AbortSignal; proxy?: boolean }
) {
  const response = await fetch('/api/music/v2/play', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: options.signal,
    body: JSON.stringify({ song, quality, proxy: options.proxy }),
  });

  const data = await readMusicPlayResponse<MusicPlayData>(response);
  if (!data.play?.resolveUrl) return data;

  const resolution = await fetch(data.play.resolveUrl, { signal: options.signal, cache: 'no-store' });
  const { play, lyric } = await readMusicPlayResponse<MusicStreamResolution>(resolution);
  return { ...data, play, lyric: lyric ?? data.lyric };
}
