import { filterAdsFromM3U8 } from './hls-ad-filter.client';
import { mediaTimeout } from './media-timeout';
import type { PanelProbes, PanelSamples } from './panel-probe-queue';
import type { PanelRequest } from './panel-sample';
import { qualityFromWidth, samplePanelMedia } from './panel-sample';
import { probeTVBoxBridgePlaybackLines } from './tvbox-bridge.client';
import {
  getActiveTVBoxBridgeLine,
  getTVBoxBridgeLines,
  parseTVBoxBridgePlayUrl,
} from './tvbox-bridge.shared';
import type { SearchResult, SourceVideoInfo } from './types';
import { getVideoResolutionFromM3u8, MediaDecodeError, SpeedTestError } from './utils';

type MediaProbeInfo = Awaited<ReturnType<typeof getVideoResolutionFromM3u8>>;

export class UnsupportedMediaProbeError extends Error {}

export { qualityFromWidth };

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

/** The web VOD players use native video for files; only the TV player has an FLV engine. */
export function webProbeSourceType(url: string, mediaType?: string) {
  if (/^(?:rtmp|rtsp|rtp|udp):/i.test(url)) throw new UnsupportedMediaProbeError('浏览器不支持此传输协议');
  const type = mediaSourceType(url, mediaType);
  if (type !== 'flv') return type;
  if (document.createElement('video').canPlayType('video/x-flv')) return 'native';
  throw new UnsupportedMediaProbeError('当前播放器不支持 FLV');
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
        video.error?.code === 3
          ? new MediaDecodeError('视频解码失败')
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
    firstFrameOnly?: boolean;
    adFilter?: { source: string; code: string };
    deadline?: number; // Panel checks share one time budget across HLS.js and native fallback.
    onMediaProgress?: (capacityAtNormalSpeed?: number) => void;
  },
  timeoutMs = 8000,
  signal?: AbortSignal
): Promise<MediaProbeInfo> {
  if (signal?.aborted) throw new DOMException('测速已取消', 'AbortError');
  if (playback.live) throw new UnsupportedMediaProbeError('直播线路');
  const timeLeft = () => {
    const ms = playback.deadline === undefined ? timeoutMs : playback.deadline - performance.now();
    if (ms <= 0) throw new SpeedTestError('timeout', '媒体测速超时');
    return ms;
  };
  const type = playback.sourceType || mediaSourceType(playback.url);
  if (type !== 'm3u8')
    return probeVideoElement(playback.url, type, timeLeft(), signal, playback.onMediaProgress);

  const video = document.createElement('video');
  const nativeHls = Boolean(video.canPlayType('application/vnd.apple.mpegurl'));
  const { default: Hls } = await import('hls.js');
  if (Hls.isSupported()) {
    try {
      const remaining = timeLeft();
      // Reserve up to two seconds for native HLS within the panel's overall deadline.
      const nativeBudget = nativeHls && !playback.firstFrameOnly && playback.deadline !== undefined ? Math.min(2000, remaining / 3) : 0;
      return await getVideoResolutionFromM3u8(playback.url, remaining - nativeBudget, signal, playback.quickSample, playback.onMediaProgress, playback.firstFrameOnly, playback.adFilter, playback.deadline);
    } catch (error) {
      if (signal?.aborted || !nativeHls) throw error;
      if (playback.firstFrameOnly && (error instanceof MediaDecodeError ||
          (error instanceof SpeedTestError && error.type === 'timeout'))) throw error;
    }
  } else if (!nativeHls) {
    throw new UnsupportedMediaProbeError('当前设备不支持 HLS 测速');
  }
  return probeVideoElement(playback.url, 'native', timeLeft(), signal, playback.onMediaProgress);
}

export async function measureSourceEpisode(
  source: SearchResult,
  url: string | undefined,
  timeoutMs: number,
  signal?: AbortSignal,
  options?: { adFilter?: { source: string; code: string }; samples: PanelSamples; key: string; panel: PanelProbes; representative: boolean; onStart: () => void }
): Promise<SourceVideoInfo> {
  try {
    const panel = options?.panel;
    if (!url && panel && source.source.startsWith('script:')) throw new UnsupportedMediaProbeError('脚本源未提供可测地址');
    if (!url) throw new Error('无可测的播放地址');
    const episodeUrl = url;
    let sourceType: ReturnType<typeof webProbeSourceType>;
    if (parseTVBoxBridgePlayUrl(url)) {
      const resolve = async (attemptSignal?: AbortSignal) => {
        options?.onStart();
        return (await probeTVBoxBridgePlaybackLines(
          [episodeUrl], attemptSignal, panel ? Math.min(15000, timeoutMs) : 15000
        )).get(episodeUrl);
      };
      const probe = options
        ? await options.panel.prepare.probe(source.source, resolve, options.representative, '/api/tvbox-bridge/probe')
        : await resolve(signal);
      if (!probe?.ok) {
        if (probe?.unsupported)
          throw new UnsupportedMediaProbeError(probe.reason);
        throw new SpeedTestError(
          probe?.errorType ?? 'unreachable',
          probe?.error || '解析未成功'
        );
      }
      url = probe.url;
      sourceType = webProbeSourceType(url, probe.mediaType);
    } else {
      sourceType = webProbeSourceType(url);
    }
    if (source.proxyMode && sourceType === 'm3u8' && !url.startsWith('/api/proxy/')) {
      url = `/api/proxy/vod/m3u8?url=${encodeURIComponent(url)}&source=${encodeURIComponent(source.source)}`;
    }
    if (!options) return await probeMedia({ url, sourceType }, timeoutMs, signal);
    const { adFilter, samples } = options;
    const playback = { url, sourceType, adFilter };
    const filter = adFilter
      ? (text: string) => filterAdsFromM3U8(adFilter.source, text, adFilter.code)
      : undefined;
    const mediaKey = JSON.stringify([sourceType, url, !!adFilter, adFilter?.code ? adFilter : null]);
    const verify = () => probeMedia({
      ...playback, deadline: performance.now() + timeoutMs, firstFrameOnly: true,
    }, timeoutMs, options.panel.signal);

    const result = await samples.run(mediaKey, async shared => {
      const { media, signal: panelSignal } = options.panel;
      const controller = new AbortController();
      const abort = () => controller.abort();
      const hls = sourceType === 'm3u8';
      let opening = true;
      let remaining = 2 * timeoutMs;
      // Acquire a slot for the actual origin of each HLS hop. Local queue time
      // never spends the request timeout or inflates measured transfer latency.
      const request: PanelRequest = (target, work) => media.probe(source.source, async (_, receiving) => {
        options.onStart();
        if (remaining <= 0) throw new SpeedTestError('timeout', '分片采样超时');
        panelSignal.addEventListener('abort', abort, { once: true });
        const start = performance.now();
        const timer = mediaTimeout(timeoutMs, abort, hls && opening ? shared : undefined, remaining);
        opening = false;
        try {
          return await work(receiving, timer.progress);
        } finally {
          timer.cancel();
          remaining -= performance.now() - start;
          panelSignal.removeEventListener('abort', abort);
        }
      }, options.representative, target);
      try {
        return await samplePanelMedia(playback.url, hls, controller.signal, filter, request);
      } catch (error) {
        if (panelSignal.aborted) throw error;
        if (controller.signal.aborted) throw new SpeedTestError('timeout', '分片采样超时');
        // Native fallback may use a full decoder. Never expand its concurrency on idle.
        if (sourceType === 'native' || (error instanceof TypeError &&
            document.createElement('video').canPlayType('application/vnd.apple.mpegurl'))) {
          return media.probe(source.source, signal =>
            probeVideoElement(playback.url, 'native', timeoutMs, signal),
          options.representative, playback.url, false);
        }
        throw error;
      }
    });
    if (result.sampledOnly && options.panel.checksLeft && !options.panel.signal.aborted) {
      options.panel.candidates.set(options.key, {
        sample: result,
        verify: () => options.panel.media.verify(source.source, verify, playback.url),
      });
    }
    return result;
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
