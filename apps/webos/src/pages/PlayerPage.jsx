import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, RefreshCw } from 'lucide-react';

import {
  applySourceLine,
  buildServerUrl,
  ensurePageFocus,
  focusWithoutScroll,
  formatProbeSummary,
  getAuthSessionId,
  getServerUrl,
  getSourceLines,
  getToken,
  isTVBoxBridgeSource,
  loadRemoteVideoSources,
  loadVideoDetail,
  mediaKey,
  probeRemoteSources,
  resolvePlaybackInfo,
  savePlayRecord,
  setupRemoteKeys,
  sortSourcesByProbe,
  sourceIdentity,
} from '../lib';
import { isHlsPlaybackUrl, useMediaSource } from '../hooks/useMediaSource';
import { posterFallback, useResolvedImage } from '../hooks/useResolvedImage';
import { Icon, findFirstByPriority, formatTime } from '../components/Common';

function getProbeTone(info) {
  if (!info?.status || info.status === 'waiting') return 'muted';
  if (info.status === 'ok') return 'ok';
  if (info.status === 'testing') return 'testing';
  return 'fail';
}

function mergeRemoteCandidate(prev, next) {
  if (!prev) return next;
  if (!next) return prev;
  const prevEpisodes = Array.isArray(prev.episodes) ? prev.episodes : [];
  const nextEpisodes = Array.isArray(next.episodes) ? next.episodes : [];
  const prevLines = getSourceLines(prev);
  const nextLines = getSourceLines(next);
  const useNextEpisodes = nextEpisodes.length > prevEpisodes.length;
  const useNextLines = nextLines.length > prevLines.length;
  const prevDesc = String(prev.description || '').trim();
  const nextDesc = String(next.description || '').trim();
  const isGenericDesc = (value) => !value || value === '来自订阅源的内容' || value === '来自 MoonTVPlus 的个人内容' || value === '来自 MoonTVPlus 首页推荐';
  const description = isGenericDesc(prevDesc) && !isGenericDesc(nextDesc)
    ? nextDesc
    : (prevDesc || nextDesc);
  const episodes = useNextEpisodes ? nextEpisodes : prevEpisodes;
  const episodesTitles = useNextEpisodes
    ? (Array.isArray(next.episodes_titles) && next.episodes_titles.length ? next.episodes_titles : prev.episodes_titles)
    : (Array.isArray(prev.episodes_titles) && prev.episodes_titles.length ? prev.episodes_titles : next.episodes_titles);
  const lines = useNextLines ? nextLines : prevLines;
  const activeLine = useNextLines
    ? (next.activeLine || prev.activeLine || '')
    : (prev.activeLine || next.activeLine || '');
  return {
    ...prev,
    ...next,
    episodes,
    episodes_titles: episodesTitles,
    lines: lines.length ? lines : (next.lines || prev.lines),
    activeLine: activeLine || undefined,
    source_name: prev.source_name && prev.source_name !== prev.source ? prev.source_name : (next.source_name || prev.source_name),
    weight: Number(prev.weight) > 0 ? prev.weight : (next.weight ?? prev.weight),
    proxyMode: prev.proxyMode || next.proxyMode,
    poster: prev.poster || next.poster || '',
    hero: prev.hero || next.hero || prev.poster || next.poster || '',
    description,
    record: prev.record || next.record,
    favorite: prev.favorite || next.favorite,
    libraryKey: prev.libraryKey || next.libraryKey,
    play_time: Number(prev.play_time || next.play_time || 0),
    total_time: Number(prev.total_time || next.total_time || 0),
    progress: Number(prev.progress || next.progress || 0),
    index: prev.index ?? next.index,
    total_episodes: episodes.length || prev.total_episodes || next.total_episodes,
  };
}

function realRemoteSources(list) {
  const merged = new Map();
  for (const candidate of (Array.isArray(list) ? list : [])) {
    if (!candidate?.source) continue;
    const key = sourceIdentity(candidate);
    if (!key) continue;
    const existing = merged.get(key);
    merged.set(key, existing ? mergeRemoteCandidate(existing, candidate) : candidate);
  }
  return [...merged.values()];
}

function attemptKey(source, lineName = source?.activeLine) {
  return `${sourceIdentity(source)}|${lineName || ''}`;
}

function playbackInputKey(source, targetEpisode) {
  const url = String(source?.episodes?.[targetEpisode - 1] || '').trim();
  if (!url) return '';
  return `${url}|${Boolean(source?.proxyMode)}`;
}

function resolveSavedResume(activeItem, baseItem, initialEpisode) {
  const savedSeconds = Number(
    activeItem?.play_time
    || activeItem?.record?.play_time
    || baseItem?.play_time
    || baseItem?.record?.play_time
    || 0,
  ) || 0;
  const savedEpisode = Number(
    activeItem?.record?.index
    || baseItem?.record?.index
    || activeItem?.index
    || baseItem?.index
    || activeItem?.episodeNumber
    || baseItem?.episodeNumber
    || (savedSeconds > 0 ? initialEpisode : 0),
  ) || 0;
  return {
    episode: savedEpisode,
    seconds: savedSeconds,
  };
}

export function PlayerPage({ item, episode = 1, onBack, onProgressSaved, onEpisodeChange, registerBackHandler }) {
  const initialSavedResume = resolveSavedResume(item, item, episode);
  const initialResumeMatchesEpisode = initialSavedResume.episode === episode && initialSavedResume.seconds > 0;
  const [activeItem, setActiveItem] = useState(item);
  const [sourceTests, setSourceTests] = useState(() => (
    item?.sourceTests && typeof item.sourceTests === 'object' ? item.sourceTests : {}
  ));
  const [retestingSources, setRetestingSources] = useState(false);
  const [switchingSource, setSwitchingSource] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [progress, setProgress] = useState(initialResumeMatchesEpisode ? (Number(item.progress) || 0) * 100 : 0);
  const [timeInfo, setTimeInfo] = useState(() => (
    initialResumeMatchesEpisode
      ? { currentTime: initialSavedResume.seconds, duration: Number(item.total_time) || 0 }
      : { currentTime: 0, duration: 0 }
  ));
  const [seekToast, setSeekToast] = useState('');
  const [mediaError, setMediaError] = useState('');
  const [resolvedSource, setResolvedSource] = useState({ original: '', url: '', mediaType: '', isLive: false, isBridge: false });
  const [sourceOpen, setSourceOpen] = useState(false);
  const [episodeOpen, setEpisodeOpen] = useState(false);
  const [nextEpisodeCountdown, setNextEpisodeCountdown] = useState(null);
  const [routeState, setRouteState] = useState({ status: 'idle', message: '' });
  const videoRef = useRef(null);
  const timerRef = useRef(null);
  const probeControllerRef = useRef(null);
  const attemptedSourcesRef = useRef(new Set());
  const failedPlaybackInputsRef = useRef(new Set());
  const switchingSourceRef = useRef(false);
  const manualSwitchingRef = useRef(false);
  const pendingOldRouteErrorRef = useRef('');
  const playbackContextGenRef = useRef(0);
  const initialEpisodeRef = useRef(episode);
  const sourceSwitchResumeRef = useRef(null);
  const pendingSavesRef = useRef(new Map());
  const saveInFlightRef = useRef(false);
  const onProgressSavedRef = useRef(onProgressSaved);
  const activeItemRef = useRef(item);
  const resolvedSourceRef = useRef(resolvedSource);
  const sourceTestsRef = useRef(sourceTests);
  const lastItemRef = useRef(item);
  const episodeRef = useRef(episode);
  const progressRef = useRef(
    initialResumeMatchesEpisode
      ? { seconds: initialSavedResume.seconds, duration: Number(item.total_time) || 0 }
      : { seconds: 0, duration: 0 },
  );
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

  activeItemRef.current = activeItem;
  resolvedSourceRef.current = resolvedSource;
  episodeRef.current = episode;
  sourceTestsRef.current = sourceTests;
  onProgressSavedRef.current = onProgressSaved;
  const rawSourceOptions = activeItem.remote && Array.isArray(activeItem.sourceOptions)
    ? activeItem.sourceOptions
    : activeItem.remote
      ? [activeItem]
      : [];
  const sourceOptions = realRemoteSources(rawSourceOptions);
  const hasPlayableEpisode = (source, targetEpisode = episode) => Boolean(source?.episodes?.[targetEpisode - 1]);
  const hasEpisode = Boolean(activeItem.remote && activeItem.episodes?.[episode - 1]);
  const sourceUrl = hasEpisode ? activeItem.episodes[episode - 1] : '';
  const isCurrentResolved = resolvedSource.original === sourceUrl;
  const playbackUrl = isCurrentResolved ? resolvedSource.url : '';
  const resolvedMediaType = isCurrentResolved ? String(resolvedSource.mediaType || '').toLowerCase() : '';
  const isBridgePlayback = isCurrentResolved && Boolean(resolvedSource.isBridge);
  const isLivePlayback = isCurrentResolved && Boolean(resolvedSource.isLive);
  const sourceLabel = activeItem.source_name || activeItem.source || '当前线路';
  const sourceDisplayLabel = activeItem.activeLine ? `${sourceLabel} [${activeItem.activeLine}]` : sourceLabel;
  const episodeUnit = activeItem.kind === 'variety' ? '期' : '集';
  const episodeCount = Math.max(0, Number(activeItem.episodes?.length || activeItem.total_episodes) || 0);
  const isHlsSource = (resolvedMediaType === 'hls' || resolvedMediaType === 'm3u8')
    ? true
    : (resolvedMediaType === 'mp4' || resolvedMediaType === 'file' || resolvedMediaType === 'flv')
      ? false
      : isHlsPlaybackUrl(playbackUrl);
  const alreadyProxied = /\/api\/proxy(?:-m3u8|\/vod|\/m3u8)/i.test(playbackUrl);
  const vodSourceProxyUrl = activeItem.remote && getServerUrl() && activeItem.proxyMode && activeItem.source && isHlsSource && !isBridgePlayback && !alreadyProxied
    ? buildServerUrl(`/api/proxy/vod/m3u8?url=${encodeURIComponent(playbackUrl)}&source=${encodeURIComponent(activeItem.source)}`)
    : '';
  const directPlayProxyUrl = activeItem.remote && getServerUrl() && isHlsSource && !isBridgePlayback && !alreadyProxied
    ? buildServerUrl(`/api/proxy-m3u8?url=${encodeURIComponent(playbackUrl)}&source=directplay&proxySegments=true`)
    : '';
  const effectivePlaybackUrl = vodSourceProxyUrl || playbackUrl;
  const fallbackPlaybackUrl = vodSourceProxyUrl ? (directPlayProxyUrl || playbackUrl) : directPlayProxyUrl;
  const currentSourceKey = sourceIdentity(activeItem);
  const currentSourceInfo = currentSourceKey ? sourceTests[currentSourceKey] : null;
  const currentProbeSummary = currentSourceInfo ? formatProbeSummary(currentSourceInfo) : '';
  const currentProbeTone = getProbeTone(currentSourceInfo);

  useEffect(() => () => {
    playbackContextGenRef.current += 1;
    switchingSourceRef.current = false;
    manualSwitchingRef.current = false;
    pendingOldRouteErrorRef.current = '';
    probeControllerRef.current?.abort();
    probeControllerRef.current = null;
  }, []);

  useEffect(() => {
    const isNewItem = lastItemRef.current !== item;
    const startingItem = isNewItem ? item : activeItemRef.current;
    lastItemRef.current = item;
    if (isNewItem) {
      playbackContextGenRef.current += 1;
      lastEpisodeRef.current = episode;
      initialEpisodeRef.current = episode;
      sourceSwitchResumeRef.current = null;
      attemptedSourcesRef.current.clear();
      failedPlaybackInputsRef.current.clear();
      switchingSourceRef.current = false;
      manualSwitchingRef.current = false;
      pendingOldRouteErrorRef.current = '';
      setSwitchingSource(false);
      setRetestingSources(false);
      setNextEpisodeCountdown(null);
      setActiveItem(item);
      setSourceTests(item?.sourceTests && typeof item.sourceTests === 'object' ? item.sourceTests : {});
      setPlaying(false);
      setMediaError('');
      const savedResume = resolveSavedResume(item, item, episode);
      const matchesSavedEpisode = savedResume.episode === episode && savedResume.seconds > 0;
      const initialSeconds = matchesSavedEpisode ? savedResume.seconds : 0;
      const initialDuration = matchesSavedEpisode ? (Number(item.total_time) || 0) : 0;
      setProgress(matchesSavedEpisode ? (Number(item.progress) || 0) * 100 : 0);
      progressRef.current = { seconds: initialSeconds, duration: initialDuration };
      setTimeInfo({ currentTime: initialSeconds, duration: initialDuration });
      resumeAppliedRef.current = false;
    }
    if (probeControllerRef.current) {
      probeControllerRef.current.abort();
      probeControllerRef.current = null;
    }
    setRetestingSources(false);
    setRouteState({ status: 'idle', message: '' });
    if (!startingItem.remote || startingItem.episodes?.[episode - 1]) return undefined;

    const controller = new AbortController();
    probeControllerRef.current = controller;
    const { signal } = controller;
    setRouteState({ status: 'loading', message: '正在测速优选播放线路…' });
    (async () => {
      try {
        const existingReal = realRemoteSources(startingItem.sourceOptions);
        const rawCandidates = existingReal.length > 0
          ? existingReal
          : await loadRemoteVideoSources(startingItem);
        if (signal.aborted) return;

        const candidates = realRemoteSources(
          startingItem.source
            ? [startingItem, ...(Array.isArray(rawCandidates) ? rawCandidates : [])]
            : rawCandidates,
        );
        if (!candidates.some((candidate) => Boolean(candidate?.source))) {
          setRouteState({ status: 'error', message: '当前订阅源暂未收录该影片' });
          setMediaError('当前订阅源暂未收录该影片');
          return;
        }

        const hasSavedRecordSource = Boolean(startingItem.record && startingItem.source);
        const preferredKey = hasSavedRecordSource ? sourceIdentity(startingItem) : '';
        const probeResult = await probeRemoteSources(candidates, {
          concurrency: 3,
          maxProbeCount: 8,
          targetEpisode: episode,
          preferredKey,
          pinPreferred: hasSavedRecordSource,
          fastStart: true,
          fastStartWaitMs: 1600,
          signal,
          onUpdate: ({ testMap, completedCount, totalCount }) => {
            if (signal.aborted) return;
            setSourceTests(testMap || {});
            setRouteState({ status: 'loading', message: `正在测速优选播放线路（${completedCount}/${totalCount}）…` });
          },
        });
        if (signal.aborted) return;

        const testMap = probeResult?.testMap || {};
        setSourceTests(testMap);
        const ranked = realRemoteSources(
          probeResult?.rankedSources?.length
            ? probeResult.rankedSources
            : sortSourcesByProbe(candidates, testMap, { preferredKey, pinPreferred: hasSavedRecordSource }),
        );
        const options = [...ranked];
        let playable = probeResult?.bestSource && hasPlayableEpisode(probeResult.bestSource, episode)
          ? probeResult.bestSource
          : null;

        if (playable) {
          const playableKey = sourceIdentity(playable);
          const idx = options.findIndex((option) => sourceIdentity(option) === playableKey);
          if (idx >= 0) options[idx] = playable;
          else options.unshift(playable);
        } else {
          for (let index = 0; index < options.length; index += 1) {
            const candidate = options[index];
            let resolved = candidate;
            if (!hasPlayableEpisode(resolved, episode) && candidate.source) {
              try {
                const loaded = await loadVideoDetail(candidate.source, candidate.remoteId || candidate.id, candidate.title || startingItem.title);
                resolved = {
                  ...candidate,
                  ...loaded,
                  poster: loaded.poster || candidate.poster || startingItem.poster,
                  hero: loaded.hero || candidate.hero || startingItem.hero || startingItem.poster,
                  kind: startingItem.kindKnown === false ? loaded.kind : startingItem.kind || candidate.kind || loaded.kind,
                  weight: candidate.weight ?? loaded.weight,
                };
              } catch {
                // 继续尝试下一条线路；失败线路仍保留在换源列表中。
              }
            }
            if (signal.aborted) return;
            options[index] = resolved;
            if (hasPlayableEpisode(resolved, episode)) {
              playable = resolved;
              break;
            }
          }
        }
        if (signal.aborted) return;

        const chosen = playable
          ? {
              ...playable,
              poster: playable.poster || startingItem.poster,
              hero: playable.hero || startingItem.hero || startingItem.poster,
              play_time: Number(startingItem.play_time) || 0,
              total_time: Number(startingItem.total_time) || 0,
              progress: Number(startingItem.progress) || 0,
              record: startingItem.record,
              sourceOptions: options,
            }
          : { ...startingItem, sourceOptions: options };
        setActiveItem(chosen);
        if (playable) {
          const bestInfo = testMap[sourceIdentity(playable)];
          const summary = bestInfo?.status === 'ok' ? ` · ${formatProbeSummary(bestInfo)}` : '';
          const lineSuffix = playable.activeLine ? ` [${playable.activeLine}]` : '';
          setRouteState({
            status: 'success',
            message: `已优选线路：${playable.source_name || playable.source || '可用线路'}${lineSuffix}${summary}`,
          });
        } else {
          setRouteState({
            status: 'error',
            message: `第 ${episode} ${startingItem.kind === 'variety' ? '期' : '集'}没有可用播放地址，请切换线路`,
          });
        }
      } catch (error) {
        if (!signal.aborted) setRouteState({ status: 'error', message: error instanceof Error ? error.message : '默认线路获取失败' });
      }
    })();
    return () => {
      controller.abort();
      if (probeControllerRef.current === controller) {
        probeControllerRef.current = null;
      }
    };
  }, [item, episode]);

  useEffect(() => {
    if (lastEpisodeRef.current === episode) return;
    lastEpisodeRef.current = episode;
    playbackContextGenRef.current += 1;
    attemptedSourcesRef.current.clear();
    failedPlaybackInputsRef.current.clear();
    switchingSourceRef.current = false;
    manualSwitchingRef.current = false;
    pendingOldRouteErrorRef.current = '';
    setSwitchingSource(false);
    sourceSwitchResumeRef.current = null;
    setNextEpisodeCountdown((current) => (current && current.episode !== episode ? null : current));
    setPlaying(false);
    setMediaError('');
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

  const isCountdownActive = nextEpisodeCountdown !== null && nextEpisodeCountdown.episode === episode;

  useEffect(() => {
    const active = isCountdownActive;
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
  }, [isCountdownActive]);

  useEffect(() => {
    if (nextEpisodeCountdown === null) return undefined;
    if (nextEpisodeCountdown.episode !== episode) {
      setNextEpisodeCountdown(null);
      return undefined;
    }
    if (nextEpisodeCountdown.remaining <= 0) {
      if (nextEpisodeCountdown.episode < episodeCount) {
        onEpisodeChange?.(nextEpisodeCountdown.episode + 1);
      }
      setNextEpisodeCountdown(null);
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setNextEpisodeCountdown((value) => {
        if (value === null || value.episode !== episodeRef.current) return null;
        return { ...value, remaining: value.remaining - 1 };
      });
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [nextEpisodeCountdown, episode, episodeCount, onEpisodeChange]);

  useEffect(() => {
    const currentModal = sourceOpen ? 'source' : episodeOpen ? 'episode' : null;
    const previousModal = prevModalRef.current;
    prevModalRef.current = currentModal;
    if (currentModal) {
      const frame = window.requestAnimationFrame(() => {
        const selectors = currentModal === 'source'
          ? ['.modal-scrim .source-option.is-selected', '.modal-scrim .source-option', '.modal-scrim .source-retest-button', '.modal-scrim .modal-close']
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

  const flushPendingSaves = async () => {
    if (saveInFlightRef.current) return;
    saveInFlightRef.current = true;
    try {
      while (pendingSavesRef.current.size > 0) {
        const [key, snapshot] = pendingSavesRef.current.entries().next().value;
        pendingSavesRef.current.delete(key);
        if (
          !snapshot
          || !snapshot.server
          || snapshot.server !== getServerUrl()
          || snapshot.sessionId !== getAuthSessionId()
          || !getToken()
        ) {
          continue;
        }
        try {
          const record = await savePlayRecord(
            snapshot.item,
            snapshot.episode,
            snapshot.seconds,
            snapshot.duration,
          );
          if (
            record
            && snapshot.server === getServerUrl()
            && snapshot.sessionId === getAuthSessionId()
          ) {
            lastSavedAtRef.current = Date.now();
            onProgressSavedRef.current?.(snapshot.item, record);
          }
        } catch {
          // 播放记录失败不应打断当前播放；下一个保存时机继续尝试。
        }
      }
    } finally {
      saveInFlightRef.current = false;
      if (pendingSavesRef.current.size > 0) {
        void flushPendingSaves();
      }
    }
  };

  saveProgressRef.current = async (force = false) => {
    const currentItem = activeItemRef.current;
    const video = videoRef.current;
    const seconds = Number(video?.currentTime ?? progressRef.current.seconds) || 0;
    const duration = Number(video?.duration ?? progressRef.current.duration) || 0;
    const server = getServerUrl();
    const sessionId = getAuthSessionId();
    if (!currentItem?.remote || !server || !getToken() || duration <= 0 || seconds <= 0) return;
    const key = mediaKey(currentItem);
    if (!key) return;
    const now = Date.now();
    if (!force && now - lastSavedAtRef.current < 10000) return;
    pendingSavesRef.current.set(key, {
      server,
      sessionId,
      item: currentItem,
      episode: episodeRef.current,
      seconds,
      duration,
    });
    await flushPendingSaves();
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

  const chooseSource = async (candidate, { automatic = false, lineName = '', expectedGen = null } = {}) => {
    if (!candidate?.source) return false;
    const opGen = expectedGen ?? ++playbackContextGenRef.current;
    const opEpisode = episodeRef.current;
    const isStillCurrent = () => (
      playbackContextGenRef.current === opGen && episodeRef.current === opEpisode
    );
    const current = activeItemRef.current;
    const unit = current?.kind === 'variety' ? '期' : '集';
    if (!automatic) {
      if (probeControllerRef.current) {
        probeControllerRef.current.abort();
        probeControllerRef.current = null;
      }
      setRetestingSources(false);
      switchingSourceRef.current = false;
      manualSwitchingRef.current = true;
      pendingOldRouteErrorRef.current = '';
    }

    let next = lineName ? applySourceLine(candidate, lineName) : candidate;
    if (!automatic) {
      attemptedSourcesRef.current.delete(attemptKey(next, lineName || next.activeLine));
    }

    const targetLabel = `${candidate.source_name || candidate.source || '线路'}${lineName ? ` [${lineName}]` : ''}`;
    setSwitchingSource(true);
    setRouteState({ status: 'loading', message: `正在切换到：${targetLabel}…` });
    let succeeded = false;
    try {
      const missingEpisode = !hasPlayableEpisode(next, opEpisode);
      const needsLineExpand = isTVBoxBridgeSource(next.source) && getSourceLines(next).length === 0;
      if (missingEpisode || needsLineExpand) {
        try {
          const loaded = await loadVideoDetail(
            next.source,
            next.remoteId || next.id,
            next.title || current?.title || '',
            lineName ? { line: lineName } : {},
          );
          if (!isStillCurrent()) return false;
          next = {
            ...next,
            ...loaded,
            poster: loaded.poster || next.poster || current?.poster || '',
            hero: loaded.hero || next.hero || current?.hero || current?.poster || '',
            kind: current?.kindKnown === false ? loaded.kind : current?.kind || next.kind || loaded.kind,
            weight: next.weight ?? loaded.weight,
          };
          if (lineName) {
            next = applySourceLine(next, lineName);
          }
        } catch (error) {
          if (!isStillCurrent()) return false;
          if (!hasPlayableEpisode(next, opEpisode)) {
            attemptedSourcesRef.current.add(attemptKey(next, lineName || next.activeLine));
            setRouteState({ status: 'error', message: error instanceof Error ? error.message : '线路详情获取失败' });
            return false;
          }
        }
      }

      if (!isStillCurrent()) return false;
      if (!hasPlayableEpisode(next, opEpisode)) {
        attemptedSourcesRef.current.add(attemptKey(next, lineName || next.activeLine));
        setRouteState({ status: 'error', message: `该线路没有第 ${opEpisode} ${unit}的播放地址` });
        return false;
      }

      if (automatic) {
        const nextInputKey = playbackInputKey(next, opEpisode);
        if (nextInputKey && failedPlaybackInputsRef.current.has(nextInputKey)) {
          attemptedSourcesRef.current.add(attemptKey(next, lineName || next.activeLine));
          return false;
        }
      }

      const latestCurrent = activeItemRef.current || current;
      const baseOptions = realRemoteSources(latestCurrent?.sourceOptions?.length ? latestCurrent.sourceOptions : sourceOptions);
      const candidateKey = sourceIdentity(candidate);
      const nextOptions = baseOptions.some((source) => sourceIdentity(source) === candidateKey)
        ? baseOptions.map((source) => (sourceIdentity(source) === candidateKey ? next : source))
        : [next, ...baseOptions];

      const hadAppliedResume = resumeAppliedRef.current;
      const liveSeconds = Number(videoRef.current?.currentTime ?? progressRef.current.seconds) || 0;
      const pendingSwitchSeconds = sourceSwitchResumeRef.current?.episode === opEpisode
        ? Number(sourceSwitchResumeRef.current.seconds) || 0
        : 0;
      const savedResume = resolveSavedResume(latestCurrent, item, initialEpisodeRef.current);
      const preserveSeconds = liveSeconds > 0
        ? liveSeconds
        : (pendingSwitchSeconds > 0
          ? pendingSwitchSeconds
          : (!hadAppliedResume && savedResume.episode === opEpisode && savedResume.seconds > 0 ? savedResume.seconds : 0));

      sourceSwitchResumeRef.current = preserveSeconds > 0
        ? { episode: opEpisode, seconds: preserveSeconds }
        : null;

      if (!automatic) {
        failedPlaybackInputsRef.current.clear();
      }
      setActiveItem({
        ...next,
        poster: next.poster || latestCurrent?.poster || '',
        hero: next.hero || latestCurrent?.hero || latestCurrent?.poster || '',
        record: next.record || latestCurrent?.record || item?.record,
        sourceOptions: nextOptions,
      });
      setResolvedSource({ original: '', url: '', mediaType: '', isLive: false, isBridge: false });
      setRetryKey((value) => value + 1);
      setPlaying(false);
      setMediaError('');
      setProgress(0);
      setTimeInfo({ currentTime: preserveSeconds, duration: 0 });
      progressRef.current = { seconds: preserveSeconds, duration: 0 };
      resumeAppliedRef.current = preserveSeconds > 0 ? false : hadAppliedResume;
      setSourceOpen(false);
      const lineSuffix = next.activeLine ? ` [${next.activeLine}]` : '';
      setRouteState({ status: 'success', message: `当前线路：${next.source_name || next.source || '可用线路'}${lineSuffix}` });
      succeeded = true;
      return true;
    } finally {
      if (playbackContextGenRef.current === opGen) {
        setSwitchingSource(false);
        if (!automatic) {
          const pendingError = pendingOldRouteErrorRef.current;
          manualSwitchingRef.current = false;
          pendingOldRouteErrorRef.current = '';
          if (!succeeded && pendingError) {
            if (!handlePlaybackFailureRef.current?.(pendingError)) {
              setMediaError(pendingError);
            }
          }
        }
      }
    }
  };

  const handleRetestSources = async () => {
    if (retestingSources || sourceOptions.length === 0) return;
    probeControllerRef.current?.abort();
    const controller = new AbortController();
    probeControllerRef.current = controller;
    const { signal } = controller;
    setRetestingSources(true);
    setRouteState({ status: 'loading', message: '正在重新测速所有线路…' });
    try {
      const result = await probeRemoteSources(sourceOptions, {
        concurrency: 3,
        maxProbeCount: 10,
        targetEpisode: episodeRef.current,
        force: true,
        signal,
        onUpdate: ({ testMap, rankedSources, completedCount, totalCount }) => {
          if (signal.aborted) return;
          setSourceTests(testMap || {});
          const realRanked = realRemoteSources(rankedSources);
          if (realRanked.length > 0) {
            setActiveItem((prev) => ({ ...prev, sourceOptions: realRanked }));
          }
          setRouteState({ status: 'loading', message: `正在重新测速线路（${completedCount}/${totalCount}）…` });
        },
      });
      if (signal.aborted) return;
      const finalTestMap = result?.testMap || {};
      setSourceTests(finalTestMap);
      const realRanked = realRemoteSources(result?.rankedSources?.length ? result.rankedSources : sourceOptions);
      if (realRanked.length > 0) {
        setActiveItem((prev) => ({ ...prev, sourceOptions: realRanked }));
      }
      const okCount = realRanked.filter((source) => finalTestMap[sourceIdentity(source)]?.status === 'ok').length;
      setRouteState({
        status: okCount > 0 ? 'success' : 'idle',
        message: okCount > 0
          ? `重新测速完成（共 ${okCount}/${Math.min(realRanked.length, 10) || realRanked.length} 条可用）`
          : '重新测速完成，暂未检测到高速可用线路',
      });
    } catch (error) {
      if (!signal.aborted) {
        setRouteState({ status: 'error', message: error instanceof Error ? error.message : '重新测速失败' });
      }
    } finally {
      if (probeControllerRef.current === controller) {
        probeControllerRef.current = null;
        setRetestingSources(false);
      }
    }
  };

  const handlePlaybackFailure = (message) => {
    if (manualSwitchingRef.current) {
      pendingOldRouteErrorRef.current = message || pendingOldRouteErrorRef.current || '当前线路无法播放';
      return true;
    }
    if (switchingSourceRef.current) return true;
    const current = activeItemRef.current;
    const ep = episodeRef.current;
    if (!current?.remote) return false;

    const currentAttempt = attemptKey(current);
    attemptedSourcesRef.current.add(currentAttempt);
    const currentUrl = current.episodes?.[ep - 1] || '';
    const currentInputKey = playbackInputKey(current, ep);
    if (currentInputKey) {
      failedPlaybackInputsRef.current.add(currentInputKey);
    }
    if (resolvedSourceRef.current.original === currentUrl && resolvedSourceRef.current.url) {
      failedPlaybackInputsRef.current.add(`${String(resolvedSourceRef.current.url).trim()}|${Boolean(current.proxyMode)}`);
    }

    if (isTVBoxBridgeSource(current.source)) {
      const lines = getSourceLines(current);
      const nextLine = lines.find((line) => {
        if (!line?.name || !line.episodes?.[ep - 1]) return false;
        if (line.name === current.activeLine) return false;
        if (currentUrl && line.episodes[ep - 1] === currentUrl && !current.activeLine) return false;
        const lineInputKey = `${String(line.episodes[ep - 1]).trim()}|${Boolean(current.proxyMode)}`;
        if (failedPlaybackInputsRef.current.has(lineInputKey)) return false;
        const key = attemptKey(current, line.name);
        return key !== currentAttempt && !attemptedSourcesRef.current.has(key);
      });
      if (nextLine) {
        const opGen = ++playbackContextGenRef.current;
        attemptedSourcesRef.current.add(attemptKey(current, nextLine.name));
        switchingSourceRef.current = true;
        setMediaError('');
        setRouteState({
          status: 'loading',
          message: `当前线路不可用，正在尝试：${current.source_name || current.source} [${nextLine.name}]…`,
        });
        chooseSource(current, { automatic: true, lineName: nextLine.name, expectedGen: opGen }).then((success) => {
          if (playbackContextGenRef.current !== opGen || episodeRef.current !== ep) return;
          switchingSourceRef.current = false;
          if (!success) handlePlaybackFailureRef.current?.(message || '线路详情获取失败，请继续尝试其他线路');
        }).catch(() => {
          if (playbackContextGenRef.current !== opGen || episodeRef.current !== ep) return;
          switchingSourceRef.current = false;
          handlePlaybackFailureRef.current?.(message || '线路切换失败，请继续尝试其他线路');
        });
        return true;
      }
    }

    const realOptions = realRemoteSources(current.sourceOptions?.length ? current.sourceOptions : sourceOptions);
    if (realOptions.length < 2) {
      if (attemptedSourcesRef.current.size > 1) {
        setRouteState({ status: 'error', message: '所有候选线路均无法播放，请手动选择线路' });
        setMediaError(message || '当前线路无法播放，请返回播放器切换线路');
      }
      return false;
    }

    const next = sortSourcesByProbe(realOptions, sourceTestsRef.current).find((candidate) => {
      if (!candidate?.source) return false;
      const key = attemptKey(candidate);
      if (key === currentAttempt || attemptedSourcesRef.current.has(key)) return false;
      const candidateInputKey = playbackInputKey(candidate, ep);
      if (candidateInputKey && failedPlaybackInputsRef.current.has(candidateInputKey)) {
        attemptedSourcesRef.current.add(key);
        return false;
      }
      return true;
    });
    if (!next) {
      setRouteState({ status: 'error', message: '所有候选线路均无法播放，请手动选择线路' });
      setMediaError(message || '当前线路无法播放，请返回播放器切换线路');
      return false;
    }

    const nextKey = attemptKey(next);
    const opGen = ++playbackContextGenRef.current;
    attemptedSourcesRef.current.add(nextKey);
    switchingSourceRef.current = true;
    setMediaError('');
    setRouteState({ status: 'loading', message: `当前线路不可用，正在尝试：${next.source_name || next.source || '下一条线路'}…` });
    chooseSource(next, { automatic: true, expectedGen: opGen }).then((success) => {
      if (playbackContextGenRef.current !== opGen || episodeRef.current !== ep) return;
      switchingSourceRef.current = false;
      if (!success) handlePlaybackFailureRef.current?.(message || '线路详情获取失败，请继续尝试其他线路');
    }).catch(() => {
      if (playbackContextGenRef.current !== opGen || episodeRef.current !== ep) return;
      switchingSourceRef.current = false;
      handlePlaybackFailureRef.current?.(message || '线路切换失败，请继续尝试其他线路');
    });
    return true;
  };

  const handlePlaybackFailureRef = useRef(handlePlaybackFailure);
  handlePlaybackFailureRef.current = handlePlaybackFailure;

  useEffect(() => {
    if (!sourceUrl) {
      setResolvedSource({ original: '', url: '', mediaType: '', isLive: false, isBridge: false });
      return undefined;
    }
    let cancelled = false;
    resolvePlaybackInfo(sourceUrl)
      .then((info) => {
        if (cancelled) return;
        const resolved = typeof info === 'string'
          ? { url: info, mediaType: '', isLive: false, isBridge: false }
          : (info || {});
        setResolvedSource({
          original: sourceUrl,
          url: resolved.url || '',
          mediaType: String(resolved.mediaType || '').toLowerCase(),
          isLive: Boolean(resolved.isLive),
          isBridge: Boolean(resolved.isBridge),
        });
      })
      .catch((error) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : '播放地址解析失败';
        if (!handlePlaybackFailureRef.current?.(message)) setMediaError(message);
      });
    return () => { cancelled = true; };
  }, [sourceUrl, retryKey]);

  useMediaSource(videoRef, effectivePlaybackUrl, setMediaError, '', fallbackPlaybackUrl, handlePlaybackFailure, retryKey, { forceHls: isHlsSource, isLive: isLivePlayback, nativeDirectUrl: playbackUrl });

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
    if (isCountdownActive) {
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
  const playerBackdrop = useResolvedImage(activeItem.hero || activeItem.poster, posterFallback, { preferProxy: true });
  const playerPoster = useResolvedImage(activeItem.poster, '', { preferProxy: true });

  return (
    <div className={`player-page ${controlsVisible ? '' : 'controls-hidden'}`} data-tv-focus-scope="active" data-tv-player-root="true" onPointerMove={wakeControls} onPointerDown={wakeControls}>
      {!playing && <div className="player-backdrop" style={playerBackdrop.src ? { backgroundImage: `url("${playerBackdrop.src}")` } : undefined} />}
      {!playing && <div className="player-shade" />}
      <div className="player-topbar">
        <button type="button" className="player-back tv-focusable" onClick={onBack}><Icon name="ArrowLeft" /> <span>{activeItem.title}</span></button>
        <div className="player-top-actions">
          {sourceOptions.length > 0 && (
            <button type="button" className="player-source-trigger tv-focusable" onClick={() => setSourceOpen(true)}>
              <span>线路：{sourceDisplayLabel}</span>
              {currentProbeSummary && (
                <span className={`source-badge is-${currentProbeTone}`}>{currentProbeSummary}</span>
              )}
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
            const switchResume = sourceSwitchResumeRef.current;
            const sameEpisodeSwitchSeconds = switchResume && switchResume.episode === episode
              ? Number(switchResume.seconds) || 0
              : 0;
            const savedResume = resolveSavedResume(activeItem, item, initialEpisodeRef.current);
            const savedEpisodeSeconds = savedResume.episode === episode ? savedResume.seconds : 0;
            const resumeSeconds = sameEpisodeSwitchSeconds > 0 ? sameEpisodeSwitchSeconds : savedEpisodeSeconds;
            if (!resumeAppliedRef.current && resumeSeconds > 0 && Number.isFinite(media.duration) && media.duration > resumeSeconds + 2) {
              media.currentTime = resumeSeconds;
              resumeAppliedRef.current = true;
              sourceSwitchResumeRef.current = null;
            } else if (switchResume && switchResume.episode === episode && Number.isFinite(media.duration) && media.duration > 0) {
              sourceSwitchResumeRef.current = null;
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
            if (activeItem.kind !== 'movie' && episode < episodeCount) {
              setNextEpisodeCountdown({ episode, remaining: 5 });
            }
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
      {isCountdownActive && (
        <div className="next-episode-card">
          <span>下一集将在 {nextEpisodeCountdown.remaining} 秒后播放</span>
          <div>
            <button
              type="button"
              className="tv-focusable"
              onClick={() => {
                const nextEpisode = nextEpisodeCountdown.episode + 1;
                setNextEpisodeCountdown(null);
                onEpisodeChange?.(nextEpisode);
              }}
            >
              立即播放
            </button>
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
                    setNextEpisodeCountdown(null);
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
            <div className="source-modal-header">
              <div>
                <span className="eyebrow">播放源</span>
                <h2>选择线路</h2>
              </div>
              <button
                type="button"
                className="source-retest-button tv-focusable"
                onClick={handleRetestSources}
                disabled={retestingSources || sourceOptions.length === 0}
              >
                {retestingSources ? <LoaderCircle className="spin" size={16} /> : <RefreshCw size={16} />}
                <span>{retestingSources ? '测速中…' : '重新测速'}</span>
              </button>
            </div>
            <p className="source-modal-note">已按画质、测速与可用性自动优选线路，也可以手动切换。</p>
            {sourceOptions.map((source) => {
              const key = sourceIdentity(source);
              const selected = Boolean(key && key === currentSourceKey);
              const info = sourceTests[key];
              const tone = getProbeTone(info);
              const summary = formatProbeSummary(info);
              const count = Number(source.episodes?.length || info?.episodeCount || 0);
              const lines = isTVBoxBridgeSource(source.source) ? getSourceLines(source) : [];
              return (
                <div key={key} className="source-option-group">
                  <button
                    type="button"
                    className={`source-option tv-focusable ${selected ? 'is-selected' : ''}`}
                    onClick={() => chooseSource(source)}
                    disabled={switchingSource}
                  >
                    <span>
                      <strong>
                        {source.source_name || source.source || '未知线路'}
                        {source.activeLine ? ` · ${source.activeLine}` : ''}
                      </strong>
                      <small>
                        {count ? `${count} ${episodeUnit}` : '需要进入详情解析播放地址'}
                        {Number(source.weight) > 0 ? ` · 权重 ${source.weight}` : ''}
                      </small>
                    </span>
                    <span className="source-option-right">
                      <span className={`source-badge is-${tone}`}>{summary}</span>
                      {selected && <Icon name="Check" size={20} />}
                    </span>
                  </button>
                  {lines.length > 1 && (
                    <div className="source-line-list" data-tv-focus-row="horizontal">
                      {lines.map((line) => {
                        const lineSelected = selected && (activeItem.activeLine || '') === line.name;
                        return (
                          <button
                            key={`${key}:${line.name}`}
                            type="button"
                            className={`source-line-chip tv-focusable ${lineSelected ? 'is-selected' : ''}`}
                            onClick={() => chooseSource(source, { lineName: line.name })}
                            disabled={switchingSource}
                          >
                            {line.name}
                            {line.episodes?.length ? ` (${line.episodes.length})` : ''}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
