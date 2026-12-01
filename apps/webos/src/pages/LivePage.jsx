import { useEffect, useMemo, useRef, useState } from 'react';
import { Radio, Search } from 'lucide-react';

import {
  buildServerUrl,
  deleteFavorite,
  ensurePageFocus,
  focusWithoutScroll,
  getServerUrl,
  getToken,
  loadLiveChannels,
  loadLiveSources,
  precheckLiveStream,
  saveFavorite,
  savePlayRecord,
  setupRemoteKeys,
} from '../lib';
import { DIRECT_VIDEO_EXTENSION_RE, isHlsPlaybackUrl, useMediaSource } from '../hooks/useMediaSource';
import { useResolvedImage } from '../hooks/useResolvedImage';
import { Icon, findFirstByPriority } from '../components/Common';

const LIVE_LAST_KEY = 'moontvplus.webos.live.last';
const LIVE_PRECHECK_TIMEOUT_MS = 5000;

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

export function LivePage({ onBack, library, onLibraryChanged, registerBackHandler }) {
  const remote = Boolean(getServerUrl());
  const [sources, setSources] = useState([]);
  const [source, setSource] = useState('');
  const [channelListState, setChannelListState] = useState({ source: '', items: [] });
  const [channelReloadAttempt, setChannelReloadAttempt] = useState(0);
  const channels = channelListState.source === source ? channelListState.items : [];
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
  const userSelectedSourceRef = useRef(false);
  const channelsLoadingRef = useRef(false);
  const liveControlsTimerRef = useRef(null);
  const channelOsdTimerRef = useRef(null);
  const wasLoadingRef = useRef(remote);
  const hadChannelsRef = useRef(false);
  const prevLiveSourceOpenRef = useRef(false);
  const prevFullscreenRef = useRef(false);
  const remoteActionsRef = useRef(null);
  const backActionRef = useRef(null);
  const sourcesRef = useRef(sources);
  const onLibraryChangedRef = useRef(onLibraryChanged);

  sourcesRef.current = sources;
  onLibraryChangedRef.current = onLibraryChanged;

  const persistSelectedChannel = (item, targetSource = source) => {
    if (!item || !targetSource) return;
    const sourceInfo = sourcesRef.current.find((candidate) => candidate.key === targetSource)
      || { key: targetSource, name: targetSource };
    try {
      localStorage.setItem(LIVE_LAST_KEY, JSON.stringify({ source: targetSource, id: item.id }));
    } catch {
      // Ignore storage errors on TV WebView.
    }
    void savePlayRecord(toLiveLibraryItem(item, sourceInfo), 1, 0, 0)
      .then(() => onLibraryChangedRef.current?.())
      .catch(() => {});
  };

  const selectChannel = (item, targetSource = source) => {
    setChannel(item);
    setPlaying(true);
    setLiveError('');
    persistSelectedChannel(item, targetSource);
  };

  const switchLiveSource = (nextSource, options = {}) => {
    userSelectedSourceRef.current = true;
    if (!options.preservePending) {
      pendingChannelRef.current = null;
    }
    setChannelListState({ source: '', items: [] });
    setChannel(null);
    setPlaying(false);
    setLiveError('');
    setSelectedGroup('全部');
    setQuery('');
    setVisibleCount(120);
    setSource(nextSource);
  };

  useEffect(() => () => window.clearTimeout(channelOsdTimerRef.current), []);

  useEffect(() => {
    if (!remote) return undefined;
    let cancelled = false;
    setStatus({ loading: true, error: '' });
    loadLiveSources()
      .then((items) => {
        if (cancelled) return;
        setSources(items);
        if (userSelectedSourceRef.current || pendingChannelRef.current?.explicit) {
          return;
        }
        let last = null;
        try { last = JSON.parse(localStorage.getItem(LIVE_LAST_KEY) || 'null'); } catch { last = null; }
        const defaultSource = last?.source && items.some((item) => item.key === last.source)
          ? last.source
          : items[0]?.key || '';
        setSource((current) => (current || userSelectedSourceRef.current ? current : defaultSource));
      })
      .catch((error) => {
        if (cancelled || userSelectedSourceRef.current || channelsLoadingRef.current) return;
        setStatus({ loading: false, error: error instanceof Error ? error.message : '获取直播源失败' });
      })
      .finally(() => {
        if (!cancelled && !channelsLoadingRef.current) {
          setStatus((value) => ({ ...value, loading: false }));
        }
      });
    return () => { cancelled = true; };
  }, [remote]);

  useEffect(() => {
    if (!remote || !source) return undefined;
    let cancelled = false;
    channelsLoadingRef.current = true;
    setChannelListState({ source: '', items: [] });
    setChannel(null);
    setPlaying(false);
    setLiveError('');
    setStatus({ loading: true, error: '' });
    loadLiveChannels(source)
      .then((items) => {
        if (cancelled) return;
        setChannelListState({ source, items });
        setSelectedGroup('全部');
        setQuery('');
        setVisibleCount(120);
        const pending = pendingChannelRef.current;
        const matchedPending = pending && pending.source === source ? pending : null;
        if (matchedPending) {
          pendingChannelRef.current = null;
        }
        const last = readLastLiveChannel();
        const restored = matchedPending
          ? items.find((item) => String(item.id) === String(matchedPending.id)) || null
          : last?.source === source
            ? items.find((item) => String(item.id) === String(last.id)) || null
            : null;
        if (restored && matchedPending?.explicit) {
          selectChannel(restored, source);
        } else {
          setChannel(restored);
          setPlaying(Boolean(restored));
        }
      })
      .catch((error) => {
        if (cancelled) return;
        if (pendingChannelRef.current?.source === source) {
          pendingChannelRef.current = null;
        }
        setChannelListState({ source: '', items: [] });
        setChannel(null);
        setPlaying(false);
        setStatus({ loading: false, error: error instanceof Error ? error.message : '获取频道列表失败' });
      })
      .finally(() => {
        if (!cancelled) {
          channelsLoadingRef.current = false;
          setStatus((value) => ({ ...value, loading: false }));
        }
      });
    return () => {
      cancelled = true;
      channelsLoadingRef.current = false;
    };
  }, [remote, source, channelReloadAttempt]);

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
    let timedOut = false;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    setLiveStreamType({ url: channelUrl, type: 'checking' });

    const timer = window.setTimeout(() => {
      timedOut = true;
      controller?.abort();
      if (!cancelled) {
        setLiveStreamType({ url: channelUrl, type: 'unknown' });
      }
    }, LIVE_PRECHECK_TIMEOUT_MS);

    Promise.resolve()
      .then(() => precheckLiveStream(channelUrl, source, controller ? { signal: controller.signal } : undefined))
      .then((result) => {
        if (cancelled || timedOut) return;
        const detected = result?.type === 'm3u8' ? 'm3u8' : 'native';
        setLiveStreamType({ url: channelUrl, type: detected });
      })
      .catch(() => {
        if (!cancelled && !timedOut) {
          setLiveStreamType({ url: channelUrl, type: 'unknown' });
        }
      })
      .finally(() => {
        window.clearTimeout(timer);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller?.abort();
    };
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
    if (!quickSource || !quickId) return;
    userSelectedSourceRef.current = true;
    if (quickSource !== source) {
      pendingChannelRef.current = { source: quickSource, id: quickId, explicit: true };
      switchLiveSource(quickSource, { preservePending: true });
      return;
    }
    if (channelListState.source === source && channels.length > 0) {
      pendingChannelRef.current = null;
      const found = channels.find((candidate) => String(candidate.id) === quickId);
      if (found) selectChannel(found);
      return;
    }
    pendingChannelRef.current = { source: quickSource, id: quickId, explicit: true };
    const isLoadingChannels = channelsLoadingRef.current || (status.loading && !status.error);
    if (!isLoadingChannels && (Boolean(status.error) || channels.length === 0)) {
      setChannelReloadAttempt((value) => value + 1);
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

  const liveChannelPoster = useResolvedImage(channel?.logo, '', { preferProxy: true });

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
      {liveError && (
        <div className="inline-error">
          <Icon name="Info" size={19} />
          {liveError}
          <button
            type="button"
            className="text-action tv-focusable"
            onClick={() => {
              setLiveError('');
              setRetryKey((value) => value + 1);
            }}
          >
            重试
          </button>
        </div>
      )}
      <div className="live-layout">
        <section
          ref={liveStageRef}
          className={`live-stage ${isFullscreen ? 'is-fullscreen' : ''} ${isFullscreen && !liveControlsVisible ? 'controls-hidden' : ''}`}
          data-tv-focus-scope={isFullscreen ? 'active' : undefined}
          onPointerMove={wakeLiveControls}
          onPointerDown={wakeLiveControls}
          onDoubleClick={toggleFullscreen}
        >
          {channel?.url ? (
            <video
              ref={liveVideoRef}
              className="live-video"
              poster={liveChannelPoster.src || undefined}
              autoPlay
              playsInline
              onCanPlay={(event) => {
                const media = event.currentTarget;
                if (media.paused) media.play().catch(() => {});
              }}
              onPlay={() => {
                setPlaying(true);
                setLiveError('');
              }}
              onPause={() => setPlaying(false)}
            />
          ) : (
            <div className="live-stage-art">
              <Radio size={46} />
              <strong>{status.loading ? '正在加载频道…' : channel?.title || '请选择频道'}</strong>
              <span>{channel?.subtitle || '确认频道后开始播放'}</span>
              <small>{remote ? '方向键浏览频道，确认键切换' : '请先在“我的”中配置服务器'}</small>
            </div>
          )}
          {channelOsd && (
            <div className="live-channel-osd" role="status" aria-live="polite">
              <strong>#{channelOsd.number} {channelOsd.title}</strong>
              <span>{channelOsd.group}</span>
            </div>
          )}
          <div className="live-stage-controls" data-tv-focus-row={isFullscreen ? 'horizontal' : undefined}>
            <button type="button" className="primary-action tv-focusable" onClick={toggleLivePlayback} disabled={!channel?.url}>
              {channel?.url ? <Icon name={playing ? 'Pause' : 'Play'} /> : <Icon name="Play" />}
              <span>{playing ? '暂停' : '播放'}</span>
            </button>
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
              <div className="section-heading">
                <h2>频道</h2>
                <button type="button" className="modal-close tv-focusable" onClick={() => setShowFullscreenChannels(false)}>
                  <Icon name="X" />
                </button>
              </div>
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
                  {item.title}
                  <span>{item.subtitle}</span>
                </button>
              ))}
            </div>
          )}
        </section>
        <aside className="channel-list">
          <div className="section-heading">
            <h2>频道</h2>
            <span>{filteredChannels.length} 个</span>
          </div>
          {quickChannels.length > 0 && (
            <div className="live-quick">
              <span className="channel-tool-label">最近与收藏</span>
              <div className="live-quick-row" data-tv-focus-row="horizontal">
                {quickChannels.map((item) => (
                  <button type="button" key={item.libraryKey} className="quick-channel tv-focusable" onClick={() => activateQuickChannel(item)}>
                    {item.title}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="live-channel-tools">
            <div className="live-groups" data-tv-focus-row="horizontal" aria-label="频道分组">
              {groups.map((group) => (
                <button
                  key={group}
                  type="button"
                  className={`group-chip tv-focusable ${selectedGroup === group ? 'is-selected' : ''}`}
                  onClick={() => {
                    setSelectedGroup(group);
                    setVisibleCount(120);
                  }}
                >
                  {group}
                </button>
              ))}
            </div>
            <label className="live-search">
              <Search size={17} />
              <input
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setVisibleCount(120);
                }}
                placeholder="搜索频道"
                aria-label="搜索频道"
              />
            </label>
          </div>
          {visibleChannels.map((item) => (
            <div className={`channel-card-wrap ${channel?.id === item.id ? 'is-selected' : ''}`} key={item.id}>
              <button
                type="button"
                className={`channel-card tv-focusable ${channel?.id === item.id ? 'is-selected' : ''}`}
                onClick={() => handleChannelCardClick(item)}
              >
                <span className="channel-mark" style={{ backgroundColor: item.accent }} /> <span className="channel-card-text"><strong>{item.title}</strong><small>{item.subtitle}</small></span>
                <Icon name={channel?.id === item.id ? 'Check' : 'ChevronRight'} size={20} />
              </button>
              <button
                type="button"
                className="channel-favorite tv-focusable"
                onClick={(event) => toggleLiveFavorite(event, item)}
                aria-label={library?.favorites?.[liveLibraryKey(source, item.id)] ? `取消收藏 ${item.title}` : `收藏 ${item.title}`}
              >
                <Icon name="Heart" size={18} />
              </button>
            </div>
          ))}
          {visibleCount < filteredChannels.length && (
            <button type="button" className="text-action tv-focusable channel-more" onClick={() => setVisibleCount((value) => value + 120)}>
              加载更多频道
              <Icon name="ChevronDown" size={17} />
            </button>
          )}
        </aside>
      </div>
      {liveSourceOpen && (
        <div className="modal-scrim" role="dialog" aria-modal="true" aria-label="选择直播源">
          <div className="source-modal">
            <button type="button" className="modal-close tv-focusable" onClick={() => setLiveSourceOpen(false)}>
              <Icon name="X" />
            </button>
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
                    userSelectedSourceRef.current = true;
                    if (item.key !== source) {
                      switchLiveSource(item.key);
                    } else {
                      const isLoadingChannels = channelsLoadingRef.current || (status.loading && !status.error);
                      if (!isLoadingChannels && (Boolean(status.error) || channels.length === 0)) {
                        pendingChannelRef.current = null;
                        setChannelReloadAttempt((value) => value + 1);
                      }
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
