import type { PlaylistLevelType } from 'hls.js';

import type { SourceVideoInfo } from './types';

export function qualityFromWidth(width: number) {
  if (width >= 3840) return '4K';
  if (width >= 2560) return '2K';
  if (width >= 1920) return '1080p';
  if (width >= 1280) return '720p';
  if (width >= 854) return '480p';
  return width > 0 ? 'SD' : '未知';
}

const LOW_PRIORITY = { priority: 'low' } as const;
const SAMPLE_BYTES = 128 * 1024;
const PLAYLIST_LIMIT = 1024 * 1024;

// Some servers ignore Range. Stop consuming the stream even for a full 200 response.
async function readPrefix(response: Response, limit: number, receiving?: () => void) {
  if (!response.body) throw new Error('空响应');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (size < limit) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = value.subarray(0, limit - size);
      if (chunk.length) receiving?.();
      chunks.push(chunk);
      size += chunk.length;
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  return data;
}

export type PanelRequest = <T>(url: string, work: (receiving?: () => void, milestone?: () => void) => Promise<T>) => Promise<T>;

async function readPlaylist(url: string, signal: AbortSignal) {
  const response = await fetch(url, { ...LOW_PRIORITY, signal });
  if (!response.ok) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error('清单请求失败');
  }
  const bytes = await readPrefix(response, PLAYLIST_LIMIT + 1);
  if (bytes.length > PLAYLIST_LIMIT) throw new Error('清单过大');
  const text = new TextDecoder().decode(bytes).trimStart();
  if (!text.startsWith('#EXTM3U')) throw new Error('无效播放清单');
  return { text, base: response.url || new URL(url, location.href).href };
}

async function firstSegment(url: string, signal: AbortSignal, request: PanelRequest, filter?: (text: string) => string) {
  const { M3U8Parser } = await import('hls.js');
  let { text, base } = await request(url, () => readPlaylist(url, signal));
  let width = 0, bitrate = 0;
  let variables = null;
  if (!M3U8Parser.isMediaPlaylist(text)) {
    const master = M3U8Parser.parseMasterPlaylist(text, base);
    const level = master.levels.find(item => item.width || item.videoCodec) ?? master.levels[0];
    if (!level) throw new Error('无可用清晰度');
    width = Math.max(level.width || 0, level.height || 0);
    bitrate = level.bitrate;
    variables = master.variableList;
    ({ text, base } = await request(level.url, () => readPlaylist(level.url, signal)));
  }
  const playlist = M3U8Parser.parseLevelPlaylist(filter ? filter(text) : text, base, 0, 'main' as PlaylistLevelType, 0, variables);
  const segment = playlist.fragments.find(frag => !frag.gap && frag.url);
  if (!segment) throw new Error('没有媒体分片');
  const start = segment.byteRangeStartOffset || 0;
  const length = (segment.byteRangeEndOffset ?? start) - start;
  return { url: segment.url, start, length, width, bitrate, duration: segment.duration, encrypted: segment.encrypted };
}

/** Estimate delivery only. A small byte range cannot prove decodability. */
export async function samplePanelMedia(
  url: string, hls: boolean, signal: AbortSignal, filter?: (text: string) => string,
  request: PanelRequest = (_, work) => work()
): Promise<SourceVideoInfo> {
  const media = hls ? await firstSegment(url, signal, request, filter) :
    { url, start: 0, length: 0, width: 0, bitrate: 0, duration: 0, encrypted: false };
  return request(media.url, (receiving, milestone) => sampleSegment(media, hls, signal, receiving, milestone));
}

async function sampleSegment(
  media: Awaited<ReturnType<typeof firstSegment>>, hls: boolean, signal: AbortSignal,
  receiving?: () => void, milestone?: () => void
): Promise<SourceVideoInfo> {
  const limit = media.length > 0 ? Math.min(media.length, SAMPLE_BYTES) : SAMPLE_BYTES;
  let start = performance.now();
  // A normal HLS fragment is played with GET. Some CDNs reject only the extra Range
  // header. Retry that fragment, never the whole playlist or a required byte range.
  const optionalRange = !media.length && !media.start;
  const get = (range: boolean) => fetch(media.url, {
    ...LOW_PRIORITY, signal, cache: 'no-store',
    headers: range ? { Range: `bytes=${media.start}-${media.start + limit - 1}` } : {},
  });
  let response: Response | undefined;
  try {
    response = await get(true);
  } catch (error) {
    if (signal.aborted || !hls || !optionalRange || !(error instanceof TypeError)) throw error;
  }
  if (!response || (optionalRange && [400, 403, 405, 416, 501].includes(response.status))) {
    void response?.body?.cancel().catch(() => undefined);
    start = performance.now();
    response = await get(false);
  }
  const pingTime = Math.round(performance.now() - start);
  if (hls) milestone?.();
  if (!response.ok || (media.start && response.status !== 206)) {
    void response.body?.cancel().catch(() => undefined);
    throw new Error('分片请求失败');
  }
  const bytes = await readPrefix(response, limit, receiving);
  const prefix = new TextDecoder().decode(bytes.subarray(0, 128)).trimStart();
  // A valid MPEG-TS segment may be served as text/plain or even an image.
  const binary = (bytes[0] === 0x47 && bytes[188] === 0x47 && bytes[376] === 0x47) ||
    /^(ftyp|styp|moof|sidx|moov|mdat)$/.test(String.fromCharCode(...Array.from(bytes.subarray(4, 8))));
  const text = /^(text\/|application\/(json|xml))/i.test(response.headers.get('content-type') || '');
  const errorPage = /^<(?:!doctype|html|head|body|\?xml)|^#EXTM3U|^\{\s*"/i.test(prefix);
  if (!bytes.length || (!binary && (errorPage || (text && !media.encrypted)))) {
    throw new Error('无效媒体数据');
  }
  const elapsed = performance.now() - start;
  // Include request latency in effective delivery speed. Ignore tiny and instantaneous samples.
  const speed = bytes.length >= 32 * 1024 && elapsed >= 5 ? bytes.length / 1024 * 1000 / elapsed : 0;
  const total = response.status === 206
    ? Number(response.headers.get('content-range')?.split('/')[1])
    : Number(response.headers.get('content-length'));
  const bps = media.bitrate || (media.duration > 0 ? (media.length || total) * 8 / media.duration : 0);
  return {
    sampledOnly: true, pingTime,
    quality: qualityFromWidth(media.width),
    loadSpeed: !speed ? '未知' : speed >= 1024 ? `${(speed / 1024).toFixed(1)} MB/s` : `${speed.toFixed(1)} KB/s`,
    bitrate: !bps ? '未知' : bps >= 1e6 ? `${(bps / 1e6).toFixed(1)} Mbps` : `${Math.round(bps / 1000)} Kbps`,
  };
}
