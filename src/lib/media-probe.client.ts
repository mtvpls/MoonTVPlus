import { probeTVBoxBridgePlaybackLines } from './tvbox-bridge.client';
import {
  getActiveTVBoxBridgeLine,
  getTVBoxBridgeLines,
  parseTVBoxBridgePlayUrl,
} from './tvbox-bridge.shared';
import type { SearchResult, SourceVideoInfo } from './types';
import { getVideoResolutionFromM3u8, SpeedTestError } from './utils';

type MediaProbeInfo = Awaited<ReturnType<typeof getVideoResolutionFromM3u8>>;

export class UnsupportedMediaProbeError extends Error {}

export function qualityFromWidth(width: number) {
  if (width >= 3840) return '4K';
  if (width >= 2560) return '2K';
  if (width >= 1920) return '1080p';
  if (width >= 1280) return '720p';
  if (width >= 854) return '480p';
  return width > 0 ? 'SD' : '未知';
}

export function mediaSourceType(
  url: string,
  mediaType?: string
): 'native' | 'flv' | 'm3u8' {
  const type = mediaType?.toLowerCase();
  if (type === 'hls' || type === 'm3u8') return 'm3u8';
  if (type === 'flv' || /\.flv(?:[?#]|$)/i.test(url)) return 'flv';
  if (
    type === 'mp4' ||
    type === 'file' ||
    /\.(mp4|webm|mkv|avi|mov)(?:[?#]|$)/i.test(url)
  )
    return 'native';
  return 'm3u8';
}

async function probeVideoElement(
  url: string,
  type: 'native' | 'flv',
  timeoutMs: number,
  signal?: AbortSignal,
  onMediaProgress?: (capacityAtNormalSpeed?: number) => void
): Promise<MediaProbeInfo> {
  const flvModule = type === 'flv' ? await import('flv.js') : null;
  const flvjs = flvModule?.default;
  if (type === 'flv' && !flvjs?.isSupported()) {
    throw new UnsupportedMediaProbeError('当前设备不支持 FLV 测速');
  }

  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
    video.setAttribute('playsinline', 'true');
    const started = performance.now();
    let metadataTime = 0;
    let loadSpeed = '未知';
    let disposeEngine = () => undefined as void;
    let settled = false;

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      const result = {
        quality: qualityFromWidth(
          Math.max(video.videoWidth, video.videoHeight)
        ),
        // 原生视频未暴露传输字节数时，不伪造下载速度或码率。
        loadSpeed,
        firstFrameMs: Math.round(performance.now() - started),
        pingTime: Math.round(metadataTime || performance.now() - started),
        bitrate: '未知',
      };
      video.onloadedmetadata = null;
      video.onloadeddata = null;
      video.onerror = null;
      disposeEngine();
      video.removeAttribute('src');
      video.load();
      video.remove();
      if (error) reject(error);
      else resolve(result);
    };
    const timer = setTimeout(
      () => finish(new SpeedTestError('timeout', '媒体加载超时')),
      timeoutMs
    );
    const abort = () => finish(new DOMException('测速已取消', 'AbortError'));
    if (signal?.aborted) return abort();
    signal?.addEventListener('abort', abort, { once: true });
    video.onloadedmetadata = () => {
      metadataTime = performance.now() - started;
      onMediaProgress?.();
    };
    video.onloadeddata = () => {
      if (video.videoWidth > 0 && video.videoHeight > 0) finish();
    };
    video.onerror = () => {
      finish(
        video.error?.code === 4
          ? new UnsupportedMediaProbeError('当前设备无法检测此媒体格式')
          : new SpeedTestError('unreachable', '媒体加载失败')
      );
    };

    try {
      if (flvjs) {
        const player = flvjs.createPlayer({ type: 'flv', url, isLive: false });
        disposeEngine = () => {
          player.unload();
          player.detachMediaElement();
          player.destroy();
        };
        player.on(flvjs.Events.ERROR, () =>
          finish(new SpeedTestError('unreachable', 'FLV 媒体加载失败'))
        );
        player.on(flvjs.Events.STATISTICS_INFO, (info: { speed?: number }) => {
          if (info.speed && info.speed > 0) {
            loadSpeed =
              info.speed >= 1024
                ? `${(info.speed / 1024).toFixed(1)} MB/s`
                : `${info.speed.toFixed(1)} KB/s`;
          }
        });
        player.attachMediaElement(video);
        player.load();
      } else {
        // 不设置 crossOrigin，原生媒体可加载没有 CORS 许可的 MP4 / HLS。
        video.src = url;
        video.load();
      }
    } catch (error) {
      finish(error instanceof Error ? error : new Error('媒体检测失败'));
    }
  });
}

/** 使用与 TV 播放器相同的格式选择，保留签名地址和原生 HLS 能力。 */
export async function probeMedia(
  playback: {
    url: string;
    sourceType?: 'native' | 'flv' | 'm3u8';
    live?: boolean;
    quickSample?: boolean;
    onMediaProgress?: (capacityAtNormalSpeed?: number) => void;
  },
  timeoutMs = 8000,
  signal?: AbortSignal
): Promise<MediaProbeInfo> {
  if (signal?.aborted) throw new DOMException('测速已取消', 'AbortError');
  if (playback.live) throw new UnsupportedMediaProbeError('直播线路');
  const type = playback.sourceType || mediaSourceType(playback.url);
  if (type !== 'm3u8')
    return probeVideoElement(playback.url, type, timeoutMs, signal, playback.onMediaProgress);

  const video = document.createElement('video');
  const nativeHls = Boolean(video.canPlayType('application/vnd.apple.mpegurl'));
  const { default: Hls } = await import('hls.js');
  if (Hls.isSupported()) {
    try {
      return await getVideoResolutionFromM3u8(playback.url, timeoutMs, signal, playback.quickSample, playback.onMediaProgress);
    } catch (error) {
      if (signal?.aborted || !nativeHls) throw error;
    }
  } else if (!nativeHls) {
    throw new UnsupportedMediaProbeError('当前设备不支持 HLS 测速');
  }
  return probeVideoElement(playback.url, 'native', timeoutMs, signal, playback.onMediaProgress);
}

export async function measureSourceEpisode(
  source: SearchResult,
  url: string | undefined,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<SourceVideoInfo> {
  try {
    if (!url) throw new Error('无可测的播放地址');
    let sourceType = mediaSourceType(url);
    if (parseTVBoxBridgePlayUrl(url)) {
      const probe = (
        await probeTVBoxBridgePlaybackLines([url], signal, 15000)
      ).get(url);
      if (!probe?.ok) {
        if (probe?.unsupported)
          throw new UnsupportedMediaProbeError(probe.reason);
        throw new SpeedTestError(
          probe?.errorType ?? 'unreachable',
          probe?.error || '解析未成功'
        );
      }
      url = probe.url;
      sourceType = mediaSourceType(url, probe.mediaType);
    } else if (
      source.proxyMode &&
      sourceType === 'm3u8' &&
      !url.startsWith('/api/proxy/')
    ) {
      url = `/api/proxy/vod/m3u8?url=${encodeURIComponent(
        url
      )}&source=${encodeURIComponent(source.source)}`;
    }
    return await probeMedia({ url, sourceType }, timeoutMs, signal);
  } catch (error) {
    if (signal?.aborted) throw new DOMException('测速已取消', 'AbortError');
    const info = {
      quality: '错误',
      loadSpeed: '未知',
      pingTime: 0,
      bitrate: '未知',
    };
    if (error instanceof UnsupportedMediaProbeError) {
      return { ...info, unsupported: true, reason: error.message };
    }
    return {
      ...info,
      hasError: true,
      errorType: error instanceof SpeedTestError ? error.type : 'unreachable',
    };
  }
}

/** 竖屏换源每个站点只展示一行，当前源只测实际线路，其余站点在默认线路失败后尝试备用线路。 */
export async function measureSourceWithFallback(
  source: SearchResult,
  episode: number,
  current: boolean,
  signal: AbortSignal
) {
  const active = getActiveTVBoxBridgeLine(source);
  const probe = (episodes: string[] | undefined) =>
    measureSourceEpisode(
      source,
      episodes?.[Math.min(episode, episodes.length - 1)],
      6000,
      signal
    );
  const info = await probe(active?.episodes ?? source.episodes);
  if (!current && active && (info.hasError || info.unsupported)) {
    for (const line of getTVBoxBridgeLines(source)) {
      if (signal.aborted) throw new DOMException('测速已取消', 'AbortError');
      if (line.name === active.name || !line.episodes.length) continue;
      const next = await probe(line.episodes);
      if (!next.hasError && !next.unsupported) return { ...next, line };
    }
  }
  return { ...info, line: active };
}
