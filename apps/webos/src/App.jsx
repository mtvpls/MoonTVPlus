import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls, { XhrLoader } from 'hls.js';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CirclePlay,
  Clock3,
  Heart,
  Home,
  Info,
  LayoutGrid,
  LoaderCircle,
  LockKeyhole,
  Maximize2,
  Menu,
  Minimize2,
  Pause,
  Play,
  Radio,
  Search,
  Settings,
  SlidersHorizontal,
  Tv,
  UserRound,
  Volume2,
  X,
} from 'lucide-react';

import { navigation } from './data';
import { acquireAuthImage, buildImageProxyUrl, buildServerUrl, deleteFavorite, ensurePageFocus, focusPageEntry, focusWithoutScroll, getServerUrl, getToken, getWebOSInfo, isAuthImageUrl, isConfiguredServerUrl, loadHomeRecommendations, loadLiveChannels, loadLiveSources, loadRemoteVideoSources, loadTvBrowseSections, loadUserLibrary, loadVideoDetail, login, logout, mediaKey, normalizeServerMediaUrl, peekCachedAuthImage, precheckLiveStream, probeServer, rankRemoteSources, refreshAuthToken, releaseAuthImage, resolvePlaybackUrl, saveFavorite, savePlayRecord, searchRemoteVideos, selectBestRemoteSource, setServerUrl, setToken, setupBackButton, setupRemoteKeys, setupSpatialNavigation, subscribeAuthToken } from './lib';
import { scrollWindowToTop } from './lib/platform';

const posterFallback = './logo.png';
const SEARCH_HISTORY_KEY = 'moontvplus.webos.search.history';

function readSearchHistory() {
  try {
    const values = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '[]');
    return Array.isArray(values) ? values.filter((value) => typeof value === 'string' && value.trim()).slice(0, 8) : [];
  } catch {
    return [];
  }
}

function rememberSearch(value) {
  const keyword = value.trim();
  if (!keyword) return;
  const next = [keyword, ...readSearchHistory().filter((item) => item !== keyword)].slice(0, 8);
  localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
}

function isPassthroughImageUrl(value, fallback) {
  if (!value) return true;
  if (value === fallback || value === posterFallback) return true;
  return /^(?:data:|blob:|\.?\/logo\.png)/i.test(value);
}

function useResolvedImage(rawSrc, fallback = posterFallback) {
  const src = typeof rawSrc === 'string' ? rawSrc.trim() : '';
  const [authNonce, setAuthNonce] = useState(0);
  const [state, setState] = useState(() => ({
    forSrc: '',
    phase: 'idle',
    resolvedSrc: '',
    authUrl: '',
  }));

  const serverRef = useRef(getServerUrl());
  const phaseRef = useRef('idle');

  const directPassthrough = isPassthroughImageUrl(src, fallback);
  const directAuthUrl = !directPassthrough && isAuthImageUrl(src) ? src : '';
  const fallbackProxyUrl = !directPassthrough && !directAuthUrl && getServerUrl()
    ? buildImageProxyUrl(src)
    : '';
  const cachedProxyBlob = !directPassthrough && !directAuthUrl && fallbackProxyUrl
    ? peekCachedAuthImage(fallbackProxyUrl)
    : '';

  const isCurrentState = state.forSrc === src;
  const activeAuthUrl = directAuthUrl
    || (cachedProxyBlob ? fallbackProxyUrl : '')
    || (isCurrentState && state.authUrl ? state.authUrl : '');

  useEffect(() => subscribeAuthToken((nextToken) => {
    const nextServer = getServerUrl();
    const serverChanged = nextServer !== serverRef.current;
    serverRef.current = nextServer;
    if (serverChanged) {
      setState({ forSrc: '', phase: 'idle', resolvedSrc: '', authUrl: '' });
      setAuthNonce((value) => value + 1);
      return;
    }
    if (nextToken && phaseRef.current === 'error') {
      setAuthNonce((value) => value + 1);
    }
  }), []);

  useEffect(() => {
    if (!activeAuthUrl || !isAuthImageUrl(activeAuthUrl)) {
      return undefined;
    }
    let active = true;
    let acquiredUrl = '';
    const tokenAtStart = getToken();
    const cached = peekCachedAuthImage(activeAuthUrl);
    setState({
      forSrc: src,
      phase: cached ? 'loaded' : 'proxy-loading',
      resolvedSrc: cached || '',
      authUrl: activeAuthUrl,
    });

    acquireAuthImage(activeAuthUrl)
      .then((blobUrl) => {
        if (!active) {
          releaseAuthImage(activeAuthUrl);
          return;
        }
        acquiredUrl = activeAuthUrl;
        setState({
          forSrc: src,
          phase: 'loaded',
          resolvedSrc: blobUrl,
          authUrl: activeAuthUrl,
        });
      })
      .catch(() => {
        if (!active) return;
        const latestToken = getToken();
        if (latestToken && latestToken !== tokenAtStart) {
          setAuthNonce((value) => value + 1);
          return;
        }
        setState({
          forSrc: src,
          phase: 'error',
          resolvedSrc: fallback,
          authUrl: activeAuthUrl,
        });
      });

    return () => {
      active = false;
      if (acquiredUrl) {
        releaseAuthImage(acquiredUrl);
        acquiredUrl = '';
      }
    };
  }, [src, activeAuthUrl, fallback, authNonce]);

  let displaySrc = '';
  let phase = 'idle';
  if (!src) {
    displaySrc = fallback;
    phase = fallback ? 'fallback' : 'empty';
  } else if (directPassthrough) {
    displaySrc = src;
    phase = 'loaded';
  } else if (activeAuthUrl) {
    if (isCurrentState && state.authUrl === activeAuthUrl && state.phase === 'loaded' && state.resolvedSrc) {
      displaySrc = state.resolvedSrc;
      phase = 'loaded';
    } else if (isCurrentState && state.authUrl === activeAuthUrl && (state.phase === 'error' || state.phase === 'decode-error')) {
      displaySrc = fallback;
      phase = state.phase;
    } else {
      const peeked = peekCachedAuthImage(activeAuthUrl);
      displaySrc = peeked || '';
      phase = peeked ? 'loaded' : 'proxy-loading';
    }
  } else if (isCurrentState && (state.phase === 'error' || state.phase === 'decode-error')) {
    displaySrc = fallback;
    phase = state.phase;
  } else {
    displaySrc = src;
    phase = 'direct';
  }

  phaseRef.current = phase;

  const onError = useCallback((event) => {
    const failedAttrSrc = event?.currentTarget?.getAttribute?.('src') || '';
    if (failedAttrSrc && displaySrc && failedAttrSrc !== displaySrc) return;
    if (!src || directPassthrough) return;
    if (phase === 'direct') {
      const proxyUrl = getServerUrl() ? buildImageProxyUrl(src) : '';
      if (proxyUrl && proxyUrl !== src && isAuthImageUrl(proxyUrl)) {
        setState({
          forSrc: src,
          phase: 'proxy-loading',
          resolvedSrc: '',
          authUrl: proxyUrl,
        });
        return;
      }
    }
    if (phase !== 'error' && phase !== 'decode-error' && displaySrc !== fallback) {
      setState({
        forSrc: src,
        phase: activeAuthUrl ? 'decode-error' : 'error',
        resolvedSrc: fallback,
        authUrl: activeAuthUrl,
      });
    }
  }, [src, directPassthrough, phase, displaySrc, fallback, activeAuthUrl]);

  return {
    src: displaySrc,
    status: phase,
    onError: phase === 'error' || phase === 'decode-error' || directPassthrough ? undefined : onError,
  };
}

function CoverImage({ src, fallback = posterFallback, className = '', alt = '' }) {
  const { src: resolvedSrc, onError } = useResolvedImage(src, fallback);
  return (
    <img
      src={resolvedSrc || undefined}
      alt={alt}
      className={className}
      referrerPolicy="no-referrer"
      style={resolvedSrc ? undefined : { visibility: 'hidden' }}
      onError={onError}
    />
  );
}

function Icon({ name, size = 22 }) {
  const icons = { Search, Home, Tv, Radio, UserRound, Settings, Menu, Heart, Info, Play, Pause, X, ChevronLeft, ChevronRight, ChevronDown, ArrowLeft, LockKeyhole, Maximize2, Minimize2, Volume2, SlidersHorizontal, LayoutGrid, CirclePlay, Clock3, Check };
  const Component = icons[name] || CirclePlay;
  return <Component size={size} strokeWidth={1.8} aria-hidden="true" />;
}

function formatTime(value) {
  const total = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function buildItemFocusSelector(id) {
  if (id === undefined || id === null || id === '') return '';
  const escaped = String(id).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `[data-tv-item-id="${escaped}"]`;
}

function findFirstByPriority(selectors, root = document) {
  if (!root || typeof root.querySelectorAll !== 'function') return null;
  for (const selector of selectors) {
    if (!selector) continue;
    const matches = root.querySelectorAll(selector);
    for (const candidate of matches) {
      if (candidate instanceof HTMLElement && !candidate.disabled) {
        return candidate;
      }
    }
  }
  return null;
}

const DIRECT_VIDEO_EXTENSION_RE = /\.(?:mp4|m4v|mkv|webm|mov|avi|flv|ogv|ogg)(?:\?|$)/i;

function normalizeHlsRequestUrl(value) {
  return normalizeServerMediaUrl(value);
}

function isHlsPlaybackUrl(value) {
  if (!value) return false;
  try {
    const base = typeof window !== 'undefined' && /^https?:/i.test(window.location.protocol)
      ? window.location.href
      : (getServerUrl() || 'https://localhost/');
    const parsed = new URL(value, base);
    const path = parsed.pathname.toLowerCase().replace(/^\/__moontvplus_proxy(?=\/)/, '');
    if (/\.m3u8?$|^\/api\/(?:proxy-m3u8|proxy\/m3u8|proxy\/vod\/m3u8)$|\/m3u8$/.test(path)) {
      return true;
    }
    if (DIRECT_VIDEO_EXTENSION_RE.test(path)) return false;
    return /\.m3u8?(?:\?|$|&)/i.test(parsed.search);
  } catch {
    return /\.m3u8?(?:\?|$)|\/api\/(?:proxy-m3u8|proxy\/m3u8|proxy\/vod\/m3u8)(?:\?|$)|\/m3u8(?:\?|$)/i.test(value);
  }
}

function isAuthRequiredProxyUrl(value) {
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

function describeMediaError(video) {
  const code = Number(video?.error?.code || 0);
  const labels = {
    1: '播放中断',
    2: '网络错误',
    3: '解码失败',
    4: '格式或源不受支持',
  };
  return labels[code] ? `${labels[code]}（code ${code}）` : '';
}

function useMediaSource(videoRef, url, setError, userAgent = '', fallbackUrl = '', onFatal, retryKey = 0, options = {}) {
  const { forceHls = false, isLive = false } = options;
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
    let hlsProbeAttempted = false;
    const requestedUserAgent = String(userAgent || '').trim();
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
            refreshAuthToken()
              .then((refreshed) => {
                if (disposed || currentAttachId !== attachId) return;
                if (refreshed && hls) {
                  if (data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR) {
                    hls.loadSource(targetUrl);
                  } else {
                    hls.startLoad();
                  }
                  return;
                }
                if (!tryNextFallback()) {
                  reportFatal('登录状态已失效（401），请前往“我的”重新登录');
                }
              })
              .catch(() => {
                if (disposed || currentAttachId !== attachId) return;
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
  }, [videoRef, url, setError, userAgent, fallbackUrl, retryKey, forceHls, isLive]);
}

function Poster({ item, active = false, onClick, onFocus, focusId, wide = false, showProgress = false }) {
  const subtitleText = [item.episode, item.remaining].filter(Boolean).join(' · ');
  return (
    <button
      type="button"
      className={`poster-card tv-focusable ${active ? 'is-active' : ''} ${wide ? 'is-wide' : ''}`}
      data-tv-item-id={focusId ?? item.id}
      onClick={onClick}
      onFocus={onFocus}
      aria-label={`${item.title}，${item.meta}`}
    >
      <div className="poster-art-wrap">
        <CoverImage src={item.poster} fallback={posterFallback} alt="" className="poster-art" />
        {showProgress && <span className="progress-track"><span style={{ width: `${Math.round(item.progress * 100)}%` }} /></span>}
      </div>
      <span className="poster-title">{item.title}</span>
      {showProgress && subtitleText && <span className="poster-subtitle">{subtitleText}</span>}
    </button>
  );
}

function TopNav({ active, onNavigate }) {
  const configured = Boolean(getServerUrl());
  const handleTopbarFocus = () => {
    if (active === 'home' && typeof window !== 'undefined' && window.scrollY > 0) {
      scrollWindowToTop({ smooth: true });
    }
  };
  return (
    <header className="topbar" onFocus={handleTopbarFocus}>
      <button type="button" className="brand-button tv-focusable" onClick={() => onNavigate('home')} aria-label="回到首页">
      <span className="brand-wordmark">MoonTV+</span>
      </button>
      <nav className="main-nav" data-tv-focus-row="horizontal" aria-label="主导航">
        {navigation.map((item) => (
          <button key={item.key} type="button" className={`nav-item tv-focusable ${active === item.key ? 'is-current' : ''}`} onClick={() => onNavigate(item.key)}>
            {item.key === 'search' && <Icon name="Search" size={20} />}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
      <div className="topbar-status"><span className="status-dot" />{configured ? '服务器已配置' : '未配置服务器'}</div>
    </header>
  );
}

function PrimaryButton({ children, icon = 'Play', onClick, secondary = false }) {
  return <button type="button" className={`primary-action tv-focusable ${secondary ? 'is-secondary' : ''}`} onClick={onClick}><Icon name={icon} size={21} /><span>{children}</span></button>;
}

function Hero({ item, onPlay, onDetail }) {
  const resumeText = [item.episode, item.remaining].filter(Boolean).join(' · ');
  const handleHeroFocus = () => {
    if (typeof window !== 'undefined' && window.scrollY > 0) {
      scrollWindowToTop({ smooth: true });
    }
  };
  return (
    <section className="hero" aria-label="精选内容" onFocus={handleHeroFocus}>
      <CoverImage className="hero-image" src={item.hero || item.poster} fallback={posterFallback} alt="" />
      <div className="hero-overlay" />
      <div className="hero-copy">
        <span className="eyebrow">MoonTVPlus 推荐</span>
        <h1>{item.title}</h1>
        {item.meta && <p className="hero-meta">{item.meta}</p>}
        {item.description && <p className="hero-description">{item.description}</p>}
        <div className="hero-actions" data-tv-focus-row="horizontal">
          <PrimaryButton onClick={() => onPlay(item)}>继续观看</PrimaryButton>
          <PrimaryButton icon="Info" secondary onClick={() => onDetail(item)}>详情</PrimaryButton>
        </div>
        {resumeText && <p className="resume-line"><Icon name="Clock3" size={17} />{resumeText}</p>}
      </div>
    </section>
  );
}

function Shelf({ title, items, selectedId, onSelect, onPreview, showProgress = false, action }) {
  return (
    <section className="shelf">
      <div className="section-heading">
        <h2>{title}</h2>
        {action && <button type="button" className="text-action tv-focusable" onClick={action.onClick}>{action.label}<Icon name="ChevronRight" size={18} /></button>}
      </div>
      <div className="poster-row" data-tv-focus-row="horizontal">
        {items.map((item) => (
          <Poster
            key={item.id}
            item={item}
            focusId={item.id}
            active={selectedId === item.id}
            onClick={() => onSelect(item)}
            onFocus={onPreview ? () => onPreview(item) : undefined}
            showProgress={showProgress}
          />
        ))}
      </div>
    </section>
  );
}

function HomePage({ recommendations, library, selected, onPreview, onOpen, onPlay, onNavigate, loading, error, restoreItemId }) {
  const previewTimerRef = useRef(null);
  const wasLoadingRef = useRef(loading);
  const restoreSelector = buildItemFocusSelector(restoreItemId);

  const schedulePreview = useCallback((item) => {
    if (!item || !onPreview) return;
    window.clearTimeout(previewTimerRef.current);
    previewTimerRef.current = window.setTimeout(() => {
      onPreview(item);
    }, 200);
  }, [onPreview]);

  useEffect(() => () => window.clearTimeout(previewTimerRef.current), []);

  useEffect(() => {
    const finishedLoading = wasLoadingRef.current && !loading;
    wasLoadingRef.current = loading;
    if (loading) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (finishedLoading && active instanceof HTMLElement && active.closest('.topbar')) {
        active.blur();
      }
      ensurePageFocus('home', restoreSelector);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [loading, recommendations, library, restoreSelector]);

  const continueItems = library?.recordItems?.filter((item) => item.origin !== 'live').slice(0, 20) || [];
  const favoriteItems = library?.favoriteItems?.filter((item) => item.origin !== 'live').slice(0, 20) || [];
  const allItems = [
    ...continueItems,
    ...favoriteItems,
    ...(recommendations.movies || []),
    ...(recommendations.series || []),
    ...(recommendations.anime || []),
    ...(recommendations.variety || []),
    ...(recommendations.shortDrama || []),
    ...(recommendations.upcoming || []),
  ];
  const current = allItems.find((item) => item.id === selected?.id) || allItems[0];
  if (loading) {
    return <div className="page-shell"><div className="browse-loading"><LoaderCircle className="spin" size={30} /><span>正在读取 MoonTVPlus 首页…</span></div></div>;
  }
  if (!current) {
    return <div className="page-shell"><div className="empty-state"><Icon name="Home" size={40} /><p>{error || '首页暂无内容，请先在“我的”中配置服务器并登录'}</p><button type="button" className="text-action tv-focusable" onClick={() => onNavigate('my')}>打开连接设置<Icon name="ChevronRight" size={18} /></button></div></div>;
  }
  const more = allItems.filter((item) => item.id !== current.id);
  return (
    <div className="home-page">
      <Hero item={current} onPlay={(item) => onPlay(item, Number(item.index || item.episodeNumber || 1))} onDetail={onOpen} />
      <div className="home-content">
        {continueItems.length > 0 && <Shelf title="继续观看" items={continueItems} selectedId={current.id} onSelect={(item) => onPlay(item, Number(item.index || item.episodeNumber || 1))} onPreview={schedulePreview} showProgress action={{ label: '查看全部', onClick: () => onNavigate('my') }} />}
        {favoriteItems.length > 0 && <Shelf title="我的收藏" items={favoriteItems} selectedId={current.id} onSelect={onOpen} onPreview={schedulePreview} action={{ label: '查看全部', onClick: () => onNavigate('my') }} />}
        <Shelf title="热门电影" items={recommendations.movies || []} selectedId={current.id} onSelect={onOpen} onPreview={schedulePreview} action={{ label: '查看全部', onClick: () => onNavigate('movies') }} />
        <Shelf title="热门剧集" items={recommendations.series || []} selectedId={current.id} onSelect={onOpen} onPreview={schedulePreview} action={{ label: '查看全部', onClick: () => onNavigate('series') }} />
        <Shelf title="新番放送" items={recommendations.anime || []} selectedId={current.id} onSelect={onOpen} onPreview={schedulePreview} action={{ label: '查看全部', onClick: () => onNavigate('anime') }} />
        <Shelf title="热门综艺" items={recommendations.variety || []} selectedId={current.id} onSelect={onOpen} onPreview={schedulePreview} action={{ label: '查看全部', onClick: () => onNavigate('variety') }} />
        {recommendations.shortDrama?.length > 0 && <Shelf title="热播短剧" items={recommendations.shortDrama} selectedId={current.id} onSelect={onOpen} onPreview={schedulePreview} />}
        {recommendations.upcoming?.length > 0 && <Shelf title="即将上映" items={recommendations.upcoming} selectedId={current.id} onSelect={onOpen} onPreview={schedulePreview} />}
        {more.length === 0 && <div className="empty-state"><p>暂无更多推荐内容</p></div>}
      </div>
    </div>
  );
}

const browseKindMeta = {
  movie: { label: '电影' },
  series: { label: '剧集' },
  anime: { label: '动漫' },
  variety: { label: '综艺' },
};

function BrowsePage({ page, kind, onOpen, restoreItemId }) {
  const kindMeta = browseKindMeta[kind];
  const remote = Boolean(getServerUrl());
  const [sections, setSections] = useState([]);
  const [status, setStatus] = useState({ loading: remote, error: '' });
  const wasLoadingRef = useRef(remote);
  const restoreSelector = buildItemFocusSelector(restoreItemId);

  useEffect(() => {
    if (!remote) {
      setSections([]);
      setStatus({ loading: false, error: '' });
      return undefined;
    }
    let cancelled = false;
    setStatus({ loading: true, error: '' });
    loadTvBrowseSections(kind)
      .then((items) => { if (!cancelled) setSections(items); })
      .catch((error) => { if (!cancelled) setStatus({ loading: false, error: error instanceof Error ? error.message : '获取内容失败' }); })
      .finally(() => { if (!cancelled) setStatus((value) => ({ ...value, loading: false })); });
    return () => { cancelled = true; };
  }, [remote, kind]);

  useEffect(() => {
    const finishedLoading = wasLoadingRef.current && !status.loading;
    wasLoadingRef.current = status.loading;
    if (status.loading) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (finishedLoading && active instanceof HTMLElement && active.closest('.topbar')) {
        active.blur();
      }
      ensurePageFocus(page, restoreSelector);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [status.loading, sections, page, restoreSelector]);

  return (
    <div className="browse-page page-shell">
      <div className="page-heading"><div><span className="eyebrow">MoonTVPlus 推荐</span><h1>{kindMeta.label}</h1></div></div>
      {status.error && <div className="inline-error"><Icon name="Info" size={19} />{status.error}</div>}
      {status.loading && remote && <div className="browse-loading"><LoaderCircle className="spin" size={30} /><span>正在读取 MoonTVPlus 内容…</span></div>}
      {!status.loading && !status.error && sections.map((section) => <Shelf key={section.title} title={section.title} items={section.items} selectedId={null} onSelect={onOpen} />)}
      {!status.loading && !status.error && !sections.length && <div className="empty-state"><Icon name="LayoutGrid" size={40} /><p>{remote ? `暂无${kindMeta.label}内容` : '请先在“我的”中配置 MoonTVPlus 服务器'}</p></div>}
    </div>
  );
}

function SearchPage({ onOpen, onNavigate, restoreItemId, cache, onCacheChange }) {
  const remote = Boolean(getServerUrl());
  const [query, setQuery] = useState(cache?.query || '');
  const [submitted, setSubmitted] = useState(remote ? (cache?.submitted || '') : '');
  const [remoteResults, setRemoteResults] = useState(remote && cache?.submitted ? (cache.results || []) : []);
  const [remoteState, setRemoteState] = useState({
    status: remote && cache?.submitted && cache?.results?.length ? 'success' : 'idle',
    message: '',
  });
  const [suggestions, setSuggestions] = useState(readSearchHistory);
  const results = remote ? remoteResults : [];
  const restoreSelector = buildItemFocusSelector(restoreItemId);
  const skipCachedFetchRef = useRef(Boolean(remote && cache?.submitted && cache?.results?.length));

  useEffect(() => {
    if (!submitted || !remote) return undefined;
    if (skipCachedFetchRef.current && submitted === cache?.submitted) {
      skipCachedFetchRef.current = false;
      return undefined;
    }
    let cancelled = false;
    setRemoteResults([]);
    setRemoteState({ status: 'loading', message: '' });
    searchRemoteVideos(submitted)
      .then((items) => {
        if (cancelled) return;
        setRemoteResults(items);
        setRemoteState({ status: 'success', message: '' });
        onCacheChange?.({ query: submitted, submitted, results: items });
      })
      .catch((error) => {
        if (cancelled) return;
        setRemoteState({ status: 'error', message: error instanceof Error ? error.message : '搜索失败' });
      });
    return () => { cancelled = true; };
  }, [submitted, remote]);

  useEffect(() => {
    if (remoteState.status !== 'success' && remoteState.status !== 'error') return undefined;
    const frame = window.requestAnimationFrame(() => {
      ensurePageFocus('search', restoreSelector);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [remoteState.status, results.length, restoreSelector]);

  const resetSearch = () => {
    setQuery('');
    setSubmitted('');
    setRemoteResults([]);
    setRemoteState({ status: 'idle', message: '' });
    onCacheChange?.({ query: '', submitted: '', results: [] });
  };
  return (
    <div className="search-page page-shell">
      <div className="page-heading"><div><span className="eyebrow">订阅源聚合搜索</span><h1>搜索</h1></div></div>
      <form className="search-form" onSubmit={(event) => { event.preventDefault(); const keyword = query.trim(); rememberSearch(keyword); setSuggestions(readSearchHistory()); setSubmitted(keyword); }}>
        <Search size={26} aria-hidden="true" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索电影、剧集、动漫、综艺或演员" aria-label="搜索影片" autoComplete="off" /><button type="submit" className="search-submit tv-focusable">搜索</button>
      </form>
      {!submitted && remote && suggestions.length > 0 && <div className="suggestions"><span>最近搜索</span>{suggestions.map((item) => <button key={item} type="button" className="suggestion tv-focusable" onClick={() => { setQuery(item); setSubmitted(item); }}>{item}</button>)}</div>}
      {submitted && <div className="search-results"><div className="section-heading"><h2>“{submitted}”的结果</h2><span>{remoteState.status === 'loading' ? '正在搜索…' : `${results.length} 部影片`}</span></div>{!remote ? <div className="empty-state"><Icon name="Settings" size={40} /><p>请先在“我的”中配置 MoonTVPlus 服务器</p><button type="button" className="text-action tv-focusable" onClick={() => onNavigate('my')}>打开连接设置<Icon name="ChevronRight" size={18} /></button></div> : remoteState.status === 'error' ? <div className="empty-state"><Icon name="Info" size={40} /><p>{remoteState.message || '搜索失败'}</p><button type="button" className="text-action tv-focusable" onClick={() => setSubmitted(submitted)}>重试</button></div> : results.length ? <div className="browse-grid">{results.map((item) => <Poster key={item.id} item={item} focusId={item.id} onClick={() => onOpen(item)} />)}</div> : remoteState.status === 'loading' ? <div className="empty-state"><LoaderCircle className="spin" size={40} /><p>正在查询订阅源…</p></div> : <div className="empty-state"><Icon name="Search" size={40} /><p>没有找到匹配内容</p><button type="button" className="text-action tv-focusable" onClick={resetSearch}>重新搜索</button></div>}</div>}
    </div>
  );
}

function DetailPage({ item, library, onBack, onPlay, onLibraryChanged }) {
  const [detail, setDetail] = useState(item);
  const [sources, setSources] = useState(item.remote ? [item] : []);
  const [episode, setEpisode] = useState(item.remote ? 1 : 6);
  const [episodePage, setEpisodePage] = useState(0);
  const [episodeReversed, setEpisodeReversed] = useState(false);
  const [favoriteState, setFavoriteState] = useState({ status: 'idle', message: '' });

  const findLibraryFavorite = (candidate) => {
    const exactKey = mediaKey(candidate);
    if (exactKey && library?.favorites?.[exactKey]) return { key: exactKey, value: library.favorites[exactKey] };
    const match = Object.entries(library?.favorites || {}).find(([, favorite]) => {
      const sameTitle = String(favorite.title || '').trim() === String(candidate.title || '').trim();
      const sameYear = !favorite.year || !candidate.year || String(favorite.year) === String(candidate.year);
      return sameTitle && sameYear;
    });
    return match ? { key: match[0], value: match[1] } : null;
  };

  const findLibraryRecord = (candidate) => {
    const exactKey = mediaKey(candidate);
    if (exactKey && library?.records?.[exactKey]) return library.records[exactKey];
    return Object.values(library?.records || {}).find((record) => {
      const sameTitle = String(record.title || '').trim() === String(candidate.title || '').trim();
      const sameYear = !record.year || !candidate.year || String(record.year) === String(candidate.year);
      return sameTitle && sameYear && record.origin !== 'live';
    }) || null;
  };

  useEffect(() => {
    let cancelled = false;
    setDetail(item);
    setEpisode(findLibraryRecord(item)?.index || (item.remote ? 1 : 6));
    setEpisodePage(0);
    setEpisodeReversed(false);
    setSources(item.remote ? [item] : []);
    if (!item.remote) return undefined;

    (async () => {
      try {
        const candidates = await loadRemoteVideoSources(item);
        if (cancelled) return;
        const rankedCandidates = rankRemoteSources(candidates);
        setSources(rankedCandidates);
        const best = selectBestRemoteSource(rankedCandidates) || item;
        let selected = best;
        // 搜索结果中的 Emby/私人影库项目可能没有播放地址，进入详情时补全一次。
        try {
          selected = await loadVideoDetail(best.source, best.remoteId || best.id, best.title || item.title);
          selected = { ...best, ...selected, weight: best.weight ?? selected.weight };
        } catch {
          // 保留搜索结果，用户仍可在弹窗里切换其他线路。
        }
        if (cancelled) return;
        const record = findLibraryRecord(selected);
        const progress = record?.total_time ? Math.min(1, Number(record.play_time || 0) / Number(record.total_time)) : 0;
        setDetail({ ...selected, kind: item.kindKnown === false ? selected.kind : item.kind || selected.kind, progress, play_time: Number(record?.play_time || 0), total_time: Number(record?.total_time || 0), total_episodes: record?.total_episodes || selected.total_episodes });
        setEpisode(record?.index || 1);
      } catch (error) {
        // 保留当前影片详情，播放器页仍可使用当前线路播放。
      }
    })();
    return () => { cancelled = true; };
  }, [item.id]);

  const favorite = findLibraryFavorite(detail);
  const isFavorited = Boolean(favorite);
  const toggleFavorite = async () => {
    if (!getToken()) {
      setFavoriteState({ status: 'error', message: '请先在“我的”中登录后再收藏' });
      return;
    }
    setFavoriteState({ status: 'loading', message: '' });
    try {
      if (favorite) await deleteFavorite({ ...detail, libraryKey: favorite.key });
      else await saveFavorite(detail);
      await onLibraryChanged?.();
      setFavoriteState({ status: 'success', message: favorite ? '已取消收藏' : '已加入收藏' });
    } catch (error) {
      setFavoriteState({ status: 'error', message: error instanceof Error ? error.message : '收藏操作失败' });
    }
  };

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => ensurePageFocus('detail'));
    return () => window.cancelAnimationFrame(frame);
  }, [detail, episodePage, episodeReversed]);

  const episodeCount = detail.remote && detail.episodes?.length ? detail.episodes.length : detail.kind === 'movie' ? 1 : 12;
  const episodes = Array.from({ length: episodeCount }, (_, index) => index + 1);
  const episodePageSize = 20;
  const orderedEpisodes = episodeReversed ? [...episodes].reverse() : episodes;
  const episodePageCount = Math.max(1, Math.ceil(orderedEpisodes.length / episodePageSize));
  const visibleEpisodes = orderedEpisodes.slice(episodePage * episodePageSize, (episodePage + 1) * episodePageSize);
  const episodeTitles = Array.isArray(detail.episodes_titles) ? detail.episodes_titles : [];
  const contentLabel = browseKindMeta[detail.kind]?.label || '剧集';
  const episodeUnit = detail.kind === 'variety' ? '期' : '集';
  const displayMeta = detail.kind === 'variety' ? String(detail.meta || '').replace(/(\d+)集/g, '$1期') : detail.meta;

  return (
    <div className="detail-page">
      <button type="button" className="back-link tv-focusable" onClick={onBack}><Icon name="ArrowLeft" size={20} />返回</button>
      <CoverImage className="detail-backdrop" src={detail.hero || detail.poster} fallback={posterFallback} alt="" />
      <div className="detail-overlay" />
      <div className="detail-copy"><span className="eyebrow">详情</span><h1>{detail.title}</h1><p className="hero-meta">{displayMeta}</p><p className="detail-description">{detail.description}</p><div className="hero-actions" data-tv-focus-row="horizontal"><PrimaryButton onClick={() => onPlay({ ...detail, sourceOptions: sources }, episode)}>{findLibraryRecord(detail) ? `继续第 ${episode} ${episodeUnit}` : '立即播放'}</PrimaryButton><PrimaryButton icon="Heart" secondary onClick={toggleFavorite}>{isFavorited ? '已收藏' : '加入收藏'}</PrimaryButton></div>{favoriteState.message && <p className={`detail-action-note is-${favoriteState.status}`}>{favoriteState.message}</p>}</div>
      <div className="episode-panel"><div className="section-heading"><h2>{detail.kind === 'movie' ? '影片信息' : `${contentLabel}选集`}</h2><span>{detail.kind === 'movie' ? '电影' : `${episodes.length} ${episodeUnit}`}</span></div>{detail.kind === 'movie' ? <p className="episode-note">进入播放页后可选择播放线路。</p> : <><div className="episode-tools"><button type="button" className="text-action tv-focusable" onClick={() => { setEpisodeReversed((value) => !value); setEpisodePage(0); }}>{episodeReversed ? '正序' : '倒序'}</button>{episodePageCount > 1 && <div className="episode-pager"><button type="button" className="text-action tv-focusable" disabled={episodePage === 0} onClick={() => setEpisodePage((value) => Math.max(0, value - 1))}><Icon name="ChevronLeft" size={17} /></button><span>{episodePage + 1} / {episodePageCount}</span><button type="button" className="text-action tv-focusable" disabled={episodePage >= episodePageCount - 1} onClick={() => setEpisodePage((value) => Math.min(episodePageCount - 1, value + 1))}><Icon name="ChevronRight" size={17} /></button></div>}</div><div className="episode-grid" data-tv-focus-row="horizontal">{visibleEpisodes.map((number) => <button key={number} type="button" className={`episode-button tv-focusable ${episode === number ? 'is-selected' : ''}`} onClick={() => { setEpisode(number); onPlay({ ...detail, sourceOptions: sources }, number); }}>第 {number} {episodeUnit}{episodeTitles[number - 1] && <small>{episodeTitles[number - 1]}</small>}</button>)}</div></>}</div>
    </div>
  );
}

function PlayerPage({ item, episode = 1, onBack, onProgressSaved, onEpisodeChange, registerBackHandler }) {
  const [activeItem, setActiveItem] = useState(item);
  const [playing, setPlaying] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [progress, setProgress] = useState((Number(item.progress) || 0) * 100);
  const [timeInfo, setTimeInfo] = useState({ currentTime: Number(item.play_time) || 0, duration: Number(item.total_time) || 0 });
  const [seekToast, setSeekToast] = useState('');
  const [mediaError, setMediaError] = useState('');
  const [resolvedSource, setResolvedSource] = useState({ original: '', url: '' });
  const [sourceOpen, setSourceOpen] = useState(false);
  const [episodeOpen, setEpisodeOpen] = useState(false);
  const [nextEpisodeCountdown, setNextEpisodeCountdown] = useState(null);
  const [routeState, setRouteState] = useState({ status: 'idle', message: '' });
  const videoRef = useRef(null);
  const timerRef = useRef(null);
  const attemptedSourcesRef = useRef(new Set());
  const switchingSourceRef = useRef(false);
  const activeItemRef = useRef(item);
  const lastItemRef = useRef(item);
  const episodeRef = useRef(episode);
  const progressRef = useRef({ seconds: Number(item.play_time) || 0, duration: Number(item.total_time) || 0 });
  const resumeAppliedRef = useRef(false);
  const lastSavedAtRef = useRef(0);
  const controlsTimerRef = useRef(null);
  const toastTimerRef = useRef(null);
  const seekRepeatRef = useRef({ dir: 0, time: 0, count: 0 });
  const prevModalRef = useRef(null);
  const prevCountdownActiveRef = useRef(false);
  const saveProgressRef = useRef(null);
  const lastEpisodeRef = useRef(episode);
  const remoteActionsRef = useRef(null);
  const backActionRef = useRef(null);
  const sourceOptions = activeItem.remote && Array.isArray(activeItem.sourceOptions)
    ? activeItem.sourceOptions
    : activeItem.remote
      ? [activeItem]
      : [];
  const sourceIdentity = (source) => `${source.source}:${source.remoteId || source.id}`;
  const hasPlayableEpisode = (source) => Boolean(source?.episodes?.[episode - 1]);
  const hasEpisode = Boolean(activeItem.remote && activeItem.episodes?.[episode - 1]);
  const sourceUrl = hasEpisode ? activeItem.episodes[episode - 1] : '';
  const playbackUrl = resolvedSource.original === sourceUrl ? resolvedSource.url : '';
  const sourceLabel = activeItem.source_name || activeItem.source || '当前线路';
  const episodeUnit = activeItem.kind === 'variety' ? '期' : '集';
  const episodeCount = Math.max(0, Number(activeItem.episodes?.length || activeItem.total_episodes) || 0);
  const isHlsSource = isHlsPlaybackUrl(playbackUrl);
  const alreadyProxied = /\/api\/proxy(?:-m3u8|\/vod|\/m3u8)/i.test(playbackUrl);
  const vodSourceProxyUrl = activeItem.remote && getServerUrl() && activeItem.proxyMode && activeItem.source && isHlsSource && !alreadyProxied
    ? buildServerUrl(`/api/proxy/vod/m3u8?url=${encodeURIComponent(playbackUrl)}&source=${encodeURIComponent(activeItem.source)}`)
    : '';
  const directPlayProxyUrl = activeItem.remote && getServerUrl() && isHlsSource && !alreadyProxied
    ? buildServerUrl(`/api/proxy-m3u8?url=${encodeURIComponent(playbackUrl)}&source=directplay&proxySegments=true`)
    : '';
  const effectivePlaybackUrl = vodSourceProxyUrl || playbackUrl;
  const fallbackPlaybackUrl = vodSourceProxyUrl ? (directPlayProxyUrl || playbackUrl) : directPlayProxyUrl;

  useEffect(() => {
    activeItemRef.current = activeItem;
    episodeRef.current = episode;
  }, [activeItem, episode]);

  useEffect(() => {
    const isNewItem = lastItemRef.current !== item;
    const startingItem = isNewItem ? item : activeItemRef.current;
    lastItemRef.current = item;
    if (isNewItem) {
      attemptedSourcesRef.current.clear();
      switchingSourceRef.current = false;
      setActiveItem(item);
      setPlaying(false);
      setMediaError('');
      setProgress((Number(item.progress) || 0) * 100);
      const initialSeconds = Number(item.play_time) || 0;
      const initialDuration = Number(item.total_time) || 0;
      progressRef.current = { seconds: initialSeconds, duration: initialDuration };
      setTimeInfo({ currentTime: initialSeconds, duration: initialDuration });
      resumeAppliedRef.current = false;
    }
    setRouteState({ status: 'idle', message: '' });
    if (!startingItem.remote || startingItem.episodes?.[episode - 1]) return undefined;
    let cancelled = false;
    setRouteState({ status: 'loading', message: '正在选择默认线路…' });
    (async () => {
      try {
        const candidates = startingItem.sourceOptions?.length ? startingItem.sourceOptions : await loadRemoteVideoSources(startingItem);
        const ranked = rankRemoteSources([...candidates, startingItem].filter((candidate, index, all) =>
          all.findIndex((other) => sourceIdentity(other) === sourceIdentity(candidate)) === index));
        let playable = null;
        const options = [...ranked];
        for (const candidate of ranked) {
          let resolved = candidate;
          if (!hasPlayableEpisode(resolved) && candidate.source) {
            try {
              const loaded = await loadVideoDetail(candidate.source, candidate.remoteId || candidate.id, candidate.title || startingItem.title);
              resolved = { ...candidate, ...loaded, kind: startingItem.kindKnown === false ? loaded.kind : startingItem.kind || candidate.kind || loaded.kind, weight: candidate.weight ?? loaded.weight };
            } catch {
              // 继续尝试下一条线路；失败线路仍保留在换源列表中。
            }
          }
          if (cancelled) return;
          const optionIndex = options.findIndex((option) => sourceIdentity(option) === sourceIdentity(candidate));
          options[optionIndex] = resolved;
          if (hasPlayableEpisode(resolved)) {
            playable = resolved;
            break;
          }
        }
        if (cancelled) return;
        setActiveItem({ ...(playable || startingItem), sourceOptions: options });
        setRouteState(playable
          ? { status: 'success', message: `当前线路：${playable.source_name || playable.source || '可用线路'}` }
          : { status: 'error', message: `第 ${episode} ${startingItem.kind === 'variety' ? '期' : '集'}没有可用播放地址，请切换线路` });
      } catch (error) {
        if (!cancelled) setRouteState({ status: 'error', message: error instanceof Error ? error.message : '默认线路获取失败' });
      }
    })();
    return () => { cancelled = true; };
  }, [item, episode]);

  useEffect(() => {
    if (lastEpisodeRef.current === episode) return;
    lastEpisodeRef.current = episode;
    setPlaying(false);
    setProgress(0);
    setTimeInfo({ currentTime: 0, duration: 0 });
    progressRef.current = { seconds: 0, duration: 0 };
    resumeAppliedRef.current = false;
  }, [episode]);

  const showSeekToast = (text) => {
    setSeekToast(text);
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setSeekToast(''), 1500);
  };

  useEffect(() => () => window.clearTimeout(toastTimerRef.current), []);

  const wakeControls = () => {
    setControlsVisible(true);
    window.clearTimeout(controlsTimerRef.current);
    controlsTimerRef.current = playing
      ? window.setTimeout(() => setControlsVisible(false), 5000)
      : null;
  };

  useEffect(() => {
    setControlsVisible(true);
    window.clearTimeout(controlsTimerRef.current);
    controlsTimerRef.current = playing
      ? window.setTimeout(() => setControlsVisible(false), 5000)
      : null;
    return () => window.clearTimeout(controlsTimerRef.current);
  }, [playing, sourceUrl, episode]);

  useEffect(() => {
    if (controlsVisible) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest('.player-topbar, .player-controls, .player-center')) {
      active.blur();
    }
  }, [controlsVisible]);

  useEffect(() => {
    const active = nextEpisodeCountdown !== null;
    const justOpened = active && !prevCountdownActiveRef.current;
    const justClosed = !active && prevCountdownActiveRef.current;
    prevCountdownActiveRef.current = active;
    if (justOpened) {
      setControlsVisible(true);
      const frame = window.requestAnimationFrame(() => {
        const button = document.querySelector('.next-episode-card button');
        if (button instanceof HTMLElement) focusWithoutScroll(button);
      });
      return () => window.cancelAnimationFrame(frame);
    }
    if (justClosed) {
      const frame = window.requestAnimationFrame(() => ensurePageFocus('player'));
      return () => window.cancelAnimationFrame(frame);
    }
    return undefined;
  }, [nextEpisodeCountdown !== null]);

  useEffect(() => {
    if (nextEpisodeCountdown === null) return undefined;
    if (nextEpisodeCountdown <= 0) {
      if (episode < episodeCount) onEpisodeChange?.(episode + 1);
      setNextEpisodeCountdown(null);
      return undefined;
    }
    const timer = window.setTimeout(() => setNextEpisodeCountdown((value) => (value === null ? null : value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [nextEpisodeCountdown, episode, episodeCount, onEpisodeChange]);

  useEffect(() => {
    const currentModal = sourceOpen ? 'source' : episodeOpen ? 'episode' : null;
    const previousModal = prevModalRef.current;
    prevModalRef.current = currentModal;
    if (currentModal) {
      const frame = window.requestAnimationFrame(() => {
        const selectors = currentModal === 'source'
          ? ['.modal-scrim .source-option.is-selected', '.modal-scrim .source-option', '.modal-scrim .modal-close']
          : ['.modal-scrim .episode-button.is-selected', '.modal-scrim .episode-button', '.modal-scrim .modal-close'];
        const target = findFirstByPriority(selectors);
        if (target) {
          focusWithoutScroll(target);
          target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        }
      });
      return () => window.cancelAnimationFrame(frame);
    }
    if (previousModal) {
      wakeControls();
      const frame = window.requestAnimationFrame(() => {
        const triggerSelectors = previousModal === 'source'
          ? ['.player-source-trigger', '.player-play-toggle', '.player-progress-bar']
          : ['.player-episode-trigger', '.player-play-toggle', '.player-progress-bar'];
        const trigger = findFirstByPriority(triggerSelectors);
        if (trigger) {
          focusWithoutScroll(trigger);
        } else {
          ensurePageFocus('player');
        }
      });
      return () => window.cancelAnimationFrame(frame);
    }
    return undefined;
  }, [sourceOpen, episodeOpen]);

  saveProgressRef.current = async (force = false) => {
    const currentItem = activeItemRef.current;
    const video = videoRef.current;
    const seconds = Number(video?.currentTime ?? progressRef.current.seconds) || 0;
    const duration = Number(video?.duration ?? progressRef.current.duration) || 0;
    if (!currentItem?.remote || !getToken() || duration <= 0 || seconds <= 0) return;
    const now = Date.now();
    if (!force && now - lastSavedAtRef.current < 10000) return;
    try {
      const record = await savePlayRecord(currentItem, episodeRef.current, seconds, duration);
      lastSavedAtRef.current = now;
      onProgressSaved?.(currentItem, record);
    } catch {
      // 播放记录失败不应打断当前播放；下一个保存时机继续尝试。
    }
  };

  useEffect(() => {
    if (!playing) return undefined;
    timerRef.current = window.setInterval(() => { void saveProgressRef.current?.(); }, 15000);
    return () => window.clearInterval(timerRef.current);
  }, [playing]);

  useEffect(() => {
    const save = () => { void saveProgressRef.current?.(true); };
    const onVisibilityChange = () => { if (document.visibilityState === 'hidden') save(); };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', save);
    return () => {
      save();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', save);
    };
  }, []);

  const chooseSource = async (candidate, { automatic = false } = {}) => {
    if (!automatic) attemptedSourcesRef.current.delete(sourceIdentity(candidate));
    setRouteState({ status: 'loading', message: `正在切换到：${candidate.source_name || candidate.source || '线路'}…` });
    let next = candidate;
    if (!hasPlayableEpisode(candidate)) {
      try {
        const loaded = await loadVideoDetail(candidate.source, candidate.remoteId || candidate.id, candidate.title || activeItem.title);
        next = { ...candidate, ...loaded, kind: activeItem.kindKnown === false ? loaded.kind : activeItem.kind || candidate.kind || loaded.kind, weight: candidate.weight ?? loaded.weight };
        if (!hasPlayableEpisode(next)) {
          setRouteState({ status: 'error', message: `该线路没有第 ${episode} ${episodeUnit}的播放地址` });
          return false;
        }
      } catch (error) {
        setRouteState({ status: 'error', message: error instanceof Error ? error.message : '线路详情获取失败' });
        return false;
      }
    }
    const nextOptions = sourceOptions.map((source) => sourceIdentity(source) === sourceIdentity(candidate) ? next : source);
    setActiveItem({ ...next, sourceOptions: nextOptions });
    setPlaying(false);
    setMediaError('');
    setProgress(0);
    setTimeInfo({ currentTime: 0, duration: 0 });
    progressRef.current = { seconds: 0, duration: 0 };
    resumeAppliedRef.current = false;
    setSourceOpen(false);
    setRouteState({ status: 'success', message: `当前线路：${next.source_name || next.source || '可用线路'}` });
    return true;
  };

  const handlePlaybackFailure = (message) => {
    if (switchingSourceRef.current) return true;
    if (!activeItem.remote || sourceOptions.length < 2) return false;

    const currentKey = sourceIdentity(activeItem);
    attemptedSourcesRef.current.add(currentKey);
    const next = rankRemoteSources(sourceOptions).find((candidate) => {
      const key = sourceIdentity(candidate);
      return key !== currentKey && !attemptedSourcesRef.current.has(key);
    });
    if (!next) {
      setRouteState({ status: 'error', message: '所有候选线路均无法播放，请手动选择线路' });
      setMediaError(message || '当前线路无法播放，请返回播放器切换线路');
      return false;
    }

    const nextKey = sourceIdentity(next);
    attemptedSourcesRef.current.add(nextKey);
    switchingSourceRef.current = true;
    setMediaError('');
    setRouteState({ status: 'loading', message: `当前线路不可用，正在尝试：${next.source_name || next.source || '下一条线路'}…` });
    chooseSource(next, { automatic: true }).then((success) => {
      switchingSourceRef.current = false;
      if (!success) handlePlaybackFailure('线路详情获取失败，请继续尝试其他线路');
    }).catch(() => {
      switchingSourceRef.current = false;
      handlePlaybackFailure('线路切换失败，请继续尝试其他线路');
    });
    return true;
  };

  const handlePlaybackFailureRef = useRef(handlePlaybackFailure);
  handlePlaybackFailureRef.current = handlePlaybackFailure;

  useEffect(() => {
    if (!sourceUrl) {
      setResolvedSource({ original: '', url: '' });
      return undefined;
    }
    let cancelled = false;
    resolvePlaybackUrl(sourceUrl)
      .then((url) => { if (!cancelled) setResolvedSource({ original: sourceUrl, url }); })
      .catch((error) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : '播放地址解析失败';
        if (!handlePlaybackFailureRef.current?.(message)) setMediaError(message);
      });
    return () => { cancelled = true; };
  }, [sourceUrl]);

  useMediaSource(videoRef, effectivePlaybackUrl, setMediaError, '', fallbackPlaybackUrl, handlePlaybackFailure, 0, { forceHls: isHlsSource });

  const togglePlayback = () => {
    if (activeItem.remote && !effectivePlaybackUrl) return;
    if (videoRef.current) {
      if (videoRef.current.paused) videoRef.current.play().catch(() => setMediaError('当前线路无法自动播放，请使用播放器控件重试')); else videoRef.current.pause();
      return;
    }
    setPlaying((value) => !value);
  };
  const seekBy = (baseSeconds, { accelerate = false, showToast = true } = {}) => {
    const dir = baseSeconds >= 0 ? 1 : -1;
    let delta = baseSeconds;
    if (accelerate) {
      const now = Date.now();
      const prev = seekRepeatRef.current;
      if (prev.dir === dir && now - prev.time <= 450) {
        const nextCount = prev.count + 1;
        seekRepeatRef.current = { dir, time: now, count: nextCount };
        delta = dir * (nextCount >= 2 ? 30 : Math.abs(baseSeconds));
      } else {
        seekRepeatRef.current = { dir, time: now, count: 1 };
      }
    }
    const video = videoRef.current;
    if (video && Number.isFinite(video.duration) && video.duration > 0) {
      const nextTime = Math.max(0, Math.min(video.duration, (video.currentTime || 0) + delta));
      video.currentTime = nextTime;
      progressRef.current = { seconds: nextTime, duration: video.duration };
      setProgress((nextTime / video.duration) * 100);
      setTimeInfo({ currentTime: nextTime, duration: video.duration });
      if (showToast) {
        const label = delta >= 0 ? `快进 +${Math.abs(delta)}秒` : `后退 -${Math.abs(delta)}秒`;
        showSeekToast(`${label} · ${formatTime(nextTime)} / ${formatTime(video.duration)}`);
      }
      return;
    }
    setProgress((value) => Math.max(0, Math.min(100, value + delta / 2)));
    if (showToast) {
      showSeekToast(delta >= 0 ? `快进 +${Math.abs(delta)}秒` : `后退 -${Math.abs(delta)}秒`);
    }
  };

  backActionRef.current = () => {
    if (sourceOpen) {
      setSourceOpen(false);
      return true;
    }
    if (episodeOpen) {
      setEpisodeOpen(false);
      return true;
    }
    if (nextEpisodeCountdown !== null) {
      setNextEpisodeCountdown(null);
      return true;
    }
    if (controlsVisible && playing) {
      window.clearTimeout(controlsTimerRef.current);
      setControlsVisible(false);
      return true;
    }
    onBack?.();
    return true;
  };

  useEffect(() => {
    if (!registerBackHandler) return undefined;
    return registerBackHandler(() => backActionRef.current?.() ?? false);
  }, [registerBackHandler]);

  const focusPlayerTarget = (selectors) => {
    window.requestAnimationFrame(() => {
      const target = findFirstByPriority(selectors);
      if (target) focusWithoutScroll(target);
    });
  };

  const ensurePlayerControlFocus = (selectors) => {
    const active = document.activeElement;
    const hasControlFocus = controlsVisible
      && active instanceof HTMLElement
      && Boolean(active.closest('.player-controls, .player-topbar'));
    if (!hasControlFocus) {
      focusPlayerTarget(selectors);
    }
  };

  remoteActionsRef.current = {
    onConfirm: () => {
      if (sourceOpen || episodeOpen) return false;
      if (!controlsVisible) {
        wakeControls();
        focusPlayerTarget(['.player-play-toggle', '.player-progress-bar', '.player-control']);
        return true;
      }
      wakeControls();
      return false;
    },
    onArrow: (direction) => {
      if (sourceOpen || episodeOpen) return false;
      const active = document.activeElement;
      const activeIsBody = !(active instanceof HTMLElement) || active === document.body || active === document.documentElement;
      if (controlsVisible && (direction === 'left' || direction === 'right') && (activeIsBody || active.classList.contains('player-progress-bar'))) {
        seekBy(direction === 'left' ? -10 : 10, { accelerate: true, showToast: true });
        wakeControls();
        if (activeIsBody) {
          focusPlayerTarget(['.player-progress-bar', '.player-play-toggle']);
        }
        return true;
      }
      if (!controlsVisible) {
        if (direction === 'left' || direction === 'right') {
          seekBy(direction === 'left' ? -10 : 10, { accelerate: true, showToast: true });
          wakeControls();
          focusPlayerTarget(['.player-progress-bar', '.player-play-toggle']);
          return true;
        }
        if (direction === 'up' || direction === 'down') {
          wakeControls();
          focusPlayerTarget(direction === 'down'
            ? ['.player-progress-bar', '.player-play-toggle', '.player-control']
            : ['.player-play-toggle', '.player-progress-bar', '.player-control']);
          return true;
        }
      }
      wakeControls();
      return false;
    },
    onPlay: () => {
      if (sourceOpen || episodeOpen) return false;
      if (activeItem.remote && !effectivePlaybackUrl) return true;
      if (videoRef.current) {
        if (videoRef.current.paused) {
          videoRef.current.play().catch(() => setMediaError('当前线路无法自动播放，请使用播放器控件重试'));
        }
      } else {
        setPlaying(true);
      }
      wakeControls();
      ensurePlayerControlFocus(['.player-play-toggle', '.player-progress-bar', '.player-control']);
      showSeekToast('播放');
      return true;
    },
    onPause: () => {
      if (sourceOpen || episodeOpen) return false;
      if (videoRef.current) videoRef.current.pause();
      else setPlaying(false);
      wakeControls();
      ensurePlayerControlFocus(['.player-play-toggle', '.player-progress-bar', '.player-control']);
      showSeekToast('已暂停');
      return true;
    },
    onPlayPause: () => {
      if (sourceOpen || episodeOpen) return false;
      const willPlay = videoRef.current ? videoRef.current.paused : !playing;
      togglePlayback();
      wakeControls();
      ensurePlayerControlFocus(['.player-play-toggle', '.player-progress-bar', '.player-control']);
      showSeekToast(willPlay ? '播放' : '已暂停');
      return true;
    },
    onRewind: () => {
      if (sourceOpen || episodeOpen) return false;
      seekBy(-15, { accelerate: false, showToast: true });
      wakeControls();
      ensurePlayerControlFocus(['.player-progress-bar', '.player-play-toggle', '.player-control']);
      return true;
    },
    onFastForward: () => {
      if (sourceOpen || episodeOpen) return false;
      seekBy(15, { accelerate: false, showToast: true });
      wakeControls();
      ensurePlayerControlFocus(['.player-progress-bar', '.player-play-toggle', '.player-control']);
      return true;
    },
    onStop: () => {
      if (sourceOpen || episodeOpen) return false;
      onBack?.();
      return true;
    },
  };

  useEffect(() => setupRemoteKeys({
    onConfirm: (event) => remoteActionsRef.current?.onConfirm(event) === true,
    onArrow: (direction, event) => remoteActionsRef.current?.onArrow(direction, event) === true,
    onPlay: (event) => remoteActionsRef.current?.onPlay(event) === true,
    onPause: (event) => remoteActionsRef.current?.onPause(event) === true,
    onPlayPause: (event) => remoteActionsRef.current?.onPlayPause(event) === true,
    onRewind: (event) => remoteActionsRef.current?.onRewind(event) === true,
    onFastForward: (event) => remoteActionsRef.current?.onFastForward(event) === true,
    onStop: (event) => remoteActionsRef.current?.onStop(event) === true,
  }), []);

  const clampedProgress = Math.max(0, Math.min(100, Number.isFinite(progress) ? progress : 0));
  const playerBackdrop = useResolvedImage(activeItem.hero || activeItem.poster, posterFallback);
  const playerPoster = useResolvedImage(activeItem.poster, '');

  return (
    <div className={`player-page ${controlsVisible ? '' : 'controls-hidden'}`} data-tv-focus-scope="active" data-tv-player-root="true" onPointerMove={wakeControls} onPointerDown={wakeControls}>
      {!playing && <div className="player-backdrop" style={playerBackdrop.src ? { backgroundImage: `url("${playerBackdrop.src}")` } : undefined} />}
      {!playing && <div className="player-shade" />}
      <div className="player-topbar"><button type="button" className="player-back tv-focusable" onClick={onBack}><Icon name="ArrowLeft" /> <span>{activeItem.title}</span></button><div className="player-top-actions">{sourceOptions.length > 0 && <button type="button" className="player-source-trigger tv-focusable" onClick={() => setSourceOpen(true)}>线路：{sourceLabel}<Icon name="ChevronDown" size={18} /></button>}<span>{activeItem.kind === 'movie' ? '电影' : `第 ${episode} ${episodeUnit}`}</span></div></div>
      {sourceUrl ? <video ref={videoRef} className="player-video" poster={playerPoster.src || undefined} playsInline autoPlay preload="auto" onCanPlay={(event) => { const media = event.currentTarget; if (media.paused) media.play().catch(() => {}); }} onLoadedMetadata={(event) => { const media = event.currentTarget; const duration = Number.isFinite(media.duration) ? media.duration : 0; const savedSeconds = Number(activeItem.play_time) || 0; if (!resumeAppliedRef.current && savedSeconds > 0 && Number.isFinite(media.duration) && media.duration > savedSeconds + 2) { media.currentTime = savedSeconds; resumeAppliedRef.current = true; } const current = Number(media.currentTime) || 0; progressRef.current = { seconds: current, duration }; setTimeInfo({ currentTime: current, duration }); if (duration > 0) setProgress((current / duration) * 100); }} onPlay={() => { setPlaying(true); setMediaError(''); setNextEpisodeCountdown(null); }} onPause={() => { setPlaying(false); void saveProgressRef.current?.(true); }} onEnded={() => { void saveProgressRef.current?.(true); if (activeItem.kind !== 'movie' && episode < episodeCount) setNextEpisodeCountdown(5); }} onTimeUpdate={(event) => { const media = event.currentTarget; const duration = Number.isFinite(media.duration) ? media.duration : 0; const seconds = Number(media.currentTime) || 0; progressRef.current = { seconds, duration }; setTimeInfo({ currentTime: seconds, duration }); if (duration) setProgress((seconds / duration) * 100); }} /> : activeItem.remote ? <div className="player-center" aria-label={routeState.status === 'loading' ? '正在获取播放地址' : '暂无播放地址'}>{routeState.status === 'loading' ? <LoaderCircle className="spin" size={42} /> : <Icon name="Info" size={42} />}</div> : <button type="button" className="player-center tv-focusable" onClick={togglePlayback} aria-label={playing ? '暂停' : '播放'}><Icon name={playing ? 'Pause' : 'Play'} size={44} /></button>}
      {seekToast && <div className="player-seek-toast" role="status" aria-live="polite">{seekToast}</div>}
      {mediaError && <div className="player-error" role="alert"><Icon name="Info" size={20} />{mediaError}</div>}
      {nextEpisodeCountdown !== null && <div className="next-episode-card"><span>下一集将在 {nextEpisodeCountdown} 秒后播放</span><div><button type="button" className="tv-focusable" onClick={() => { setNextEpisodeCountdown(null); onEpisodeChange?.(episode + 1); }}>立即播放</button><button type="button" className="tv-focusable" onClick={() => setNextEpisodeCountdown(null)}>取消</button></div></div>}
      <div className="player-controls" data-tv-player-control="true">
        <button
          type="button"
          role="slider"
          className="player-progress-bar tv-focusable"
          aria-label="播放进度"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(clampedProgress)}
          onClick={togglePlayback}
        >
          <span className="player-progress">
            <span style={{ width: `${clampedProgress}%` }} />
            <span className="player-progress-thumb" style={{ left: `${clampedProgress}%` }} />
          </span>
        </button>
        <div className="player-control-row" data-tv-focus-row="horizontal">
          <button type="button" className="player-control player-play-toggle tv-focusable" onClick={togglePlayback} disabled={activeItem.remote && !effectivePlaybackUrl}><Icon name={playing ? 'Pause' : 'Play'} /><span>{playing ? '暂停' : '播放'}</span></button>
          <button type="button" className="player-control tv-focusable" onClick={() => { seekBy(-10, { showToast: true }); wakeControls(); }}><Icon name="ChevronLeft" /><span>后退 10 秒</span></button>
          <button type="button" className="player-control tv-focusable" onClick={() => { seekBy(10, { showToast: true }); wakeControls(); }}><Icon name="ChevronRight" /><span>前进 10 秒</span></button>
          <span className="player-time">{formatTime(timeInfo.currentTime)} / {formatTime(timeInfo.duration)}</span>
          <span className="player-spacer" />
          <button type="button" className="player-control player-episode-trigger tv-focusable" onClick={() => setEpisodeOpen(true)} disabled={!episodeCount}><Icon name="LayoutGrid" /><span>选集</span></button>
          <button type="button" className="player-control tv-focusable" onClick={() => { if (videoRef.current) { videoRef.current.muted = !videoRef.current.muted; showSeekToast(videoRef.current.muted ? '已静音' : '已恢复音量'); } }}><Icon name="Volume2" /><span>音量</span></button>
        </div>
      </div>
      {routeState.message && <div className={`player-route-note is-${routeState.status}`} aria-live="polite"><span className="status-dot" />{routeState.message}</div>}
      {episodeOpen && <div className="modal-scrim" role="dialog" aria-modal="true" aria-label="选择剧集"><div className="source-modal"><button type="button" className="modal-close tv-focusable" onClick={() => setEpisodeOpen(false)}><Icon name="X" /></button><span className="eyebrow">{activeItem.kind === 'movie' ? '影片' : '选集'}</span><h2>选择{activeItem.kind === 'movie' ? '影片' : episodeUnit}</h2><div className="episode-modal-grid">{Array.from({ length: episodeCount }, (_, index) => index + 1).map((number) => <button key={number} type="button" className={`episode-button tv-focusable ${episode === number ? 'is-selected' : ''}`} onClick={() => { onEpisodeChange?.(number); setEpisodeOpen(false); }}>第 {number} {episodeUnit}</button>)}</div></div></div>}
      {sourceOpen && <div className="modal-scrim" role="dialog" aria-modal="true" aria-label="选择播放源"><div className="source-modal"><button type="button" className="modal-close tv-focusable" onClick={() => setSourceOpen(false)}><Icon name="X" /></button><span className="eyebrow">播放源</span><h2>选择线路</h2><p className="source-modal-note">默认线路沿用 web 端的源权重排序，也可以手动切换。</p>{sourceOptions.map((source) => { const selected = sourceIdentity(source) === sourceIdentity(activeItem); const count = source.episodes?.length || 0; return <button key={sourceIdentity(source)} type="button" className={`source-option tv-focusable ${selected ? 'is-selected' : ''}`} onClick={() => chooseSource(source)} disabled={routeState.status === 'loading'}><span><strong>{source.source_name || source.source || '未知线路'}</strong><small>{count ? `${count} ${episodeUnit} · 已有播放地址` : '需要进入详情解析播放地址'}{source.weight ? ` · 权重 ${source.weight}` : ''}</small></span>{selected && <Icon name="Check" size={20} />}</button>; })}</div></div>}
    </div>
  );
}

const LIVE_LAST_KEY = 'moontvplus.webos.live.last';

function readLastLiveChannel() {
  try {
    const value = JSON.parse(localStorage.getItem(LIVE_LAST_KEY) || 'null');
    return value && value.source && value.id ? value : null;
  } catch {
    return null;
  }
}

function liveLibraryKey(source, id) {
  return `live_${source}+live_${id}`;
}

function toLiveLibraryItem(channel, sourceInfo) {
  const source = channel?.source || sourceInfo?.key || '';
  const id = String(channel?.id || channel?.title || '');
  return {
    remote: true,
    origin: 'live',
    kind: 'live',
    source,
    remoteId: id,
    libraryKey: liveLibraryKey(source, id),
    title: channel?.title || '未命名频道',
    source_name: sourceInfo?.name || source,
    poster: channel?.logo || '',
    cover: channel?.logo || '',
    episodes: [],
    total_episodes: 1,
  };
}

function LivePage({ onBack, library, onLibraryChanged, registerBackHandler }) {
  const remote = Boolean(getServerUrl());
  const [sources, setSources] = useState([]);
  const [source, setSource] = useState('');
  const [channels, setChannels] = useState([]);
  const [channel, setChannel] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [status, setStatus] = useState({ loading: remote, error: '' });
  const [liveError, setLiveError] = useState('');
  const [query, setQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('全部');
  const [visibleCount, setVisibleCount] = useState(120);
  const [retryKey, setRetryKey] = useState(0);
  const [liveStreamType, setLiveStreamType] = useState({ url: '', type: 'unknown' });
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [liveControlsVisible, setLiveControlsVisible] = useState(true);
  const [showFullscreenChannels, setShowFullscreenChannels] = useState(false);
  const [liveSourceOpen, setLiveSourceOpen] = useState(false);
  const [channelOsd, setChannelOsd] = useState(null);
  const liveVideoRef = useRef(null);
  const liveStageRef = useRef(null);
  const pendingChannelRef = useRef(null);
  const liveControlsTimerRef = useRef(null);
  const channelOsdTimerRef = useRef(null);
  const wasLoadingRef = useRef(remote);
  const hadChannelsRef = useRef(false);
  const prevLiveSourceOpenRef = useRef(false);
  const prevFullscreenRef = useRef(false);
  const remoteActionsRef = useRef(null);
  const backActionRef = useRef(null);

  useEffect(() => () => window.clearTimeout(channelOsdTimerRef.current), []);

  useEffect(() => {
    if (!remote) return undefined;
    let cancelled = false;
    setStatus({ loading: true, error: '' });
    loadLiveSources()
      .then((items) => {
        if (cancelled) return;
        setSources(items);
        let last = null;
        try { last = JSON.parse(localStorage.getItem(LIVE_LAST_KEY) || 'null'); } catch { last = null; }
        setSource(last?.source && items.some((item) => item.key === last.source) ? last.source : items[0]?.key || '');
      })
      .catch((error) => !cancelled && setStatus({ loading: false, error: error instanceof Error ? error.message : '获取直播源失败' }))
      .finally(() => !cancelled && setStatus((value) => ({ ...value, loading: false })));
    return () => { cancelled = true; };
  }, [remote]);

  useEffect(() => {
    if (!remote || !source) return undefined;
    let cancelled = false;
    setStatus({ loading: true, error: '' });
    loadLiveChannels(source)
      .then((items) => {
        if (cancelled) return;
        setChannels(items);
        setSelectedGroup('全部');
        setQuery('');
        setVisibleCount(120);
        const pending = pendingChannelRef.current;
        const last = readLastLiveChannel();
        const restored = pending
          ? items.find((item) => String(item.id) === String(pending.id))
          : last?.source === source
            ? items.find((item) => String(item.id) === String(last.id))
            : null;
        pendingChannelRef.current = null;
        setChannel(restored || null);
        setPlaying(Boolean(restored));
      })
      .catch((error) => !cancelled && setStatus({ loading: false, error: error instanceof Error ? error.message : '获取频道列表失败' }))
      .finally(() => !cancelled && setStatus((value) => ({ ...value, loading: false })));
    return () => { cancelled = true; };
  }, [remote, source]);

  useEffect(() => {
    const finishedLoading = wasLoadingRef.current && !status.loading;
    const channelsJustArrived = !hadChannelsRef.current && channels.length > 0;
    wasLoadingRef.current = status.loading;
    hadChannelsRef.current = channels.length > 0;
    if (status.loading || isFullscreen || liveSourceOpen) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if ((finishedLoading || channelsJustArrived) && channels.length > 0 && active instanceof HTMLElement && active.closest('.topbar, .live-stage-controls')) {
        active.blur();
      }
      ensurePageFocus('live');
    });
    return () => window.cancelAnimationFrame(frame);
  }, [status.loading, channels.length, isFullscreen, liveSourceOpen]);

  useEffect(() => {
    const onFullscreenChange = () => {
      const active = document.fullscreenElement === liveStageRef.current || Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (!active) setShowFullscreenChannels(false);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    const wasOpen = prevLiveSourceOpenRef.current;
    prevLiveSourceOpenRef.current = liveSourceOpen;
    if (liveSourceOpen) {
      const frame = window.requestAnimationFrame(() => {
        const target = findFirstByPriority(['.modal-scrim .source-option.is-selected', '.modal-scrim .source-option', '.modal-scrim .modal-close']);
        if (target) {
          focusWithoutScroll(target);
          target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        }
      });
      return () => window.cancelAnimationFrame(frame);
    }
    if (wasOpen) {
      const frame = window.requestAnimationFrame(() => {
        const trigger = document.querySelector('.live-source-trigger');
        if (trigger instanceof HTMLElement && !trigger.disabled) {
          focusWithoutScroll(trigger);
        } else {
          ensurePageFocus('live');
        }
      });
      return () => window.cancelAnimationFrame(frame);
    }
    return undefined;
  }, [liveSourceOpen]);

  useEffect(() => {
    const wasFullscreen = prevFullscreenRef.current;
    prevFullscreenRef.current = isFullscreen;
    if (isFullscreen && !wasFullscreen) {
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
      return undefined;
    }
    if (!isFullscreen && wasFullscreen) {
      const frame = window.requestAnimationFrame(() => {
        const trigger = document.querySelector('.live-fullscreen-button');
        if (trigger instanceof HTMLElement) {
          focusWithoutScroll(trigger);
        } else {
          ensurePageFocus('live');
        }
      });
      return () => window.cancelAnimationFrame(frame);
    }
    return undefined;
  }, [isFullscreen]);

  useEffect(() => {
    if (!isFullscreen || !showFullscreenChannels) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const target = findFirstByPriority([
        '.live-fullscreen-channel-panel .fullscreen-channel.is-selected',
        '.live-fullscreen-channel-panel .fullscreen-channel',
        '.live-fullscreen-channel-panel .modal-close',
      ]);
      if (target) {
        focusWithoutScroll(target);
        target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isFullscreen, showFullscreenChannels]);

  useEffect(() => {
    if (!isFullscreen || liveControlsVisible) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest('.live-stage-controls')) {
      active.blur();
    }
  }, [isFullscreen, liveControlsVisible]);

  const groups = useMemo(() => ['全部', ...Array.from(new Set(channels.map((item) => item.group || item.subtitle || '其他')))], [channels]);
  const filteredChannels = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return channels.filter((item) => {
      const group = item.group || item.subtitle || '其他';
      const matchesGroup = selectedGroup === '全部' || group === selectedGroup;
      const matchesQuery = !keyword || String(item.title || '').toLowerCase().includes(keyword) || String(group).toLowerCase().includes(keyword);
      return matchesGroup && matchesQuery;
    });
  }, [channels, query, selectedGroup]);
  const visibleChannels = filteredChannels.slice(0, visibleCount);
  const currentChannelGroup = channel?.group || channel?.subtitle || '其他';
  const fullscreenGroupChannels = useMemo(() => {
    const sameGroup = channels.filter((item) => (item.group || item.subtitle || '其他') === currentChannelGroup);
    return sameGroup.length ? sameGroup : channels;
  }, [channels, currentChannelGroup]);
  const selectedSource = sources.find((item) => item.key === source);
  const channelUserAgent = channel?.userAgent || channel?.user_agent || channel?.ua || channel?.['User-Agent'] || channel?.['user-agent'] || '';
  const sourceUserAgent = selectedSource?.userAgent || selectedSource?.user_agent || selectedSource?.ua || selectedSource?.['User-Agent'] || selectedSource?.['user-agent'] || '';
  const liveUserAgent = channelUserAgent || sourceUserAgent;
  const channelUrl = channel?.url || '';
  const urlLooksHls = isHlsPlaybackUrl(channelUrl);
  const urlLooksDirectVideo = DIRECT_VIDEO_EXTENSION_RE.test(channelUrl);

  useEffect(() => {
    if (!channelUrl || !remote || !source || urlLooksHls || urlLooksDirectVideo) {
      setLiveStreamType({ url: channelUrl, type: urlLooksHls ? 'm3u8' : 'native' });
      return undefined;
    }
    let cancelled = false;
    setLiveStreamType({ url: channelUrl, type: 'checking' });
    precheckLiveStream(channelUrl, source)
      .then((result) => {
        if (cancelled) return;
        const detected = result?.type === 'm3u8' ? 'm3u8' : 'native';
        setLiveStreamType({ url: channelUrl, type: detected });
      })
      .catch(() => {
        if (!cancelled) setLiveStreamType({ url: channelUrl, type: 'unknown' });
      });
    return () => { cancelled = true; };
  }, [channelUrl, remote, source, urlLooksHls, urlLooksDirectVideo, retryKey]);

  const checkingLiveType = Boolean(channelUrl && remote && source && !urlLooksHls && !urlLooksDirectVideo && (liveStreamType.url !== channelUrl || liveStreamType.type === 'checking'));
  const isHls = urlLooksHls || (liveStreamType.url === channelUrl && liveStreamType.type === 'm3u8');
  const liveProxyMode = selectedSource?.proxyMode || 'full';
  // Chromium/webOS protects the browser User-Agent header. Follow the
  // server's live proxy mode and use the existing proxy whenever the source
  // needs it; this lets the server attach the configured UA to manifests,
  // nested playlists, keys and segments.
  const canUseLiveProxy = Boolean(remote && source && !urlLooksDirectVideo && (isHls || liveStreamType.type === 'unknown'));
  const shouldUseLiveProxy = Boolean(remote && isHls && source) && (liveProxyMode !== 'direct' || Boolean(sourceUserAgent));
  const liveProxyUrl = canUseLiveProxy
    ? buildServerUrl(`/api/proxy/m3u8?url=${encodeURIComponent(channelUrl)}&moontv-source=${encodeURIComponent(source)}${liveProxyMode === 'm3u8-only' ? '&allowCORS=true' : ''}`)
    : '';
  const playbackUrl = checkingLiveType ? '' : (shouldUseLiveProxy ? liveProxyUrl : channelUrl);
  const fallbackLiveUrl = checkingLiveType ? '' : (shouldUseLiveProxy ? channelUrl : liveProxyUrl);
  const playbackUserAgent = shouldUseLiveProxy ? '' : liveUserAgent;
  useMediaSource(liveVideoRef, playbackUrl, setLiveError, playbackUserAgent, fallbackLiveUrl, undefined, retryKey, { forceHls: isHls, isLive: true });
  const favoriteLiveItems = library?.favoriteItems?.filter((item) => item.origin === 'live') || [];
  const recentLiveItems = library?.recordItems?.filter((item) => item.origin === 'live') || [];
  const quickChannels = [...favoriteLiveItems, ...recentLiveItems].filter((item, index, list) => list.findIndex((candidate) => candidate.libraryKey === item.libraryKey) === index).slice(0, 12);

  const showChannelOsd = (targetChannel, list) => {
    if (!targetChannel) return;
    const group = targetChannel.group || targetChannel.subtitle || '其他';
    const index = list.findIndex((item) => String(item.id) === String(targetChannel.id));
    setChannelOsd({
      number: index >= 0 ? index + 1 : 1,
      title: targetChannel.title || '未命名频道',
      group,
    });
    window.clearTimeout(channelOsdTimerRef.current);
    channelOsdTimerRef.current = window.setTimeout(() => setChannelOsd(null), 2600);
  };

  const selectChannel = (item) => {
    setChannel(item);
    setPlaying(true);
    setLiveError('');
    localStorage.setItem(LIVE_LAST_KEY, JSON.stringify({ source, id: item.id }));
    void savePlayRecord(toLiveLibraryItem(item, selectedSource), 1, 0, 0).then(() => onLibraryChanged?.()).catch(() => {});
  };

  const stepChannel = (direction) => {
    if (!channels.length) return false;
    const pool = channel ? fullscreenGroupChannels : (filteredChannels.length ? filteredChannels : channels);
    if (!pool.length) return false;
    if (!channel) {
      const target = direction < 0 ? pool[pool.length - 1] : pool[0];
      selectChannel(target);
      showChannelOsd(target, pool);
      return true;
    }
    const currentIndex = pool.findIndex((item) => String(item.id) === String(channel.id));
    if (currentIndex < 0) {
      const target = pool[0];
      selectChannel(target);
      showChannelOsd(target, pool);
      return true;
    }
    if (pool.length < 2) {
      showChannelOsd(channel, pool);
      return true;
    }
    const next = pool[(currentIndex + direction + pool.length) % pool.length];
    selectChannel(next);
    showChannelOsd(next, pool);
    return true;
  };

  const activateQuickChannel = (item) => {
    const quickSource = String(item.source || '').replace(/^live_/, '');
    const quickId = String(item.remoteId || '').replace(/^live_/, '');
    pendingChannelRef.current = { source: quickSource, id: quickId };
    if (quickSource !== source) setSource(quickSource);
    else {
      const found = channels.find((candidate) => String(candidate.id) === quickId);
      if (found) selectChannel(found);
    }
  };
  const toggleLiveFavorite = async (event, item) => {
    event.stopPropagation();
    if (!getToken()) {
      setLiveError('请先在“我的”中登录后再收藏频道');
      return;
    }
    const libraryItem = toLiveLibraryItem(item, selectedSource);
    try {
      if (library?.favorites?.[libraryItem.libraryKey]) await deleteFavorite(libraryItem);
      else await saveFavorite(libraryItem);
      await onLibraryChanged?.();
    } catch (error) {
      setLiveError(error instanceof Error ? error.message : '频道收藏失败');
    }
  };
  const exitFullscreen = async () => {
    setShowFullscreenChannels(false);
    try {
      if (document.fullscreenElement) await document.exitFullscreen?.();
    } catch {
      // 忽略原生全屏退出失败，直接回退样式全屏状态。
    }
    setIsFullscreen(false);
  };
  const toggleFullscreen = async () => {
    if (isFullscreen || document.fullscreenElement) {
      await exitFullscreen();
      return;
    }
    try {
      if (liveStageRef.current?.requestFullscreen) {
        await liveStageRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else {
        setIsFullscreen(true);
      }
    } catch {
      setIsFullscreen(true);
    }
  };
  const toggleLivePlayback = () => {
    if (liveVideoRef.current) {
      if (liveVideoRef.current.paused) {
        liveVideoRef.current.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
      } else {
        liveVideoRef.current.pause();
        setPlaying(false);
      }
      return;
    }
    setPlaying((value) => !value);
  };
  const wakeLiveControls = () => {
    setLiveControlsVisible(true);
    window.clearTimeout(liveControlsTimerRef.current);
    liveControlsTimerRef.current = isFullscreen && playing
      ? window.setTimeout(() => setLiveControlsVisible(false), 5000)
      : null;
  };
  useEffect(() => {
    setLiveControlsVisible(true);
    window.clearTimeout(liveControlsTimerRef.current);
    liveControlsTimerRef.current = isFullscreen && playing
      ? window.setTimeout(() => setLiveControlsVisible(false), 5000)
      : null;
    return () => window.clearTimeout(liveControlsTimerRef.current);
  }, [isFullscreen, playing, channel?.id, playbackUrl]);

  backActionRef.current = () => {
    if (liveSourceOpen) {
      setLiveSourceOpen(false);
      return true;
    }
    if (showFullscreenChannels) {
      setShowFullscreenChannels(false);
      return true;
    }
    if (isFullscreen || document.fullscreenElement) {
      void exitFullscreen();
      return true;
    }
    onBack?.();
    return true;
  };

  useEffect(() => {
    if (!registerBackHandler) return undefined;
    return registerBackHandler(() => backActionRef.current?.() ?? false);
  }, [registerBackHandler]);

  remoteActionsRef.current = {
    onChannelUp: () => {
      if (liveSourceOpen) return false;
      return stepChannel(1);
    },
    onChannelDown: () => {
      if (liveSourceOpen) return false;
      return stepChannel(-1);
    },
    onConfirm: () => {
      if (liveSourceOpen || !isFullscreen || showFullscreenChannels) return false;
      const active = document.activeElement;
      const activeInControls = liveControlsVisible
        && active instanceof HTMLElement
        && Boolean(active.closest('.live-stage-controls'));
      if (activeInControls) return false;
      setShowFullscreenChannels(true);
      return true;
    },
    onArrow: (direction) => {
      if (liveSourceOpen || !isFullscreen || showFullscreenChannels) return false;
      if (direction === 'up' || direction === 'down') {
        return stepChannel(direction === 'up' ? -1 : 1);
      }
      if (direction === 'left' || direction === 'right') {
        const active = document.activeElement;
        const activeInControls = liveControlsVisible
          && active instanceof HTMLElement
          && Boolean(active.closest('.live-stage-controls'));
        if (!liveControlsVisible || !activeInControls) {
          wakeLiveControls();
          window.requestAnimationFrame(() => {
            const selectors = direction === 'right'
              ? ['.live-fullscreen-button', '.live-stage-controls .primary-action']
              : ['.live-stage-controls .primary-action', '.live-fullscreen-button'];
            const target = findFirstByPriority(selectors);
            if (target) focusWithoutScroll(target);
          });
          return true;
        }
        wakeLiveControls();
        return false;
      }
      return false;
    },
    onPlay: () => {
      if (liveSourceOpen) return false;
      if (liveVideoRef.current) {
        if (liveVideoRef.current.paused) {
          liveVideoRef.current.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
        }
      } else {
        setPlaying(true);
      }
      return true;
    },
    onPause: () => {
      if (liveSourceOpen) return false;
      if (liveVideoRef.current) liveVideoRef.current.pause();
      setPlaying(false);
      wakeLiveControls();
      return true;
    },
    onPlayPause: () => {
      if (liveSourceOpen) return false;
      toggleLivePlayback();
      wakeLiveControls();
      return true;
    },
  };

  useEffect(() => setupRemoteKeys({
    onChannelUp: (event) => remoteActionsRef.current?.onChannelUp(event) === true,
    onChannelDown: (event) => remoteActionsRef.current?.onChannelDown(event) === true,
    onConfirm: (event) => remoteActionsRef.current?.onConfirm(event) === true,
    onArrow: (direction, event) => remoteActionsRef.current?.onArrow(direction, event) === true,
    onPlay: (event) => remoteActionsRef.current?.onPlay(event) === true,
    onPause: (event) => remoteActionsRef.current?.onPause(event) === true,
    onPlayPause: (event) => remoteActionsRef.current?.onPlayPause(event) === true,
  }), []);

  const liveChannelPoster = useResolvedImage(channel?.logo, '');

  const handleChannelCardClick = (item) => {
    if (channel && String(channel.id) === String(item.id) && channel.url && !isFullscreen) {
      void toggleFullscreen();
      return;
    }
    selectChannel(item);
  };

  return (
    <div className="live-page page-shell">
      <div className="live-header">
        <div className="live-header-title">
          <h1>直播</h1>
          <span className="live-now">
            <span className="live-dot" />
            <span className="live-now-text">{channel ? channel.title : '请选择频道'}</span>
          </span>
        </div>
        <div className="live-heading-actions">
          <span className="live-remote-tip">
            {filteredChannels.length > 0 ? `${filteredChannels.length} 个频道 · ` : ''}OK 选台 · 再按 OK 全屏
          </span>
          {remote && (
            <button
              type="button"
              className="live-source-trigger tv-focusable"
              onClick={() => setLiveSourceOpen(true)}
              disabled={status.loading && !sources.length}
            >
              <span>直播源：{selectedSource?.name || selectedSource?.key || '选择直播源'}</span>
              <Icon name="ChevronDown" size={18} />
            </button>
          )}
        </div>
      </div>
      {status.error && <div className="inline-error"><Icon name="Info" size={19} />{status.error}</div>}
      {liveError && <div className="inline-error"><Icon name="Info" size={19} />{liveError}<button type="button" className="text-action tv-focusable" onClick={() => { setLiveError(''); setRetryKey((value) => value + 1); }}>重试</button></div>}
      <div className="live-layout">
        <section
          ref={liveStageRef}
          className={`live-stage ${isFullscreen ? 'is-fullscreen' : ''} ${isFullscreen && !liveControlsVisible ? 'controls-hidden' : ''}`}
          data-tv-focus-scope={isFullscreen ? 'active' : undefined}
          onPointerMove={wakeLiveControls}
          onPointerDown={wakeLiveControls}
          onDoubleClick={toggleFullscreen}
        >
          {channel?.url ? <video ref={liveVideoRef} className="live-video" poster={liveChannelPoster.src || undefined} autoPlay playsInline onCanPlay={(event) => { const media = event.currentTarget; if (media.paused) media.play().catch(() => {}); }} onPlay={() => { setPlaying(true); setLiveError(''); }} onPause={() => setPlaying(false)} /> : <div className="live-stage-art"><Radio size={46} /><strong>{status.loading ? '正在加载频道…' : channel?.title || '请选择频道'}</strong><span>{channel?.subtitle || '确认频道后开始播放'}</span><small>{remote ? '方向键浏览频道，确认键切换' : '请先在“我的”中配置服务器'}</small></div>}
          {channelOsd && <div className="live-channel-osd" role="status" aria-live="polite"><strong>#{channelOsd.number} {channelOsd.title}</strong><span>{channelOsd.group}</span></div>}
          <div className="live-stage-controls" data-tv-focus-row={isFullscreen ? 'horizontal' : undefined}>
            <button type="button" className="primary-action tv-focusable" onClick={toggleLivePlayback} disabled={!channel?.url}>{channel?.url ? <Icon name={playing ? 'Pause' : 'Play'} /> : <Icon name="Play" />}<span>{playing ? '暂停' : '播放'}</span></button>
            <span className="live-stage-meta">
              <span className="live-dot" />
              <span className="live-stage-channel-name">{channel?.title || '未选择频道'}</span>
              {channel?.subtitle ? <small>{channel.subtitle}</small> : null}
            </span>
            <button type="button" className="live-fullscreen-button tv-focusable" onClick={toggleFullscreen} aria-label={isFullscreen ? '退出全屏' : '进入全屏'}>
              <Icon name={isFullscreen ? 'Minimize2' : 'Maximize2'} size={18} />
              <span>{isFullscreen ? '退出全屏' : '全屏'}</span>
            </button>
          </div>
          {isFullscreen && showFullscreenChannels && (
            <div className="live-fullscreen-channel-panel" role="dialog" aria-label="全屏频道列表">
              <div className="section-heading"><h2>频道</h2><button type="button" className="modal-close tv-focusable" onClick={() => setShowFullscreenChannels(false)}><Icon name="X" /></button></div>
              {fullscreenGroupChannels.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`fullscreen-channel tv-focusable ${channel?.id === item.id ? 'is-selected' : ''}`}
                  onClick={() => {
                    selectChannel(item);
                    showChannelOsd(item, fullscreenGroupChannels);
                    setShowFullscreenChannels(false);
                  }}
                >
                  {item.title}<span>{item.subtitle}</span>
                </button>
              ))}
            </div>
          )}
        </section>
        <aside className="channel-list">
          <div className="section-heading"><h2>频道</h2><span>{filteredChannels.length} 个</span></div>
          {quickChannels.length > 0 && <div className="live-quick"><span className="channel-tool-label">最近与收藏</span><div className="live-quick-row" data-tv-focus-row="horizontal">{quickChannels.map((item) => <button type="button" key={item.libraryKey} className="quick-channel tv-focusable" onClick={() => activateQuickChannel(item)}>{item.title}</button>)}</div></div>}
          <div className="live-channel-tools"><div className="live-groups" data-tv-focus-row="horizontal" aria-label="频道分组">{groups.map((group) => <button key={group} type="button" className={`group-chip tv-focusable ${selectedGroup === group ? 'is-selected' : ''}`} onClick={() => { setSelectedGroup(group); setVisibleCount(120); }}>{group}</button>)}</div><label className="live-search"><Search size={17} /><input value={query} onChange={(event) => { setQuery(event.target.value); setVisibleCount(120); }} placeholder="搜索频道" aria-label="搜索频道" /></label></div>
          {visibleChannels.map((item) => <div className={`channel-card-wrap ${channel?.id === item.id ? 'is-selected' : ''}`} key={item.id}><button type="button" className={`channel-card tv-focusable ${channel?.id === item.id ? 'is-selected' : ''}`} onClick={() => handleChannelCardClick(item)}><span className="channel-mark" style={{ backgroundColor: item.accent }} /> <span className="channel-card-text"><strong>{item.title}</strong><small>{item.subtitle}</small></span><Icon name={channel?.id === item.id ? 'Check' : 'ChevronRight'} size={20} /></button><button type="button" className="channel-favorite tv-focusable" onClick={(event) => toggleLiveFavorite(event, item)} aria-label={library?.favorites?.[liveLibraryKey(source, item.id)] ? `取消收藏 ${item.title}` : `收藏 ${item.title}`}><Icon name="Heart" size={18} /></button></div>)}
          {visibleCount < filteredChannels.length && <button type="button" className="text-action tv-focusable channel-more" onClick={() => setVisibleCount((value) => value + 120)}>加载更多频道<Icon name="ChevronDown" size={17} /></button>}
        </aside>
      </div>
      {liveSourceOpen && (
        <div className="modal-scrim" role="dialog" aria-modal="true" aria-label="选择直播源">
          <div className="source-modal">
            <button type="button" className="modal-close tv-focusable" onClick={() => setLiveSourceOpen(false)}><Icon name="X" /></button>
            <span className="eyebrow">直播源</span>
            <h2>选择直播源</h2>
            <p className="source-modal-note">切换直播源后将重新加载频道列表。</p>
            {sources.map((item) => {
              const isSelected = item.key === source;
              return (
                <button
                  key={item.key}
                  type="button"
                  className={`source-option tv-focusable ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => {
                    setLiveSourceOpen(false);
                    if (item.key !== source) {
                      setSource(item.key);
                      setChannel(null);
                      setPlaying(false);
                    }
                  }}
                >
                  <span>
                    <strong>{item.name || item.key}</strong>
                    <small>{item.key}</small>
                  </span>
                  {isSelected && <Icon name="Check" size={20} />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function MyPage({ onNavigate, onOpen, onPlay, onAuthChanged, library, restoreItemId }) {
  const [server, setServer] = useState(getServerUrl());
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [saved, setSaved] = useState(false);
  const [connection, setConnection] = useState({ status: 'idle', message: '' });
  const [auth, setAuth] = useState({ status: getToken() ? 'success' : 'idle', message: getToken() ? '已登录' : '' });
  const [logoutState, setLogoutState] = useState('idle');
  const info = getWebOSInfo();
  const restoreSelector = buildItemFocusSelector(restoreItemId);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => ensurePageFocus('my', restoreSelector));
    return () => window.cancelAnimationFrame(frame);
  }, [library, restoreSelector]);

  const testConnection = async () => {
    setConnection({ status: 'loading', message: '正在检查连接…' });
    try {
      const result = await probeServer(server);
      setConnection({ status: 'success', message: `${result.siteName} · v${result.version} · ${result.latency}ms` });
    } catch (error) {
      setConnection({ status: 'error', message: error instanceof Error ? error.message : '无法连接服务器' });
    }
  };
  const submitLogin = async () => {
    setAuth({ status: 'loading', message: '' });
    try {
      await login({ server, username, password });
      setSaved(true);
      setPassword('');
      setAuth({ status: 'success', message: '已登录，可访问订阅源和直播' });
      onAuthChanged?.();
    } catch (error) {
      setToken('');
      setAuth({ status: 'error', message: error instanceof Error ? error.message : '登录失败' });
    }
  };
  const handleLogout = async () => {
    setLogoutState('loading');
    await logout();
    setAuth({ status: 'idle', message: '' });
    setLogoutState('idle');
    onAuthChanged?.();
  };
  const connectionMessage = connection.status === 'success'
    ? `连接成功 · ${connection.message}`
    : connection.status === 'loading'
      ? connection.message
      : connection.status === 'error'
        ? `连接失败 · ${connection.message}`
        : server ? '已保存服务器地址，可测试连接' : '尚未配置服务器';
  const continueItems = library?.recordItems?.filter((item) => item.origin !== 'live') || [];
  const favoriteItems = library?.favoriteItems?.filter((item) => item.origin !== 'live') || [];
  const continueItem = continueItems[0];
  const favoriteItem = favoriteItems[0];
  return (
    <div className="my-page page-shell">
      <div className="page-heading"><div><span className="eyebrow">账号与设置</span><h1>我的</h1></div></div>
      <div className="my-layout">
        <section>
          <div className="profile-card">
            <div className="profile-avatar"><UserRound size={32} /></div>
            <div><strong>电视用户</strong><span>{auth.status === 'success' && server ? `${server} · 已登录` : server ? `${server} · 未登录` : '未配置服务器'}</span></div>
            {auth.status === 'success' && <span className="profile-check"><Icon name="Check" size={19} /></span>}
          </div>
          <div className="my-links">
            <button type="button" className="my-link tv-focusable" onClick={() => continueItem ? onOpen?.(continueItem) : onNavigate('home')}>
              <Icon name="Clock3" />
              <span><strong>继续观看</strong><small>{continueItem ? `${continueItems.length} 部内容有播放记录` : '找回你上次观看的内容'}</small></span>
              <Icon name="ChevronRight" size={18} />
            </button>
            <button type="button" className="my-link tv-focusable" onClick={() => favoriteItem ? onOpen?.(favoriteItem) : onNavigate('home')}>
              <Icon name="Heart" />
              <span><strong>我的收藏</strong><small>{favoriteItem ? `${favoriteItems.length} 部已收藏内容` : '收藏的影片和剧集'}</small></span>
              <Icon name="ChevronRight" size={18} />
            </button>
          </div>
          {auth.status === 'success' && <button type="button" className="text-action tv-focusable account-logout" onClick={handleLogout} disabled={logoutState === 'loading'}>{logoutState === 'loading' ? '正在退出…' : '退出当前账号'}</button>}
        </section>
        <section className="settings-card">
          <div className="section-heading"><h2>连接设置</h2><Icon name="Settings" size={22} /></div>
          <label className="setting-label">MoonTVPlus 服务器地址<input value={server} onChange={(event) => { setServer(event.target.value); setSaved(false); setConnection({ status: 'idle', message: '' }); }} placeholder="https://example.com" /></label>
          <div className="settings-actions">
            <button type="button" className="save-button tv-focusable" onClick={() => { const normalized = setServerUrl(server); setServer(normalized); setSaved(true); onAuthChanged?.(); }}>{saved ? <><Icon name="Check" />已保存</> : '保存服务器地址'}</button>
            <button type="button" className="test-button tv-focusable" onClick={testConnection} disabled={connection.status === 'loading'}>{connection.status === 'loading' ? <><LoaderCircle className="spin" size={18} />检查中</> : '测试连接'}</button>
          </div>
          <div className={`connection-note is-${connection.status}`} aria-live="polite"><span className="status-dot" />{connectionMessage}<small>webOS 引擎 {info.engine}</small></div>
          <div className="login-divider"><span>账号登录</span></div>
          <label className="setting-label">用户名<input value={username} onChange={(event) => setUsername(event.target.value)} placeholder="服务器用户名" autoComplete="username" /></label>
          <label className="setting-label">密码<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="服务器密码" autoComplete="current-password" /></label>
          <button type="button" className="save-button login-button tv-focusable" onClick={submitLogin} disabled={auth.status === 'loading' || !server}>{auth.status === 'loading' ? <><LoaderCircle className="spin" size={18} />登录中</> : auth.status === 'success' ? <><Icon name="Check" />已登录</> : '登录并同步订阅'}</button>
          <div className={`connection-note is-${auth.status}`} aria-live="polite"><span className="status-dot" />{auth.status === 'error' ? `登录失败 · ${auth.message}` : auth.status === 'success' ? auth.message : '登录后才能读取订阅源与直播频道'}</div>
        </section>
      </div>
      {(continueItems.length > 0 || favoriteItems.length > 0) && (
        <div className="my-library-section">
          {continueItems.length > 0 && (
            <Shelf
              title="继续观看"
              items={continueItems}
              selectedId={null}
              onSelect={(item) => onPlay ? onPlay(item, Number(item.index || item.episodeNumber || 1)) : onOpen?.(item)}
              showProgress
            />
          )}
          {favoriteItems.length > 0 && (
            <Shelf
              title="我的收藏"
              items={favoriteItems}
              selectedId={null}
              onSelect={(item) => onOpen?.(item)}
            />
          )}
        </div>
      )}
    </div>
  );
}

export function App() {
  const [page, setPage] = useState('home');
  const [selected, setSelected] = useState(null);
  const [recommendations, setRecommendations] = useState({ movies: [], series: [], anime: [], variety: [], shortDrama: [], upcoming: [] });
  const [homeState, setHomeState] = useState({ loading: Boolean(getServerUrl()), error: '' });
  const [library, setLibrary] = useState({ records: {}, favorites: {}, recordItems: [], favoriteItems: [] });
  const [server, setServer] = useState(getServerUrl());
  const [authVersion, setAuthVersion] = useState(0);
  const [player, setPlayer] = useState(null);
  const [history, setHistory] = useState(['home']);
  const [searchCache, setSearchCache] = useState({ query: '', submitted: '', results: [] });
  const pageBackHandlerRef = useRef(null);
  const lastFocusedItemIdRef = useRef({});
  const homeLoadedRef = useRef({ server: '', hasItems: false });
  const remote = Boolean(server);

  const registerBackHandler = useCallback((handler) => {
    pageBackHandlerRef.current = handler;
    return () => {
      if (pageBackHandlerRef.current === handler) pageBackHandlerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!remote) {
      homeLoadedRef.current = { server: '', hasItems: false };
      setRecommendations({ movies: [], series: [], anime: [], variety: [], shortDrama: [], upcoming: [] });
      setSelected(null);
      setSearchCache({ query: '', submitted: '', results: [] });
      setHomeState({ loading: false, error: '' });
      return undefined;
    }
    if (homeLoadedRef.current.server === server && homeLoadedRef.current.hasItems) {
      return undefined;
    }
    let cancelled = false;
    setHomeState({ loading: true, error: '' });
    loadHomeRecommendations()
      .then((data) => {
        if (cancelled) return;
        const hasItems = [data.movies, data.series, data.variety, data.anime, data.shortDrama, data.upcoming].some((items) => items?.length > 0);
        homeLoadedRef.current = { server, hasItems };
        setRecommendations(data);
        setHomeState({ loading: false, error: '' });
      })
      .catch((error) => {
        if (cancelled) return;
        homeLoadedRef.current = { server, hasItems: false };
        setRecommendations({ movies: [], series: [], anime: [], variety: [], shortDrama: [], upcoming: [] });
        setHomeState({ loading: false, error: error instanceof Error ? error.message : '获取首页推荐失败' });
      });
    return () => { cancelled = true; };
  }, [remote, server, authVersion]);

  const refreshLibrary = async () => {
    if (!getServerUrl() || !getToken()) {
      setLibrary({ records: {}, favorites: {}, recordItems: [], favoriteItems: [] });
      return;
    }
    try {
      setLibrary(await loadUserLibrary());
    } catch {
      setLibrary({ records: {}, favorites: {}, recordItems: [], favoriteItems: [] });
    }
  };

  useEffect(() => {
    refreshLibrary();
  }, [remote, authVersion]);

  useEffect(() => {
    const items = [
      ...recommendations.movies,
      ...recommendations.series,
      ...recommendations.anime,
      ...recommendations.variety,
      ...recommendations.shortDrama,
      ...recommendations.upcoming,
    ];
    setSelected((current) => current && items.some((item) => item.id === current.id) ? current : items[0] || null);
  }, [recommendations]);

  const rememberPageItem = (targetPage, item) => {
    if (item?.id && ['home', 'movies', 'series', 'anime', 'variety', 'search', 'my'].includes(targetPage)) {
      lastFocusedItemIdRef.current[targetPage] = item.id;
    }
  };

  const navigate = (next) => {
    if (next === page && !player) {
      if (next === 'home') {
        scrollWindowToTop({ smooth: true });
        window.requestAnimationFrame(() => {
          const heroPrimary = document.querySelector('.hero-actions .primary-action');
          if (heroPrimary instanceof HTMLElement && !heroPrimary.disabled) {
            focusWithoutScroll(heroPrimary);
          } else {
            focusPageEntry('home');
          }
        });
      }
      return;
    }
    delete lastFocusedItemIdRef.current[next];
    setPlayer(null);
    setPage(next);
    setHistory((items) => items[items.length - 1] === next ? items : [...items.slice(-5), next]);
    scrollWindowToTop({ smooth: false });
  };
  const openDetail = (item) => {
    if (!item) return;
    rememberPageItem(page, item);
    setSelected(item);
    setPlayer(null);
    setPage('detail');
    setHistory((items) => [...items.slice(-5), 'detail']);
    scrollWindowToTop({ smooth: false });
  };
  const openPlayer = (item = selected, episode = 1) => {
    if (!item) return;
    rememberPageItem(page, item);
    setSelected(item);
    setPlayer({ item, episode });
    setPage('player');
    setHistory((items) => [...items.slice(-5), 'player']);
  };
  const changePlayerEpisode = (nextEpisode) => setPlayer((current) => current ? { ...current, episode: nextEpisode } : current);
  const exitPlayer = () => {
    setPlayer(null);
    setPage('detail');
    setHistory((items) => items[items.length - 1] === 'player' ? items.slice(0, -1) : items);
  };
  const goBack = () => {
    if (pageBackHandlerRef.current?.()) return true;
    if (player) {
      exitPlayer();
      return true;
    }
    if (page === 'home') return false;
    const previous = history.length > 1 ? history[history.length - 2] : 'home';
    setHistory((items) => items.slice(0, -1));
    setPage(previous === 'detail' ? 'home' : previous);
    return true;
  };
  useEffect(() => setupBackButton(goBack), [page, player, history]);
  useEffect(() => setupSpatialNavigation(), []);
  useEffect(() => {
    const restoreSelector = buildItemFocusSelector(lastFocusedItemIdRef.current[page]);
    const frame = window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.closest('.topbar')) {
        active.blur();
      }
      if (!ensurePageFocus(page, restoreSelector)) {
        focusPageEntry(page);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [page]);

  const body = useMemo(() => {
    if (page === 'search') return <SearchPage onOpen={openDetail} onNavigate={navigate} restoreItemId={lastFocusedItemIdRef.current.search} cache={searchCache} onCacheChange={setSearchCache} />;
    if (page === 'movies') return <BrowsePage page="movies" kind="movie" onOpen={openDetail} restoreItemId={lastFocusedItemIdRef.current.movies} />;
    if (page === 'series') return <BrowsePage page="series" kind="series" onOpen={openDetail} restoreItemId={lastFocusedItemIdRef.current.series} />;
    if (page === 'anime') return <BrowsePage page="anime" kind="anime" onOpen={openDetail} restoreItemId={lastFocusedItemIdRef.current.anime} />;
    if (page === 'variety') return <BrowsePage page="variety" kind="variety" onOpen={openDetail} restoreItemId={lastFocusedItemIdRef.current.variety} />;
    if (page === 'live') return <LivePage onBack={() => navigate('home')} library={library} onLibraryChanged={refreshLibrary} registerBackHandler={registerBackHandler} />;
    if (page === 'my') return <MyPage onNavigate={navigate} onOpen={openDetail} onPlay={(item, episode) => item && openPlayer(item, Number(episode || item.episodeNumber || item.index || 1))} onAuthChanged={() => { setServer(getServerUrl()); setAuthVersion((value) => value + 1); }} library={library} restoreItemId={lastFocusedItemIdRef.current.my} />;
    if (page === 'detail') return <DetailPage item={selected} library={library} onBack={goBack} onPlay={openPlayer} onLibraryChanged={refreshLibrary} />;
    if (page === 'player' && player) return <PlayerPage item={player.item} episode={player.episode} onBack={exitPlayer} onProgressSaved={refreshLibrary} onEpisodeChange={changePlayerEpisode} registerBackHandler={registerBackHandler} />;
    return (
      <HomePage
        recommendations={recommendations}
        library={library}
        selected={selected}
        onPreview={setSelected}
        onOpen={openDetail}
        onPlay={(item, episode) => {
          const target = item || selected;
          if (target) openPlayer(target, Number(episode || target.episodeNumber || target.index || 1));
        }}
        onNavigate={navigate}
        loading={homeState.loading}
        error={homeState.error}
        restoreItemId={lastFocusedItemIdRef.current.home}
      />
    );
  }, [page, player, selected, recommendations, homeState, library, history, searchCache, registerBackHandler]);

  return <main className={`webos-app ${page === 'player' ? 'is-player' : ''}`}><TopNav active={page} onNavigate={navigate} />{body}<div className="remote-hint"><span>方向键</span><span>确认</span><span>返回</span></div></main>;
}
