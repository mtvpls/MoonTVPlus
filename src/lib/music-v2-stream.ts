import { type MusicV2Song, fetchLxPlaybackUrl } from '@/lib/music-v2';

const STREAM_URL_CACHE_TTL_MS = 60 * 60 * 1000;

type StreamUrlCacheEntry = { url: string; expiresAt: number };

const globalMusicStreamCache = globalThis as typeof globalThis & {
  __musicV2StreamUrlCache?: Map<string, StreamUrlCacheEntry>;
  __musicV2StreamUrlInflight?: Map<string, Promise<string>>;
};

const streamUrlCache = globalMusicStreamCache.__musicV2StreamUrlCache ??= new Map();
const streamUrlInflight = globalMusicStreamCache.__musicV2StreamUrlInflight ??= new Map();

export function fetchMusicStream(url: string, range: string | null, signal: AbortSignal) {
  const headers = new Headers({
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    'Accept-Encoding': 'identity',
  });
  if (range) headers.set('Range', range);

  const hostname = new URL(url).hostname.toLowerCase();
  if (hostname.includes('kuwo.cn')) {
    headers.set('Referer', 'http://www.kuwo.cn/');
    headers.set('Origin', 'http://www.kuwo.cn');
  } else if (hostname.includes('qqmusic.qq.com') || hostname === 'y.qq.com') {
    headers.set('Referer', 'https://y.qq.com/');
    headers.set('Origin', 'https://y.qq.com');
  } else if (hostname.includes('music.163.com')) {
    headers.set('Referer', 'https://music.163.com/');
    headers.set('Origin', 'https://music.163.com');
  }

  return fetch(url, { headers, signal, cache: 'no-store' });
}

export async function checkMusicStream(url: string, signal: AbortSignal) {
  const response = await fetchMusicStream(url, 'bytes=0-1023', signal);
  const reader = response.body?.getReader();
  try {
    const contentType = response.headers.get('content-type') || '';
    const contentRange = response.headers.get('content-range') || '';
    if (!response.ok || !reader || /^(?:text\/|application\/(?:json|xml)\b)/i.test(contentType) ||
      (response.status === 206 && !/^bytes 0-\d+\/(?:\d+|\*)$/i.test(contentRange))) {
      throw new Error('音频流不可用');
    }

    const { value } = await reader.read();
    if (!value?.byteLength) throw new Error('音频流为空');
  } finally {
    await reader?.cancel().catch(() => undefined);
  }
}

export function getStreamCacheKey(song: MusicV2Song, quality: string) {
  return `${song.source}:${song.songId}:${quality}`;
}

export function getCachedMusicStreamEntry(song: MusicV2Song, quality: string) {
  const key = getStreamCacheKey(song, quality);
  const cached = streamUrlCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached;
  if (cached) streamUrlCache.delete(key);
}

export function cacheMusicStreamUrl(song: MusicV2Song, quality: string, url: string) {
  const entry = {
    url,
    expiresAt: Date.now() + STREAM_URL_CACHE_TTL_MS,
  };
  streamUrlCache.set(getStreamCacheKey(song, quality), entry);
  return entry;
}

export function invalidateMusicStreamUrl(song: MusicV2Song, quality: string, url: string) {
  const key = getStreamCacheKey(song, quality);
  if (streamUrlCache.get(key)?.url === url) streamUrlCache.delete(key);
}

export async function resolveMusicStreamUrl(song: MusicV2Song, quality: string) {
  const cached = getCachedMusicStreamEntry(song, quality);
  if (cached) return cached.url;

  const key = getStreamCacheKey(song, quality);
  const inflight = streamUrlInflight.get(key);
  if (inflight) return inflight;

  const resolution = fetchLxPlaybackUrl(song, quality).then((result) => {
    if (!result?.url) throw new Error(result?.error || '获取音频流失败');
    cacheMusicStreamUrl(song, quality, result.url);
    return result.url;
  });
  streamUrlInflight.set(key, resolution);

  try {
    return await resolution;
  } finally {
    streamUrlInflight.delete(key);
  }
}
