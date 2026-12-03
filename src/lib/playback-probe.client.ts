import { createAdFilteringHlsLoader } from './hls-ad-filter.client';

const PLAYBACK_PROBE_TIMEOUT_MS = 4000;

export async function withPlaybackProbeTimeout<T>(
  signal: AbortSignal,
  probe: (signal: AbortSignal) => Promise<T>,
  timeoutMs = PLAYBACK_PROBE_TIMEOUT_MS
): Promise<T | undefined> {
  if (signal.aborted) return;

  const controller = new AbortController();
  const abort = () => controller.abort();
  const cancelled = new Promise<undefined>((resolve) => {
    controller.signal.addEventListener('abort', () => resolve(undefined), {
      once: true,
    });
  });
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, timeoutMs);

  try {
    return await Promise.race([cancelled, probe(controller.signal)]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    abort();
  }
}

/** HLS 只检查播放列表，原生媒体读到元数据即通过。 */
export async function probePlaybackUrl(
  url: string,
  useHls: boolean,
  signal: AbortSignal,
  {
    adFilter,
    timeoutMs = PLAYBACK_PROBE_TIMEOUT_MS,
  }: { adFilter?: { source: string; code: string }; timeoutMs?: number } = {}
): Promise<boolean> {
  const Hls = useHls ? (await import('hls.js')).default : null;
  if (signal.aborted) return false;

  return new Promise((resolve) => {
    const loadPolicy = {
      default: {
        maxTimeToFirstByteMs: timeoutMs,
        maxLoadTimeMs: timeoutMs,
        timeoutRetry: null,
        errorRetry: null,
      },
    };
    const hls = Hls?.isSupported()
      ? new Hls({
          autoStartLoad: false,
          manifestLoadPolicy: loadPolicy,
          ...(adFilter && {
            loader: createAdFilteringHlsLoader(
              Hls,
              () => adFilter.source,
              () => adFilter.code
            ),
          }),
        })
      : null;
    const video = hls ? null : document.createElement('video');

    let settled = false;
    const finish = (available: boolean) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      hls?.destroy();
      if (video) {
        video.onloadedmetadata = null;
        video.onerror = null;
        video.removeAttribute('src');
        video.load();
      }
      resolve(available);
    };
    const onAbort = () => finish(false);
    signal.addEventListener('abort', onAbort, { once: true });

    try {
      if (hls && Hls) {
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (data.fatal) queueMicrotask(() => finish(false));
        });
        hls.on(Hls.Events.MANIFEST_LOADED, () => {
          queueMicrotask(() => finish(true));
        });
        hls.loadSource(url);
      } else if (video) {
        video.preload = 'metadata';
        video.onloadedmetadata = () => finish(true);
        video.onerror = () => finish(false);
        // 原生媒体不设置 crossOrigin，可读取未提供 CORS 许可的直链。
        video.src = url;
        video.load();
      }
    } catch {
      finish(false);
    }
  });
}
