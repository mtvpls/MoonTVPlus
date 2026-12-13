'use client';

import { Pause } from 'lucide-react';
import { getTVMediaAction } from '@/lib/tv-remote-core';
import { getCompatibleNativeHlsUrl, getTVHlsJsPlaybackUrl } from '@/lib/native-hls-compat';
import { useEffect, useRef, useState } from 'react';

import {
  createAdFilteringHlsLoader,
  loadCustomAdFilterCode,
} from '@/lib/hls-ad-filter.client';

declare global {
  interface HTMLVideoElement {
    hls?: any;
    flv?: any;
  }
}

type SourceType = 'm3u8' | 'flv' | 'native';

function getSourceType(url: string, explicitType?: SourceType): SourceType {
  if (explicitType) return explicitType;
  const lower = url.toLowerCase();
  const path = lower.split('?')[0];
  // 代理地址通常是 /api/proxy/vod/m3u8?url=...，真实 m3u8 在 query 中；
  // 不能只看 ? 前路径，否则会被当成 native，浏览器只请求 index.m3u8 而不会交给 hls.js 拉 ts。
  if (
    path.includes('.m3u8') ||
    path.includes('.m3u') ||
    lower.includes('/m3u8') ||
    lower.includes('m3u8') ||
    lower.includes('.m3u')
  )
    return 'm3u8';
  if (path.endsWith('.flv') || lower.includes('.flv?')) return 'flv';
  return 'native';
}

export default function TVNativeVideo({
  url,
  poster,
  live = false,
  title,
  onTime,
  onEnded,
  subtitleUrl,
  onError: onPlaybackError,
  onPlayingChange,
  onBufferingChange,
  adFilterEnabled = false,
  adFilterSource = '',
  playbackRate = 1,
  startTime = 0,
  command,
  sourceType,
  className = '',
}: {
  url: string;
  poster?: string;
  live?: boolean;
  title?: string;
  onTime?: (current: number, duration: number) => void;
  onEnded?: () => void;
  subtitleUrl?: string;
  onError?: (message?: string) => void;
  onPlayingChange?: (playing: boolean) => void;
  onBufferingChange?: (buffering: boolean) => void;
  adFilterEnabled?: boolean;
  adFilterSource?: string;
  playbackRate?: number;
  startTime?: number;
  command?: number;
  sourceType?: SourceType;
  className?: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onTimeRef = useRef<typeof onTime>(onTime);
  const onPlaybackErrorRef = useRef<typeof onPlaybackError>(onPlaybackError);
  const onPlayingChangeRef = useRef<typeof onPlayingChange>(onPlayingChange);
  const onBufferingChangeRef =
    useRef<typeof onBufferingChange>(onBufferingChange);
  const bufferingTimerRef = useRef<number | null>(null);
  const bufferingStateRef = useRef(false);
  const [loading, setLoading] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [pausedByUser, setPausedByUser] = useState(false);
  const userPauseRef = useRef(false);
  const lastCommandRef = useRef(command);
  const [error, setError] = useState('');

  // 后台配的自定义去广告代码（和 /play、/duanju/play 共用同一份缓存）
  const customAdFilterCodeRef = useRef('');

  useEffect(() => {
    let cancelled = false;
    void loadCustomAdFilterCode().then((code) => {
      if (!cancelled) customAdFilterCodeRef.current = code;
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    onTimeRef.current = onTime;
  }, [onTime]);

  useEffect(() => {
    onPlaybackErrorRef.current = onPlaybackError;
  }, [onPlaybackError]);

  useEffect(() => {
    onPlayingChangeRef.current = onPlayingChange;
  }, [onPlayingChange]);

  useEffect(() => {
    onBufferingChangeRef.current = onBufferingChange;
  }, [onBufferingChange]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !url) return;
    const videoEl = video;

    let disposed = false;
    let terminalFailure = false;
    let startupComplete = false;
    let switchingEngine = false;
    let triedHlsFallback = false;
    let engine: 'native' | 'hlsjs' | 'flv' = 'native';
    let startupTimer: number | null = null;
    const type = getSourceType(url, sourceType);
    setLoading(true);
    bufferingStateRef.current = false;
    setBuffering(false);
    onBufferingChangeRef.current?.(false);
    setError('');
    userPauseRef.current = false;
    setPausedByUser(false);

    const cleanup = () => {
      if (videoEl.hls) {
        videoEl.hls.destroy();
        videoEl.hls = null;
      }
      if (videoEl.flv) {
        videoEl.flv.destroy();
        videoEl.flv = null;
      }
      videoEl.removeAttribute('src');
      videoEl.load();
    };

    const playSafely = () => {
      if (userPauseRef.current) return;
      videoEl.play().catch(() => {
        // 浏览器阻止自动播放时，等待用户按 OK/点击播放
      });
    };

    const setBufferingState = (next: boolean) => {
      if (bufferingStateRef.current === next) return;
      bufferingStateRef.current = next;
      setBuffering(next);
      onBufferingChangeRef.current?.(next);
    };

    const clearBuffering = () => {
      if (bufferingTimerRef.current) {
        window.clearTimeout(bufferingTimerRef.current);
        bufferingTimerRef.current = null;
      }
      setBufferingState(false);
    };

    const scheduleBuffering = () => {
      if (userPauseRef.current || videoEl.ended || bufferingTimerRef.current) return;
      bufferingTimerRef.current = window.setTimeout(() => {
        bufferingTimerRef.current = null;
        if (
          !userPauseRef.current &&
          !videoEl.ended &&
          (videoEl.paused || videoEl.seeking || videoEl.readyState < HTMLMediaElement.HAVE_FUTURE_DATA)
        ) {
          setBufferingState(true);
        }
      }, 300);
    };

    // Native HLS cannot use a JavaScript HLS loader. Filter the remote
    // VOD manifest on the existing server endpoint, without proxying media.
    // Preserve private library, bridge, live and existing full-proxy paths.
    function nativePlaybackUrl() {
      if (adFilterSource==='quark-personal'||adFilterSource==='local-alist') return url;
      if (!live && getSourceType(url, sourceType) === 'm3u8') {
        const compatibleUrl = getCompatibleNativeHlsUrl(
          url, adFilterSource, window.location.origin, adFilterEnabled,
          process.env.NEXT_PUBLIC_PROXY_M3U8_TOKEN || ''
        );
        if (compatibleUrl) return compatibleUrl;
      }
      if (adFilterEnabled && !live) {
        try {
          const parsed = new URL(url, window.location.origin);
          if (parsed.origin === window.location.origin &&
              ['/api/proxy/vod/m3u8', '/api/proxy-m3u8'].includes(parsed.pathname)) {
            parsed.searchParams.set('adblock', 'true');
            return parsed.href;
          }
        } catch { /* leave malformed URLs to the existing playback path */ }
      }
      if (!adFilterEnabled || live || !adFilterSource ||
          /^(?:openlist|xiaoya|emby|netdisk|script:|tvbox)/i.test(adFilterSource) ||
          getSourceType(url, sourceType) !== 'm3u8' ||
          !/^https?:\/\//i.test(url)) return url;
      const params = new URLSearchParams({ url, source: adFilterSource });
      const token = process.env.NEXT_PUBLIC_PROXY_M3U8_TOKEN;
      if (token) params.set('token', token);
      return `/api/proxy-m3u8?${params.toString()}`;
    }

    function clearStartupTimer() {
      if (startupTimer !== null) {
        window.clearTimeout(startupTimer);
        startupTimer = null;
      }
    }

    function failPlayback(message: string) {
      if (disposed || terminalFailure) return;
      terminalFailure = true;
      clearStartupTimer();
      clearBuffering();
      setLoading(false);
      setPausedByUser(userPauseRef.current);
      setError(message);
      // Stop any pending media loads after reporting the terminal failure.
      cleanup();
      onPlayingChangeRef.current?.(false);
      onPlaybackErrorRef.current?.(message);
    }

    function armStartupTimer() {
      clearStartupTimer();
      const isPrivateQuark=adFilterSource==='quark-personal';
      if (live || (type !== 'm3u8' && !isPrivateQuark)) return;
      startupTimer = window.setTimeout(() => {
        if (!startupComplete && !disposed && !terminalFailure) {
          handleFailure(engine + (type==='m3u8'?' HLS':' 原生视频') + ' 启动超时（20秒）');
        }
      }, 20000);
    }

    // Try MSE only once after native VOD startup failure. Devices that do not
    // support MSE report a diagnostic instead of repeatedly reloading.
    async function attachHlsJs(): Promise<boolean> {
      const { default: Hls } = await import('hls.js');
      if (disposed || terminalFailure || !Hls.isSupported()) return false;
      engine = 'hlsjs';
      const playbackUrl = getTVHlsJsPlaybackUrl(
        url, window.location.origin, adFilterEnabled && !live
      );
      let route = '原始线路';
      try {
        const parsed = new URL(playbackUrl, window.location.origin);
        if (parsed.origin === window.location.origin &&
            ['/api/proxy/vod/m3u8', '/api/proxy-m3u8'].includes(parsed.pathname)) {
          route = '配置代理';
        }
      } catch { /* leave generic route label */ }
      console.info('[TVNativeVideo] HLS.js route:', route);
      const CustomLoader = adFilterEnabled
        ? createAdFilteringHlsLoader(
            Hls, () => adFilterSource, () => customAdFilterCodeRef.current
          )
        : undefined;
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: live,
        backBufferLength: live ? 10 : 30,
        maxBufferLength: live ? 18 : 45,
        ...(CustomLoader ? { loader: CustomLoader } : {}),
      });
      videoEl.hls = hls;
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (disposed || terminalFailure || videoEl.hls !== hls || !data.fatal) return;
        const status = data.response?.code;
        failPlayback('HLS.js [' + route + ']: ' + data.details + (status ? ' (HTTP ' + status + ')' : ''));
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (!disposed && !terminalFailure && videoEl.hls === hls) playSafely();
      });
      hls.loadSource(playbackUrl);
      hls.attachMedia(videoEl);
      return true;
    }

    function handleFailure(message: string) {
      if (disposed || terminalFailure || switchingEngine) return;
      if (type !== 'm3u8' || live || engine !== 'native' ||
          startupComplete || triedHlsFallback) {
        failPlayback(message);
        return;
      }
      triedHlsFallback = true;
      switchingEngine = true;
      clearStartupTimer();
      clearBuffering();
      setLoading(true);
      console.warn('[TVNativeVideo] native HLS startup failed, trying HLS.js:', message);
      void (async () => {
        try {
          triedInitialSeek = false;
          cleanup();
          const attached = await attachHlsJs();
          if (disposed || terminalFailure) return;
          switchingEngine = false;
          if (!attached) {
            failPlayback(message + '；设备不支持 HLS.js 回退');
            return;
          }
          armStartupTimer();
          playSafely();
        } catch (error) {
          switchingEngine = false;
          console.error('[TVNativeVideo] HLS.js fallback failed:', error);
          failPlayback(message + '；HLS.js 初始化失败');
        }
      })();
    }

    async function attach() {
      try {
        cleanup();
        videoEl.setAttribute('playsinline', 'true');
        videoEl.setAttribute('webkit-playsinline', 'true');
        videoEl.playbackRate = playbackRate;
        videoEl.muted = false;
        if (type === 'm3u8' && !videoEl.canPlayType('application/vnd.apple.mpegurl')) {
          if (!(await attachHlsJs())) {
            if (disposed || terminalFailure) return;
            triedHlsFallback = true;
            engine = 'native';
            videoEl.src = nativePlaybackUrl();
          }
        } else if (type === 'flv') {
          const flvModule = await import('flv.js');
          if (disposed) return;
          const flvjs = flvModule.default;
          if (flvjs.isSupported()) {
            engine = 'flv';
            const flv = flvjs.createPlayer({ type: 'flv', url, isLive: live });
            flv.attachMediaElement(videoEl);
            flv.load();
            videoEl.flv = flv;
          } else {
            videoEl.src = url;
          }
        } else {
          engine = 'native';
          videoEl.src = nativePlaybackUrl();
        }
        if (disposed || terminalFailure) return;
        if (!startupComplete && !switchingEngine) armStartupTimer();
        playSafely();
      } catch (err) {
        console.error('[TVNativeVideo] attach failed:', err);
        handleFailure('播放器初始化失败 (' + engine + ')');
      }
    }

    let triedInitialSeek = false;
    const seekToInitialTime = () => {
      if (live || triedInitialSeek || !startTime || startTime <= 1) return;
      if ((videoEl.currentTime || 0) > 1) {
        triedInitialSeek = true;
        return;
      }
      const duration = videoEl.duration || 0;
      const safeTime =
        duration > 30
          ? Math.min(startTime, Math.max(0, duration - 8))
          : startTime;
      try {
        videoEl.currentTime = safeTime;
        triedInitialSeek = true;
      } catch {
        // ignore unsupported seek state
      }
    };
    const onLoaded = () => {
      if (terminalFailure || switchingEngine) return;
      startupComplete = true;
      clearStartupTimer();
      seekToInitialTime();
      setLoading(false);
      clearBuffering();
    };
    const onPlay = () => {
      if (terminalFailure || switchingEngine) return;
      if (userPauseRef.current) { videoEl.pause(); return; }
      setPausedByUser(false);
      clearBuffering();
      onPlayingChangeRef.current?.(true);
    };
    const onPlaying = () => {
      if (terminalFailure || switchingEngine) return;
      if (userPauseRef.current) { videoEl.pause(); return; }
      setPausedByUser(false);
      clearBuffering();
      onPlayingChangeRef.current?.(true);
    };
    const onPause = () => {
      setPausedByUser(userPauseRef.current && !videoEl.ended);
      if (userPauseRef.current || videoEl.ended) clearBuffering();
      else scheduleBuffering();
      onPlayingChangeRef.current?.(false);
    };
    const onBuffering = () => scheduleBuffering();
    const onError = () => {
      if (disposed || switchingEngine || terminalFailure || !videoEl.error) return;
      const code = videoEl.error.code;
      console.warn('[TVNativeVideo] playback error', { engine, code, message: videoEl.error.message });
      handleFailure('视频加载失败 (' + engine + ', MEDIA_ERR ' + code + ')');
    };
    const onTimeUpdate = () => {
      if (!videoEl.paused && !videoEl.seeking && videoEl.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) clearBuffering();
      onTimeRef.current?.(videoEl.currentTime || 0, videoEl.duration || 0);
    };

    videoEl.addEventListener('loadedmetadata', seekToInitialTime);
    videoEl.addEventListener('loadeddata', onLoaded);
    videoEl.addEventListener('canplay', onLoaded);
    videoEl.addEventListener('canplaythrough', onLoaded);
    videoEl.addEventListener('play', onPlay);
    videoEl.addEventListener('playing', onPlaying);
    videoEl.addEventListener('pause', onPause);
    videoEl.addEventListener('waiting', onBuffering);
    videoEl.addEventListener('stalled', onBuffering);
    videoEl.addEventListener('seeking', onBuffering);
    videoEl.addEventListener('seeked', clearBuffering);
    videoEl.addEventListener('error', onError);
    videoEl.addEventListener('timeupdate', onTimeUpdate);
    void attach();

    return () => {
      disposed = true;
      clearStartupTimer();
      videoEl.removeEventListener('loadedmetadata', seekToInitialTime);
      videoEl.removeEventListener('loadeddata', onLoaded);
      videoEl.removeEventListener('canplay', onLoaded);
      videoEl.removeEventListener('canplaythrough', onLoaded);
      videoEl.removeEventListener('play', onPlay);
      videoEl.removeEventListener('playing', onPlaying);
      videoEl.removeEventListener('pause', onPause);
      videoEl.removeEventListener('waiting', onBuffering);
      videoEl.removeEventListener('stalled', onBuffering);
      videoEl.removeEventListener('seeking', onBuffering);
      videoEl.removeEventListener('seeked', clearBuffering);
      videoEl.removeEventListener('error', onError);
      videoEl.removeEventListener('timeupdate', onTimeUpdate);
      clearBuffering();
      cleanup();
    };
  }, [url, live, startTime, adFilterEnabled, adFilterSource, playbackRate, sourceType]);

  useEffect(() => {
    const video = videoRef.current;
    if (video) video.playbackRate = playbackRate;
  }, [playbackRate]);
  useEffect(()=>{
    const video=videoRef.current;if(!video||!subtitleUrl)return;
    const show=()=>{const track=video.querySelector('track')?.track;if(track){for(let i=0;i<video.textTracks.length;i++)video.textTracks[i].mode=video.textTracks[i]===track?'showing':'disabled';}};
    show();video.addEventListener('loadedmetadata',show);return()=>video.removeEventListener('loadedmetadata',show);
  },[subtitleUrl]);

  const mediaAction = (action: 'play' | 'pause' | 'toggle') => {
    const video = videoRef.current;
    if (!video) return;
    const pause = action === 'pause' || (action === 'toggle' && !video.paused);
    if (pause) {
      userPauseRef.current = true;
      video.pause();
      setPausedByUser(true);
      onPlayingChangeRef.current?.(false);
    } else {
      userPauseRef.current = false;
      setPausedByUser(false);
      video.play().catch(() => {
        // A rejected resume is not a buffer event. Keep pause UI only if
        // the user has since explicitly paused, and let the existing error UI handle media errors.
        if (videoRef.current === video && userPauseRef.current) setPausedByUser(true);
      });
    }
  };
  const toggle = () => mediaAction('toggle');

  useEffect(() => {
    if (command === lastCommandRef.current) return;
    lastCommandRef.current = command;
    if (command !== undefined) toggle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command]);

  useEffect(() => {
    const onMediaKey = (event: KeyboardEvent) => {
      const action = getTVMediaAction(event);
      if (!action || event.defaultPrevented) return;
      if (!videoRef.current?.closest('[data-tv-player-root]')) return;
      if (document.querySelector('[data-tv-player-alert]')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) mediaAction(action);
    };
    window.addEventListener('keydown', onMediaKey, true);
    return () => window.removeEventListener('keydown', onMediaKey, true);
    // mediaAction uses only the stable video ref and state setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={`relative h-full w-full bg-black ${className}`}>
      <video
        ref={videoRef}
        className='h-full w-full bg-black object-contain'
        controls={false}
        playsInline
        preload={adFilterSource==='quark-personal'?'metadata':'auto'}
        onClick={toggle}
        onEnded={onEnded}
        aria-label={title || 'TV 视频播放器'}
      >
        {subtitleUrl&&<track key={subtitleUrl} src={subtitleUrl} kind='subtitles' label='外置字幕' default/>}
      </video>
      {loading && poster && <div aria-hidden='true' className='pointer-events-none absolute inset-0 bg-black'><img src={poster} alt='' className='h-full w-full object-cover' /></div>}
      {!pausedByUser && !error && (loading || buffering) && (
        <div
          className='pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35 text-white'
        >
          <div role='status' className='flex flex-col items-center gap-5 rounded-2xl bg-black/70 px-10 py-8'><span className='h-16 w-16 animate-spin rounded-full border-4 border-white/25 border-t-white' aria-hidden='true' /><span className='text-3xl font-semibold'>{buffering ? '正在缓冲…' : '正在载入…'}</span></div>
        </div>
      )}
      {error && (
        <div
          role='alert'
          className='absolute inset-0 flex items-center justify-center bg-black/70 p-8 text-center text-xl leading-8 text-[#ededed]'
        >
          {error}
        </div>
      )}
      {pausedByUser && !error && (
        <div role='status' aria-label='已暂停' className='pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-black/20 text-white'>
          <div className='tv-pause-symbol flex items-center justify-center rounded-full border border-white/25 bg-black/65'>
            <Pause aria-hidden='true' className='h-1/2 w-1/2 fill-current' strokeWidth={2} />
          </div>
          <span className='rounded-lg bg-black/65 px-5 py-2 text-2xl font-semibold'>已暂停</span>
        </div>
      )}
    </div>
  );
}
