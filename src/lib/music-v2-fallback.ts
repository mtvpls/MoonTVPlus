import {
  type LxServerSong,
  type MusicSource,
  type MusicV2Song,
  fetchLxPlaybackUrl,
  lxGetJson,
  MUSIC_SOURCES,
  musicRequestSignal,
  normalizeLxSong,
  unwrapLxArray,
} from '@/lib/music-v2';
import {
  cacheMusicStreamUrl,
  checkMusicStream,
  getCachedMusicStreamEntry,
  getStreamCacheKey,
  invalidateMusicStreamUrl,
  resolveMusicStreamUrl,
} from '@/lib/music-v2-stream';

const PLAYBACK_URL_TIMEOUT_MS = 45_000;
const AUDIO_CHECK_TIMEOUT_MS = 15_000;
const RECOVERY_TIMEOUT_MS = 20_000;
const MAX_CACHED_FALLBACKS = 1000;
const MAX_DURATION_DIFFERENCE = 8;
const MATCH_PUNCTUATION = new RegExp('[\\p{P}\\s]+', 'gu');

function normalizeText(value: unknown) {
  return typeof value === 'string'
    ? value.normalize('NFKC').toLowerCase().replace(MATCH_PUNCTUATION, '')
    : '';
}

function normalizeArtists(value: string) {
  const names = value.normalize('NFKC').split(/[/,&;、]/).map(normalizeText).filter(Boolean);
  return Array.from(new Set(names)).sort().join('/');
}

function matchScore(original: MusicV2Song, candidate: MusicV2Song) {
  const title = normalizeText(original.name);
  const artists = normalizeArtists(original.artist);
  if (!title || !artists || title !== normalizeText(candidate.name) || artists !== normalizeArtists(candidate.artist)) {
    return -1;
  }

  const originalDuration = original.durationSec || 0;
  const candidateDuration = candidate.durationSec || 0;
  let score = 0;
  if (originalDuration > 0 && candidateDuration > 0) {
    const difference = Math.abs(originalDuration - candidateDuration);
    if (difference > MAX_DURATION_DIFFERENCE) return -1;
    score = 1 + MAX_DURATION_DIFFERENCE - difference;
  }
  const album = normalizeText(original.album);
  if (album && album === normalizeText(candidate.album)) score += 3;
  return score;
}

async function findPlatformPlayback(
  original: MusicV2Song,
  source: MusicSource,
  quality: string,
  signal: AbortSignal
) {
  const params = new URLSearchParams({
    name: `${original.name} ${original.artist}`,
    source,
    type: 'song',
    page: '1',
    limit: '20',
  });
  const payload = await lxGetJson<unknown>(`/api/music/search?${params}`, 'none', signal);
  const matches = unwrapLxArray<LxServerSong>(payload).flatMap((rawSong) => {
    if (typeof rawSong?.name !== 'string' || typeof rawSong.singer !== 'string') return [];
    const song = normalizeLxSong({ ...rawSong, source });
    const score = song.songId ? matchScore(original, song) : -1;
    return score >= 0 ? [{ song, rawSong, score }] : [];
  });

  const match = matches.sort((a, b) => b.score - a.score)[0];
  if (!match) throw new Error('未找到同版本歌曲');

  signal.throwIfAborted();
  const { song, rawSong } = match;
  const result = await fetchLxPlaybackUrl(song, quality, signal, rawSong);
  if (!result?.url) throw new Error('获取播放地址失败');
  await checkMusicStream(result.url, signal);
  return { song, result: { ...result, url: result.url } };
}

async function findMusicPlaybackFallback(
  original: MusicV2Song,
  quality: string,
  requestSignal: AbortSignal
) {
  if (requestSignal.aborted) return null;
  const sources = MUSIC_SOURCES.filter((source) => source !== original.source);

  const pending = new AbortController();
  requestSignal.addEventListener('abort', () => pending.abort(requestSignal.reason), {
    once: true,
    signal: pending.signal,
  });
  const signal = musicRequestSignal(RECOVERY_TIMEOUT_MS, pending.signal);

  try {
    const fallback = await Promise.any(sources.map((source) => findPlatformPlayback(original, source, quality, signal)));
    return signal.aborted ? null : fallback;
  } catch {
    return null;
  } finally {
    pending.abort();
  }
}

type CachedFallback = {
  playback: Awaited<ReturnType<typeof findPlatformPlayback>>;
  stream: ReturnType<typeof cacheMusicStreamUrl>;
};

const globalMusicFallbackCache = globalThis as typeof globalThis & {
  __musicV2FallbackCache?: Map<string, CachedFallback>;
};
const fallbackCache = globalMusicFallbackCache.__musicV2FallbackCache ??= new Map();

async function reuseMusicPlaybackFallback(song: MusicV2Song, quality: string, signal: AbortSignal) {
  const key = getStreamCacheKey(song, quality);
  const cached = fallbackCache.get(key);
  if (!cached) return;

  const { playback, stream } = cached;
  if (matchScore(song, playback.song) < 0) return;

  if (getCachedMusicStreamEntry(playback.song, quality) === stream) {
    try {
      await checkMusicStream(stream.url, musicRequestSignal(AUDIO_CHECK_TIMEOUT_MS, signal));
      signal.throwIfAborted();
      return playback;
    } catch {
      signal.throwIfAborted();
      if (getCachedMusicStreamEntry(playback.song, quality) === stream) {
        invalidateMusicStreamUrl(playback.song, quality, stream.url);
      }
    }
  }

  if (fallbackCache.get(key) === cached) fallbackCache.delete(key);
}

export class MusicPlaybackError extends Error {
  constructor(public code: string, message: string, public status: number) {
    super(message);
  }
}

function isPlaybackUrlTimeout(error: unknown) {
  const timeoutMessage = /\b(?:timeout|timed out|ETIMEDOUT)\b|超时/i;
  return error instanceof Error && (
    error.name === 'TimeoutError' ||
    timeoutMessage.test(error.message) ||
    ('status' in error && (error.status === 408 || error.status === 504)) ||
    (error.cause instanceof Error && timeoutMessage.test(error.cause.message))
  );
}

export async function resolveMusicPlayback(
  song: MusicV2Song,
  quality: string,
  { canSwitch, proxy, signal }: { canSwitch: boolean; proxy: boolean; signal: AbortSignal }
) {
  if (canSwitch) {
    signal.throwIfAborted();
    const cached = await reuseMusicPlaybackFallback(song, quality, signal);
    if (cached) return cached;
  }

  const urlSignal = musicRequestSignal(PLAYBACK_URL_TIMEOUT_MS, signal);
  let result: Awaited<ReturnType<typeof fetchLxPlaybackUrl>> | undefined;

  try {
    result = proxy
      ? { url: await resolveMusicStreamUrl(song, quality) }
      : await fetchLxPlaybackUrl(song, quality, urlSignal);
    if (!result?.url) {
      throw new MusicPlaybackError('MUSIC_PLAY_FAILED', result?.error || '获取播放地址失败', 502);
    }
    if (canSwitch) {
      await checkMusicStream(result.url, musicRequestSignal(AUDIO_CHECK_TIMEOUT_MS, urlSignal));
    }
    return { song, result: { ...result, url: result.url } };
  } catch (error) {
    signal.throwIfAborted();
    if (!canSwitch) {
      if (isPlaybackUrlTimeout(error)) {
        throw new MusicPlaybackError('MUSIC_PLAY_TIMEOUT', '获取播放地址超时', 504);
      }
      throw error;
    }
    if (proxy && result?.url) invalidateMusicStreamUrl(song, quality, result.url);
    const fallback = await findMusicPlaybackFallback(song, quality, signal);
    signal.throwIfAborted();
    if (!fallback) {
      throw new MusicPlaybackError('MUSIC_FALLBACK_FAILED', '其他平台未找到可播放的同版本歌曲', 502);
    }
    const stream = cacheMusicStreamUrl(fallback.song, quality, fallback.result.url);
    const key = getStreamCacheKey(song, quality);
    fallbackCache.delete(key);
    fallbackCache.set(key, { playback: fallback, stream });
    if (fallbackCache.size > MAX_CACHED_FALLBACKS) {
      fallbackCache.delete(fallbackCache.keys().next().value);
    }
    return fallback;
  }
}
