import { useEffect, useRef, useState } from 'react';
import { LoaderCircle } from 'lucide-react';

import {
  buildServerUrl,
  ensurePageFocus,
  focusWithoutScroll,
  getServerUrl,
  getToken,
  loadRemoteVideoSources,
  loadVideoDetail,
  rankRemoteSources,
  resolvePlaybackUrl,
  savePlayRecord,
  setupRemoteKeys,
} from '../lib';
import { isHlsPlaybackUrl, useMediaSource } from '../hooks/useMediaSource';
import { posterFallback, useResolvedImage } from '../hooks/useResolvedImage';
import { Icon, findFirstByPriority, formatTime } from '../components/Common';

export function PlayerPage({ item, episode = 1, onBack, onProgressSaved, onEpisodeChange, registerBackHandler }) {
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
      <div className="player-topbar">
        <button type="button" className="player-back tv-focusable" onClick={onBack}><Icon name="ArrowLeft" /> <span>{activeItem.title}</span></button>
        <div className="player-top-actions">
          {sourceOptions.length > 0 && (
            <button type="button" className="player-source-trigger tv-focusable" onClick={() => setSourceOpen(true)}>
              线路：{sourceLabel}
              <Icon name="ChevronDown" size={18} />
            </button>
          )}
          <span>{activeItem.kind === 'movie' ? '电影' : `第 ${episode} ${episodeUnit}`}</span>
        </div>
      </div>
      {sourceUrl ? (
        <video
          ref={videoRef}
          className="player-video"
          poster={playerPoster.src || undefined}
          playsInline
          autoPlay
          preload="auto"
          onCanPlay={(event) => {
            const media = event.currentTarget;
            if (media.paused) media.play().catch(() => {});
          }}
          onLoadedMetadata={(event) => {
            const media = event.currentTarget;
            const duration = Number.isFinite(media.duration) ? media.duration : 0;
            const savedSeconds = Number(activeItem.play_time) || 0;
            if (!resumeAppliedRef.current && savedSeconds > 0 && Number.isFinite(media.duration) && media.duration > savedSeconds + 2) {
              media.currentTime = savedSeconds;
              resumeAppliedRef.current = true;
            }
            const current = Number(media.currentTime) || 0;
            progressRef.current = { seconds: current, duration };
            setTimeInfo({ currentTime: current, duration });
            if (duration > 0) setProgress((current / duration) * 100);
          }}
          onPlay={() => {
            setPlaying(true);
            setMediaError('');
            setNextEpisodeCountdown(null);
          }}
          onPause={() => {
            setPlaying(false);
            void saveProgressRef.current?.(true);
          }}
          onEnded={() => {
            void saveProgressRef.current?.(true);
            if (activeItem.kind !== 'movie' && episode < episodeCount) setNextEpisodeCountdown(5);
          }}
          onTimeUpdate={(event) => {
            const media = event.currentTarget;
            const duration = Number.isFinite(media.duration) ? media.duration : 0;
            const seconds = Number(media.currentTime) || 0;
            progressRef.current = { seconds, duration };
            setTimeInfo({ currentTime: seconds, duration });
            if (duration) setProgress((seconds / duration) * 100);
          }}
        />
      ) : activeItem.remote ? (
        <div className="player-center" aria-label={routeState.status === 'loading' ? '正在获取播放地址' : '暂无播放地址'}>
          {routeState.status === 'loading' ? <LoaderCircle className="spin" size={42} /> : <Icon name="Info" size={42} />}
        </div>
      ) : (
        <button type="button" className="player-center tv-focusable" onClick={togglePlayback} aria-label={playing ? '暂停' : '播放'}>
          <Icon name={playing ? 'Pause' : 'Play'} size={44} />
        </button>
      )}
      {seekToast && <div className="player-seek-toast" role="status" aria-live="polite">{seekToast}</div>}
      {mediaError && <div className="player-error" role="alert"><Icon name="Info" size={20} />{mediaError}</div>}
      {nextEpisodeCountdown !== null && (
        <div className="next-episode-card">
          <span>下一集将在 {nextEpisodeCountdown} 秒后播放</span>
          <div>
            <button type="button" className="tv-focusable" onClick={() => { setNextEpisodeCountdown(null); onEpisodeChange?.(episode + 1); }}>立即播放</button>
            <button type="button" className="tv-focusable" onClick={() => setNextEpisodeCountdown(null)}>取消</button>
          </div>
        </div>
      )}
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
          <button type="button" className="player-control player-play-toggle tv-focusable" onClick={togglePlayback} disabled={activeItem.remote && !effectivePlaybackUrl}>
            <Icon name={playing ? 'Pause' : 'Play'} />
            <span>{playing ? '暂停' : '播放'}</span>
          </button>
          <button type="button" className="player-control tv-focusable" onClick={() => { seekBy(-10, { showToast: true }); wakeControls(); }}>
            <Icon name="ChevronLeft" />
            <span>后退 10 秒</span>
          </button>
          <button type="button" className="player-control tv-focusable" onClick={() => { seekBy(10, { showToast: true }); wakeControls(); }}>
            <Icon name="ChevronRight" />
            <span>前进 10 秒</span>
          </button>
          <span className="player-time">{formatTime(timeInfo.currentTime)} / {formatTime(timeInfo.duration)}</span>
          <span className="player-spacer" />
          <button type="button" className="player-control player-episode-trigger tv-focusable" onClick={() => setEpisodeOpen(true)} disabled={!episodeCount}>
            <Icon name="LayoutGrid" />
            <span>选集</span>
          </button>
          <button type="button" className="player-control tv-focusable" onClick={() => { if (videoRef.current) { videoRef.current.muted = !videoRef.current.muted; showSeekToast(videoRef.current.muted ? '已静音' : '已恢复音量'); } }}>
            <Icon name="Volume2" />
            <span>音量</span>
          </button>
        </div>
      </div>
      {routeState.message && (
        <div className={`player-route-note is-${routeState.status}`} aria-live="polite">
          <span className="status-dot" />
          {routeState.message}
        </div>
      )}
      {episodeOpen && (
        <div className="modal-scrim" role="dialog" aria-modal="true" aria-label="选择剧集">
          <div className="source-modal">
            <button type="button" className="modal-close tv-focusable" onClick={() => setEpisodeOpen(false)}>
              <Icon name="X" />
            </button>
            <span className="eyebrow">{activeItem.kind === 'movie' ? '影片' : '选集'}</span>
            <h2>选择{activeItem.kind === 'movie' ? '影片' : episodeUnit}</h2>
            <div className="episode-modal-grid">
              {Array.from({ length: episodeCount }, (_, index) => index + 1).map((number) => (
                <button
                  key={number}
                  type="button"
                  className={`episode-button tv-focusable ${episode === number ? 'is-selected' : ''}`}
                  onClick={() => {
                    onEpisodeChange?.(number);
                    setEpisodeOpen(false);
                  }}
                >
                  第 {number} {episodeUnit}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {sourceOpen && (
        <div className="modal-scrim" role="dialog" aria-modal="true" aria-label="选择播放源">
          <div className="source-modal">
            <button type="button" className="modal-close tv-focusable" onClick={() => setSourceOpen(false)}>
              <Icon name="X" />
            </button>
            <span className="eyebrow">播放源</span>
            <h2>选择线路</h2>
            <p className="source-modal-note">默认线路沿用 web 端的源权重排序，也可以手动切换。</p>
            {sourceOptions.map((source) => {
              const selected = sourceIdentity(source) === sourceIdentity(activeItem);
              const count = source.episodes?.length || 0;
              return (
                <button
                  key={sourceIdentity(source)}
                  type="button"
                  className={`source-option tv-focusable ${selected ? 'is-selected' : ''}`}
                  onClick={() => chooseSource(source)}
                  disabled={routeState.status === 'loading'}
                >
                  <span>
                    <strong>{source.source_name || source.source || '未知线路'}</strong>
                    <small>{count ? `${count} ${episodeUnit} · 已有播放地址` : '需要进入详情解析播放地址'}{source.weight ? ` · 权重 ${source.weight}` : ''}</small>
                  </span>
                  {selected && <Icon name="Check" size={20} />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
