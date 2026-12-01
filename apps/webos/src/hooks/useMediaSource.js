import { useEffect, useRef } from 'react';
import Hls, { XhrLoader } from 'hls.js';

import {
  DIRECT_VIDEO_EXTENSION_RE,
  getAuthSessionId,
  getAuthSessionReason,
  getServerUrl,
  getToken,
  isConfiguredServerUrl,
  isHlsPlaybackUrl,
  normalizeHlsRequestUrl,
  refreshAuthToken,
} from '../lib';

export {
  DIRECT_VIDEO_EXTENSION_RE,
  isHlsPlaybackUrl,
  normalizeHlsRequestUrl,
};

export function isAuthRequiredProxyUrl(value) {
  if (!value || !isConfiguredServerUrl(value)) return false;
  try {
    const base = typeof window !== 'undefined' && /^https?:/i.test(window.location.protocol)
      ? window.location.href
      : (getServerUrl() || 'https://localhost/');
    const parsed = new URL(value, base);
    const path = parsed.pathname.toLowerCase().replace(/^\/__moontvplus_proxy(?=\/)/, '');
    return /^\/api\/proxy\//i.test(path) || (path === '/api/proxy-m3u8' && parsed.searchParams.get('proxySegments') === 'true');
  } catch {
    return /\/api\/proxy\/|proxySegments=true/i.test(value);
  }
}

export function describeMediaError(video) {
  const code = Number(video?.error?.code || 0);
  const labels = {
    1: '播放中断',
    2: '网络错误',
    3: '解码失败',
    4: '格式或源不受支持',
  };
  return labels[code] ? `${labels[code]}（code ${code}）` : '';
}

export function useMediaSource(videoRef, url, setError, userAgent = '', fallbackUrl = '', onFatal, retryKey = 0, options = {}) {
  const { forceHls = false, isLive = false, nativeDirectUrl = '' } = options;
  const onFatalRef = useRef(onFatal);
  useEffect(() => {
    onFatalRef.current = onFatal;
  }, [onFatal]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !url) return undefined;
    let disposed = false;
    let hls = null;
    let attachId = 0;
    let removeNativeError = () => {};
    let fallbackAttempted = false;
    let nativeFallbackAttempted = false;
    let nativeDirectAttempted = false;
    let hlsProbeAttempted = false;
    const attemptedNativeUrls = new Set();
    const requestedUserAgent = String(userAgent || '').trim();
    const normalizedFallbackUrl = normalizeHlsRequestUrl(fallbackUrl);
    const normalizedNativeDirectUrl = normalizeHlsRequestUrl(nativeDirectUrl);
    const canUseHlsJs = Hls.isSupported();
    const canUseNativeHls = Boolean(video.canPlayType('application/vnd.apple.mpegurl') || video.canPlayType('application/x-mpegURL'));

    const resetMedia = () => {
      removeNativeError();
      removeNativeError = () => {};
      if (hls) hls.destroy();
      hls = null;
      while (video.firstChild) video.removeChild(video.firstChild);
      video.removeAttribute('src');
      video.load();
    };

    const attach = (rawTargetUrl, { usingFallback = false, mode = 'auto' } = {}) => {
      const targetUrl = normalizeHlsRequestUrl(rawTargetUrl);
      if (!targetUrl || disposed) return;
      const currentAttachId = ++attachId;
      const startedServer = getServerUrl();
      const startedSessionId = getAuthSessionId();
      resetMedia();
      setError('');

      const startPlayback = () => {
        if (disposed || currentAttachId !== attachId || !video.paused) return;
        video.autoplay = true;
        video.play?.().catch(() => {
          // 某些 Chromium/webOS 版本会在异步换源后拒绝 autoplay；播放器控件仍可手动开始。
        });
      };

      const reportFatal = (message) => {
        if (disposed || currentAttachId !== attachId) return;
        if (onFatalRef.current?.(message)) return;
        setError(message);
      };

      const tryNextFallback = ({ allowNativeOnCurrent = false, allowNativeDirect = false } = {}) => {
        if (disposed || currentAttachId !== attachId) return true;
        if (allowNativeDirect && !nativeFallbackAttempted && !isAuthRequiredProxyUrl(targetUrl)) {
          nativeFallbackAttempted = true;
          attach(targetUrl, { usingFallback, mode: 'native' });
          return true;
        }
        if (allowNativeOnCurrent && canUseNativeHls && !nativeFallbackAttempted) {
          if (!isAuthRequiredProxyUrl(targetUrl)) {
            nativeFallbackAttempted = true;
            attach(targetUrl, { usingFallback, mode: 'native-hls' });
            return true;
          }
          if (!usingFallback && fallbackUrl && !isAuthRequiredProxyUrl(fallbackUrl)) {
            nativeFallbackAttempted = true;
            fallbackAttempted = true;
            attach(fallbackUrl, { usingFallback: true, mode: 'native-hls' });
            return true;
          }
        }
        if (!usingFallback && !fallbackAttempted && fallbackUrl) {
          fallbackAttempted = true;
          attach(fallbackUrl, { usingFallback: true, mode: 'auto' });
          return true;
        }
        return false;
      };

      const targetIsHls = forceHls || isHlsPlaybackUrl(targetUrl);
      // LG webOS returns "maybe" for canPlayType('application/vnd.apple.mpegurl'),
      // but its native <video> pipeline cannot attach Bearer auth headers for
      // MoonTVPlus proxy routes and rejects non-standard M3U8s / extensionless
      // proxy URLs. Prefer HLS.js whenever MSE is supported, with native fallback.
      const resolvedMode = mode !== 'auto'
        ? mode
        : targetIsHls
          ? (canUseHlsJs ? 'hls' : canUseNativeHls ? 'native-hls' : 'native')
          : 'native';

      if (resolvedMode === 'native' || resolvedMode === 'native-hls') {
        // Native <video> cannot attach Bearer Authorization headers; never hand
        // an authenticated proxy URL to the native pipeline.
        if (isAuthRequiredProxyUrl(targetUrl)) {
          if (
            !usingFallback
            && !fallbackAttempted
            && normalizedFallbackUrl
            && !attemptedNativeUrls.has(normalizedFallbackUrl)
            && !isAuthRequiredProxyUrl(normalizedFallbackUrl)
          ) {
            fallbackAttempted = true;
            attach(normalizedFallbackUrl, { usingFallback: true, mode: 'auto' });
            return;
          }
          if (
            normalizedNativeDirectUrl
            && !nativeDirectAttempted
            && normalizedNativeDirectUrl !== targetUrl
            && !attemptedNativeUrls.has(normalizedNativeDirectUrl)
            && !isAuthRequiredProxyUrl(normalizedNativeDirectUrl)
          ) {
            nativeDirectAttempted = true;
            fallbackAttempted = true;
            nativeFallbackAttempted = true;
            const directIsHls = forceHls
              || ((targetIsHls || isHlsPlaybackUrl(normalizedNativeDirectUrl)) && !DIRECT_VIDEO_EXTENSION_RE.test(normalizedNativeDirectUrl));
            attach(normalizedNativeDirectUrl, {
              usingFallback: true,
              mode: directIsHls && canUseNativeHls ? 'native-hls' : 'native',
            });
            return;
          }
          reportFatal('当前设备不支持鉴权代理流播放，请切换其他线路');
          return;
        }
        attemptedNativeUrls.add(targetUrl);
        let nativeErrorHandled = false;
        const onNativeError = () => {
          if (disposed || currentAttachId !== attachId || nativeErrorHandled) return;
          nativeErrorHandled = true;
          const mediaErrorCode = Number(video.error?.code || 0);
          if (
            resolvedMode === 'native'
            && mediaErrorCode === 4
            && canUseHlsJs
            && !hlsProbeAttempted
            && !DIRECT_VIDEO_EXTENSION_RE.test(targetUrl)
          ) {
            hlsProbeAttempted = true;
            attach(targetUrl, { usingFallback, mode: 'hls' });
            return;
          }
          if (tryNextFallback()) return;
          const detail = describeMediaError(video);
          reportFatal(detail ? `当前线路无法播放（${detail}），请换源或重试` : '当前线路无法播放，请换源或重试');
        };
        video.addEventListener('error', onNativeError, { once: true });
        if (resolvedMode === 'native-hls') {
          const sourceEl = document.createElement('source');
          sourceEl.src = targetUrl;
          sourceEl.type = 'application/vnd.apple.mpegurl';
          sourceEl.addEventListener('error', onNativeError, { once: true });
          removeNativeError = () => {
            video.removeEventListener('error', onNativeError);
            sourceEl.removeEventListener('error', onNativeError);
          };
          video.autoplay = true;
          video.appendChild(sourceEl);
          video.load();
        } else {
          removeNativeError = () => video.removeEventListener('error', onNativeError);
          video.autoplay = true;
          video.src = targetUrl;
          video.load();
        }
        startPlayback();
        return;
      }

      try {
        let mediaErrorRecoveries = 0;
        let authRefreshAttempted = false;
        let networkRecoveries = 0;

        class ClientUrlLoader extends XhrLoader {
          load(context, config, callbacks) {
            context.url = normalizeHlsRequestUrl(context.url);
            super.load(context, config, callbacks);
          }
        }

        hls = new Hls({
          enableWorker: false,
          lowLatencyMode: false,
          maxBufferLength: isLive ? 20 : 30,
          maxMaxBufferLength: isLive ? 40 : 60,
          backBufferLength: isLive ? 10 : 15,
          manifestLoadingMaxRetry: 2,
          levelLoadingMaxRetry: 2,
          fragLoadingMaxRetry: 3,
          loader: ClientUrlLoader,
          xhrSetup: (xhr, requestUrl) => {
            if (!xhr.readyState) xhr.open('GET', requestUrl, true);
            const token = getToken();
            const isServerRequest = isConfiguredServerUrl(requestUrl);
            if (token && isServerRequest) {
              xhr.setRequestHeader('Authorization', `Bearer ${token}`);
            }
            if (requestedUserAgent && !isServerRequest) {
              try {
                xhr.setRequestHeader('User-Agent', requestedUserAgent);
              } catch {
                // 某些浏览器将 User-Agent 标记为受保护请求头，交给代理或原生层处理。
              }
            }
          },
        });
        hls.loadSource(targetUrl);
        hls.attachMedia(video);
        hls.once(Hls.Events.MANIFEST_PARSED, startPlayback);
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (disposed || currentAttachId !== attachId || !data?.fatal) return;
          const status = Number(data?.response?.code || 0);
          const failingUrl = data?.url || data?.context?.url || targetUrl;

          if (status === 401 && isConfiguredServerUrl(failingUrl) && !authRefreshAttempted) {
            authRefreshAttempted = true;
            const shouldAbortAfterRefreshFailure = () => {
              if (disposed || currentAttachId !== attachId) return true;
              if (getServerUrl() !== startedServer) return true;
              if (getAuthSessionId() !== startedSessionId) {
                if (Boolean(getToken())) return true;
                if (getAuthSessionReason() === 'logout') return true;
              }
              return false;
            };
            refreshAuthToken({ server: startedServer, sessionId: startedSessionId })
              .then((refreshed) => {
                if (refreshed) {
                  if (
                    disposed
                    || currentAttachId !== attachId
                    || getServerUrl() !== startedServer
                    || getAuthSessionId() !== startedSessionId
                  ) return;
                  if (hls) {
                    if (data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR) {
                      hls.loadSource(targetUrl);
                    } else {
                      hls.startLoad();
                    }
                    return;
                  }
                }
                if (shouldAbortAfterRefreshFailure()) return;
                if (!tryNextFallback()) {
                  reportFatal('登录状态已失效（401），请前往“我的”重新登录');
                }
              })
              .catch(() => {
                if (shouldAbortAfterRefreshFailure()) return;
                if (!tryNextFallback()) {
                  reportFatal('登录状态已失效（401），请前往“我的”重新登录');
                }
              });
            return;
          }

          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaErrorRecoveries < 2) {
            mediaErrorRecoveries += 1;
            if (mediaErrorRecoveries === 2) hls?.swapAudioCodec();
            hls?.recoverMediaError();
            return;
          }

          if (
            data.type === Hls.ErrorTypes.NETWORK_ERROR
            && data.details === Hls.ErrorDetails.FRAG_LOAD_ERROR
            && status === 0
            && networkRecoveries < 1
          ) {
            networkRecoveries += 1;
            hls?.startLoad();
            return;
          }

          if (data.details === Hls.ErrorDetails.MANIFEST_PARSING_ERROR) {
            if (tryNextFallback({ allowNativeDirect: true })) return;
          }

          const isCodecOrMediaFailure = data.type === Hls.ErrorTypes.MEDIA_ERROR
            || data.details === Hls.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR
            || data.details === Hls.ErrorDetails.BUFFER_ADD_CODEC_ERROR;
          if (isCodecOrMediaFailure && tryNextFallback({ allowNativeOnCurrent: true })) return;

          if (!usingFallback && !isAuthRequiredProxyUrl(targetUrl) && canUseNativeHls && !nativeFallbackAttempted) {
            if (tryNextFallback({ allowNativeOnCurrent: true })) return;
          }
          if (tryNextFallback()) return;
          if (tryNextFallback({ allowNativeOnCurrent: true })) return;

          const detail = status ? `HTTP ${status}` : data.details || data.type || '';
          reportFatal(detail ? `当前线路无法播放（${detail}），请换源或重试` : '当前线路无法播放，请换源或重试');
        });
      } catch (error) {
        if (!tryNextFallback({ allowNativeOnCurrent: true }) && !disposed) {
          reportFatal(error instanceof Error ? error.message : '当前线路无法播放，请换源或重试');
        }
      }
    };

    attach(url);
    return () => {
      disposed = true;
      attachId += 1;
      resetMedia();
    };
  }, [videoRef, url, setError, userAgent, fallbackUrl, retryKey, forceHls, isLive, nativeDirectUrl]);
}
