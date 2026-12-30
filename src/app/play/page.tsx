/* eslint-disable @typescript-eslint/ban-ts-comment, @typescript-eslint/no-explicit-any, react-hooks/exhaustive-deps, no-console, @next/next/no-img-element */

'use client';

import type ArtplayerInstance from 'artplayer';
import { AlertCircle, ArrowLeft, Cloud, FileText, Heart, Keyboard, Link2, Loader2, Play, RefreshCw, Router, Search, Sparkles, Star, Users, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { isAnimeCategoryText } from '@/lib/anime-keyword-expr';
import { fetchChineseTitle } from '@/lib/anime-schedule-search';
import { createAnime4KRenderer } from '@/lib/anime4k';
import { getAuthInfoFromBrowserCookie } from '@/lib/auth';
import {
  clearDanmakuCacheByTitle,
  convertDanmakuFormat,
  getDanmakuById,
  getDanmakuFromCache,
  getEpisodes,
  initDanmakuModule,
  loadDanmakuDisplayState,
  loadDanmakuSettings,
  saveDanmakuDisplayState,
  saveDanmakuSettings,
  searchAnime,
} from '@/lib/danmaku/api';
import {
  getDanmakuAnimeId,
  getDanmakuSearchKeyword,
  getDanmakuSourceIndex,
  getManualDanmakuSelection,
  saveDanmakuAnimeId,
  saveDanmakuSearchKeyword,
  saveDanmakuSourceIndex,
  saveManualDanmakuSelection,
} from '@/lib/danmaku/selection-memory';
import { cleanEpisodeDisplayName, matchDanmakuEpisode } from '@/lib/danmaku/format';
import {
  type DanmakuOffsets,
  loadDanmakuOffsets,
  offsetDanmakuTimes,
  saveDanmakuOffsets,
} from '@/lib/danmaku/offsets';
import {
  getCachedDanmakuEpisodes,
  setCachedDanmakuEpisodes,
} from '@/lib/danmaku/episodes-cache';
import type { DanmakuAnime, DanmakuComment, DanmakuEpisode, DanmakuSelection, DanmakuSettings } from '@/lib/danmaku/types';
import type { EpisodeTitleCorrection } from '@/lib/episode-title-correction';
import {
  EPISODE_TITLE_CORRECTION_EVENT,
  getEpisodeTitleCorrection,
} from '@/lib/episode-title-correction';
import {
  deleteFavorite,
  deleteSkipConfig,
  generateStorageKey,
  getCachedPlayRecordsSnapshot,
  getPlaybackRecords,
  queuePlaybackSnapshot,
  unconfirmedEpisode,
  retargetUnconfirmedEpisode,
  type UnconfirmedEpisode,
  getDanmakuFilterConfig,
  getEpisodeFilterConfig,
  getSkipConfig,
  isFavorited,
  migratePlayRecord,
  type PlayRecord,
  saveFavorite,
  savePlayRecord,
  saveSkipConfig,
  subscribeToDataUpdates,
} from '@/lib/db.client';
import { getDoubanDetail } from '@/lib/douban.client';
import { isEpisodeHiddenByFilter, normalizeEpisodeFilterConfig } from '@/lib/episode-filter';
import { appendSpecialSourceParam } from '@/lib/special-source.client';
import {
  buildEpisodeProgressContentKey,
  getEpisodeResumeTime,
  loadLocalEpisodeProgress,
  pruneLocalEpisodeProgressStorage,
  saveLocalEpisodeProgress,
} from '@/lib/episode-progress';
import { isNetdiskSource, normalizeNetdiskSource } from '@/lib/netdisk/source';
import {
  applyTVBoxPlaybackLine,
  mergeTVBoxBridgePlaybackSources,
  restoreTVBoxBridgePlaybackLine,
} from '@/lib/tvbox-bridge.playback';
import {
  loadBridgeDetail,
  probeTVBoxBridgePlaybackLines,
  resolveTVBoxBridgePlaybackUrl,
} from '@/lib/tvbox-bridge.client';
import {
  buildSourceTestKey,
  getActiveTVBoxBridgeLine,
  getTVBoxBridgeLines,
  isTVBoxBridgeSource,
  resolveEpisodeIndexForLine,
  TVBOX_BRIDGE_MAX_TEST_LINES,
} from '@/lib/tvbox-bridge.shared';
import {
  calculateSeekTime,
  DEFAULT_QUICK_FORWARD_SECONDS,
  DEFAULT_SEEK_STEP_SECONDS,
  loadStoredSeconds,
  normalizeStoredSeconds,
  QUICK_FORWARD_STORAGE_KEY,
  SEEK_STEP_STORAGE_KEY,
} from '@/lib/player-seek-settings';
import {
  getRecommendationCache,
  recommendationCacheKeys,
  setRecommendationCache,
} from '@/lib/recommendations/cache';
import { getIndexedDBVideoPlaybackUrl } from '@/lib/indexeddb-video-cache';
import { firstPlayableCandidate } from '@/lib/playback-probe.client';
import {
  convertSubtitleFileToVttObjectUrl,
  CUSTOM_SUBTITLE_ACCEPT,
} from '@/lib/subtitle-converter';
import { getTMDBImageUrl } from '@/lib/tmdb.search';
import { DanmakuFilterConfig, EpisodeFilterConfig, SearchResult, SourceVideoInfo } from '@/lib/types';
import { searchCatalogTitle, videoSearchTerm } from '@/lib/catalog-title-search';
import { animeSeriesQuery, animeTitleKey, getMainlandAnimeTitle, sameAnimeEdition } from '@/lib/mainland-anime-title';
import { fetchPlaySearch, readPlaySearchCache, writePlaySearchCache } from '@/lib/play-catalog-search.client';
import { type AnimeSourceIdentity, createPlaySourceMatcher, matchesAnimeSource, inferPlayType, isLazyDetailSource, matchesPlayTitleAndYear, normalizePlayTitle } from '@/lib/play-source-search';
import { createEpisodeProbeStore } from '@/lib/episode-probes';
import { compareProbeResults, probeSpeedKBps, probeTier, sourceProbeKey } from '@/lib/source-probe-order';
import { observePlaybackQuality } from '@/lib/playback-quality.client';
import { filteredBridgeVod, isBridgeStream } from '@/lib/native-bridge-hls.client';
import { playbackBandwidthRatio, recordPlayingFragment } from '@/lib/playback-bandwidth';
import { collectQuickSamples, type SampleMedia } from '@/lib/quick-source-preference';
import { probeMedia, qualityFromWidth, webProbeSourceType, UnsupportedMediaProbeError } from '@/lib/media-probe.client';
import { base58Decode, processImageUrl, SpeedTestError } from '@/lib/utils';
import {
  isDuanjuTypeName,
  isDuanjuVerticalDisabled,
} from '@/lib/duanju.client';
import {
  createAdFilteringHlsLoader,
  loadCustomAdFilterCode,
} from '@/lib/hls-ad-filter.client';
import { useEnableAIComments } from '@/hooks/useEnableAIComments';
import { useEnableComments } from '@/hooks/useEnableComments';
import { useWatchRoomContextSafe } from '@/components/WatchRoomProvider';
import {
  getRoomRemotePlaybackRate,
  isRemoteRoomRateActive,
  usePlaySync,
} from '@/hooks/usePlaySync';

import AIChatPanel from '@/components/AIChatPanel';
import AIComments from '@/components/AIComments';
import CorrectDialog from '@/components/CorrectDialog';
import DanmakuFilterSettings from '@/components/DanmakuFilterSettings';
import DetailPanel from '@/components/DetailPanel';
import DoubanComments from '@/components/DoubanComments';
import DownloadEpisodeSelector from '@/components/DownloadEpisodeSelector';
import Drawer from '@/components/Drawer';
import EpisodeSelector from '@/components/EpisodeSelector';
import LoadingStyle, {
  LoadingErrorStyle,
  type LoadingStep,
} from '@/components/LoadingStyle';
import PageLayout from '@/components/PageLayout';
import PansouSearch from '@/components/PansouSearch';
import ProxyImage from '@/components/ProxyImage';
import { useSite } from '@/components/SiteProvider';
import SmartRecommendations from '@/components/SmartRecommendations';
import Toast, { ToastProps } from '@/components/Toast';
import VideoCard from '@/components/VideoCard';

import { useDownload } from '@/contexts/DownloadContext';

// 扩展 HTMLVideoElement 类型以支持 hls 属性
declare global {
  interface HTMLVideoElement {
    hls?: any;
  }
}

// Wake Lock API 类型声明
interface WakeLockSentinel {
  released: boolean;
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void): void;
  removeEventListener(type: 'release', listener: () => void): void;
}

const BRIDGE_PROBE_TIMEOUT_MS = 15000;

interface PlayFallbackRecommendation {
  key: string;
  item: SearchResult;
  episodes?: number;
  sourceNames: string[];
  doubanId?: number;
}

type PlaybackSelection = { source: SearchResult; selectedLine?: string; trial?: boolean };
type SourceBatch = (sources: SearchResult[]) => void;

function canTestPlaybackSource(source: SearchResult) {
  return !['openlist', 'emby', 'xiaoya'].includes(source.source) &&
    !source.source.startsWith('emby_') && !source.source.startsWith('script:');
}

type CustomSubtitleEngine = 'native' | 'jassub' | 'bitsub';
type PlaybackSourceBadge = 'local' | 'offline' | null;
type HarmonyHlsPlaybackMode = 'hlsjs' | 'native';
type NetdiskHlsPlaybackMode = 'hlsjs' | 'native';

interface CustomSubtitleState {
  name: string;
  format: string;
  episodeIndex: number;
  engine: CustomSubtitleEngine;
  url?: string;
  content?: string;
  /** bitsub 引擎（PGS 位图字幕）的原始二进制内容 */
  binaryContent?: ArrayBuffer;
}

interface SourceSubtitleItem {
  label: string;
  url: string;
  fallbackUrl?: string;
  fallbackFormat?: string;
  format?: string;
  sourceFormat?: string;
  codec?: string;
  renderMode?: 'native' | 'jassub' | 'bitsub';
}

interface BitsubRendererInstance {
  dispose?: () => void;
}

interface JassubSubtitleInstance {
  setTrack?: (content: string) => void | Promise<void>;
  setTrackByUrl?: (url: string) => void | Promise<void>;
  freeTrack?: () => void | Promise<void>;
  destroy?: () => void | Promise<void>;
}

const PLAYBACK_RATE_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const AUTO_PLAY_NEXT_STORAGE_KEY = 'autoPlayNextEpisode';
const HARMONY_HLS_PLAYBACK_MODE_KEY = 'harmony_hls_playback_mode';
const NETDISK_HLS_PLAYBACK_MODE_KEY = 'netdisk_hls_playback_mode';
const JASSUB_ASSET_BASE = '/assets/jassub';
const JASSUB_CJK_FONT_FAMILY = 'noto sans cjk sc';
const JASSUB_CJK_FONT_URL = `${JASSUB_ASSET_BASE}/NotoSansCJK-Regular.ttc`;
const ADVANCED_SUBTITLE_FORMATS = new Set(['ass', 'ssa']);
const BITSUB_SUBTITLE_FORMATS = new Set(['pgs', 'sup']);
// libbitsub 以原生 ESM 形式自托管在 public/libbitsub/（由 next.config.js 从
// node_modules 拷贝），运行时绕过 webpack 加载，避免 wasm 胶水被 swc 压缩破坏。
// 注意必须运行时构造 URL：字面量 import('/libbitsub/...') 会被 OpenNext 的
// esbuild 在 server 产物里当作可解析模块而报 Could not resolve
const getBitsubModuleUrl = () =>
  new URL('/libbitsub/dist/index.js', window.location.href).href;

const isHlsProxyUrl = (url: string) =>
  url.includes('/api/proxy-m3u8') || url.includes('/api/proxy/vod/m3u8');

const isHlsPlaybackUrl = (url: string) =>
  /\.m3u8?(?:$|[/?#])/i.test(url) || isHlsProxyUrl(url);

const isLazyEpisodePlaybackUrl = (url: string) =>
  /^\/api\/(?:xiaoya|openlist|tvbox-bridge|netdisk\/(?:115|123|quark|uc|baidu)|source-script)\/play/.test(url);

interface LazyEpisodePlayback {
  url: string;
  mediaType?: string;
  needsParse?: boolean;
  refresh14m?: boolean;
  qualities?: Array<{ name: string; url: string }>;
}

async function resolveLazyEpisodePlayback(
  url: string,
  signal?: AbortSignal
): Promise<LazyEpisodePlayback> {
  if (url.startsWith('/api/tvbox-bridge/play')) {
    const data = await resolveTVBoxBridgePlaybackUrl(url, signal);
    return {
      ...data,
      qualities: data.qualities as LazyEpisodePlayback['qualities'],
    };
  }
  const separator = url.includes('?') ? '&' : '?';
  const response = await fetch(`${url}${separator}format=json`, { signal });
  return response.json();
}

const isVodProxyPlaylist = (url: string) =>
  url.toLowerCase().includes('.m3u') ||
  !/\.(mp4|flv|webm|mkv|avi|mov)(\?.*)?$/i.test(url);

const getVodProxyPlaybackUrl = (url: string, source: string) =>
  `/api/proxy/vod/m3u8?url=${encodeURIComponent(url)}&source=${encodeURIComponent(source)}`;

const TVBOX_LINE_PROBE_TIMEOUT_MS = 6000;

const PLAY_SHORTCUT_GROUPS = [
  {
    title: '播放控制',
    items: [
      { keys: ['空格'], description: '播放 / 暂停' },
      { keys: ['←', '→'], description: '快退 / 快进（快进/倒退时间）' },
      { keys: ['P'], description: '快捷快进' },
      { keys: ['↑', '↓'], description: '音量增加 / 减少' },
      { keys: ['F'], description: '切换全屏' },
    ],
  },
  {
    title: '剧集切换',
    items: [
      { keys: ['Alt', '←'], description: '上一集' },
      { keys: ['Alt', '→'], description: '下一集' },
    ],
  },
  {
    title: '倍速控制',
    items: [
      { keys: ['小键盘 +'], description: '提高一档倍速' },
      { keys: ['小键盘 -'], description: '降低一档倍速' },
      { keys: ['小键盘 /'], description: '恢复 1x' },
    ],
  },
];

/* -----------------------------------------------------------------------------
 * 初始化加载动画（后台「个性化配置 → 初始化加载样式」可切换旧版/方格/魔法阵）
 *
 * 步骤按真实入口生成，不是固定四步：
 *   directplay 入口 → 直链 → 就绪（两步，不经优选）
 *   其余入口       → 搜索/详情 → 优选 → 就绪（优选会被优选开关整个跳过）
 * 「搜索」用于没带 source/id 的入口，「详情」用于带 source+id 的入口，
 * 两者是第一步的两副面孔，不是先后两步。
 *
 * 款式本身见 components/LoadingStyle。
 * -------------------------------------------------------------------------- */
type LoadingStepKey = 'search' | 'detail' | 'direct' | 'prefer' | 'ready';

const LOADING_STEP_META: Record<LoadingStepKey, LoadingStep> = {
  search: { label: '搜索', icon: <Search /> },
  detail: { label: '详情', icon: <FileText /> },
  direct: { label: '直链', icon: <Link2 /> },
  prefer: { label: '优选', icon: <Star /> },
  ready: { label: '就绪', icon: <Play /> },
};

/* 播放器遮罩只有两步：初始化，然后播放。
 * 换源、换集对观众都只是「要播了」，用「换源」这类内部说法没人看得懂。 */
const VIDEO_LOAD_STEPS: LoadingStep[] = [
  { label: '初始化', icon: <Loader2 /> },
  { label: '播放', icon: <Play /> },
];

function printLinePreferenceLog(event: string, data: Record<string, unknown>) {
  // 电视浏览器和部分日志面板会把额外的对象参数转成 [object Object]。
  console.log(`[线路优选] ${event} ${JSON.stringify(data)}`);
}

// Commit writes in click order even when the next video is already playing.
function queuePlayerWrite(queue: { current: Promise<void> }, work: () => Promise<void>) {
  const next = queue.current.then(work);
  queue.current = next.catch(() => undefined);
  return next;
}

function syncAnime4KCanvasAspectRatio(
  player: ArtplayerInstance,
  canvas: HTMLCanvasElement
) {
  const { width, height, margin } = player.video.style;
  canvas.style.width = width || '100%';
  canvas.style.height = height || '100%';
  canvas.style.margin = margin;
  canvas.style.objectFit = player.aspectRatio === 'default' ? 'contain' : 'fill';
}

type DanmakuTimeline = ReturnType<typeof convertDanmakuFormat>;
type DanmakuMatchContext = { episodeOffset: number; isCurrent: () => boolean };

async function getCachedEpisodeDanmaku(
  title: string,
  episodeIndex: number,
  episodeOffset: number,
  manualEpisodeId: number | null
) {
  const cached = await getDanmakuFromCache(title, episodeIndex);
  const cachedEpisodeId = cached?.metadata?.episodeId;
  // 本地导入的弹幕和手动选择的分集不受自动匹配偏移影响。
  const useBaseCache = manualEpisodeId
    ? cachedEpisodeId === manualEpisodeId
    : episodeOffset === 0;
  if (cached && (!cachedEpisodeId || useBaseCache)) return cached;
  if (episodeOffset !== 0 && !manualEpisodeId) {
    return getDanmakuFromCache(title, episodeIndex, episodeOffset);
  }
  return null;
}

function PlayPageClient() {
  const LOCAL_TRANSCODER_BASE_URL = 'http://localhost:19080';
  const router = useRouter();
  const searchParams = useSearchParams();
  const enableComments = useEnableComments();
  const enableAIComments = useEnableAIComments();
  const { addDownloadTask } = useDownload();
  const { siteName, tmdbConfigured } = useSite();

  // 获取 Proxy M3U8 Token
  const proxyToken = typeof window !== 'undefined' ? process.env.NEXT_PUBLIC_PROXY_M3U8_TOKEN || '' : '';

  // 获取用户认证信息
  const authInfo = typeof window !== 'undefined' ? getAuthInfoFromBrowserCookie() : null;

  // 离线下载功能配置
  const enableOfflineDownload = typeof window !== 'undefined'
    ? (window as any).RUNTIME_CONFIG?.ENABLE_OFFLINE_DOWNLOAD || false
    : false;
  const hasOfflinePermission = authInfo?.role === 'owner' || authInfo?.role === 'admin';

  // -----------------------------------------------------------------------------
  // 状态变量（State）
  // -----------------------------------------------------------------------------
  const [loading, setLoading] = useState(true);
  // 初始阶段/文案按入口定：带 source+id 是「获取详情」，directplay 是「准备直链」，
  // 都不该在首帧闪一下「搜索」（详见 initAll 里对应的赋值点）。
  const [loadingStage, setLoadingStage] = useState<
    'searching' | 'preferring' | 'fetching' | 'ready'
  >(() =>
    searchParams.get('source') && searchParams.get('id')
      ? 'fetching'
      : 'searching'
  );
  const [loadingMessage, setLoadingMessage] = useState(() =>
    searchParams.get('source') === 'directplay'
      ? '🎬 正在准备直链播放...'
      : searchParams.get('source') && searchParams.get('id')
        ? '🎬 正在获取视频详情...'
        : '🔍 正在搜索播放源...'
  );
  // 加载步骤模型的入口参数只在首帧定格：initAll 拿到详情后会把 source/id 写回 URL、
  // 删掉 prefer（见 ~5814），若让步骤跟着 searchParams 现算，方格会在「就绪」那一刻
  // 从 搜索/优选/就绪(3 格) 塌成 详情/就绪(2 格)。冻结进入时的参数避免这次切换。
  const [initialLoadParams] = useState(() => ({
    source: searchParams.get('source'),
    id: searchParams.get('id'),
    prefer: searchParams.get('prefer'),
    line: searchParams.get('line'),
    reload: searchParams.get('_reload'),
    resolveScheduleTitle: searchParams.get('scheduleTitle') === '1',
  }));
  const [error, setError] = useState<string | null>(null);
  const [startupTrial, setStartupTrial] = useState(false);
  const [detail, setDetail] = useState<SearchResult | null>(null);

  // TMDB背景图
  const [tmdbBackdrop, setTmdbBackdrop] = useState<string | null>(null);
  // TMDB 分集名称（按 episode_number-1 索引），复用背景请求解析出的 tmdbId 获取
  const [tmdbEpisodeNames, setTmdbEpisodeNames] = useState<string[]>([]);
  // 背景请求解析出的 tmdbId 字符串（形如 "tv:123"），供拉取分集名复用
  const [resolvedTmdbIdStr, setResolvedTmdbIdStr] = useState<string | null>(
    null
  );
  // 已发起 TMDB 分集名请求的 id，避免重复拉取
  const tmdbEpisodesFetchedIdRef = useRef<string | null>(null);
  // 「禁用集数标题获取并切换」全局开关（本地设置，进入播放页时读取一次）
  const [globalTitleFetchDisabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('disableEpisodeTitleFetch') === 'true';
  });
  // 「手动矫正标题」按剧集配置：随当前标题 / 用户矫正而更新
  const [titleCorrection, setTitleCorrection] = useState<EpisodeTitleCorrection>(
    {}
  );

  // 收藏状态
  const [favorited, setFavorited] = useState(false);

  // 网盘搜索弹窗状态
  const [showPansouDialog, setShowPansouDialog] = useState(false);
  const [netdiskSearchEnabled, setNetdiskSearchEnabled] = useState(false);

  // AI问片状态
  const [showAIChat, setShowAIChat] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiDefaultMessageWithVideo, setAiDefaultMessageWithVideo] = useState('');

  // 纠错弹窗状态
  const [showCorrectDialog, setShowCorrectDialog] = useState(false);

  // 详情面板状态
  const [showDetailPanel, setShowDetailPanel] = useState(false);

  // 快捷键说明弹窗状态
  const [showShortcutDialog, setShowShortcutDialog] = useState(false);

  useEffect(() => {
    if (!showShortcutDialog) {
      return;
    }

    const handleShortcutDialogKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowShortcutDialog(false);
      }
    };

    document.addEventListener('keydown', handleShortcutDialogKeyDown);
    return () => {
      document.removeEventListener('keydown', handleShortcutDialogKeyDown);
    };
  }, [showShortcutDialog]);

  // 大屏设备检测（判断选集面板是否在右侧）
  const [isLargeScreen, setIsLargeScreen] = useState(false);

  // 检测是否为大屏设备
  useEffect(() => {
    const checkScreenSize = () => {
      setIsLargeScreen(window.innerWidth >= 768); // md断点
    };

    checkScreenSize();
    window.addEventListener('resize', checkScreenSize);
    return () => window.removeEventListener('resize', checkScreenSize);
  }, []);

  // 抽屉管理：打开指定抽屉时关闭其他抽屉
  const openDrawer = (drawerName: 'pansou' | 'aiChat' | 'correct' | 'detail') => {
    if (!isLargeScreen) {
      // 小屏设备不需要互斥
      switch (drawerName) {
        case 'pansou':
          setShowPansouDialog(true);
          break;
        case 'aiChat':
          setShowAIChat(true);
          break;
        case 'correct':
          setShowCorrectDialog(true);
          break;
        case 'detail':
          setShowDetailPanel(true);
          break;
      }
      return;
    }

    // 大屏设备：关闭其他抽屉
    setShowPansouDialog(drawerName === 'pansou');
    setShowAIChat(drawerName === 'aiChat');
    setShowCorrectDialog(drawerName === 'correct');
    setShowDetailPanel(drawerName === 'detail');
  };

  // 检查AI功能是否启用
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const enabled =
        (window as any).RUNTIME_CONFIG?.AI_ENABLED &&
        (window as any).RUNTIME_CONFIG?.AI_ENABLE_PLAYPAGE_ENTRY;
      setAiEnabled(enabled);

      // 加载AI默认消息配置
      const defaultMsg = (window as any).RUNTIME_CONFIG?.AI_DEFAULT_MESSAGE_WITH_VIDEO;
      if (defaultMsg) {
        setAiDefaultMessageWithVideo(defaultMsg);
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setNetdiskSearchEnabled(
        !!(window as any).RUNTIME_CONFIG?.NETDISK_SEARCH_ENABLED
      );
    }
  }, []);

  // 网页全屏状态 - 控制导航栏的显示隐藏
  const [isWebFullscreen, setIsWebFullscreen] = useState(false);
  // 原生全屏状态
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);

  // 监听浏览器原生全屏事件
  useEffect(() => {
    const handleFullscreenChange = () => {
      const isFullscreen = !!document.fullscreenElement;
      setIsNativeFullscreen(isFullscreen);
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('mozfullscreenchange', handleFullscreenChange);
    document.addEventListener('MSFullscreenChange', handleFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('mozfullscreenchange', handleFullscreenChange);
      document.removeEventListener('MSFullscreenChange', handleFullscreenChange);
    };
  }, []);

  // 组件卸载时清理定时器
  useEffect(() => {
    return () => {
      clearRefreshTimer();
    };
  }, []);

  // 跳过片头片尾配置
  const [skipConfig, setSkipConfig] = useState<{
    enable: boolean;
    intro_time: number;
    outro_time: number;
  }>({
    enable: false,
    intro_time: 0,
    outro_time: 0,
  });
  const skipConfigRef = useRef(skipConfig);
  useEffect(() => {
    skipConfigRef.current = skipConfig;
  }, [
    skipConfig,
    skipConfig.enable,
    skipConfig.intro_time,
    skipConfig.outro_time,
  ]);

  const autoPlayNextRef = useRef(true);
  useEffect(() => {
    try {
      autoPlayNextRef.current =
        localStorage.getItem(AUTO_PLAY_NEXT_STORAGE_KEY) !== 'false';
    } catch {
      // 无法读取本地设置时保持默认开启。
    }
  }, []);

  // 快捷快进（P 键和控制栏按钮，默认 90 秒）
  const [quickForwardSeconds, setQuickForwardSeconds] = useState(() =>
    loadStoredSeconds(
      QUICK_FORWARD_STORAGE_KEY,
      DEFAULT_QUICK_FORWARD_SECONDS
    )
  );
  const quickForwardSecondsRef = useRef(quickForwardSeconds);
  useEffect(() => {
    quickForwardSecondsRef.current = quickForwardSeconds;
  }, [quickForwardSeconds]);

  // 左右方向键快进/倒退（默认 10 秒）
  const [seekStepSeconds, setSeekStepSeconds] = useState(() =>
    loadStoredSeconds(SEEK_STEP_STORAGE_KEY, DEFAULT_SEEK_STEP_SECONDS)
  );
  const seekStepSecondsRef = useRef(seekStepSeconds);
  useEffect(() => {
    seekStepSecondsRef.current = seekStepSeconds;
  }, [seekStepSeconds]);

  // 跳过检查的时间间隔控制
  const lastSkipCheckRef = useRef(0);

  // 去广告开关（从 localStorage 继承，默认 true）
  const [blockAdEnabled, setBlockAdEnabled] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const v = localStorage.getItem('enable_blockad');
      if (v !== null) return v === 'true';
    }
    return true;
  });
  const blockAdEnabledRef = useRef(blockAdEnabled);
  useEffect(() => {
    blockAdEnabledRef.current = blockAdEnabled;
  }, [blockAdEnabled]);

  // 本地设置「禁用短剧竖屏模式」：影响是否渲染「短剧模式」入口，
  // 所以挂载后再读 localStorage，别让 SSR/CSR 首屏不一致
  const [duanjuVerticalDisabled, setDuanjuVerticalDisabled] = useState(false);
  useEffect(() => {
    setDuanjuVerticalDisabled(isDuanjuVerticalDisabled());
  }, []);

  // 工具栏去广告开关：用于外部播放器及鸿蒙原生 HLS，默认 false
  const [externalPlayerAdBlock, setExternalPlayerAdBlock] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const v = localStorage.getItem('external_player_adblock');
      if (v !== null) return v === 'true';
    }
    return false;
  });
  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('external_player_adblock', String(externalPlayerAdBlock));
    }
  }, [externalPlayerAdBlock]);

  // 自定义去广告代码（从服务器获取并缓存）
  const bridgePlayback = useRef<{ seq: number; url: string } | null>(null);
  const nativeBridgeRequest = useRef<AbortController | null>(null);
  const customAdFilterCodeRef = useRef<string>('');

  // 初始化时获取自定义去广告代码（缓存/版本校验都在 lib/hls-ad-filter.client 里）
  useEffect(() => {
    let cancelled = false;
    loadCustomAdFilterCode().then((code) => {
      if (!cancelled) customAdFilterCodeRef.current = code;
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Anime4K超分相关状态
  const [webGPUSupported, setWebGPUSupported] = useState<boolean>(false);
  const [anime4kEnabled, setAnime4kEnabled] = useState<boolean>(false);
  const [anime4kMode, setAnime4kMode] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const v = localStorage.getItem('anime4k_mode');
      if (v !== null) return v;
    }
    return 'ModeA';
  });
  const [anime4kScale, setAnime4kScale] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      const v = localStorage.getItem('anime4k_scale');
      if (v !== null) return parseFloat(v);
    }
    return 2.0;
  });
  const anime4kRef = useRef<any>(null);
  const anime4kEnabledRef = useRef(anime4kEnabled);
  const anime4kModeRef = useRef(anime4kMode);
  const anime4kScaleRef = useRef(anime4kScale);
  useEffect(() => {
    anime4kEnabledRef.current = anime4kEnabled;
    anime4kModeRef.current = anime4kMode;
    anime4kScaleRef.current = anime4kScale;
  }, [anime4kEnabled, anime4kMode, anime4kScale]);

  // 检测WebGPU支持
  useEffect(() => {
    const checkWebGPUSupport = async () => {
      if (typeof navigator === 'undefined' || !('gpu' in navigator)) {
        setWebGPUSupported(false);
        console.log('WebGPU不支持：浏览器不支持WebGPU API');
        return;
      }

      try {
        // 修复anime4k-webgpu库的buffer size限制问题
        // 在全局层面patch requestAdapter，确保所有adapter都有正确的limits
        const originalRequestAdapter = (navigator as any).gpu.requestAdapter.bind((navigator as any).gpu);

        (navigator as any).gpu.requestAdapter = async (options?: any) => {
          const adapter = await originalRequestAdapter(options);
          if (!adapter) return adapter;

          // 保存原始的requestDevice方法
          const originalRequestDevice = adapter.requestDevice.bind(adapter);

          // 重写requestDevice方法，添加必要的buffer size限制
          adapter.requestDevice = async (descriptor?: any) => {
            const adapterLimits = adapter.limits;

            // 合并用户提供的descriptor和我们需要的limits
            const enhancedDescriptor = {
              ...descriptor,
              requiredLimits: {
                ...descriptor?.requiredLimits,
                // 使用adapter支持的最大值，但不超过2GB
                maxBufferSize: Math.min(adapterLimits.maxBufferSize || 2147483648, 2147483648),
                maxStorageBufferBindingSize: Math.min(adapterLimits.maxStorageBufferBindingSize || 1073741824, 1073741824),
              }
            };

            console.log('WebGPU设备请求配置:', enhancedDescriptor.requiredLimits);
            return originalRequestDevice(enhancedDescriptor);
          };

          return adapter;
        };

        const adapter = await (navigator as any).gpu.requestAdapter();
        if (!adapter) {
          setWebGPUSupported(false);
          console.log('WebGPU不支持：无法获取GPU适配器');
          return;
        }

        setWebGPUSupported(true);
        console.log('WebGPU支持检测：✅ 支持');
        console.log('Adapter limits:', {
          maxBufferSize: adapter.limits.maxBufferSize,
          maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize
        });
      } catch (err) {
        setWebGPUSupported(false);
        console.log('WebGPU不支持：', err);
      }
    };

    checkWebGPUSupport();
  }, []);

  // 弹幕相关状态
  const [danmakuSettings, setDanmakuSettings] = useState<DanmakuSettings>(
    loadDanmakuSettings()
  );
  const [danmakuFilterConfig, setDanmakuFilterConfig] = useState<DanmakuFilterConfig | null>(null);
  const danmakuFilterConfigRef = useRef<DanmakuFilterConfig | null>(null);
  const [episodeFilterConfig, setEpisodeFilterConfig] = useState<EpisodeFilterConfig | null>(null);
  const episodeFilterConfigRef = useRef<EpisodeFilterConfig | null>(null);
  const [currentDanmakuSelection, setCurrentDanmakuSelection] =
    useState<DanmakuSelection | null>(null);
  const [danmakuEpisodesList, setDanmakuEpisodesList] = useState<
    Array<{ episodeId: number; episodeTitle: string }>
  >([]);
  // 弹幕自动装填是否已「尘埃落定」（搜索完成/无源/已禁用）。
  // 动漫优先用弹幕，需等它落定后再决定是否降级拉取 TMDB 分集名。
  const [danmakuAutoLoadSettled, setDanmakuAutoLoadSettled] = useState(false);
  const [danmakuLoading, setDanmakuLoading] = useState(false);
  const [danmakuCount, setDanmakuCount] = useState(0);
  const [danmakuOriginalCount, setDanmakuOriginalCount] = useState(0);
  const danmakuPluginRef = useRef<any>(null);
  const danmakuSettingsRef = useRef(danmakuSettings);

  // 弹幕显示状态的 ref，初始化时从 localStorage 读取
  const danmakuDisplayStateRef = useRef<boolean>(
    (() => {
      const saved = loadDanmakuDisplayState();
      return saved !== false; // null 或 true 都返回 true
    })()
  );

  // 弹幕热力图完全禁用开关（默认不禁用，即启用热力图功能）
  const [danmakuHeatmapDisabled, setDanmakuHeatmapDisabled] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const v = localStorage.getItem('danmaku_heatmap_disabled');
      if (v !== null) return v === 'true';
    }
    return false; // 默认不禁用
  });
  const danmakuHeatmapDisabledRef = useRef(danmakuHeatmapDisabled);
  useEffect(() => {
    danmakuHeatmapDisabledRef.current = danmakuHeatmapDisabled;
  }, [danmakuHeatmapDisabled]);

  // 弹幕热力图开关（默认开启）
  const [danmakuHeatmapEnabled, setDanmakuHeatmapEnabled] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const v = localStorage.getItem('danmaku_heatmap_enabled');
      if (v !== null) return v === 'true';
    }
    return true; // 默认开启
  });
  const danmakuHeatmapEnabledRef = useRef(danmakuHeatmapEnabled);
  useEffect(() => {
    danmakuHeatmapEnabledRef.current = danmakuHeatmapEnabled;
  }, [danmakuHeatmapEnabled]);

  // 多条弹幕匹配结果
  const [danmakuMatches, setDanmakuMatches] = useState<DanmakuAnime[]>([]);
  const [showDanmakuSourceSelector, setShowDanmakuSourceSelector] = useState(false);
  const [showDanmakuFilterSettings, setShowDanmakuFilterSettings] = useState(false);
  const [currentSearchKeyword, setCurrentSearchKeyword] = useState<string>(''); // 当前搜索使用的关键词
  const [toast, setToast] = useState<ToastProps | null>(null);
  const [isTranscoding, setIsTranscoding] = useState(false);

  useEffect(() => {
    danmakuSettingsRef.current = danmakuSettings;
  }, [danmakuSettings]);

  // 初始化弹幕模块（清理过期缓存）
  useEffect(() => {
    initDanmakuModule();
  }, []);

  // 加载弹幕过滤配置
  useEffect(() => {
    const loadFilterConfig = async () => {
      try {
        const config = await getDanmakuFilterConfig();
        if (config) {
          setDanmakuFilterConfig(config);
          danmakuFilterConfigRef.current = config;
        } else {
          // 如果没有配置，设置默认空配置
          const defaultConfig: DanmakuFilterConfig = { rules: [] };
          setDanmakuFilterConfig(defaultConfig);
          danmakuFilterConfigRef.current = defaultConfig;
        }

        // 加载集数过滤配置
        const episodeConfig = await getEpisodeFilterConfig();
        if (episodeConfig) {
          const normalizedEpisodeConfig = normalizeEpisodeFilterConfig(episodeConfig);
          setEpisodeFilterConfig(normalizedEpisodeConfig);
          episodeFilterConfigRef.current = normalizedEpisodeConfig;
        } else {
          const defaultEpisodeConfig: EpisodeFilterConfig = normalizeEpisodeFilterConfig();
          setEpisodeFilterConfig(defaultEpisodeConfig);
          episodeFilterConfigRef.current = defaultEpisodeConfig;
        }
      } catch (error) {
        console.error('加载过滤配置失败:', error);
      }
    };
    loadFilterConfig();
  }, []);

  // 同步弹幕过滤配置到ref
  useEffect(() => {
    danmakuFilterConfigRef.current = danmakuFilterConfig;
  }, [danmakuFilterConfig]);

  // 同步集数过滤配置到ref
  useEffect(() => {
    episodeFilterConfigRef.current = episodeFilterConfig;
  }, [episodeFilterConfig]);

  // 视频基本信息
  const [videoTitle, setVideoTitle] = useState(searchParams.get('title') || '');
  const [danmakuOffsetEdit, setDanmakuOffsetEdit] = useState<{
    title: string;
    offsets: DanmakuOffsets;
  } | null>(null);
  const danmakuOffsets = useMemo(
    () => danmakuOffsetEdit?.title === videoTitle
      ? danmakuOffsetEdit.offsets
      : loadDanmakuOffsets(videoTitle),
    [danmakuOffsetEdit, videoTitle]
  );
  const danmakuOffsetsRef = useRef(danmakuOffsets);
  useEffect(() => {
    danmakuOffsetsRef.current = danmakuOffsets;
  }, [danmakuOffsets]);
  const [videoYear, setVideoYear] = useState(searchParams.get('year') || '');
  const [videoCover, setVideoCover] = useState('');
  const [videoDoubanId, setVideoDoubanId] = useState(0);

  // 更新浏览器标题
  useEffect(() => {
    if (videoTitle) {
      document.title = `${siteName} - ${videoTitle}`;
    } else {
      document.title = siteName;
    }
  }, [videoTitle, siteName]);
  // 豆瓣评分数据
  const [doubanRating, setDoubanRating] = useState<{
    value: number;
    count: number;
    star_count: number;
  } | null>(null);
  // 豆瓣额外信息
  const [doubanCardSubtitle, setDoubanCardSubtitle] = useState<string>('');
  const [doubanAka, setDoubanAka] = useState<string[]>([]);
  const [doubanYear, setDoubanYear] = useState<string>(''); // 从 pubdate 提取的年份

  // 纠错后的描述信息（用于显示，不触发 detail 更新）
  const [correctedDesc, setCorrectedDesc] = useState<string>('');
  const [netdiskTMDBMeta, setNetdiskTMDBMeta] = useState<{
    desc?: string;
    poster?: string;
    year?: string;
    tmdbId?: number;
  } | null>(null);
  const [pendingNetdiskTMDBData, setPendingNetdiskTMDBData] = useState<any | null>(null);

  // 当前源和ID - source 直接存储完整格式（如 'emby_wumei' 或 'emby'）
  const [currentSource, setCurrentSource] = useState(normalizeNetdiskSource(searchParams.get('source')) || '');
  const [currentId, setCurrentId] = useState(searchParams.get('id') || '');
  const [fileName] = useState(searchParams.get('fileName') || ''); // 小雅源：用户点击的文件名
  const isDirectPlay = currentSource === 'directplay';

  useEffect(() => {
    setNetdiskTMDBMeta(null);
    setPendingNetdiskTMDBData(null);
  }, [currentSource, currentId]);

  // 解析 source 参数以获取 embyKey（仅用于 API 调用）
  const parseSourceForApi = (source: string): { source: string; embyKey?: string } => {
    source = normalizeNetdiskSource(source);
    if (source.startsWith('emby_')) {
      const key = source.substring(5);
      return { source: 'emby', embyKey: key };
    }
    return { source };
  };

  /** 网盘挂载类源：openlist / xiaoya / netdisk-* 等挂载网盘，视频无广告，可用原生 HLS 直连播放 */
  const isNetdiskMountSource = (source?: string | null) => {
    if (!source) return false;
    return source === 'openlist' || source === 'xiaoya' || isNetdiskSource(source);
  };

  /** 网盘挂载视频是否启用原生 HLS（仅支持原生 HLS 的浏览器且用户开启时生效） */
  const isNetdiskNativeHlsActive = (source?: string | null) =>
    isNetdiskMountSource(source) &&
    supportsNativeHls &&
    netdiskHlsPlaybackMode === 'native';

  /** 私人影库/网盘类源：配合 moontvplus-extension 跨域媒体模块，供 Anime4K 等读帧 */
  const needsPrivateSourceCrossOrigin = (source?: string | null) => {
    if (!source) return false;
    return (
      source === 'openlist' ||
      source === 'xiaoya' ||
      source === 'emby' ||
      source.startsWith('emby_') ||
      isNetdiskSource(source)
    );
  };

  const applyVideoCrossOrigin = (
    video: HTMLVideoElement | null,
    source?: string | null
  ) => {
    if (!video) return;
    // 私人影库/网盘类直链先乐观 CORS 模式加载：配「moontvplus 扩展」注入 ACAO，
    // Anime4K 才能读帧超分。单文件直链（openlist file）/网盘挂载原生 HLS 也先试
    // CORS，无 ACAO 的 CDN 首次播放 error 时一次性回退 no-cors（见 error 处理器）。
    if (
      needsPrivateSourceCrossOrigin(source ?? currentSourceRef.current) &&
      !mediaCorsFallbackRef.current
    ) {
      if (video.crossOrigin !== 'anonymous') {
        video.crossOrigin = 'anonymous';
      }
    } else if (video.crossOrigin) {
      // 切回普通源时去掉，避免无 CORS 的 CDN 在 CORS 模式下播挂
      video.crossOrigin = null;
    }
  };

  const isM3u8LikeUrl = (url?: string) => {
    if (!url) return false;
    const normalizedUrl = url.toLowerCase();
    return normalizedUrl.includes('.m3u8') || normalizedUrl.includes('/m3u8/');
  };

  const buildAbsoluteUrl = (url: string) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      return url;
    }
    return `${window.location.origin}${url.startsWith('/') ? '' : '/'}${url}`;
  };

  // 搜索所需信息
  const hongguoId = searchParams.get('hongguo') || '';
  const isHongguoEntry = /^\d{1,24}$/.test(hongguoId);
  const [searchTitle] = useState(searchParams.get('stitle') || '');
  const [searchType] = useState(searchParams.get('stype') || '');
  const [initialEpisodeProgressTitle] = useState(
    searchTitle || searchParams.get('title') || ''
  );
  const [initialEpisodeProgressYear] = useState(
    searchParams.get('year') || ''
  );

  // 全局开关或「本剧集被禁用」任一命中即禁用集数标题获取；
  // 矫正配置按标题（与传给 EpisodeSelector 的 videoTitle 一致）读取，随标题变化与矫正事件同步
  const episodeTitleFetchDisabled =
    globalTitleFetchDisabled || !!titleCorrection.disabled;
  useEffect(() => {
    const key = searchTitle || videoTitle;
    const sync = () => setTitleCorrection(getEpisodeTitleCorrection(key));
    sync();
    window.addEventListener(EPISODE_TITLE_CORRECTION_EVENT, sync);
    return () =>
      window.removeEventListener(EPISODE_TITLE_CORRECTION_EVENT, sync);
  }, [searchTitle, videoTitle]);
  const episodeProgressContentKey = useMemo(
    () =>
      buildEpisodeProgressContentKey({
        doubanId: videoDoubanId || detail?.douban_id,
        tmdbId: detail?.tmdb_id,
        title: initialEpisodeProgressTitle,
        year: initialEpisodeProgressYear,
        searchType,
      }),
    [
      detail?.douban_id,
      detail?.tmdb_id,
      initialEpisodeProgressTitle,
      initialEpisodeProgressYear,
      searchType,
      videoDoubanId,
    ]
  );

  // 是否需要优选
  const [needPrefer, setNeedPrefer] = useState(
    searchParams.get('prefer') === 'true'
  );
  const needPreferRef = useRef(needPrefer);
  useEffect(() => {
    needPreferRef.current = needPrefer;
  }, [needPrefer]);
  // 集数相关
  const [currentEpisodeIndex, setCurrentEpisodeIndex] = useState(() => {
    const episodeParam = searchParams.get('episode');
    if (episodeParam) {
      const episode = parseInt(episodeParam, 10);
      return episode > 0 ? episode - 1 : 0; // URL 中是 1-based，内部是 0-based
    }
    return 0;
  });

  // 房员跟随外部 URL 换集；本地选集不会重新应用旧的 episode 参数。
  const episodeParam = searchParams.get('episode');
  useEffect(() => {
    if (episodeParam) {
      const episode = parseInt(episodeParam, 10);
      setCurrentEpisodeIndex(episode > 0 ? episode - 1 : 0);
    }
  }, [episodeParam]);

  // 监听集数变化，移除已显示的跳转按钮
  useEffect(() => {
    // 移除已显示的跳转按钮
    if (playRecordJumpLayerRef.current && artPlayerRef.current) {
      try {
        artPlayerRef.current.layers.remove('play-record-jump');
        playRecordJumpLayerRef.current = null;
      } catch (err) {
        console.warn('[PlayRecordJump] 移除跳转按钮失败:', err);
      }
    }

    // 用户主动切集/自动下一集时不再弹“上次播放到 xx”。
    // 首次进入页面仍保留检查能力，用于展示继续播放提示。
    if (suppressPlayRecordJumpOnNextEpisodeChangeRef.current) {
      playRecordJumpInitialCheckRef.current = false;
      playRecordJumpDismissedRef.current = true;
      suppressPlayRecordJumpOnNextEpisodeChangeRef.current = false;
      return;
    }

    playRecordJumpInitialCheckRef.current = true;
    playRecordJumpDismissedRef.current = false;
  }, [currentEpisodeIndex]);

  // 监听 URL 参数变化，当切换到不同视频时重新加载页面
  useEffect(() => {
    const urlTitle = searchParams.get('title') || '';
    const reloadParam = searchParams.get('_reload');

    // 当前入口的 _reload 已经生效；详情回填标题时不能再次触发它。
    // 初始化期间 URL 更新通过路由 transition 同步，旧参数也不能触发重载。
    if (
      !loading &&
      reloadParam &&
      reloadParam !== initialLoadParams.reload &&
      urlTitle &&
      urlTitle !== videoTitle &&
      !isSourceChangingRef.current
    ) {
      console.log('[PlayPage] User clicked recommendation, reloading page');
      window.location.reload();
    }

    // 重置换源标记
    isSourceChangingRef.current = false;
  }, [searchParams, videoTitle, loading, initialLoadParams.reload]);

  const switchRequest = useRef(0);
  const pendingSwitch = useRef<number | null>(null);
  const skipWrites = useRef(Promise.resolve());
  const recordWrites = useRef(Promise.resolve());
  const fallbackRecord = useRef<UnconfirmedEpisode>(null);
  const pendingRecovery = useRef<{
    fromSource: string;
    fromId: string;
    targetKey: string;
    episode: number;
    playing: boolean;
  } | null>(null);
  const currentSourceRef = useRef(currentSource);
  const currentIdRef = useRef(currentId);
  const videoTitleRef = useRef(videoTitle);
  const videoYearRef = useRef(videoYear);
  const detailRef = useRef<SearchResult | null>(detail);
  const currentEpisodeIndexRef = useRef(currentEpisodeIndex);
  const isSourceChangingRef = useRef(false); // 标记是否正在换源

  // 同步最新值到 refs
  useEffect(() => {
    currentSourceRef.current = currentSource;
    currentIdRef.current = currentId;
    detailRef.current = detail;
    currentEpisodeIndexRef.current = currentEpisodeIndex;
    videoTitleRef.current = videoTitle;
    videoYearRef.current = videoYear;
  }, [
    currentSource,
    currentId,
    detail,
    currentEpisodeIndex,
    videoTitle,
    videoYear,
  ]);

  // 当集数改变时，重置下集预缓存标记
  useEffect(() => {
    nextEpisodePreCacheTriggeredRef.current = false;
    nextEpisodeDanmakuPreloadTriggeredRef.current = false;
    return () => {
      nextEpisodePreloadRef.current?.abort();
      nextEpisodePreloadRef.current = null;
    };
  }, [currentEpisodeIndex, currentSource, currentId, detail?.activeLine]);

  // 监听剧集切换，自动加载对应的弹幕
  const lastDanmakuLoadKeyRef = useRef<string | null>(null);
  const danmakuLoadVersionRef = useRef(0);
  const danmakuCommentsRequestRef = useRef<symbol | null>(null);
  const danmakuTimelineRef = useRef<{
    title: string;
    episodeIndex: number;
    data: DanmakuTimeline;
  } | null>(null);
  // 正在进行的弹幕加载（同一集并发去重，避免换集重建播放器时重复搜索导致选择弹窗弹出两次）
  const danmakuLoadInFlightRef = useRef<{ key: string; promise: Promise<'done' | 'retry'> } | null>(null);
  // 弹幕自动加载逻辑的最新引用（由下方 effect 赋值，供播放器插件就绪后重入同一流程）
  const danmakuEpisodeLoaderRef = useRef<((episodeIndex: number, match: DanmakuMatchContext) => Promise<'done' | 'retry'>) | null>(null);

  const renderDanmakuTimeline = (data: DanmakuTimeline) => {
    const shifted = offsetDanmakuTimes(data, danmakuOffsetsRef.current.seconds);
    const plugin = danmakuPluginRef.current;
    if (plugin) {
      const settings = danmakuSettingsRef.current;
      plugin.config({
        danmuku: shifted,
        speed: settings.speed,
        opacity: settings.opacity,
        fontSize: settings.fontSize,
        margin: [settings.marginTop, settings.marginBottom],
        synchronousPlayback: settings.synchronousPlayback,
      });
      plugin.load();
      artPlayerRef.current?.emit('danmaku:loaded');
    }
    setDanmakuCount(shifted.length);
    return shifted.length;
  };

  const applyDanmakuTimeline = (data: DanmakuTimeline) => {
    danmakuTimelineRef.current = {
      title: videoTitleRef.current,
      episodeIndex: currentEpisodeIndexRef.current,
      data,
    };
    const count = renderDanmakuTimeline(data);
    if (loadDanmakuDisplayState() === false) {
      danmakuPluginRef.current?.hide();
    } else {
      danmakuPluginRef.current?.show();
    }
    return count;
  };

  const handleDanmakuOffsetChange = (field: keyof DanmakuOffsets, value: number) => {
    const title = videoTitleRef.current;
    const previous = danmakuOffsetsRef.current;
    if (!title || previous[field] === value) return;

    const offsets = { ...previous, [field]: value };
    danmakuOffsetsRef.current = offsets;
    setDanmakuOffsetEdit({ title, offsets });
    saveDanmakuOffsets(title, offsets);
    if (field === 'episodes') {
      nextEpisodeDanmakuPreloadTriggeredRef.current = false;
      return;
    }

    const timeline = danmakuTimelineRef.current;
    if (timeline?.title === title && timeline.episodeIndex === currentEpisodeIndexRef.current) {
      const count = renderDanmakuTimeline(timeline.data);
      setCurrentDanmakuSelection((selection) =>
        selection ? { ...selection, danmakuCount: count } : selection
      );
    }
  };

  // 统一写入弹幕完整分集列表：更新 state，并按视频标题做 LRU 缓存，供下次进入复用
  const applyDanmakuEpisodes = useCallback(
    (episodes: Array<{ episodeId: number; episodeTitle: string }>) => {
      setDanmakuEpisodesList(episodes);
      setCachedDanmakuEpisodes(videoTitleRef.current, episodes);
    },
    []
  );

  // 自动加载指定集数弹幕的统一入口（剧集切换与播放器插件就绪共用，内部去重）
  // 返回 'done' 表示该集已处理（含已弹出选择弹窗）；'retry' 表示因弹幕插件未就绪等原因放弃，待插件就绪后可重新触发
  const loadDanmakuForEpisode = async (episodeIndex: number, retryCount = 0): Promise<'done' | 'retry'> => {
    if (isDirectPlay) return 'done';

    // 检查是否禁用了自动加载弹幕
    if (isDanmakuAutoLoadDisabled()) {
      console.log('[弹幕] 已禁用自动加载弹幕，跳过自动加载');
      setShowDanmakuSourceSelector(false);
      setDanmakuLoading(false);
      // 已禁用自动装填：弹幕不会自动到来，视为落定，允许动漫降级到 TMDB
      setDanmakuAutoLoadSettled(true);
      return 'done';
    }

    if (episodeIndex == null || episodeIndex < 0) {
      return 'done';
    }

    const title = videoTitleRef.current;
    const episodeOffset = danmakuOffsetsRef.current.episodes;
    const key = JSON.stringify([title, episodeIndex, episodeOffset]);
    if (lastDanmakuLoadKeyRef.current === key) {
      return 'done';
    }

    // 同一集已有加载在进行中：等待其结果，避免并发重复搜索（选择弹窗弹出两次的根源）
    const inFlight = danmakuLoadInFlightRef.current;
    if (inFlight?.key === key) {
      const result = await inFlight.promise;
      // 此前因弹幕插件未就绪而放弃，而本调用发生在插件就绪之后，重试一次
      if (result === 'retry' && danmakuPluginRef.current && retryCount < 2) {
        return loadDanmakuForEpisode(episodeIndex, retryCount + 1);
      }
      return result;
    }

    const loader = danmakuEpisodeLoaderRef.current;
    if (!loader) {
      return 'done';
    }

    lastDanmakuLoadKeyRef.current = null;
    const version = ++danmakuLoadVersionRef.current;
    const isCurrent = () =>
      danmakuLoadVersionRef.current === version &&
      videoTitleRef.current === title &&
      currentEpisodeIndexRef.current === episodeIndex &&
      danmakuOffsetsRef.current.episodes === episodeOffset;
    const run = loader(episodeIndex, { episodeOffset, isCurrent });
    danmakuLoadInFlightRef.current = { key, promise: run };
    const result = await run;
    if (danmakuLoadInFlightRef.current?.promise === run) {
      danmakuLoadInFlightRef.current = null;
    }
    if (!isCurrent()) return 'done';
    if (result === 'done') {
      // 标记该集已处理完毕
      lastDanmakuLoadKeyRef.current = key;
      // 弹幕自动装填流程已完成（含无源/已弹出选择器），标记落定
      setDanmakuAutoLoadSettled(true);
      return 'done';
    }
    // 'retry'：因弹幕插件未就绪而放弃；若此刻插件已就绪（本调用来自插件就绪回调等场景），重试一次
    if (danmakuPluginRef.current && retryCount < 2) {
      return loadDanmakuForEpisode(episodeIndex, retryCount + 1);
    }
    return result;
  };

  useEffect(() => {
    // 等待初始化完成（播放记录恢复完成）
    if (loading) {
      return;
    }

    if (isDirectPlay) {
      return;
    }

    // 检查集数是否有效
    if (currentEpisodeIndex < 0 || !videoTitle) {
      return;
    }

    console.log(`[弹幕] 剧集切换到第 ${currentEpisodeIndex + 1} 集，自动加载弹幕`);

    // 自动加载弹幕的逻辑（挂到 ref 上，供播放器插件就绪后通过 loadDanmakuForEpisode 重入）
    const loadDanmakuForCurrentEpisode = async (
      episodeIndex: number,
      match: DanmakuMatchContext
    ): Promise<'done' | 'retry'> => {
      const title = videoTitleRef.current;
      const { episodeOffset, isCurrent } = match;
      if (!title) {
        console.warn('[弹幕] 视频标题为空，无法加载弹幕');
        return 'retry';
      }

      console.log(`[弹幕] 开始加载第 ${episodeIndex + 1} 集弹幕`);

      danmakuTimelineRef.current = null;
      setCurrentDanmakuSelection(null);
      setDanmakuOriginalCount(0);
      setShowDanmakuSourceSelector(false);
      // 立即清空当前弹幕（使用 reset 方法，不触发显示/隐藏事件）
      if (danmakuPluginRef.current) {
        danmakuPluginRef.current.reset();
        // reset() 不会清空 option.danmuku，这里显式清空，
        // 避免换集后下一集无弹幕/加载失败时热力图残留上一集数据
        danmakuPluginRef.current.config({ danmuku: [] });
        danmakuPluginRef.current.load();
        setDanmakuCount(0);
        // 通知热力图立即擦除上一集曲线
        if (artPlayerRef.current) {
          artPlayerRef.current.emit('danmaku:loaded');
        }
      }

      const manualEpisodeId = getManualDanmakuSelection(title, episodeIndex);
      const matchEpisode = (episodes: DanmakuEpisode[]) =>
        matchDanmakuEpisode(
          episodeIndex,
          episodes,
          detailRef.current?.episodes_titles?.[episodeIndex],
          episodeOffset
        );

      // 先尝试从 IndexedDB 缓存加载
      try {
        const cachedData = await getCachedEpisodeDanmaku(title, episodeIndex, episodeOffset, manualEpisodeId);
        if (!isCurrent()) return 'done';
        if (cachedData && cachedData.comments.length > 0) {
          console.log(`[弹幕] 使用缓存: title="${title}", episodeIndex=${episodeIndex}, 数量=${cachedData.comments.length}`);

          // 如果弹幕插件还未初始化，放弃并等待插件就绪后重新触发
          if (!danmakuPluginRef.current) {
            console.log('[弹幕] 弹幕插件未初始化，等待插件就绪后重新加载');
            return 'retry';
          }

          setDanmakuLoading(true);

          // 转换弹幕格式
          let danmakuData = convertDanmakuFormat(cachedData.comments);

          // 手动应用过滤规则
          const filterConfig = danmakuFilterConfigRef.current;
          if (filterConfig && filterConfig.rules.length > 0) {
            const originalCount = danmakuData.length;
            danmakuData = danmakuData.filter((danmu) => {
              for (const rule of filterConfig.rules) {
                if (!rule.enabled) continue;
                try {
                  if (rule.type === 'normal') {
                    if (danmu.text.includes(rule.keyword)) {
                      return false;
                    }
                  } else if (rule.type === 'regex') {
                    if (new RegExp(rule.keyword).test(danmu.text)) {
                      return false;
                    }
                  }
                } catch (e) {
                  console.error('弹幕过滤规则错误:', e);
                }
              }
              return true;
            });
            const filteredCount = originalCount - danmakuData.length;
            if (filteredCount > 0) {
              console.log(`弹幕过滤: 原始 ${originalCount} 条，过滤 ${filteredCount} 条，剩余 ${danmakuData.length} 条`);
            }
          }

          // 应用弹幕数量限制
          const maxCount = typeof window !== 'undefined' ? parseInt(localStorage.getItem('danmakuMaxCount') || '5000', 10) : 0;
          let calculatedOriginalCount = 0;
          if (maxCount > 0 && danmakuData.length > maxCount) {
            const originalCount = danmakuData.length;
            const step = danmakuData.length / maxCount;
            const limitedData = [];
            for (let i = 0; i < maxCount; i++) {
              limitedData.push(danmakuData[Math.floor(i * step)]);
            }
            danmakuData = limitedData;
            calculatedOriginalCount = originalCount;
            setDanmakuOriginalCount(originalCount);
            console.log(`弹幕数量限制: 原始 ${originalCount} 条，限制到 ${danmakuData.length} 条`);
          } else {
            // 没有应用限制，不显示原始数量
            setDanmakuOriginalCount(0);
          }

          const count = applyDanmakuTimeline(danmakuData);
          console.log(`[弹幕] 缓存加载成功，共 ${count} 条`);

          // 更新当前选择状态（使用实时计算的数量）
          if (cachedData.metadata) {
            setCurrentDanmakuSelection({
              animeId: cachedData.metadata.animeId || 0,
              episodeId: cachedData.metadata.episodeId || 0,
              animeTitle: cachedData.metadata.animeTitle || '',
              episodeTitle: cachedData.metadata.episodeTitle || '',
              searchKeyword: cachedData.metadata.searchKeyword,
              danmakuCount: count,
              danmakuOriginalCount: calculatedOriginalCount > 0 ? calculatedOriginalCount : undefined,
            });
          }

          await new Promise((resolve) => setTimeout(resolve, 1500));
          if (isCurrent()) setDanmakuLoading(false);

          return 'done'; // 使用缓存成功，直接返回
        }
      } catch (error) {
        console.error('[弹幕] 读取缓存失败:', error);
      }
      if (!isCurrent()) return 'done';

      // 没有缓存，先检查是否有手动选择的剧集 ID
      console.log(`[弹幕] 第 ${episodeIndex + 1} 集缓存未命中`);

      // 检查是否有手动选择的剧集 ID
      if (manualEpisodeId) {
        console.log(`[弹幕记忆] 使用手动选择的剧集 ID: ${manualEpisodeId}`);
        if (!danmakuPluginRef.current) {
          console.log('[弹幕] 弹幕插件未初始化，等待插件就绪后重新加载');
          return 'retry';
        }
        try {
          // 需要获取完整的 selection 信息来调用 handleDanmakuSelect
          // 但这里只有 episodeId，所以保持直接调用 loadDanmaku
          setDanmakuLoading(true);
          await loadDanmaku(manualEpisodeId, undefined, { ...match, episodeOffset: 0 });
          console.log('[弹幕记忆] 使用手动选择的弹幕成功');
          return 'done'; // 使用手动选择成功，直接返回
        } catch (error) {
          console.error('[弹幕记忆] 使用手动选择的弹幕失败:', error);
          // 继续执行自动搜索
        }
      }
      if (!isCurrent()) return 'done';

      // 尝试使用保存的动漫ID自动匹配剧集
      const savedAnimeId = getDanmakuAnimeId(title);
      if (savedAnimeId) {
        console.log(`[弹幕记忆] 尝试使用保存的动漫ID: ${savedAnimeId}`);
        if (!danmakuPluginRef.current) {
          console.log('[弹幕] 弹幕插件未初始化，等待插件就绪后重新加载');
          return 'retry';
        }
        setDanmakuLoading(true);
        try {
          const episodesResult = await getEpisodes(savedAnimeId);
          if (!isCurrent()) return 'done';

          if (episodesResult.success && episodesResult.bangumi.episodes.length > 0) {
            // 根据当前集数选择对应的弹幕
            const episode = matchEpisode(episodesResult.bangumi.episodes);

            if (episode) {
              console.log(`[弹幕记忆] 使用保存的动漫ID匹配成功: ${episode.episodeTitle}`);

              const selection: DanmakuSelection = {
                animeId: savedAnimeId,
                episodeId: episode.episodeId,
                animeTitle: episodesResult.bangumi.animeTitle,
                episodeTitle: episode.episodeTitle,
              };

              applyDanmakuEpisodes(episodesResult.bangumi.episodes);

              // 通过统一的 handleDanmakuSelect 处理弹幕加载
              await handleDanmakuSelect(selection, false, match);
              return 'done'; // 匹配成功，直接返回
            } else {
              console.log('[弹幕记忆] 使用保存的动漫ID匹配失败，降级到关键词搜索');
            }
          }
        } catch (error) {
          console.error('[弹幕记忆] 使用保存的动漫ID失败:', error);
        }
      }
      if (!isCurrent()) return 'done';

      // 执行自动搜索弹幕（优先使用保存的关键词）
      console.log(`[弹幕] 开始自动搜索`);
      setDanmakuLoading(true);

      // 优先使用保存的搜索关键词，否则使用视频标题
      const savedKeyword = getDanmakuSearchKeyword(title);
      const searchKeyword = savedKeyword || title;
      console.log(`[弹幕] 搜索关键词: ${searchKeyword}${savedKeyword ? ' (使用保存的关键词)' : ' (使用视频标题)'}`);

      try {
        const searchResult = await searchAnime(searchKeyword);
        if (!isCurrent()) return 'done';

        if (searchResult.success && searchResult.animes.length > 0) {
          // 应用智能过滤：优先匹配年份和标题
          const videoYear = detailRef.current?.year;
          const filteredAnimes = filterDanmakuSources(
            searchResult.animes,
            title,
            videoYear
          );

          // 如果有多个匹配结果，先检查是否有记忆的选择
          if (filteredAnimes.length > 1) {
            console.log(`找到 ${filteredAnimes.length} 个弹幕源`);

            // 检查是否有上次选择的下标
            const rememberedIndex = getDanmakuSourceIndex(title);
            if (rememberedIndex !== null && rememberedIndex < filteredAnimes.length) {
              console.log(`[弹幕记忆] 使用上次选择的弹幕源，下标: ${rememberedIndex}`);
              const anime = filteredAnimes[rememberedIndex];

              // 获取剧集列表
              const episodesResult = await getEpisodes(anime.animeId);
              if (!isCurrent()) return 'done';

              if (
                episodesResult.success &&
                episodesResult.bangumi.episodes.length > 0
              ) {
                // 根据当前集数选择对应的弹幕
                const episode = matchEpisode(episodesResult.bangumi.episodes);

                if (episode) {
                  const selection: DanmakuSelection = {
                    animeId: anime.animeId,
                    episodeId: episode.episodeId,
                    animeTitle: anime.animeTitle,
                    episodeTitle: episode.episodeTitle,
                  };

                  // 设置剧集列表
                  applyDanmakuEpisodes(episodesResult.bangumi.episodes);

                  console.log('使用记忆的弹幕源成功:', selection);

                  // 通过统一的 handleDanmakuSelect 处理弹幕加载
                  await handleDanmakuSelect(selection, false, match);
                  return 'done';
                }
              }
            }

            // 没有记忆或记忆失效，让用户选择
            console.log(`等待用户选择弹幕源`);
            setDanmakuMatches(filteredAnimes);
            setCurrentSearchKeyword(searchKeyword); // 保存当前搜索关键词
            setShowDanmakuSourceSelector(true);
            setDanmakuLoading(false);
            if (artPlayerRef.current) {
              artPlayerRef.current.notice.show = `找到 ${filteredAnimes.length} 个弹幕源，请选择`;
            }
            return 'done';
          }

          // 只有一个结果，直接使用
          if (!danmakuPluginRef.current) {
            console.log('[弹幕] 弹幕插件未初始化，等待插件就绪后重新加载');
            setDanmakuLoading(false);
            return 'retry';
          }

          const anime = filteredAnimes[0];

          // 获取剧集列表
          const episodesResult = await getEpisodes(anime.animeId);
          if (!isCurrent()) return 'done';

          if (
            episodesResult.success &&
            episodesResult.bangumi.episodes.length > 0
          ) {
            // 根据当前集数选择对应的弹幕
            const episode = matchEpisode(episodesResult.bangumi.episodes);

            if (episode) {
              const selection: DanmakuSelection = {
                animeId: anime.animeId,
                episodeId: episode.episodeId,
                animeTitle: anime.animeTitle,
                episodeTitle: episode.episodeTitle,
              };

              // 设置剧集列表
              applyDanmakuEpisodes(episodesResult.bangumi.episodes);

              console.log('自动搜索弹幕成功:', selection);

              // 通过统一的 handleDanmakuSelect 处理弹幕加载
              await handleDanmakuSelect(selection, false, match);
            } else if (episodeOffset !== 0 && artPlayerRef.current) {
              artPlayerRef.current.notice.show = '偏移后没有对应的弹幕集数';
            }
          } else {
            console.warn('未找到剧集信息');
            if (artPlayerRef.current) {
              artPlayerRef.current.notice.show = '弹幕加载失败：未找到剧集信息';
            }
          }
        } else {
          console.warn('未找到匹配的弹幕');
          if (artPlayerRef.current) {
            artPlayerRef.current.notice.show = '未找到匹配的弹幕，可在弹幕选项卡手动搜索';
          }
        }
      } catch (error) {
        console.error('自动搜索弹幕失败:', error);
        if (isCurrent() && artPlayerRef.current) {
          artPlayerRef.current.notice.show = '弹幕加载失败，请检查网络或稍后重试';
        }
      } finally {
        if (isCurrent()) setDanmakuLoading(false);
      }

      return 'done';
    };

    danmakuEpisodeLoaderRef.current = loadDanmakuForCurrentEpisode;

    loadDanmakuForEpisode(currentEpisodeIndex);
  }, [currentEpisodeIndex, videoTitle, loading, isDirectPlay, danmakuOffsets.episodes]);

  // 获取豆瓣评分数据
  useEffect(() => {
    const fetchDoubanRating = async () => {
      if (isDirectPlay) {
        setDoubanRating(null);
        setDoubanCardSubtitle('');
        setDoubanAka([]);
        setDoubanYear('');
        return;
      }

      if (!videoDoubanId || videoDoubanId === 0) {
        setDoubanRating(null);
        setDoubanCardSubtitle('');
        setDoubanAka([]);
        setDoubanYear('');
        return;
      }

      try {
        const doubanData = await getDoubanDetail(videoDoubanId.toString());

        // 设置评分
        if (doubanData.rating) {
          setDoubanRating({
            value: doubanData.rating.value,
            count: doubanData.rating.count,
            star_count: doubanData.rating.star_count,
          });
        } else {
          setDoubanRating(null);
        }

        // 设置 card_subtitle
        if (doubanData.card_subtitle) {
          setDoubanCardSubtitle(doubanData.card_subtitle);
        }

        // 设置 aka（别名）
        if (doubanData.aka && doubanData.aka.length > 0) {
          setDoubanAka(doubanData.aka);
        }

        // 处理 pubdate 获取年份
        if (doubanData.pubdate && doubanData.pubdate.length > 0) {
          const pubdateStr = doubanData.pubdate[0];
          // 删除括号中的内容，包括括号
          const yearMatch = pubdateStr.replace(/\([^)]*\)/g, '').trim();
          if (yearMatch) {
            setDoubanYear(yearMatch);
          }
        }
      } catch (error) {
        console.error('获取豆瓣评分失败:', error);
        setDoubanRating(null);
        setDoubanCardSubtitle('');
        setDoubanAka([]);
        setDoubanYear('');
      }
    };

    fetchDoubanRating();
  }, [videoDoubanId, isDirectPlay]);

  // 获取TMDB背景图
  useEffect(() => {
    const fetchTMDBBackdrop = async () => {
      if (isDirectPlay) {
        setTmdbBackdrop(null);
        setTmdbEpisodeNames([]);
        setResolvedTmdbIdStr(null);
        return;
      }

      // 检查是否禁用背景图
      if (typeof window !== 'undefined') {
        const disabled = localStorage.getItem('tmdb_backdrop_disabled');
        if (disabled === 'true') {
          setTmdbBackdrop(null);
          return;
        }
      }

      if (!videoTitle) {
        setTmdbBackdrop(null);
        setTmdbEpisodeNames([]);
        setResolvedTmdbIdStr(null);
        return;
      }

      try {
        const mappingCacheKey = recommendationCacheKeys.tmdbTitleMapping(videoTitle);
        const cachedId = getRecommendationCache<string>(mappingCacheKey);

        if (cachedId) {
          console.log('使用缓存的TMDB ID映射');
          // 记录 tmdbId，交由懒加载按需拉取分集名称（弹幕优先，降级 TMDB）
          setResolvedTmdbIdStr(cachedId);

          const detailsCacheKey = recommendationCacheKeys.tmdbDetails(cachedId);
          const detailsCache = getRecommendationCache<any>(detailsCacheKey);

          if (detailsCache) {
            if (detailsCache.backdrop) {
              setTmdbBackdrop(processImageUrl(detailsCache.backdrop));
            } else {
              setTmdbBackdrop(null);
            }

            if (!videoDoubanId || videoDoubanId === 0) {
              populateDoubanFieldsFromTMDB(detailsCache);
            }
            populatePlayMetadataFromTMDB(detailsCache);
            return;
          }
        }

        // 构建请求URL
        const url = cachedId
          ? `/api/tmdb-details?cachedId=${encodeURIComponent(cachedId)}`
          : `/api/tmdb-details?title=${encodeURIComponent(videoTitle)}`;

        const response = await fetch(url);

        if (!response.ok) {
          setTmdbBackdrop(null);
          return;
        }

        const result = await response.json();

        if (result.backdrop) {
          setTmdbBackdrop(processImageUrl(result.backdrop));
        } else {
          setTmdbBackdrop(null);
        }

        // 如果没有豆瓣ID，使用TMDb数据补充
        if (!videoDoubanId || videoDoubanId === 0) {
          populateDoubanFieldsFromTMDB(result);
        }
        populatePlayMetadataFromTMDB(result);

        // 保存title到tmdbId的映射到localStorage（1个月）
        if (result.tmdbId) {
          // 记录 tmdbId，交由懒加载按需拉取分集名称
          setResolvedTmdbIdStr(String(result.tmdbId));
          try {
            setRecommendationCache(mappingCacheKey, String(result.tmdbId));

            const detailsCacheKey = recommendationCacheKeys.tmdbDetails(result.tmdbId);
            setRecommendationCache(detailsCacheKey, result);
          } catch (e) {
            console.error('保存缓存失败:', e);
          }
        }
      } catch (error) {
        console.error('获取TMDB背景图失败:', error);
        setTmdbBackdrop(null);
      }
    };

    const populatePlayMetadataFromTMDB = (tmdbData: any) => {
      const currentDetail = detailRef.current;
      if (!currentDetail || !isNetdiskSource(currentDetail.source)) {
        setPendingNetdiskTMDBData(tmdbData);
        return;
      }

      const tmdbYear = tmdbData.releaseDate?.split('-')[0] || '';
      const shouldReplaceDesc =
        !currentDetail.desc ||
        currentDetail.desc.startsWith('临时播放目录：') ||
        currentDetail.desc.startsWith('移动云盘分享：');

      const resolvedTmdbId = typeof tmdbData.tmdbId === 'string'
        ? Number(String(tmdbData.tmdbId).split(':')[1] || 0)
        : tmdbData.tmdbId;

      setNetdiskTMDBMeta({
        desc: shouldReplaceDesc ? (tmdbData.overview || currentDetail.desc) : currentDetail.desc,
        poster: currentDetail.poster || tmdbData.poster || '',
        year: currentDetail.year || tmdbYear,
        tmdbId: currentDetail.tmdb_id || resolvedTmdbId,
      });

      setDetail((prev) => {
        if (!prev || !isNetdiskSource(prev.source)) {
          return prev;
        }

        return {
          ...prev,
          poster: prev.poster || tmdbData.poster || '',
          year: prev.year || tmdbYear,
          desc: shouldReplaceDesc ? (tmdbData.overview || prev.desc) : prev.desc,
          tmdb_id: prev.tmdb_id || resolvedTmdbId,
        };
      });

      if (tmdbData.overview && (!correctedDesc || currentDetail.desc?.startsWith('临时播放目录：'))) {
        setCorrectedDesc(tmdbData.overview);
      }

      if (tmdbData.poster && !currentDetail.poster) {
        setVideoCover(processImageUrl(tmdbData.poster));
      }

      if (tmdbYear && !currentDetail.year) {
        setVideoYear(tmdbYear);
      }
    };

    // 辅助函数：使用TMDb数据填充豆瓣字段
    const populateDoubanFieldsFromTMDB = (tmdbData: any) => {
      // 设置评分
      if (tmdbData.rating) {
        const ratingValue = parseFloat(tmdbData.rating);
        setDoubanRating({
          value: ratingValue,
          count: 0, // TMDb不提供评分人数
          star_count: Math.round(ratingValue / 2), // 转换为5星制
        });
      }

      // 设置年份
      if (tmdbData.releaseDate) {
        const year = tmdbData.releaseDate.split('-')[0];
        setDoubanYear(year);
      }

      // 设置card_subtitle（优先使用genres标签，否则使用年份和类型）
      if (tmdbData.genres && Array.isArray(tmdbData.genres) && tmdbData.genres.length > 0) {
        const genreNames = tmdbData.genres.map((g: any) => g.name).join(' / ');
        setDoubanCardSubtitle(genreNames);
      } else if (tmdbData.mediaType && tmdbData.releaseDate) {
        // 兜底：如果没有genres，使用年份和类型
        const year = tmdbData.releaseDate.split('-')[0];
        const typeText = tmdbData.mediaType === 'movie' ? '电影' : '电视剧';
        setDoubanCardSubtitle(`${year} / ${typeText}`);
      }
    };

    fetchTMDBBackdrop();
  }, [videoTitle, videoDoubanId, isDirectPlay]);

  // 复用背景请求解析出的 tmdbId，拉取该剧集当前季的分集名称（懒加载，按需触发）
  const loadTmdbEpisodeNames = useCallback(
    async (tmdbIdStr: string, seasonOverride?: number) => {
      try {
        const [mediaType, idPart] = tmdbIdStr.split(':');
        const id = parseInt(idPart, 10);
        if (mediaType !== 'tv' || !id) {
          return;
        }

        // 季度：优先手动指定，否则从标题解析，缺省第 1 季
        let seasonNumber = seasonOverride;
        if (!seasonNumber || seasonNumber < 1) {
          const seasonMatch =
            videoTitle?.match(/第\s*(\d+)\s*[季部]/) ||
            videoTitle?.match(/[Ss]eason\s*(\d+)/) ||
            videoTitle?.match(/\bS(\d+)\b/);
          const parsedSeason = seasonMatch ? parseInt(seasonMatch[1], 10) : NaN;
          seasonNumber =
            Number.isNaN(parsedSeason) || parsedSeason < 1 ? 1 : parsedSeason;
        }

        // 指纹含 id + 季，避免重复拉取；手动改季时可重新拉取
        const fingerprint = `${tmdbIdStr}#s${seasonNumber}`;
        if (tmdbEpisodesFetchedIdRef.current === fingerprint) {
          return;
        }
        tmdbEpisodesFetchedIdRef.current = fingerprint;

        const resp = await fetch(
          `/api/tmdb/episodes?id=${id}&season=${seasonNumber}`
        );
        if (!resp.ok) return;
        const season = await resp.json();
        const eps = season?.episodes;
        if (!Array.isArray(eps) || eps.length === 0) return;

        const names: string[] = [];
        eps.forEach((ep: any) => {
          const num =
            typeof ep?.episode_number === 'number' ? ep.episode_number : NaN;
          if (!Number.isNaN(num) && num >= 1 && ep?.name) {
            names[num - 1] = String(ep.name);
          }
        });
        if (names.some((n) => n && n.trim() !== '')) {
          setTmdbEpisodeNames(names);
        }
      } catch (err) {
        console.error('获取TMDB分集名称失败:', err);
      }
    },
    [videoTitle]
  );

  // 换剧时重置分集名相关状态
  useEffect(() => {
    tmdbEpisodesFetchedIdRef.current = null;
    setTmdbEpisodeNames([]);
    setDanmakuAutoLoadSettled(false);
  }, [videoTitle]);

  // 换剧时用弹幕完整分集列表缓存（LRU）预填 danmakuEpisodesList，
  // 使命中缓存时无需重新搜索即可展示列表视图；无缓存则清空。
  useEffect(() => {
    if (episodeTitleFetchDisabled) {
      setDanmakuEpisodesList([]);
      return;
    }
    const cached = getCachedDanmakuEpisodes(videoTitle);
    setDanmakuEpisodesList(cached ?? []);
  }, [videoTitle, episodeTitleFetchDisabled]);

  // 总集数
  const totalEpisodes = detail?.episodes?.length || 0;

  // 是否为动漫内容（决定分集名来源优先级：动漫弹幕优先，非动漫 TMDB 优先）
  const isAnimeContent = useMemo(
    () => isAnimeCategoryText(detail?.type_name, detail?.class),
    [detail?.type_name, detail?.class]
  );

  // 分集标题里出现多个季度（SxxExx 中含 ≥2 个不同季号）时，弹幕（按番剧单季编号）无法跨季对齐、不可靠，
  // 此时无论是否动漫都改用 TMDB。
  const hasMultipleSeasons = useMemo(() => {
    const titles = detail?.episodes_titles;
    if (!titles || titles.length === 0) return false;
    const seasons = new Set<number>();
    for (const t of titles) {
      const m = t?.match(/[Ss](\d+)[Ee]\d+/);
      if (m) seasons.add(parseInt(m[1], 10));
      if (seasons.size >= 2) return true;
    }
    return false;
  }, [detail?.episodes_titles]);

  // 分集名是否 TMDB 优先：手动矫正优先（弹幕优先→false / 指定 TMDB→true），
  // 否则默认按类型：非动漫，或虽是动漫但含多个季度（弹幕不可靠）
  const preferTmdbNames = titleCorrection.preferDanmaku
    ? false
    : titleCorrection.tmdbId
    ? true
    : !isAnimeContent || hasMultipleSeasons;

  // 手动指定的 TMDB 剧集串（覆盖自动解析）
  const effectiveTmdbIdStr = titleCorrection.tmdbId
    ? `tv:${titleCorrection.tmdbId}`
    : resolvedTmdbIdStr;

  // 弹幕分集名（按番号对齐视频集，需完整分集列表；由 LRU 缓存或主动搜索提供）。
  // 去掉来源标记与集号后仍有实质内容才返回，否则返回 null（视为不可用）。
  const danmakuRichNames = useMemo<(string | undefined)[] | null>(() => {
    if (totalEpisodes <= 1) return null;
    if (episodeTitleFetchDisabled) return null;
    if (danmakuEpisodesList.length === 0) return null;

    const extractEpNum = (title?: string): number | null => {
      if (!title) return null;
      const emby = title.match(/[Ss]\d+[Ee](\d+)/);
      if (emby) return parseInt(emby[1], 10);
      const zh = title.match(/^(\d+)$|第?\s*(\d+)\s*[集话話]?/);
      return zh ? parseInt(zh[1] || zh[2], 10) : null;
    };

    // 番号 -> 弹幕标题，便于按集数对齐；无番号时回退索引对齐
    const byNumber = new Map<number, string>();
    danmakuEpisodesList.forEach((ep) => {
      const num = extractEpNum(ep.episodeTitle);
      if (num !== null && !byNumber.has(num)) {
        byNumber.set(num, ep.episodeTitle);
      }
    });

    const names: (string | undefined)[] = [];
    for (let i = 0; i < totalEpisodes; i += 1) {
      const videoNum = extractEpNum(detail?.episodes_titles?.[i]) ?? i + 1;
      const matched = byNumber.get(videoNum);
      const fallback = danmakuEpisodesList[i]?.episodeTitle;
      const name = cleanEpisodeDisplayName(matched || fallback);
      names[i] = name || undefined;
    }
    return names.some((n) => n) ? names : null;
  }, [
    totalEpisodes,
    episodeTitleFetchDisabled,
    danmakuEpisodesList,
    detail?.episodes_titles,
  ]);

  // 拉取 TMDB 分集名。TMDB 优先（非动漫或多季度动漫）：解析出 tmdbId 后即请求；
  // 弹幕优先（单季动漫）：先等弹幕自动装填「尘埃落定」，且仅在弹幕未产出可用标题时才降级拉 TMDB。
  // 手动「弹幕优先」时完全不搜 TMDB；手动指定 TMDB 时用指定的 id/季。
  useEffect(() => {
    if (isDirectPlay) return;
    if (episodeTitleFetchDisabled) return;
    if (titleCorrection.preferDanmaku) return; // 弹幕优先：不搜 TMDB
    if (!detail) return; // 等类型判定就绪，避免误判非动漫而抢先拉 TMDB
    if (!effectiveTmdbIdStr) return;
    if (!preferTmdbNames) {
      if (danmakuRichNames) return; // 弹幕已够用，无需 TMDB
      if (!danmakuAutoLoadSettled) return; // 弹幕优先：先等弹幕落定再决定是否降级
    }
    loadTmdbEpisodeNames(effectiveTmdbIdStr, titleCorrection.season);
  }, [
    isDirectPlay,
    episodeTitleFetchDisabled,
    titleCorrection.preferDanmaku,
    titleCorrection.season,
    detail,
    effectiveTmdbIdStr,
    preferTmdbNames,
    danmakuRichNames,
    danmakuAutoLoadSettled,
    loadTmdbEpisodeNames,
  ]);

  useEffect(() => {
    if (
      pendingNetdiskTMDBData &&
      isNetdiskSource(detail?.source)
    ) {
      const currentDetail = detail;
      if (!currentDetail) {
        return;
      }
      const pending = pendingNetdiskTMDBData;
      setPendingNetdiskTMDBData(null);
      const tmdbYear = pending.releaseDate?.split('-')[0] || '';
      const shouldReplaceDesc =
        !currentDetail.desc ||
        currentDetail.desc.startsWith('临时播放目录：') ||
        currentDetail.desc.startsWith('移动云盘分享：');
      const resolvedTmdbId = typeof pending.tmdbId === 'string'
        ? Number(String(pending.tmdbId).split(':')[1] || 0)
        : pending.tmdbId;

      setNetdiskTMDBMeta({
        desc: shouldReplaceDesc ? (pending.overview || currentDetail.desc) : currentDetail.desc,
        poster: currentDetail.poster || pending.poster || '',
        year: currentDetail.year || tmdbYear,
        tmdbId: currentDetail.tmdb_id || resolvedTmdbId,
      });

      setDetail((prev) => prev && isNetdiskSource(prev.source) ? {
        ...prev,
        poster: prev.poster || pending.poster || '',
        year: prev.year || tmdbYear,
        desc: shouldReplaceDesc ? (pending.overview || prev.desc) : prev.desc,
        tmdb_id: prev.tmdb_id || resolvedTmdbId,
      } : prev);

      if (pending.poster && !currentDetail.poster) {
        setVideoCover(processImageUrl(pending.poster));
      }
      if (tmdbYear && !currentDetail.year) {
        setVideoYear(tmdbYear);
      }
      if (pending.overview) {
        setCorrectedDesc(pending.overview);
      }
    }
  }, [pendingNetdiskTMDBData, detail]);

  // 视频播放地址
  const [videoUrl, setVideoUrl] = useState('');
  const [resolvedVideoKey, setResolvedVideoKey] = useState('');
  const [playbackSourceBadge, setPlaybackSourceBadge] = useState<PlaybackSourceBadge>(null);

  // 鸿蒙浏览器使用原生 HLS 时，video.currentSrc 会保留真实 m3u8，便于浏览器投屏。
  const [isHarmonyOS] = useState(
    () =>
      typeof navigator !== 'undefined' &&
      /OpenHarmony/i.test(navigator.userAgent)
  );
  const [harmonyHlsPlaybackMode, setHarmonyHlsPlaybackMode] =
    useState<HarmonyHlsPlaybackMode>(() => {
      if (
        typeof navigator === 'undefined' ||
        !/OpenHarmony/i.test(navigator.userAgent)
      ) {
        return 'hlsjs';
      }

      try {
        const savedMode = localStorage.getItem(HARMONY_HLS_PLAYBACK_MODE_KEY);
        return savedMode === 'native' ? 'native' : 'hlsjs';
      } catch {
        return 'hlsjs';
      }
    });
  const nativeHlsAdBlockEnabled =
    isHarmonyOS &&
    harmonyHlsPlaybackMode === 'native' &&
    externalPlayerAdBlock;

  // 网盘挂载（openlist / xiaoya / netdisk-*）原生 HLS：Edge/Safari 可原生播放 m3u8，
  // 直连网盘 CDN，无需代理与去广告，播放更快。仅对支持原生 HLS 的浏览器启用。
  const [supportsNativeHls] = useState(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return false;
    }
    try {
      const video = document.createElement('video');
      const result = video.canPlayType?.('application/vnd.apple.mpegurl');
      return result === 'probably' || result === 'maybe';
    } catch {
      return false;
    }
  });
  const [netdiskHlsPlaybackMode, setNetdiskHlsPlaybackMode] =
    useState<NetdiskHlsPlaybackMode>(() => {
      if (!supportsNativeHls) return 'hlsjs';
      try {
        return localStorage.getItem(NETDISK_HLS_PLAYBACK_MODE_KEY) === 'hlsjs'
          ? 'hlsjs'
          : 'native';
      } catch {
        return 'native';
      }
    });

  // 视频清晰度列表
  const [videoQualities, setVideoQualities] = useState<Array<{ name: string, url: string }>>([]);

  // Xiaoya链接刷新相关状态
  const [isRefreshingUrl, setIsRefreshingUrl] = useState(false); // 是否正在刷新链接
  const retryCountRef = useRef(0); // 重试计数
  const lastRefreshTimeRef = useRef(0); // 上次刷新时间
  const refreshTimerRef = useRef<NodeJS.Timeout | null>(null); // 14分钟定时器
  const currentXiaoyaUrlRef = useRef<string>(''); // 当前xiaoya原始URL（用于刷新）
  const videoMediaTypeRef = useRef<'hls' | 'file' | ''>(''); // 详情接口返回的媒体类型，供无扩展名地址分流
  // 当前视频是否已因 CORS 失败回退 no-cors（无扩展注入 ACAO 的 CDN 直链）。
  // 先乐观设置 crossOrigin（配 moontvplus-extension 注入 ACAO 供 Anime4K 读帧），
  // 首次播放 error 时一次性回退，之后不再恢复 crossOrigin。切集/换源时重置。
  const mediaCorsFallbackRef = useRef(false);
  const isInitialLoadRef = useRef(true); // 标记是否为首次加载
  // xiaoya 仅 m3u8 可续期；openlist 由 refresh14m 决定。用于 startRefreshTimer 自身兜底校验
  const linkRefreshEligibleRef = useRef(false);
  const suppressPlayRecordJumpOnNextEpisodeChangeRef = useRef(false); // 主动切集时不显示播放记录跳转提示

  // 视频源代理模式状态
  const [sourceProxyMode, setSourceProxyMode] = useState(false);

  const resolveCurrentExternalPlaybackUrl = async () => {
    let urlToUse = videoUrl;
    if (sourceProxyMode && detail?.episodes && currentEpisodeIndex < detail.episodes.length) {
      urlToUse = detail.episodes[currentEpisodeIndex];
    }

    if (!urlToUse) {
      return null;
    }

    return buildAbsoluteUrl(urlToUse);
  };

  const handleCreateTranscodeSession = async () => {
    if (isTranscoding) return;

    try {
      setIsTranscoding(true);
      const currentPlayTime = artPlayerRef.current?.currentTime || 0;

      const sourceUrl = await resolveCurrentExternalPlaybackUrl();
      if (!sourceUrl) {
        throw new Error('当前没有可转码的播放链接');
      }

      const requestHeaders: Record<string, string> = {};
      if (sourceUrl.startsWith(window.location.origin)) {
        if (document.cookie) {
          requestHeaders.Cookie = document.cookie;
        }
        requestHeaders.Referer = `${window.location.origin}/`;
      }

      let response: Response;
      try {
        response = await fetch(`${LOCAL_TRANSCODER_BASE_URL}/v1/sessions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            url: sourceUrl,
            headers: Object.keys(requestHeaders).length > 0 ? requestHeaders : undefined,
            subtitle: {
              mode: 'burn_embedded',
              stream: 'auto',
            },
            refresh: false,
          }),
        });
      } catch {
        throw new Error('转码服务连接失败');
      }

      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.error || data?.message || `转码请求失败 (${response.status})`);
      }

      const playUrl = data?.playlist_url || data?.play_url;
      if (!playUrl) {
        throw new Error('转码器未返回播放地址');
      }

      await new Promise((resolve) => setTimeout(resolve, 3000));

      currentXiaoyaUrlRef.current = '';
      proxyAttemptedRef.current = false;
      resumeTimeRef.current = currentPlayTime > 0 ? currentPlayTime : null;
      setVideoQualities([]);
      videoErrorRetryRef.current = null;
      setVideoError(null);
      setCorsFailedUrl(null);
      setIsVideoLoading(true);
      setVideoLoadingStage('sourceChanging');
      setPlaybackSourceBadge(null);
      setVideoUrl(playUrl);
      setToast({
        message: '转码任务已创建，等待 3 秒后已切换到转码地址',
        type: 'success',
        onClose: () => setToast(null),
      });
    } catch (error) {
      console.error('创建转码任务失败:', error);
      setToast({
        message: error instanceof Error ? error.message : '创建转码任务失败',
        type: 'error',
        onClose: () => setToast(null),
      });
    } finally {
      setIsTranscoding(false);
    }
  };

  const showExternalTranscodeButton = Boolean(
    detail &&
    videoUrl &&
    !videoUrl.startsWith('blob:') &&
    !isM3u8LikeUrl(videoUrl) &&
    (
      detail.source === 'openlist' ||
      isNetdiskSource(detail.source) ||
      detail.source === 'xiaoya' ||
      detail.source.startsWith('emby')
    )
  );

  // TMDB 分集名。TMDB(zh-CN)对无本地化标题的集数会返回「第 N 集」占位，
  // 与弹幕一样用 cleanEpisodeDisplayName 去集号：整列去号后无实质内容视为无有效名字（null），
  // 避免占位名把选集面板误切到列表视图。
  // 起始集数（startEpisode）：视频第 1 集对应 TMDB 第 startEpisode 集，据此平移取名。
  const tmdbRichNames = useMemo<(string | undefined)[] | null>(() => {
    if (totalEpisodes <= 1) return null;
    if (episodeTitleFetchDisabled) return null;
    const offset = Math.max(1, titleCorrection.startEpisode ?? 1) - 1;
    const names = Array.from({ length: totalEpisodes }, (_, i) => {
      const cleaned = cleanEpisodeDisplayName(tmdbEpisodeNames[offset + i]);
      return cleaned || undefined;
    });
    return names.some((n) => n) ? names : null;
  }, [
    totalEpisodes,
    episodeTitleFetchDisabled,
    tmdbEpisodeNames,
    titleCorrection.startEpisode,
  ]);

  // 选集列表的分集名称。优先级：
  //   单季动漫：弹幕优先（可纠错性高、番剧标题更贴合），降级 TMDB
  //   非动漫 / 多季度动漫：TMDB 优先，降级弹幕
  const richEpisodeNames = useMemo<(string | undefined)[]>(() => {
    const ordered = preferTmdbNames
      ? [tmdbRichNames, danmakuRichNames]
      : [danmakuRichNames, tmdbRichNames];
    for (const names of ordered) {
      if (names) return names;
    }
    return [];
  }, [preferTmdbNames, danmakuRichNames, tmdbRichNames]);
  const directEpisodeLabel = detail?.episodes_titles?.[currentEpisodeIndex] || '直链';
  const shouldShowEpisodeLabel = totalEpisodes > 1 || isDirectPlay;
  const episodeLabel = isDirectPlay
    ? directEpisodeLabel
    : detail?.episodes_titles?.[currentEpisodeIndex] || `第 ${currentEpisodeIndex + 1} 集`;
  const playerEpisodeLabel = isDirectPlay
    ? directEpisodeLabel
    : `第${currentEpisodeIndex + 1}集`;

  const loadSavedPlaybackRate = () => {
    if (typeof window === 'undefined') {
      return 1.0;
    }

    const raw = localStorage.getItem('preferredPlaybackRate');
    const parsed = raw ? Number(raw) : 1;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 1.0;
  };

  const persistPlaybackRate = (rate: number) => {
    if (typeof window === 'undefined' || !Number.isFinite(rate) || rate <= 0) {
      return;
    }

    localStorage.setItem('preferredPlaybackRate', String(rate));
  };

  const adjustPlaybackRateByStep = (direction: 1 | -1) => {
    if (!artPlayerRef.current) {
      return false;
    }

    // 观影室房员不能自行调整倍速，由房主同步控制
    if (playSync.shouldDisableControls) {
      artPlayerRef.current.notice.show = '观影室中倍速由房主控制';
      return true;
    }

    const currentRate = artPlayerRef.current.playbackRate || 1;
    const currentIndex = PLAYBACK_RATE_OPTIONS.reduce((nearestIndex, rate, index) => {
      return Math.abs(rate - currentRate) < Math.abs(PLAYBACK_RATE_OPTIONS[nearestIndex] - currentRate)
        ? index
        : nearestIndex;
    }, 0);
    let nextIndex = -1;
    if (direction > 0) {
      nextIndex = PLAYBACK_RATE_OPTIONS.findIndex((rate) => rate > currentRate + 0.01);
    } else {
      for (let index = PLAYBACK_RATE_OPTIONS.length - 1; index >= 0; index--) {
        if (PLAYBACK_RATE_OPTIONS[index] < currentRate - 0.01) {
          nextIndex = index;
          break;
        }
      }
    }
    const boundedNextIndex = nextIndex === -1 ? currentIndex : nextIndex;
    const effectiveNextIndex = Math.min(
      Math.max(boundedNextIndex, 0),
      PLAYBACK_RATE_OPTIONS.length - 1
    );
    const nextRate = PLAYBACK_RATE_OPTIONS[effectiveNextIndex];

    artPlayerRef.current.playbackRate = nextRate;
    artPlayerRef.current.notice.show =
      effectiveNextIndex === currentIndex
        ? direction > 0
          ? `已是最高倍速：${nextRate}x`
          : `已是最低倍速：${nextRate}x`
        : `倍速：${nextRate}x`;
    return true;
  };

  const resetPlaybackRate = () => {
    if (!artPlayerRef.current) {
      return false;
    }

    // 观影室房员不能自行调整倍速，由房主同步控制
    if (playSync.shouldDisableControls) {
      artPlayerRef.current.notice.show = '观影室中倍速由房主控制';
      return true;
    }

    artPlayerRef.current.playbackRate = 1;
    artPlayerRef.current.notice.show = '倍速：1x';
    return true;
  };

  const formatQuickForwardDuration = (seconds: number) => {
    if (seconds >= 60) {
      const minutes = Math.floor(seconds / 60);
      const remainingSeconds = seconds % 60;
      return remainingSeconds ? `${minutes}分${remainingSeconds}秒` : `${minutes}分钟`;
    }
    return `${seconds}秒`;
  };

  const seekQuickForward = () => {
    const player = artPlayerRef.current;
    if (!player) return false;

    const duration = Number.isFinite(player.duration) ? player.duration : Infinity;
    const nextTime = Math.min(duration, (player.currentTime || 0) + quickForwardSecondsRef.current);
    player.currentTime = nextTime;
    player.notice.show = `快进 ${formatQuickForwardDuration(quickForwardSecondsRef.current)}`;
    return true;
  };

  const isPlaybackThumbnailDisabled = () => {
    if (typeof window === 'undefined') {
      return true;
    }

    const saved = localStorage.getItem('disablePlaybackThumbnail');
    if (saved !== null) {
      return saved === 'true';
    }

    return true;
  };

  const isDanmakuAutoLoadDisabled = () => {
    if (typeof window === 'undefined') {
      return false;
    }

    const saved = localStorage.getItem('disableAutoLoadDanmaku');
    if (saved !== null) {
      return saved === 'true';
    }

    return (window as any).RUNTIME_CONFIG?.DANMAKU_AUTO_LOAD_DEFAULT === false;
  };

  // 用于记录是否需要在播放器 ready 后跳转到指定进度
  const resumeTimeRef = useRef<number | null>(null);
  // 切换鸿蒙 HLS 内核时，同时恢复切换前的播放/暂停状态。
  const resumePlayingAfterHlsModeSwitchRef = useRef<boolean | null>(null);
  // 播放记录跳转按钮状态
  const playRecordJumpDismissedRef = useRef(false); // 记录用户是否已经关闭过跳转按钮
  const playRecordJumpLayerRef = useRef<any>(null); // 保存跳转按钮层的引用
  const playRecordJumpInitialCheckRef = useRef(true); // 记录是否是首次检查播放记录
  const lastVolumeRef = useRef<number | null>(null);
  // 上次使用的播放速率，默认 1.0
  const lastPlaybackRateRef = useRef<number>(loadSavedPlaybackRate());
  // 目标集地址挂载后，才处理就绪事件和续播，避免旧视频事件覆盖新进度。
  const episodeTransitionRef = useRef<{
    key: string;
    attached: boolean;
    resumeOnReady?: boolean; // 手动换源延续上一个视频的播放或暂停状态
  } | null>(null);
  const restoringPlaybackRateRef = useRef(true);
  const [needsPlaybackGesture, setNeedsPlaybackGesture] = useState(false);

  // 换源相关状态
  const [availableSources, setAvailableSources] = useState<SearchResult[]>([]);
  // Search batches often contain just a title and ID. Keep the lines discovered during
  // startup so that every measured card can immediately display its line-keyed samples.
  const startupDetails = useRef(new Map<string, SearchResult>());
  const withStartupDetails = useCallback((source: SearchResult) => {
    if (!isTVBoxBridgeSource(source.source) || source.lines?.length) return source;
    const detail = startupDetails.current.get(buildSourceTestKey(source.source, source.id));
    return detail ? { ...source, lines: detail.lines, episodes: detail.episodes,
      episodes_titles: detail.episodes_titles, activeLine: detail.activeLine, proxyMode: detail.proxyMode } : source;
  }, []);
  const setSearchedSources = useCallback((sources: SearchResult[], keepExisting = false) => {
    setAvailableSources(previous => {
      const updated = sources.map(withStartupDetails);
      const merged = keepExisting
        ? Array.from(new Map([...previous, ...updated].map(item => [buildSourceTestKey(item.source, item.id), item])).values())
        : updated;
      return mergeTVBoxBridgePlaybackSources(merged, detailRef.current);
    });
  }, [withStartupDetails]);
  const [sourceSearchLoading, setSourceSearchLoading] = useState(false);
  const [sourceSearchError, setSourceSearchError] = useState<string | null>(
    null
  );
  // 换源面板的「重试」：搜索函数定义在初始化 effect 里，这里借 ref 拿到它
  const fetchSourcesDataRef = useRef<
    ((query: string) => Promise<SearchResult[]>) | null
  >(null);
  const sourceRetryInFlightRef = useRef(false);
  const playSyncRef = useRef<ReturnType<typeof usePlaySync> | null>(null);
  const handleRetrySourceActivate = useCallback(async () => {
    if (sourceRetryInFlightRef.current) return;
    // playSync 在下面才声明，用 ref 在回调执行时读取
    if (playSyncRef.current?.shouldDisableControls) return;
    const fetchSourcesData = fetchSourcesDataRef.current;
    if (!fetchSourcesData) return;
    sourceRetryInFlightRef.current = true;
    // 静默重搜：失败只在换源面板顶部提示一行，保留已列出的源
    setSourceSearchError(null);
    setSourceSearchLoading(true);
    try {
      await fetchSourcesData(searchTitle || initialEpisodeProgressTitle || videoTitle);
    } catch (err) {
      console.error('[Play] 重新搜索失败:', err);
    } finally {
      sourceRetryInFlightRef.current = false;
    }
  }, [searchTitle, initialEpisodeProgressTitle, videoTitle]);
  const [fallbackRecommendations, setFallbackRecommendations] = useState<PlayFallbackRecommendation[]>([]);
  const [hasCompletedSearchRequest, setHasCompletedSearchRequest] = useState(false);
  const [backgroundSourcesLoading, setBackgroundSourcesLoading] = useState(false);
  const fallbackRecommendationsRowRef = useRef<HTMLDivElement>(null);
  const fallbackRecommendationsDraggingRef = useRef(false);
  const fallbackRecommendationsDragStartXRef = useRef(0);
  const fallbackRecommendationsDragStartScrollLeftRef = useRef(0);

  useEffect(() => {
    try {
      pruneLocalEpisodeProgressStorage();
    } catch (error) {
      console.warn('[Play] Failed to prune local episode progress:', error);
    }
  }, []);

  // 优选和测速开关
  const [optimizationEnabled] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('enableOptimization');
      if (saved !== null) {
        try {
          return JSON.parse(saved);
        } catch {
          /* ignore */
        }
      }
    }
    return true;
  });

  const shouldPreferCurrentTVBoxLines =
    optimizationEnabled &&
    !!initialLoadParams.id &&
    isTVBoxBridgeSource(initialLoadParams.source ?? undefined) &&
    !initialLoadParams.line &&
    initialLoadParams.prefer === null;

  // 本地优选开关在水合后才用于加载步骤，确保首帧与服务端标记一致。
  const [showCurrentTVBoxLinePreference, setShowCurrentTVBoxLinePreference] =
    useState(false);
  useEffect(() => {
    setShowCurrentTVBoxLinePreference(shouldPreferCurrentTVBoxLines);
  }, [shouldPreferCurrentTVBoxLines]);

  const [preferStrategy] = useState<'fast' | 'full'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('preferStrategy');
      if (saved === 'fast' || saved === 'full') {
        return saved;
      }
    }
    return 'fast';
  });

  // 优选偏好：综合判定(balanced) / 分辨率优先(resolution) / 网速优先(speed)
  const [preferMode] = useState<'balanced' | 'resolution' | 'speed'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('preferMode');
      if (saved === 'balanced' || saved === 'resolution' || saved === 'speed') {
        return saved;
      }
    }
    return 'balanced';
  });

  // 首播、正片和换源面板共享同一集的线路结果。
  const [probesForEpisode] = useState(createEpisodeProbeStore);

  // 当前源的视频信息（用于标题旁边显示）
  const [currentSourceVideoInfo, setCurrentSourceVideoInfo] = useState<{
    quality: string;
    bitrate: string;
  } | null>(null);

  // 折叠状态（仅在 lg 及以上屏幕有效）
  const [isEpisodeSelectorCollapsed, setIsEpisodeSelectorCollapsed] =
    useState(false);

  // 下载选集面板显示状态
  const [showDownloadSelector, setShowDownloadSelector] = useState(false);

  // 换源加载状态
  const [isVideoLoading, setIsVideoLoading] = useState(true);
  const [videoLoadingStage, setVideoLoadingStage] = useState<
    'initing' | 'sourceChanging' | 'episodeChanging'
  >('initing');
  const [videoError, setVideoError] = useState<string | null>(null);
  const videoErrorRetryRef = useRef<(() => Promise<void>) | null>(null);
  const previousSwitchError = useRef<{ message: string; retry: (() => Promise<void>) | null } | null>(null);
  const beginSwitch = (request: number) => {
    if (pendingSwitch.current === null) {
      previousSwitchError.current = videoError ? { message: videoError, retry: videoErrorRetryRef.current } : null;
    }
    pendingSwitch.current = request;
    videoErrorRetryRef.current = null;
    setVideoError(null);
  };
  const smartSourcesRef = useRef<SearchResult[]>([]);
  const [isCheckingSmartSources, setIsCheckingSmartSources] = useState(false);
  const smartSourceCheckRef = useRef<AbortController | null>(null);
  const preparedPlaybackRef = useRef<{
    detail: SearchResult;
    episodeIndex: number;
    playback: LazyEpisodePlayback;
  } | null>(null);
  const failedSourceKeysRef = useRef(new Set<string>());

  useEffect(() => {
    failedSourceKeysRef.current.clear();
  }, [currentEpisodeIndex]);

  // 直链播放时 CORS 失败的原始 URL，用于显示"使用代理播放"按钮
  const [corsFailedUrl, setCorsFailedUrl] = useState<string | null>(null);
  // 标记当前视频是否已经尝试过代理（防止 415→直连→失败→代理 的无限循环）
  const proxyAttemptedRef = useRef(false);
  const videoUrlRequestSeqRef = useRef(0);
  const lastVideoRequestKeyRef = useRef<string | null>(null);

  // 直链代理域名记忆：检查某个域名是否需要代理
  const isDirectplayDomainProxied = (url: string): boolean => {
    try {
      const domain = new URL(url).hostname;
      const domains: string[] = JSON.parse(localStorage.getItem('directplay_proxy_domains') || '[]');
      return domains.includes(domain);
    } catch { return false; }
  };
  // 将域名记录到代理列表
  const addDirectplayProxyDomain = (url: string) => {
    try {
      const domain = new URL(url).hostname;
      const domains: string[] = JSON.parse(localStorage.getItem('directplay_proxy_domains') || '[]');
      if (!domains.includes(domain)) {
        domains.push(domain);
        localStorage.setItem('directplay_proxy_domains', JSON.stringify(domains));
      }
    } catch { /* ignore */ }
  };

  // 播放器就绪状态（用于触发 usePlaySync 的事件监听器设置）
  const [playerReady, setPlayerReady] = useState(false);

  const handleFallbackRecommendationsWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const container = fallbackRecommendationsRowRef.current;
    if (!container) return;

    if (container.scrollWidth <= container.clientWidth + 1) return;

    const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (delta === 0) return;

    const maxScrollLeft = container.scrollWidth - container.clientWidth;
    const nextScrollLeft = container.scrollLeft + delta;
    const willScroll =
      (delta < 0 && container.scrollLeft > 0) ||
      (delta > 0 && container.scrollLeft < maxScrollLeft);

    if (!willScroll) return;

    e.preventDefault();
    container.scrollLeft = Math.max(0, Math.min(maxScrollLeft, nextScrollLeft));
  };

  const handleFallbackRecommendationsMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const container = fallbackRecommendationsRowRef.current;
    if (!container || container.scrollWidth <= container.clientWidth) return;
    if (e.button !== 0) return;

    fallbackRecommendationsDraggingRef.current = true;
    fallbackRecommendationsDragStartXRef.current = e.clientX;
    fallbackRecommendationsDragStartScrollLeftRef.current = container.scrollLeft;
  };

  const handleFallbackRecommendationsMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const container = fallbackRecommendationsRowRef.current;
    if (!container || !fallbackRecommendationsDraggingRef.current) return;

    const deltaX = e.clientX - fallbackRecommendationsDragStartXRef.current;
    container.scrollLeft = fallbackRecommendationsDragStartScrollLeftRef.current - deltaX;
  };

  const stopFallbackRecommendationsDragging = () => {
    fallbackRecommendationsDraggingRef.current = false;
  };

  // 播放进度保存相关
  const saveIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const lastSaveTimeRef = useRef<number>(0);
  const lastSavedPlayRecordKeyRef = useRef<string | null>(null);

  // 下集预缓存相关
  const nextEpisodePreCacheTriggeredRef = useRef<boolean>(false);
  const nextEpisodePreloadRef = useRef<AbortController | null>(null);
  const nextEpisodeDanmakuPreloadTriggeredRef = useRef<boolean>(false);

  const artPlayerRef = useRef<any>(null);
  const artRef = useRef<HTMLDivElement | null>(null);
  const videoAspectRatioRef = useRef<ArtplayerInstance['aspectRatio']>('default');
  // 换集重建播放器前记住网页全屏状态，新播放器 ready 后恢复
  const restoreWebFullscreenOnReadyRef = useRef(false);

  // iOS PWA 自绘全屏：见 globals.css 的 .ios-pwa-immersive。
  // 容器（artRef 的父级）是 JSX 里的固定节点，跨换集重建不换，所以类名能留着不丢全屏。
  const isImmersiveFullscreen = () =>
    !!artRef.current?.parentElement?.classList.contains('ios-pwa-immersive');
  const enterImmersiveFullscreen = () => {
    const wrap = artRef.current?.parentElement;
    if (!wrap) return;
    wrap.classList.add('ios-pwa-immersive');
    document.body.style.overflow = 'hidden';
    // 尺寸变了，催播放器重算（弹幕画布、Anime4K 画布都依赖 resize）
    window.dispatchEvent(new Event('resize'));
  };
  const exitImmersiveFullscreen = () => {
    artRef.current?.parentElement?.classList.remove('ios-pwa-immersive');
    document.body.style.removeProperty('overflow');
    window.dispatchEvent(new Event('resize'));
  };
  // 卸载兜底：用户在全屏里直接返回时，把 body 滚动锁和类名清掉
  useEffect(() => {
    return () => {
      artRef.current?.parentElement?.classList.remove('ios-pwa-immersive');
      document.body.style.removeProperty('overflow');
    };
  }, []);
  const activeHarmonyHlsPlaybackModeRef =
    useRef<HarmonyHlsPlaybackMode | null>(null);
  const activeNetdiskHlsPlaybackModeRef =
    useRef<NetdiskHlsPlaybackMode | null>(null);
  const activeNativeHlsAdBlockRef = useRef<boolean | null>(null);
  const syncAnime4KCanvasFlip = (flip?: string) => {
    const canvas = anime4kRef.current?.canvas as HTMLCanvasElement | undefined;
    if (!canvas) return;

    const currentFlip = flip || artPlayerRef.current?.flip || 'normal';
    canvas.style.transformOrigin = 'center center';
    canvas.style.transform =
      currentFlip === 'horizontal'
        ? 'scaleX(-1)'
        : currentFlip === 'vertical'
          ? 'scaleY(-1)'
          : 'none';
  };
  const customSubtitleInputRef = useRef<HTMLInputElement | null>(null);
  const customSubtitleRef = useRef<CustomSubtitleState | null>(null);
  const currentSubtitleLabelRef = useRef<string>('关闭');
  const bitsubRendererRef = useRef<BitsubRendererInstance | null>(null);

  // Wake Lock 相关
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  // 观影室同步功能
  const playSync = usePlaySync({
    artPlayerRef,
    videoId: currentId || '',  // 使用 currentId 状态而不是 searchParams
    videoName: videoTitle || detail?.title || '正在加载...',
    videoYear: videoYear || detail?.year || '',
    searchTitle: searchTitle || '',
    currentEpisode: currentEpisodeIndex + 1,
    currentSource: currentSource || '',
    videoUrl: videoUrl || '',
    playerReady: playerReady,  // 传递播放器就绪状态
  });
  playSyncRef.current = playSync;

  useEffect(() => {
    const setting = artPlayerRef.current?.setting.find('auto-play-next');
    if (!setting) return;

    const isRoomMember = playSync.shouldDisableControls;
    setting.switch = !isRoomMember && autoPlayNextRef.current;
    setting.tooltip = isRoomMember ? '等待房主同步' : '';
    setting.$item.setAttribute('aria-disabled', String(isRoomMember));
  }, [playSync.shouldDisableControls]);

  useEffect(() => {
    return () => smartSourceCheckRef.current?.abort();
  }, [currentSource, currentId, currentEpisodeIndex, playSync.shouldDisableControls]);

  // 观影室：一键创建房间（未加入房间时显示入口）
  const watchRoomContext = useWatchRoomContextSafe();
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);

  const handleCreateWatchRoom = async () => {
    const watchRoom = watchRoomContext;
    if (!watchRoom || !watchRoom.isConnected) {
      setToast({
        message: '观影室服务未连接',
        type: 'error',
        duration: 3000,
        onClose: () => setToast(null),
      });
      return;
    }

    setIsCreatingRoom(true);
    try {
      const room = await watchRoom.createRoom({
        name: (videoTitle || detail?.title || '一起看').slice(0, 50),
        description: '',
        isPublic: false,
        roomType: 'sync',
        userName: authInfo?.username || '游客',
      });
      setToast({
        message: `观影室已创建，房间号：${room.id}，快邀请好友加入吧`,
        type: 'success',
        duration: 5000,
        onClose: () => setToast(null),
      });
    } catch (error: any) {
      setToast({
        message: error?.message || '创建观影室失败',
        type: 'error',
        duration: 3000,
        onClose: () => setToast(null),
      });
    } finally {
      setIsCreatingRoom(false);
    }
  };

  // -----------------------------------------------------------------------------
  // 工具函数（Utils）
  // -----------------------------------------------------------------------------

  const getSubtitleStyle = () => ({
    color: '#fff',
    fontSize: typeof window !== 'undefined' ? localStorage.getItem('subtitleSize') || '2em' : '2em',
  });

  const getSubtitleFileExtension = (fileName: string) => {
    return fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
  };

  const isAdvancedSubtitleFormat = (format: string) => {
    return ADVANCED_SUBTITLE_FORMATS.has(format.toLowerCase());
  };

  const getSourceSubtitleFormat = (subtitle?: SourceSubtitleItem | null) => {
    return (
      subtitle?.format ||
      subtitle?.sourceFormat ||
      subtitle?.codec ||
      ''
    ).toLowerCase();
  };

  const isAdvancedSourceSubtitle = (subtitle?: SourceSubtitleItem | null) => {
    return subtitle?.renderMode === 'jassub' ||
      isAdvancedSubtitleFormat(getSourceSubtitleFormat(subtitle));
  };

  const isBitsubSourceSubtitle = (subtitle?: SourceSubtitleItem | null) => {
    return subtitle?.renderMode === 'bitsub' ||
      BITSUB_SUBTITLE_FORMATS.has(getSourceSubtitleFormat(subtitle));
  };

  // 位图字幕（PGS）无法走 Artplayer 原生 track / JASSUB，需要专用渲染器
  const isCustomRendererSourceSubtitle = (subtitle?: SourceSubtitleItem | null) => {
    return isAdvancedSourceSubtitle(subtitle) || isBitsubSourceSubtitle(subtitle);
  };

  const getJassubSubtitleInstance = (): JassubSubtitleInstance | null => {
    return artPlayerRef.current?.plugins?.artplayerPluginJassub?.instance || null;
  };

  const clearJassubSubtitle = () => {
    try {
      getJassubSubtitleInstance()?.freeTrack?.();
    } catch (error) {
      console.warn('[Subtitle] 清理高级字幕失败:', error);
    }
  };

  const revokeCustomSubtitle = () => {
    const customSubtitle = customSubtitleRef.current;
    if (customSubtitle?.engine === 'native' && customSubtitle.url) {
      URL.revokeObjectURL(customSubtitle.url);
    }

    if (customSubtitle?.engine === 'jassub') {
      clearJassubSubtitle();
    }

    if (customSubtitle?.engine === 'bitsub') {
      clearBitsubSubtitle();
    }

    customSubtitleRef.current = null;
  };

  const switchSubtitle = (url: string, label: string) => {
    if (!artPlayerRef.current) return;

    clearJassubSubtitle();
    clearBitsubSubtitle();
    artPlayerRef.current.subtitle.switch(url, {
      name: label,
      type: 'vtt',
      style: getSubtitleStyle(),
      encoding: 'utf-8',
    });
    artPlayerRef.current.subtitle.show = true;
    currentSubtitleLabelRef.current = label;
  };

  const closeSubtitle = () => {
    if (!artPlayerRef.current) return;

    artPlayerRef.current.subtitle.show = false;
    clearJassubSubtitle();
    clearBitsubSubtitle();
    currentSubtitleLabelRef.current = '关闭';
  };

  const ensureJassubSubtitleInstance = async (
    initialTrack: { content?: string; url?: string }
  ): Promise<{ instance: JassubSubtitleInstance; created: boolean }> => {
    const existingInstance = getJassubSubtitleInstance();
    if (existingInstance) {
      return { instance: existingInstance, created: false };
    }

    if (!initialTrack.content && !initialTrack.url) {
      throw new Error('缺少高级字幕内容');
    }

    if (!artPlayerRef.current) {
      throw new Error('播放器尚未就绪');
    }

    const JassubPluginModule = await import('artplayer-plugin-jassub');
    const artplayerPluginJassub =
      ((JassubPluginModule as any).default || JassubPluginModule) as any;

    artPlayerRef.current.plugins.add(
      artplayerPluginJassub({
        ...(initialTrack.content
          ? { subContent: initialTrack.content }
          : { subUrl: initialTrack.url }),
        workerUrl: `${JASSUB_ASSET_BASE}/jassub-worker.js`,
        wasmUrl: `${JASSUB_ASSET_BASE}/jassub-worker.wasm`,
        modernWasmUrl: `${JASSUB_ASSET_BASE}/jassub-worker-modern.wasm`,
        availableFonts: {
          [JASSUB_CJK_FONT_FAMILY]: JASSUB_CJK_FONT_URL,
          'liberation sans': `${JASSUB_ASSET_BASE}/default.woff2`,
        },
        fallbackFont: JASSUB_CJK_FONT_FAMILY,
      })
    );

    const instance = getJassubSubtitleInstance();
    if (!instance) {
      throw new Error('高级字幕渲染器初始化失败');
    }

    return { instance, created: true };
  };

  const switchAdvancedSubtitle = async (content: string, label: string) => {
    if (!artPlayerRef.current) return;

    artPlayerRef.current.subtitle.show = false;
    const { instance, created } = await ensureJassubSubtitleInstance({ content });

    // 新建实例时 subContent 已作为初始轨道传入；复用实例时需要显式切轨。
    if (!created) {
      await instance.setTrack?.(content);
    }

    currentSubtitleLabelRef.current = label;
  };

  const switchAdvancedSubtitleByUrl = async (url: string, label: string) => {
    if (!artPlayerRef.current) return;

    artPlayerRef.current.subtitle.show = false;
    const { instance, created } = await ensureJassubSubtitleInstance({ url });

    // 新建实例时 subUrl 已作为初始轨道传入；复用实例时需要显式切轨。
    if (!created) {
      if (instance.setTrackByUrl) {
        await instance.setTrackByUrl(url);
      } else {
        const response = await fetch(url, {
          credentials: 'include',
          cache: 'no-store',
        });
        if (!response.ok) {
          throw new Error(`高级字幕加载失败 (${response.status})`);
        }
        await instance.setTrack?.(await response.text());
      }
    }

    currentSubtitleLabelRef.current = label;
  };

  const clearBitsubSubtitle = () => {
    const renderer = bitsubRendererRef.current;
    if (!renderer) return;
    bitsubRendererRef.current = null;
    try {
      renderer.dispose?.();
    } catch (error) {
      console.warn('[Subtitle] 清理位图字幕失败:', error);
    }
  };

  // PgsRenderer 无 setTrack 换轨接口：切换位图字幕 = 销毁重建
  const ensureBitsubRenderer = async (source: { url?: string; content?: ArrayBuffer }) => {
    if (!source.url && !source.content) {
      throw new Error('缺少位图字幕内容');
    }

    const video = artPlayerRef.current?.video;
    if (!video) {
      throw new Error('播放器尚未就绪');
    }

    clearBitsubSubtitle();

    // webpackIgnore：让浏览器原生 import public/ 下的 ESM 模块图，webpack 不介入；
    // 非字面量参数同时也让 esbuild（OpenNext）/swc 无法静态分析，避免 Cloudflare 构建报错
    const { PgsRenderer } = (await import(
      /* webpackIgnore: true */ getBitsubModuleUrl()
    )) as typeof import('libbitsub');

    // loadSubtitles 内部吞掉异常并通过 onError 回调（loadSubtitles 的 catch 不向上抛），
    // 用该回调把加载失败转成 promise 拒绝，以便上层统一走 catch 处理
    let rejectLoad: ((error: Error) => void) | null = null;
    const loadFailure = new Promise<never>((_, reject) => {
      rejectLoad = reject;
    });

    const renderer = new PgsRenderer({
      video,
      ...(source.content ? { subContent: source.content } : { subUrl: source.url }),
      onError: (error: Error) => {
        rejectLoad?.(error);
        rejectLoad = null;
      },
    });

    bitsubRendererRef.current = renderer as unknown as BitsubRendererInstance;
    try {
      // wasm 初始化 + 字幕数据索引完成（失败时回收实例）
      await (renderer as any).waitUntilInitialized();
      await loadFailure;
    } catch (error) {
      clearBitsubSubtitle();
      throw error instanceof Error ? error : new Error(String(error));
    }
    rejectLoad = null;
    return renderer;
  };

  const switchBitsubSubtitle = async (source: { url?: string; content?: ArrayBuffer }, label: string) => {
    if (!artPlayerRef.current) return;

    artPlayerRef.current.subtitle.show = false;
    clearJassubSubtitle();
    await ensureBitsubRenderer(source);
    currentSubtitleLabelRef.current = label;
  };

  const switchSourceSubtitle = async (subtitle: SourceSubtitleItem) => {
    if (!subtitle.url) return;

    // 位图字幕（PGS）：走 libbitsub 渲染器，无法降级为文本字幕
    if (isBitsubSourceSubtitle(subtitle)) {
      await switchBitsubSubtitle({ url: subtitle.url }, subtitle.label);
      return;
    }

    if (isAdvancedSourceSubtitle(subtitle)) {
      try {
        await switchAdvancedSubtitleByUrl(subtitle.url, subtitle.label);
        return;
      } catch (error) {
        if (!subtitle.fallbackUrl) {
          throw error;
        }

        console.warn('[Subtitle] 高级字幕加载失败，尝试降级为普通字幕:', error);
        switchSubtitle(subtitle.fallbackUrl, subtitle.label);

        const message = `高级字幕渲染失败，已降级为普通字幕：${subtitle.label}`;
        if (artPlayerRef.current) {
          artPlayerRef.current.notice.show = message;
        }
        setToast({
          message,
          type: 'info',
          duration: 5000,
          onClose: () => setToast(null),
        });
      }
      return;
    }

    switchSubtitle(subtitle.url, subtitle.label);
  };

  const removeSubtitleSetting = () => {
    try {
      artPlayerRef.current?.setting.remove('subtitle-selector');
    } catch (e) {
      // 忽略错误，可能设置项不存在
    }
  };

  const updateSubtitleSetting = () => {
    if (!artPlayerRef.current) return;

    const sourceSubtitles = (detailRef.current?.subtitles?.[currentEpisodeIndexRef.current] || []) as SourceSubtitleItem[];
    const customSubtitle =
      customSubtitleRef.current?.episodeIndex === currentEpisodeIndexRef.current
        ? customSubtitleRef.current
        : null;

    removeSubtitleSetting();

    const subtitleOptions = [
      { html: '关闭', action: 'close' },
      { html: '上传本地字幕', action: 'upload' },
      ...sourceSubtitles.map((sub: SourceSubtitleItem) => {
        const isAdvanced = isAdvancedSourceSubtitle(sub);
        const isBitsub = isBitsubSourceSubtitle(sub);
        const format = getSourceSubtitleFormat(sub);
        return {
          html: sub.label,
          action: 'switch',
          engine: isBitsub ? 'bitsub' : isAdvanced ? 'jassub' : 'native',
          url: sub.url,
          fallbackUrl: sub.fallbackUrl,
          fallbackFormat: sub.fallbackFormat,
          format,
        };
      }),
      ...(customSubtitle
        ? [
          {
            html: `本地：${customSubtitle.name}`,
            action: 'switch',
            engine: customSubtitle.engine,
            url: customSubtitle.url,
            content: customSubtitle.content,
            binaryContent: customSubtitle.binaryContent,
          },
        ]
        : []),
    ];

    artPlayerRef.current.setting.add({
      name: 'subtitle-selector',
      html: '字幕',
      icon: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" style="fill: none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 9.17a3 3 0 1 0 0 5.66"/><path d="M17 9.17a3 3 0 1 0 0 5.66"/><rect x="2" y="5" width="20" height="14" rx="2"/></svg>',
      selector: subtitleOptions,
      onSelect: function (item: any) {
        if (!artPlayerRef.current) {
          return currentSubtitleLabelRef.current;
        }

        if (item.action === 'close') {
          closeSubtitle();
          return item.html;
        }

        if (item.action === 'upload') {
          customSubtitleInputRef.current?.click();
          return currentSubtitleLabelRef.current;
        }

        if (item.engine === 'bitsub') {
          const switchPromise = item.binaryContent
            ? switchBitsubSubtitle({ content: item.binaryContent }, item.html)
            : item.url
              ? switchBitsubSubtitle({ url: item.url }, item.html)
              : Promise.resolve();

          void switchPromise.catch((error) => {
            console.warn('[Subtitle] 位图字幕切换失败:', error);
            setToast({
              message: error instanceof Error ? error.message : '位图字幕切换失败',
              type: 'error',
              onClose: () => setToast(null),
            });
          });
          return item.html;
        }

        if (item.engine === 'jassub') {
          const switchPromise = item.content
            ? switchAdvancedSubtitle(item.content, item.html)
            : item.url
              ? switchSourceSubtitle({
                label: item.html,
                url: item.url,
                fallbackUrl: item.fallbackUrl,
                fallbackFormat: item.fallbackFormat,
                format: item.format,
                renderMode: 'jassub',
              })
              : Promise.resolve();

          void switchPromise.catch((error) => {
            console.warn('[Subtitle] 高级字幕切换失败:', error);
            setToast({
              message: error instanceof Error ? error.message : '高级字幕切换失败',
              type: 'error',
              onClose: () => setToast(null),
            });
          });
          return item.html;
        }

        if (item.url) {
          switchSubtitle(item.url, item.html);
          return item.html;
        }

        return currentSubtitleLabelRef.current;
      },
      default: currentSubtitleLabelRef.current,
    });
  };

  const loadNativeCustomSubtitle = async (file: File) => {
    const convertedSubtitle = await convertSubtitleFileToVttObjectUrl(file);
    revokeCustomSubtitle();

    customSubtitleRef.current = {
      ...convertedSubtitle,
      engine: 'native',
      episodeIndex: currentEpisodeIndexRef.current,
    };

    switchSubtitle(
      convertedSubtitle.url,
      `本地：${convertedSubtitle.name}`
    );
    updateSubtitleSetting();

    return convertedSubtitle;
  };

  const loadAdvancedCustomSubtitle = async (file: File, format: string) => {
    const content = await file.text();
    revokeCustomSubtitle();

    customSubtitleRef.current = {
      name: file.name,
      format,
      engine: 'jassub',
      content,
      episodeIndex: currentEpisodeIndexRef.current,
    };

    await switchAdvancedSubtitle(content, `本地：${file.name}`);
    updateSubtitleSetting();
  };

  const loadBitsubCustomSubtitle = async (file: File, format: string) => {
    const content = await file.arrayBuffer();
    revokeCustomSubtitle();

    customSubtitleRef.current = {
      name: file.name,
      format,
      engine: 'bitsub',
      binaryContent: content,
      episodeIndex: currentEpisodeIndexRef.current,
    };

    await switchBitsubSubtitle({ content }, `本地：${file.name}`);
    updateSubtitleSetting();
  };

  const handleCustomSubtitleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';

    if (!file) return;

    const extension = getSubtitleFileExtension(file.name);

    try {
      if (isAdvancedSubtitleFormat(extension)) {
        await loadAdvancedCustomSubtitle(file, extension);
        setToast({
          message: `已加载高级字幕：${file.name}`,
          type: 'success',
          onClose: () => setToast(null),
        });
        return;
      }

      if (BITSUB_SUBTITLE_FORMATS.has(extension)) {
        await loadBitsubCustomSubtitle(file, extension);
        setToast({
          message: `已加载位图字幕：${file.name}`,
          type: 'success',
          onClose: () => setToast(null),
        });
        return;
      }

      const convertedSubtitle = await loadNativeCustomSubtitle(file);
      setToast({
        message: `已加载本地字幕：${convertedSubtitle.name}`,
        type: 'success',
        onClose: () => setToast(null),
      });
    } catch (error) {
      let displayError = error;

      if (isAdvancedSubtitleFormat(extension)) {
        console.warn('[Subtitle] 高级字幕加载失败，尝试降级为普通字幕:', displayError);

        try {
          const convertedSubtitle = await loadNativeCustomSubtitle(file);
          setToast({
            message: `高级字幕渲染失败，已降级为普通字幕：${convertedSubtitle.name}`,
            type: 'info',
            duration: 5000,
            onClose: () => setToast(null),
          });
          return;
        } catch (fallbackError) {
          console.warn('[Subtitle] 高级字幕降级加载失败:', fallbackError);
          displayError = fallbackError;
        }
      }

      console.warn('[Subtitle] 自定义字幕加载失败:', displayError);
      setToast({
        message: displayError instanceof Error ? displayError.message : '字幕加载失败',
        type: 'error',
        onClose: () => setToast(null),
      });
    }
  };

  // 判断剧集状态
  const getSeriesStatus = (detail: SearchResult | null): 'completed' | 'ongoing' | 'unknown' => {
    if (!detail) return 'unknown';

    // 方法1：通过 vod_remarks 判断
    if (detail.vod_remarks) {
      const remarks = detail.vod_remarks.toLowerCase();
      // 判定为完结的关键词
      const completedKeywords = ['全', '完结', '大结局', 'end', '完'];
      // 判定为连载的关键词
      const ongoingKeywords = ['更新至', '连载', '第', '更新到'];

      // 如果包含连载关键词，则为连载中
      if (ongoingKeywords.some(keyword => remarks.includes(keyword))) {
        return 'ongoing';
      }

      // 如果包含完结关键词，则为已完结
      if (completedKeywords.some(keyword => remarks.includes(keyword))) {
        return 'completed';
      }
    }

    // 方法2：通过 vod_total 和实际集数对比判断
    if (detail.vod_total && detail.vod_total > 0 && detail.episodes && detail.episodes.length > 0) {
      // 如果实际集数 >= 总集数，则为已完结
      if (detail.episodes.length >= detail.vod_total) {
        return 'completed';
      }
      // 如果实际集数 < 总集数，则为连载中
      return 'ongoing';
    }

    // 无法判断，返回 unknown
    return 'unknown';
  };

  // 从正片已经解码的画面和当前 HLS 层级读信息，切集不另起媒体请求。
  const readPlayingVideoInfo = () => {
    const video = artPlayerRef.current?.video;
    if (!video?.videoWidth) return;
    const hls = video.hls;
    const bps = hls?.levels[hls.currentLevel]?.bitrate;
    setCurrentSourceVideoInfo({
      quality: qualityFromWidth(Math.max(video.videoWidth, video.videoHeight)),
      bitrate: bps > 0 ? `${(bps / 1000000).toFixed(1)} Mbps` : '未知',
    });
  };

  // 播放源优选函数
  const preferBestSource = async (
    sources: SearchResult[],
    scope: 'sources' | 'current-source-lines',
    signal: AbortSignal,
    startupEpisode: (source: SearchResult, count: number, probe?: boolean) => Promise<number>,
    discover?: (onBatch: SourceBatch) => Promise<SearchResult[]>,
    canTrial?: (source: SearchResult) => boolean,
    allowSingle = () => true
  ): Promise<PlaybackSelection | undefined> => {
    const allCurrentSourceLines = scope === 'current-source-lines';
    const quick = preferStrategy === 'fast';
    const preferenceStartedAt = performance.now();
    const playbackRate = getRoomRemotePlaybackRate() ?? lastPlaybackRateRef.current;
    const logLines = allCurrentSourceLines || sources.some((source) =>
      isTVBoxBridgeSource(source.source)
    );
    const logLinePreference = (event: string, data: Record<string, unknown>) => {
      if (!logLines) return;
      printLinePreferenceLog(event, {
        总耗时ms: Math.round(performance.now() - preferenceStartedAt),
        ...data,
      });
    };
    const startedTestKeys = new Set<string>();
    logLinePreference('开始', {
      范围: allCurrentSourceLines ? '当前源线路' : '多源及线路',
      策略: preferStrategy,
      评分偏好: preferMode,
      原线路: sources[0]?.activeLine,
      线路解析超时ms: BRIDGE_PROBE_TIMEOUT_MS,
      媒体测速超时ms: 6000,
      来源: sources.map((source) => ({
        source: source.source,
        id: source.id,
        名称: source.source_name,
      })),
    });
    type SourceTestResult = {
      source: SearchResult;
      /** 参与测速的线路名（tvbox 源才有） */
      line?: string;
      testResult: SourceVideoInfo;
      episodeIndex: number;
    };
    type MaybeSourceTestResult = SourceTestResult | null;

    const byWeight = (a: SearchResult, b: SearchResult) => (b.weight ?? 0) - (a.weight ?? 0);
    const candidates = new Map<string, SearchResult>();
    const testEntries: Array<{ source: SearchResult; line?: string }> = [];
    let resolvedFallback: PlaybackSelection | undefined;
    const finalizeSelection = (
      completedResults: MaybeSourceTestResult[]
    ): PlaybackSelection | undefined => {
      if (signal.aborted || !candidates.size) return;
      for (const [key, detail] of Array.from(candidates)) {
        if (getTVBoxBridgeLines(detail).length) startupDetails.current.set(key, detail);
      }
      setAvailableSources(previous => previous.map(withStartupDetails));
      for (const result of completedResults) {
        if (!result || result.episodeIndex < 0) continue;
        const key = buildSourceTestKey(result.source.source, result.source.id, result.line);
        probesForEpisode(result.episodeIndex).recordStartup(key, result.testResult);
      }

      const successfulResults = completedResults.filter(
        (result): result is SourceTestResult =>
          !!result && !result.testResult.hasError && !result.testResult.unsupported
      );
      const logSummary = (scores = new Map<string, number>()) => {
        if (!logLines) return;
        const resultsByKey = new Map(
          completedResults.filter((result): result is SourceTestResult => !!result)
            .map((result) => [
              buildSourceTestKey(result.source.source, result.source.id, result.line),
              result.testResult,
            ])
        );
        logLinePreference('结果汇总', {
          参与数量: testEntries.length,
          完成数量: resultsByKey.size,
          成功数量: successfulResults.length,
        });
        const rows = testEntries.map(({ source, line }) => {
          const key = buildSourceTestKey(source.source, source.id, line);
          const info = resultsByKey.get(key);
          return {
            source: source.source,
            id: source.id,
            线路: line || '默认',
            状态: !info
              ? startedTestKeys.has(key) ? '未完成' : '未开始'
              : info.unsupported ? '不支持测速' : info.hasError ? '失败' : '成功',
            原因: info?.reason || info?.errorType || '',
            速度: info?.loadSpeed,
            分辨率: info?.quality,
            延迟ms: info?.pingTime,
            评分: scores.get(key),
          };
        });
        logLinePreference('结果明细', { 线路: rows });
        console.table(rows);
      };

      if (successfulResults.length === 0) {
        logSummary();
        // A TVBox summary can still turn out to lack the requested episode.
        // Recheck the hydrated candidates before picking a trial by weight.
        const ordered = Array.from(candidates.values())
          .filter(source => !canTrial || canTrial(source))
          .sort(byWeight);
        if (!ordered.length) return;
        const fallback = ordered.find(source => canTestPlaybackSource(source) && source.episodes?.length)
          ?? ordered.find(source => source.episodes?.length) ?? ordered[0];
        const selection = !allCurrentSourceLines && isTVBoxBridgeSource(fallback.source) &&
          resolvedFallback && ordered.includes(resolvedFallback.source)
          ? resolvedFallback
          : { source: fallback, selectedLine: getActiveTVBoxBridgeLine(fallback)?.name };
        logLinePreference('备选试播', { source: selection.source.source, id: selection.source.id, 线路: selection.selectedLine });
        return { ...selection, trial: true };
      }

      const maxSpeed = Math.max(1, ...successfulResults.map(result => probeSpeedKBps(result.testResult)));

      const validPings = successfulResults
        .map((result) => result.testResult.firstFrameMs ?? result.testResult.pingTime)
        .filter((ping) => ping > 0);

      const minPing = validPings.length > 0 ? Math.min(...validPings) : 50;
      const maxPing = validPings.length > 0 ? Math.max(...validPings) : 1000;

      const ranked = successfulResults.map((result) => ({
        ...result,
        bandwidthRatio: playbackBandwidthRatio(result.testResult, playbackRate),
        score: calculateSourceScore(
          result.testResult,
          maxSpeed,
          minPing,
          maxPing
        ),
      }));

      ranked.sort((a, b) => {
        const tier = probeTier(a.testResult, playbackRate) - probeTier(b.testResult, playbackRate);
        if (tier) return tier;
        if (preferMode === 'speed') {
          const speedDelta = probeSpeedKBps(b.testResult) - probeSpeedKBps(a.testResult);
          if (speedDelta) return speedDelta;
        }
        return b.score - a.score || byWeight(a.source, b.source);
      });
      logSummary(new Map(ranked.map((result) => [
        buildSourceTestKey(result.source.source, result.source.id, result.line),
        result.score,
      ])));

      console.log('播放源评分排序结果:');
      ranked.forEach((result, index) => {
        console.log(
          `${index + 1}. ${result.source.source_name}${
            result.line ? ` [${result.line}]` : ''
          } - 评分: ${result.score.toFixed(2)} (${result.testResult.quality}, ${result.testResult.loadSpeed
          }, ${result.testResult.pingTime}ms)`
        );
      });

      // 命中的是某条线路时，把该线路的剧集与选中标记一起带回去
      // （否则播放地址还是第一条线路的，与测速结果对不上）
      const winner = ranked[0];
      logLinePreference('最终选中', {
        source: winner.source.source,
        id: winner.source.id,
        线路: winner.line || getActiveTVBoxBridgeLine(winner.source)?.name,
        评分: winner.score,
        速度: winner.testResult.loadSpeed,
        分辨率: winner.testResult.quality,
        首帧ms: winner.testResult.firstFrameMs,
        带宽与倍速需求比值: winner.bandwidthRatio,
      });
      return { source: winner.source, selectedLine: winner.line };
    };

    const testSingleSource = async (
      entry: { source: SearchResult; line?: string },
      signal: AbortSignal,
      sampleMedia: SampleMedia
    ): Promise<MaybeSourceTestResult> => {
      const { source, line } = entry;
      const testStartedAt = performance.now();
      const testContext = { source: source.source, id: source.id, 线路: line };
      let testPhase = '准备';
      let episodeIndex = 0;
      startedTestKeys.add(buildSourceTestKey(source.source, source.id, line));
      logLinePreference('线路任务开始', testContext);
      const failedResult = (info: Partial<SourceVideoInfo> = {}): SourceTestResult => {
        logLinePreference(signal?.aborted ? '取消未完成任务' : '线路未测通', {
          ...testContext,
          阶段: testPhase,
          线路耗时ms: Math.round(performance.now() - testStartedAt),
          原因: info.reason || info.errorType || '无法访问',
          不支持测速: !!info.unsupported,
        });
        return {
          source,
          line,
          episodeIndex,
          testResult: {
            quality: '错误', loadSpeed: '未知', pingTime: 0, bitrate: '未知',
            hasError: true, errorType: 'unreachable', ...info,
          },
        };
      };
      try {
        // 线路的播放地址在 lines[].episodes 里；非 tvbox 源用自身的 episodes
        const lineInfo = line
          ? getTVBoxBridgeLines(source).find((item) => item.name === line)
          : undefined;
        const episodes = lineInfo ? lineInfo.episodes : source.episodes;
        episodeIndex = await startupEpisode(source, episodes?.length || 0, true);
        if (!episodes || episodes.length === 0) {
          console.warn(`播放源 ${source.source_name} 没有可用的播放地址`);
          return failedResult({ reason: '无剧集' });
        }

        let episodeUrl = episodes[episodeIndex];
        if (signal?.aborted) return null;
        if (!episodeUrl) return failedResult({ reason: '当前集没有可用地址' });
        let resolvedMediaType: string | undefined;

        // 解析后下载真实媒体分片测速；快速优选不等待其他线路的解析。
        if (episodeUrl.startsWith('/api/tvbox-bridge/play')) {
          testPhase = '线路解析';
          const parseStartedAt = performance.now();
          logLinePreference('线路解析开始', {
            ...testContext,
          });
          const result = (await probeTVBoxBridgePlaybackLines(
            [episodeUrl], signal, BRIDGE_PROBE_TIMEOUT_MS
          )).get(episodeUrl);
          if (!result?.ok) {
            return failedResult(result?.unsupported
              ? { hasError: false, unsupported: true, reason: result.reason }
              : { errorType: result?.errorType || 'unreachable', reason: result?.error || '获取媒体流地址失败' });
          }
          episodeUrl = result.url;
          resolvedMediaType = result.mediaType;
          if (!resolvedFallback || byWeight(source, resolvedFallback.source) < 0 ||
              (source === resolvedFallback.source && line === source.activeLine)) {
            resolvedFallback = { source, selectedLine: line };
          }
          logLinePreference('线路解析完成', {
            ...testContext,
            解析耗时ms: Math.round(performance.now() - parseStartedAt),
            媒体类型: result.mediaType,
          });
        }

        const sourceType = webProbeSourceType(episodeUrl, resolvedMediaType);
        // 网页播放器使用原生 video 播放单文件，代理只接收 HLS。
        if (sourceType === 'm3u8') {
          if (source.source === 'directplay' && isDirectplayDomainProxied(episodeUrl)) {
            const tokenParam = proxyToken ? `&token=${encodeURIComponent(proxyToken)}` : '';
            episodeUrl = `/api/proxy-m3u8?url=${encodeURIComponent(episodeUrl)}&source=directplay${tokenParam}`;
          } else if (source.proxyMode) {
            episodeUrl = `/api/proxy/vod/m3u8?url=${encodeURIComponent(episodeUrl)}&source=${encodeURIComponent(source.source)}`;
          }
        }

        testPhase = '媒体测速';
        const mediaTimeoutMs = 6000;
        const mediaStartedAt = performance.now();
        const mediaAddress = new URL(episodeUrl, window.location.origin);
        logLinePreference('媒体测速开始', {
          ...testContext,
          测速函数: 'probeMedia',
          超时ms: mediaTimeoutMs,
          媒体类型: resolvedMediaType,
          协议: mediaAddress.protocol,
          域名: mediaAddress.host,
          源代理开关: !!source.proxyMode,
          地址类型: mediaAddress.pathname.endsWith('/api/stream')
            ? '桥接流代理'
            : mediaAddress.pathname.startsWith('/api/proxy')
              ? '站点播放代理'
              : '媒体直连',
          页面协议: window.location.protocol,
        });
        const resolutionMs = Math.round(mediaStartedAt - testStartedAt);
        const testResult = await sampleMedia(markProgress => probeMedia({
          url: episodeUrl,
          sourceType,
          quickSample: quick,
          onMediaProgress: capacity => markProgress(capacity === undefined ? undefined : capacity >= 2 * playbackRate),
        }, mediaTimeoutMs, signal));
        testResult.firstFrameMs += resolutionMs;
        logLinePreference('媒体测速完成', {
          ...testContext,
          测速耗时ms: Math.round(performance.now() - mediaStartedAt),
          线路耗时ms: Math.round(performance.now() - testStartedAt),
          速度: testResult.loadSpeed,
          分辨率: testResult.quality,
          延迟ms: testResult.pingTime,
          码率: testResult.bitrate,
        });

        return {
          source,
          line,
          episodeIndex,
          testResult,
        };
      } catch (error) {
        if (signal?.aborted) return null;
        if (error instanceof UnsupportedMediaProbeError) {
          return failedResult({ hasError: false, unsupported: true, reason: error.message });
        }
        logLinePreference('线路任务异常', {
          ...testContext,
          阶段: testPhase,
          异常: error instanceof Error ? error.message : String(error),
        });
        return failedResult({
          errorType: error instanceof SpeedTestError ? error.type : 'unreachable',
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    };

    let discoveryComplete = !discover;
    let direct: PlaybackSelection | undefined;
    const compared = new Set<string>();
    let hasBandwidth = false;
    const samples = await collectQuickSamples<SourceTestResult>(
      async (enqueue) => {
        const queueSources: SourceBatch = (batch) => {
          for (const source of [...batch].sort(byWeight)) {
            if (signal.aborted) break;
            const key = buildSourceTestKey(source.source, source.id);
            if (candidates.has(key)) continue;
            candidates.set(key, source);
            if (!canTestPlaybackSource(source)) continue;
            const bridge = isTVBoxBridgeSource(source.source);
            const weight = source.weight ?? 0;
            const queueLines = (detail: SearchResult) => {
              candidates.set(key, detail);
              const lines = getTVBoxBridgeLines(detail);
              const entries = lines.length
                ? lines.map((line) => ({ source: detail, line: line.name }))
                : [{ source: detail }];
              entries.forEach((entry, index) => {
                testEntries.push(entry);
                enqueue(weight, async (probeSignal, sampleMedia) => {
                  // Let a single synchronous search result settle. A stream that
                  // still has other sites pending continues probing immediately.
                  if (entries.length === 1 && candidates.size === 1 && !canTrial) {
                    if (!discoveryComplete) await new Promise(resolve => setTimeout(resolve, 0));
                    if (probeSignal.aborted) return;
                    if (discoveryComplete && candidates.size === 1 && allowSingle() && detail.episodes?.length) {
                      direct = { source: detail, selectedLine: lines[0]?.name };
                      return;
                    }
                  }
                  return (await testSingleSource(entry, probeSignal, sampleMedia)) ?? undefined;
                }, index < TVBOX_BRIDGE_MAX_TEST_LINES ? 'line' : 'extra', source.source);
              });
            };
            if (bridge && !getTVBoxBridgeLines(source).length) {
              enqueue(weight, async (detailSignal) => {
                let detail: SearchResult | undefined;
                try {
                  detail = await loadBridgeDetail(source, detailSignal, BRIDGE_PROBE_TIMEOUT_MS);
                } catch (error) {
                  if (!detailSignal.aborted) console.warn('[优选] 获取 TVBox 详情失败:', error);
                }
                if (!detailSignal.aborted) queueLines(detail ?? source);
                return undefined;
              }, 'detail', source.source);
            } else {
              queueLines(source);
            }
          }
        };
        queueSources(sources);
        if (discover) await discover(queueSources);
        discoveryComplete = true;
      },
      (sample) => !sample.testResult.hasError && !sample.testResult.unsupported,
      signal,
      allCurrentSourceLines ? 2 : 4,
      quick ? sample => {
        const key = allCurrentSourceLines
          ? buildSourceTestKey(sample.source.source, sample.source.id, sample.line) : sample.source.source;
        if (preferMode !== 'speed' || probeSpeedKBps(sample.testResult) > 0) compared.add(key);
        if ((playbackBandwidthRatio(sample.testResult, playbackRate) ?? 0) >= 1) hasBandwidth = true;
        if (compared.size >= 2 && hasBandwidth) return 350;
        return compared.size >= 3 ? 1200 : 3000;
      } : null
    );
    if (direct && !signal.aborted) return direct;
    return finalizeSelection(samples);
  };

  // 计算播放源综合评分
  const calculateSourceScore = (
    testResult: {
      quality: string;
      loadSpeed: string;
      pingTime: number;
      firstFrameMs?: number;
    },
    maxSpeed: number,
    minPing: number,
    maxPing: number
  ): number => {
    let score = 0;

    // 三项实测指标加权在 0–100 分内，站点权重只用于调度和同分排序。
    const dimensionWeights = (() => {
      switch (preferMode) {
        case 'resolution': // 分辨率优先
          return { quality: 0.6, speed: 0.25, ping: 0.15 };
        case 'speed': // 网速优先（下载速度 + 延迟）
          return { quality: 0.15, speed: 0.55, ping: 0.3 };
        default: // balanced 综合判定（当前模式）
          return { quality: 0.4, speed: 0.4, ping: 0.2 };
      }
    })();

    // 分辨率评分
    const qualityScore = (() => {
      switch (testResult.quality) {
        case '4K':
          return 100;
        case '2K':
          return 85;
        case '1080p':
          return 75;
        case '720p':
          return 60;
        case '480p':
          return 40;
        case 'SD':
          return 20;
        default:
          return 0;
      }
    })();
    score += qualityScore * dimensionWeights.quality;

    // 下载速度评分 - 基于最大速度线性映射
    const speedScore = (() => {
      const speedStr = testResult.loadSpeed;
      if (speedStr === '未知' || speedStr === '测量中...') return 0;

      // 解析速度值
      const match = speedStr.match(/^([\d.]+)\s*(KB\/s|MB\/s)$/);
      if (!match) return 0;

      const value = parseFloat(match[1]);
      const unit = match[2];
      const speedKBps = unit === 'MB/s' ? value * 1024 : value;

      // 基于最大速度线性映射，最高100分
      const speedRatio = speedKBps / maxSpeed;
      return Math.min(100, Math.max(0, speedRatio * 100));
    })();
    score += speedScore * dimensionWeights.speed;

    // 网络延迟评分 - 基于延迟范围线性映射
    const pingScore = (() => {
      const ping = testResult.firstFrameMs ?? testResult.pingTime;
      if (ping <= 0) return 0; // 无效延迟给默认分

      // 如果所有延迟都相同，给满分
      if (maxPing === minPing) return 100;

      // 线性映射：最低延迟=100分，最高延迟=0分
      const pingRatio = (maxPing - ping) / (maxPing - minPing);
      return Math.min(100, Math.max(0, pingRatio * 100));
    })();
    score += pingScore * dimensionWeights.ping;

    return Math.round(score * 100) / 100; // 保留两位小数
  };

  const cleanupLocalPlaybackBlobUrls = () => {
    if (typeof window === 'undefined') return;
    const urls = (window as any).__localFileBlobUrls;
    if (Array.isArray(urls)) {
      urls.forEach((url) => {
        if (typeof url === 'string' && url.startsWith('blob:')) {
          URL.revokeObjectURL(url);
        }
      });
    }
    (window as any).__localFileBlobUrls = [];
  };

  // 检查是否有本地下载的视频
  const checkLocalDownload = async (
    source: string,
    videoId: string,
    episodeIndex: number
  ): Promise<boolean> => {
    if (!enableOfflineDownload || !hasOfflinePermission) {
      return false;
    }

    try {
      const response = await fetch(
        `/api/offline-download?action=check&source=${encodeURIComponent(source)}&videoId=${encodeURIComponent(videoId)}&episodeIndex=${episodeIndex}`
      );

      if (response.ok) {
        const data = await response.json();
        return data.downloaded || false;
      }
    } catch (error) {
      console.error('检查本地下载失败:', error);
    }

    return false;
  };

  /**
   * 检查 File System API 本地下载
   */
  const checkFileSystemDownload = async (
    title: string,
    source?: string,
    videoId?: string,
    episodeIndex?: number
  ): Promise<{ hasLocal: boolean; dirHandle?: FileSystemDirectoryHandle }> => {
    try {
      // 从 IndexedDB 读取目录句柄
      const dbName = 'MoonTVPlus';
      const storeName = 'dirHandles';

      return new Promise((resolve) => {
        const request = indexedDB.open(dbName, 2); // 使用版本 2

        request.onupgradeneeded = (event) => {
          const db = (event.target as IDBOpenDBRequest).result;

          // 创建 dirHandles 表（如果不存在）
          if (!db.objectStoreNames.contains(storeName)) {
            db.createObjectStore(storeName);
          }

          // 创建 activeTasks 表（如果不存在）
          if (!db.objectStoreNames.contains('activeTasks')) {
            const activeStore = db.createObjectStore('activeTasks', { keyPath: 'id' });
            activeStore.createIndex('status', 'status', { unique: false });
            activeStore.createIndex('createdAt', 'createdAt', { unique: false });
          }

          // 创建 completedTasks 表（如果不存在）
          if (!db.objectStoreNames.contains('completedTasks')) {
            const completedStore = db.createObjectStore('completedTasks', { keyPath: 'id' });
            completedStore.createIndex('source', 'source', { unique: false });
            completedStore.createIndex('videoId', 'videoId', { unique: false });
            completedStore.createIndex('completedAt', 'completedAt', { unique: false });
            completedStore.createIndex('sourceVideoId', ['source', 'videoId'], { unique: false });
          }
        };

        request.onsuccess = async (event) => {
          const db = (event.target as IDBOpenDBRequest).result;

          // 检查 object store 是否存在
          if (!db.objectStoreNames.contains(storeName)) {
            db.close();
            resolve({ hasLocal: false });
            return;
          }

          const transaction = db.transaction([storeName], 'readonly');
          const store = transaction.objectStore(storeName);
          const getRequest = store.get('downloadDir');

          getRequest.onsuccess = async () => {
            const dirHandle = getRequest.result as FileSystemDirectoryHandle | undefined;
            if (!dirHandle) {
              resolve({ hasLocal: false });
              return;
            }

            try {
              // 请求读权限
              const permission = await (dirHandle as any).queryPermission({ mode: 'read' });
              if (permission !== 'granted') {
                const requestPermission = await (dirHandle as any).requestPermission({ mode: 'read' });
                if (requestPermission !== 'granted') {
                  console.warn('未获得读权限');
                  resolve({ hasLocal: false });
                  return;
                }
              }

              // 如果有 source、videoId 和 episodeIndex，检查子目录
              if (source && videoId && episodeIndex !== undefined) {
                const sourceDirHandle = await dirHandle.getDirectoryHandle(source, { create: false });
                const videoIdDirHandle = await sourceDirHandle.getDirectoryHandle(videoId, { create: false });
                const epDirHandle = await videoIdDirHandle.getDirectoryHandle(`ep${episodeIndex + 1}`, { create: false });

                // 检查是否存在 playlist.m3u8 文件
                await epDirHandle.getFileHandle('playlist.m3u8', { create: false });
                console.log('找到本地下载文件:', title, `(${source}/${videoId}/ep${episodeIndex + 1})`);
                resolve({ hasLocal: true, dirHandle: epDirHandle });
              } else {
                // 缺少必要参数
                resolve({ hasLocal: false });
              }
            } catch (error) {
              // 文件不存在
              console.error('检查本地文件失败:', error);
              resolve({ hasLocal: false });
            }
          };

          getRequest.onerror = () => {
            resolve({ hasLocal: false });
          };
        };

        request.onerror = () => {
          resolve({ hasLocal: false });
        };
      });
    } catch (error) {
      console.error('检查 File System API 下载失败:', error);
      return { hasLocal: false };
    }
  };

  /**
   * 判断当前是否应启用 14 分钟链接续期
   * xiaoya：始终启用；openlist：PathMeta.refresh14m 为 true
   */
  const shouldEnableLinkRefresh = () => {
    const lazyUrl = currentXiaoyaUrlRef.current;
    if (!lazyUrl) return false;

    if (lazyUrl.startsWith('/api/xiaoya/play')) {
      return true;
    }

    if (lazyUrl.startsWith('/api/openlist/play')) {
      return Boolean(detailRef.current?.refresh14m);
    }

    return false;
  };

  /**
   * 是否像 HLS/m3u8 播放地址（xiaoya 仍只在此场景启 14 分钟定时器）
   */
  const isM3u8LikePlayUrl = (url: string) => {
    if (!url) return false;
    const lower = url.toLowerCase();
    return (
      lower.includes('.m3u8') ||
      lower.includes('.m3u') ||
      lower.includes('/m3u8/') ||
      lower.includes('m3u8')
    );
  };

  /**
   * 是否应在拿到真实地址后启动 14 分钟定时器
   * - xiaoya：保持原逻辑，仅 m3u8 启
   * - openlist：PathMeta.refresh14m 开启即可（签名 URL 常无扩展名）
   */
  const shouldStartLinkRefreshTimer = (resolvedPlayUrl?: string) => {
    if (!shouldEnableLinkRefresh()) {
      linkRefreshEligibleRef.current = false;
      return false;
    }
    const lazyUrl = currentXiaoyaUrlRef.current;
    // openlist：PathMeta.refresh14m 已通过 shouldEnableLinkRefresh；签名 URL 常无扩展名
    if (lazyUrl?.startsWith('/api/openlist/play')) {
      linkRefreshEligibleRef.current = true;
      return true;
    }
    // xiaoya：保持原逻辑，仅 m3u8 启定时器
    const ok = isM3u8LikePlayUrl(resolvedPlayUrl || '');
    linkRefreshEligibleRef.current = ok;
    return ok;
  };

  /**
   * 获取当前播放用的 video / hls 实例（定时器不依赖创建时闭包）
   */
  const getPlaybackMedia = (preferredHls?: any, preferredVideo?: HTMLVideoElement) => {
    const video =
      preferredVideo ||
      (artPlayerRef.current?.video as HTMLVideoElement | undefined) ||
      null;
    const hls = preferredHls || (video as any)?.hls || null;
    return { video, hls };
  };

  /**
   * 刷新成功后的统一收尾：提示、重置重试、重启定时器
   */
  const finishLinkRefresh = (
    isScheduled: boolean,
    preferredHls?: any,
    preferredVideo?: HTMLVideoElement
  ) => {
    setIsRefreshingUrl(false);
    if (artPlayerRef.current) {
      artPlayerRef.current.notice.show = isScheduled
        ? '链接已自动刷新'
        : '链接已过期并自动刷新';
    }
    retryCountRef.current = 0;
    startRefreshTimer(preferredHls, preferredVideo);
  };

  /**
   * 刷新 xiaoya / openlist 链接（静默刷新，尽量不打断播放）
   * - HLS：用 hls.loadSource 换源
   * - 直链（mp4 等）：直接改 video.src
   * hls / video 可选；定时器触发时会从 artPlayer 重新取
   */
  const refreshXiaoyaUrl = async (
    preferredHls?: any,
    preferredVideo?: HTMLVideoElement,
    isScheduled = false
  ) => {
    // 防抖：距离上次刷新不足3秒则不刷新
    const now = Date.now();
    if (now - lastRefreshTimeRef.current < 3000) {
      console.log('[链接刷新] 防抖跳过');
      return false;
    }

    // 重试次数限制（仅对错误触发的刷新）
    if (!isScheduled && retryCountRef.current >= 3) {
      console.error('[链接刷新] 重试次数已达上限');
      setVideoError('链接已过期且刷新失败，请手动刷新页面');
      const { hls } = getPlaybackMedia(preferredHls, preferredVideo);
      try {
        hls?.destroy?.();
      } catch {
        // ignore
      }
      return false;
    }

    // 检查是否有原始URL
    if (!currentXiaoyaUrlRef.current) {
      console.warn('[链接刷新] 无原始URL，跳过刷新');
      return false;
    }

    if (!shouldEnableLinkRefresh()) {
      console.log('[链接刷新] 当前路径未开启 refresh14m，跳过');
      return false;
    }

    const refreshSeq = videoUrlRequestSeqRef.current;
    const refreshPlayer = artPlayerRef.current;
    const isCurrent = () => refreshPlayer && artPlayerRef.current === refreshPlayer &&
      refreshSeq === videoUrlRequestSeqRef.current &&
      (!preferredVideo || preferredVideo === refreshPlayer.video);
    if (!isCurrent()) return false;
    console.log(`[链接刷新] 开始刷新 (${isScheduled ? '定时' : '错误触发'})`);
    setIsRefreshingUrl(true);

    if (!isScheduled) {
      retryCountRef.current++;
    }
    lastRefreshTimeRef.current = now;

    try {
      // 先请求新链接；请求期间继续播放，进度要在换源前一刻再记录，
      // 否则恢复会回退到请求开始时的时间点（倒退几秒）
      const separator = currentXiaoyaUrlRef.current.includes('?') ? '&' : '?';
      const fetchUrl = `${currentXiaoyaUrlRef.current}${separator}format=json&t=${Date.now()}`;

      const response = await fetch(fetchUrl);
      const data = await response.json();
      if (!isCurrent()) return false;

      if (!data.url) {
        throw new Error('未获取到有效链接');
      }

      // play 响应可带回 refresh14m，配置热更新后仍一致
      if (
        typeof data.refresh14m === 'boolean' &&
        currentXiaoyaUrlRef.current.startsWith('/api/openlist/play')
      ) {
        if (detailRef.current?.source === 'openlist') {
          detailRef.current.refresh14m = data.refresh14m;
        }
        if (!data.refresh14m) {
          currentXiaoyaUrlRef.current = '';
          clearRefreshTimer();
          setIsRefreshingUrl(false);
          console.log('[链接刷新] play 响应 refresh14m=false，停止续期');
          return false;
        }
      }

      // 保存清晰度列表（若有）
      if (data.qualities && data.qualities.length > 0) {
        setVideoQualities(data.qualities);
      }

      console.log('[链接刷新] 获取到新链接');

      // 链接就绪后再取 media，并在此刻记录进度（换源前最后一刻）
      const { video, hls } = getPlaybackMedia(preferredHls, preferredVideo);
      if (!video) {
        throw new Error('播放器尚未就绪');
      }

      const currentTime = video.currentTime;
      const isPaused = video.paused;
      console.log(
        `[链接刷新] 换源前记录进度 (${isScheduled ? '定时' : '错误触发'}):`,
        currentTime
      );

      // 优先走 HLS 换源；没有 hls 实例时按 progressive 直链处理
      if (hls && typeof hls.loadSource === 'function') {
        try {
          hls.stopLoad();
        } catch {
          // ignore
        }
        hls.loadSource(data.url);

        await new Promise<void>((resolve, reject) => {
          const HlsEvents = (hls.constructor as any).Events;
          let settled = false;
          let finished = false;

          const cleanup = () => {
            try {
              hls.off(HlsEvents.MANIFEST_PARSED, onManifestParsed);
            } catch {
              // ignore
            }
            window.clearTimeout(timeoutId);
          };

          const complete = () => {
            if (finished) return;
            finished = true;
            if (isCurrent()) finishLinkRefresh(isScheduled, hls, video);
            resolve();
          };

          const onManifestParsed = () => {
            if (settled) return;
            settled = true;
            cleanup();

            try {
              hls.startLoad(currentTime);
            } catch {
              // ignore
            }

            const restorePlayback = () => {
              if (finished || !isCurrent()) return complete();
              if (currentTime > 0) {
                try {
                  video.currentTime = currentTime;
                } catch {
                  // ignore
                }
              }

              const afterSeek = () => {
                if (finished || !isCurrent()) return complete();
                console.log('[链接刷新] HLS 刷新完成，恢复到:', video.currentTime);
                if (!isPaused) {
                  video.play().catch((err) => {
                    console.warn('[链接刷新] 自动播放失败:', err);
                  });
                } else {
                  video.pause();
                }
                complete();
              };

              if (currentTime > 0) {
                video.addEventListener('seeked', afterSeek, { once: true });
                // seeked 偶发不触发时兜底
                window.setTimeout(() => {
                  afterSeek();
                }, 1500);
              } else {
                afterSeek();
              }
            };

            if (video.readyState >= 2) {
              restorePlayback();
            } else {
              video.addEventListener('loadeddata', restorePlayback, { once: true });
              window.setTimeout(() => {
                restorePlayback();
              }, 3000);
            }
          };

          hls.once(HlsEvents.MANIFEST_PARSED, onManifestParsed);

          const timeoutId = window.setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(new Error('加载超时'));
          }, 10000);
        });

        return true;
      }

      // progressive / 原生播放：直接换 src 并恢复进度
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        let finished = false;
        const cleanup = () => {
          video.removeEventListener('loadeddata', onLoaded);
          video.removeEventListener('error', onError);
          window.clearTimeout(timeoutId);
        };

        const complete = () => {
          if (finished) return;
          finished = true;
          if (isCurrent()) finishLinkRefresh(isScheduled, null, video);
          resolve();
        };

        const onLoaded = () => {
          if (settled) return;
          settled = true;
          cleanup();
          if (!isCurrent()) return complete();

          if (currentTime > 0) {
            try {
              video.currentTime = currentTime;
            } catch {
              // ignore
            }
          }

          const afterSeek = () => {
            if (finished || !isCurrent()) return complete();
            console.log('[链接刷新] 直链刷新完成，恢复到:', video.currentTime);
            if (!isPaused) {
              video.play().catch((err) => {
                console.warn('[链接刷新] 自动播放失败:', err);
              });
            } else {
              video.pause();
            }
            complete();
          };

          if (currentTime > 0) {
            video.addEventListener('seeked', afterSeek, { once: true });
            window.setTimeout(afterSeek, 1500);
          } else {
            afterSeek();
          }
        };

        const onError = () => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error('直链加载失败'));
        };

        video.addEventListener('loadeddata', onLoaded, { once: true });
        video.addEventListener('error', onError, { once: true });
        const timeoutId = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error('加载超时'));
        }, 10000);

        try {
          video.src = data.url;
          video.load();
        } catch (err) {
          settled = true;
          cleanup();
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });

      return true;
    } catch (error) {
      if (!isCurrent()) return false;
      console.error('[链接刷新] 刷新失败:', error);
      setIsRefreshingUrl(false);

      // 如果是定时刷新失败，不显示错误（继续使用旧链接）
      if (isScheduled) {
        console.warn('[链接刷新] 定时刷新失败，继续使用旧链接');
        // 5分钟后再试一次
        setTimeout(() => {
          if (isCurrent() && currentXiaoyaUrlRef.current && shouldEnableLinkRefresh()) {
            refreshXiaoyaUrl(undefined, undefined, true);
          }
        }, 5 * 60 * 1000);
        return false;
      }

      // 错误触发的刷新失败，如果还有重试次数，延迟后再试
      if (retryCountRef.current < 3) {
        console.log(`[链接刷新] 2秒后重试 (${retryCountRef.current}/3)`);
        setTimeout(() => {
          if (isCurrent() && currentXiaoyaUrlRef.current && shouldEnableLinkRefresh()) {
            refreshXiaoyaUrl(undefined, undefined, false);
          }
        }, 2000);
      } else {
        setVideoError('链接刷新失败，请手动刷新页面');
        const { hls } = getPlaybackMedia(preferredHls, preferredVideo);
        try {
          hls?.destroy?.();
        } catch {
          // ignore
        }
      }

      return false;
    }
  };

  /**
   * 启动14分钟定时刷新器
   * xiaoya：始终启用；openlist：仅当 detail.refresh14m 为 true
   * 不依赖 hls 是否已就绪；到期时再取当前播放器实例
   */
  const startRefreshTimer = (preferredHls?: any, preferredVideo?: HTMLVideoElement) => {
    // 清除旧定时器
    if (refreshTimerRef.current) {
      clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }

    // 无原始可刷新 URL 则跳过
    if (!currentXiaoyaUrlRef.current) {
      return;
    }

    if (!shouldEnableLinkRefresh()) {
      const isOpenlistPlayUrl = currentXiaoyaUrlRef.current.startsWith(
        '/api/openlist/play'
      );
      if (isOpenlistPlayUrl) {
        console.log('[定时刷新] OpenList 路径未开启 refresh14m，跳过');
      }
      linkRefreshEligibleRef.current = false;
      return;
    }

    // xiaoya：仅 m3u8 可启（由 shouldStartLinkRefreshTimer 写入 eligible）
    // openlist：eligible 在 refresh14m 判定时已置 true
    const isOpenlistPlayUrl = currentXiaoyaUrlRef.current.startsWith(
      '/api/openlist/play'
    );
    if (!isOpenlistPlayUrl && !linkRefreshEligibleRef.current) {
      console.log('[定时刷新] xiaoya 非 m3u8，跳过定时器（保持原逻辑）');
      return;
    }
    if (isOpenlistPlayUrl) {
      linkRefreshEligibleRef.current = true;
    }

    console.log('[定时刷新] 启动14分钟定时器');

    // 14分钟 = 840000毫秒
    refreshTimerRef.current = setTimeout(() => {
      console.log('[定时刷新] 14分钟到期，开始刷新');
      if (!currentXiaoyaUrlRef.current || !shouldEnableLinkRefresh()) {
        return;
      }
      // 优先用调用时传入的实例，否则从当前播放器取
      refreshXiaoyaUrl(preferredHls, preferredVideo, true);
    }, 14 * 60 * 1000);
  };

  /**
   * 清除刷新定时器
   */
  const clearRefreshTimer = () => {
    if (refreshTimerRef.current) {
      console.log('[定时刷新] 清除定时器');
      clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  };

  // 更新视频地址
  const updateVideoUrl = async (
    detailData: SearchResult | null,
    episodeIndex: number
  ) => {
    // 重置刷新相关状态
    setIsRefreshingUrl(false);
    retryCountRef.current = 0;
    lastRefreshTimeRef.current = 0;
    currentXiaoyaUrlRef.current = ''; // 清空旧的原始URL
    linkRefreshEligibleRef.current = false;
    clearRefreshTimer(); // 清除旧的定时器
    isInitialLoadRef.current = true; // 重置为首次加载

    // 动态设置 referrer policy：不发送 Referer
    const existingMeta = document.querySelector('meta[name="referrer"]');
    if (!existingMeta) {
      const meta = document.createElement('meta');
      meta.name = 'referrer';
      meta.content = 'no-referrer';
      document.head.appendChild(meta);
    }

    if (
      !detailData ||
      !detailData.episodes ||
      episodeIndex >= detailData.episodes.length
    ) {
      // 这类源统一先走详情懒加载，如果 episodes 为空则跳过
      if (isLazyDetailSource(detailData?.source) && (!detailData?.episodes || detailData.episodes.length === 0)) {
        setPlaybackSourceBadge(null);
        return;
      }
      setPlaybackSourceBadge(null);
      setVideoUrl('');
      return;
    }

    // 换线路也算一次新的播放请求（同一个源同一个集号，但地址不同）
    const requestKey = `${detailData.source}|${detailData.id}|${episodeIndex}|${
      detailData.activeLine || ''
    }`;
    const isEpisodeSwitchRequest = lastVideoRequestKeyRef.current !== requestKey;
    lastVideoRequestKeyRef.current = requestKey;
    const requestSeq = ++videoUrlRequestSeqRef.current;
    // WebKit reuses the video while the next episode's URL is still resolving.
    if (isEpisodeSwitchRequest) {
      bridgePlayback.current = null;
      nativeBridgeRequest.current?.abort();
      nativeBridgeRequest.current = null;
    }
    setCurrentSourceVideoInfo(null);
    videoErrorRetryRef.current = null;
    videoMediaTypeRef.current = '';
    mediaCorsFallbackRef.current = false;

    let newUrl = detailData?.episodes[episodeIndex] || '';
    let nextPlaybackSourceBadge: PlaybackSourceBadge = null;
    const isXiaoyaLazyPlayUrl = newUrl.startsWith('/api/xiaoya/play');
    const isTVBoxLazyPlayUrl = newUrl.startsWith('/api/tvbox-bridge/play');
    const prepared = preparedPlaybackRef.current;
    preparedPlaybackRef.current = null;

    if (isEpisodeSwitchRequest && (isXiaoyaLazyPlayUrl || isTVBoxLazyPlayUrl)) {
      if (episodeTransitionRef.current && episodeTransitionRef.current.resumeOnReady === undefined) setVideoLoadingStage('episodeChanging');
      setIsVideoLoading(true);
      setVideoError(null);
      setCorsFailedUrl(null);

      if (artPlayerRef.current?.video) {
        try {
          const video = artPlayerRef.current.video as HTMLVideoElement;
          video.pause();
          if (episodeTransitionRef.current) {
            video.hls?.stopLoad();
          } else {
            video.querySelectorAll('source').forEach(source => source.remove());
            video.removeAttribute('src');
            video.load();
          }
        } catch (error) {
          console.warn('切集时清空旧视频源失败:', error);
        }
      }

      if (videoUrl) {
        setVideoUrl('');
      }
    }

    // 如果是小雅、openlist 或 tvbox 桥接接口，先请求获取真实 URL
    if (isLazyEpisodePlaybackUrl(newUrl)) {
      try {
        // 保存原始 lazy URL（用于后续刷新）
        // xiaoya：始终可刷新；openlist：先保存，再以 play 响应的 refresh14m 最终裁定
        const originalLazyUrl = newUrl;
        if (
          originalLazyUrl.startsWith('/api/xiaoya/play') ||
          originalLazyUrl.startsWith('/api/openlist/play')
        ) {
          currentXiaoyaUrlRef.current = originalLazyUrl;
        }

        const data = prepared?.detail === detailData && prepared.episodeIndex === episodeIndex
          ? prepared.playback
          : await resolveLazyEpisodePlayback(newUrl);
        if (requestSeq !== videoUrlRequestSeqRef.current) {
          return;
        }
        if (data.url) {
          newUrl = data.url;
          if (isTVBoxLazyPlayUrl && !data.needsParse) {
            if (data.mediaType === 'hls' || data.mediaType === 'm3u8') videoMediaTypeRef.current = 'hls';
            if (data.mediaType === 'mp4') videoMediaTypeRef.current = 'file';
          }
          // 记录服务端探测出的媒体类型（openlist: hls/file），供单文件直连分流
          if (originalLazyUrl.startsWith('/api/openlist/play')) {
            videoMediaTypeRef.current =
              data.mediaType === 'hls' || data.mediaType === 'file'
                ? data.mediaType
                : '';
          }
          // play 响应可带回 refresh14m，覆盖 detail（配置热更新后仍一致）
          if (originalLazyUrl.startsWith('/api/openlist/play')) {
            const refresh14m =
              typeof data.refresh14m === 'boolean'
                ? data.refresh14m
                : Boolean(detailData?.refresh14m);
            if (detailData) {
              detailData.refresh14m = refresh14m;
            }
            if (detailRef.current?.source === 'openlist') {
              detailRef.current.refresh14m = refresh14m;
            }
            // 未开启续期时清空，避免误启定时器
            currentXiaoyaUrlRef.current = refresh14m ? originalLazyUrl : '';
          }
          // 保存清晰度列表
          if (data.qualities && data.qualities.length > 0) {
            setVideoQualities(data.qualities);
          } else {
            setVideoQualities([]);
          }

          // 拿到真实播放地址后立刻启动 14 分钟续期（避免仅依赖 MANIFEST_PARSED）
          // xiaoya：仅 m3u8；openlist：refresh14m 即可（签名链常无扩展名）
          if (
            currentXiaoyaUrlRef.current &&
            shouldStartLinkRefreshTimer(newUrl)
          ) {
            isInitialLoadRef.current = false;
            startRefreshTimer();
          }
        } else if (originalLazyUrl.startsWith('/api/openlist/play')) {
          // 未拿到 url 时不保留 lazy url，避免无效续期
          currentXiaoyaUrlRef.current = '';
        }
      } catch (error) {
        if (requestSeq !== videoUrlRequestSeqRef.current) {
          return;
        }
        console.error('获取播放链接失败:', error);
        setVideoQualities([]);
        currentXiaoyaUrlRef.current = ''; // 获取失败，清空
        if (isTVBoxLazyPlayUrl) {
          videoErrorRetryRef.current = () => updateVideoUrl(detailData, episodeIndex);
          setIsVideoLoading(false);
          setVideoError(error instanceof Error ? error.message : '获取播放链接失败');
          return;
        }
      }
    } else {
      // 非小雅/openlist 源，清空清晰度列表
      setVideoQualities([]);
    }

    // 检查是否有 File System API 本地下载的文件
    const episodeTitle = detailData?.episodes_titles?.[episodeIndex] || `第${episodeIndex + 1}集`;
    const fileSystemCheck = await checkFileSystemDownload(
      episodeTitle,
      currentSource || undefined,
      currentId || undefined,
      episodeIndex
    );
    if (requestSeq !== videoUrlRequestSeqRef.current) {
      return;
    }

    if (fileSystemCheck.hasLocal && fileSystemCheck.dirHandle) {
      // 使用本地文件播放
      try {
        cleanupLocalPlaybackBlobUrls();
        // 读取 m3u8 文件
        const fileHandle = await fileSystemCheck.dirHandle.getFileHandle('playlist.m3u8', { create: false });
        const file = await fileHandle.getFile();
        const content = await file.text();

        // 解析 m3u8 文件，为每个 ts 文件创建 Blob URL
        const lines = content.split('\n');
        const modifiedLines: string[] = [];
        const blobUrls: string[] = []; // 保存 Blob URL 以便后续清理

        for (const line of lines) {
          const trimmedLine = line.trim();

          // 如果是 ts 文件
          if (trimmedLine.endsWith('.ts')) {
            try {
              // 读取 ts 文件
              const tsFileHandle = await fileSystemCheck.dirHandle.getFileHandle(trimmedLine, { create: false });
              const tsFile = await tsFileHandle.getFile();

              // 创建 Blob URL
              const blobUrl = URL.createObjectURL(tsFile);
              blobUrls.push(blobUrl);

              // 替换为 Blob URL
              modifiedLines.push(line.replace(trimmedLine, blobUrl));
            } catch (error) {
              console.error(`读取 ts 文件失败: ${trimmedLine}`, error);
              modifiedLines.push(line);
            }
          }
          // 如果是加密密钥
          else if (trimmedLine.includes('key.key')) {
            try {
              const keyFileHandle = await fileSystemCheck.dirHandle.getFileHandle('key.key', { create: false });
              const keyFile = await keyFileHandle.getFile();
              const keyBlobUrl = URL.createObjectURL(keyFile);
              blobUrls.push(keyBlobUrl);
              modifiedLines.push(line.replace('key.key', keyBlobUrl));
            } catch (error) {
              console.error('读取密钥文件失败:', error);
              modifiedLines.push(line);
            }
          }
          else {
            modifiedLines.push(line);
          }
        }

        // 创建修改后的 m3u8 的 Blob URL
        const modifiedContent = modifiedLines.join('\n');
        const m3u8Blob = new Blob([modifiedContent], { type: 'application/vnd.apple.mpegurl' });
        newUrl = URL.createObjectURL(m3u8Blob);
        nextPlaybackSourceBadge = 'local';

        // 保存 Blob URLs 到 window，以便在切换视频时清理
        (window as any).__localFileBlobUrls = blobUrls;

        console.log('使用 File System API 本地文件播放（Blob URL 模式）:', episodeTitle);
      } catch (error) {
        console.error('读取本地文件失败:', error);
      }
    }

    let indexedDBCheck: Awaited<ReturnType<typeof getIndexedDBVideoPlaybackUrl>> = { hasLocal: false };

    // 如果没有 File System API 本地文件，检查 IndexedDB 应用内离线缓存
    if (!fileSystemCheck.hasLocal && currentSource && currentId) {
      indexedDBCheck = await getIndexedDBVideoPlaybackUrl(
        currentSource,
        currentId,
        episodeIndex,
        { preferServiceWorker: true }
      );
      if (requestSeq !== videoUrlRequestSeqRef.current) {
        indexedDBCheck.objectUrls?.forEach((url) => URL.revokeObjectURL(url));
        return;
      }

      if (indexedDBCheck.hasLocal && indexedDBCheck.url) {
        cleanupLocalPlaybackBlobUrls();
        if (indexedDBCheck.objectUrls?.length) {
          (window as any).__localFileBlobUrls = indexedDBCheck.objectUrls;
        }
        newUrl = indexedDBCheck.url;
        nextPlaybackSourceBadge = 'local';
        console.log(
          `使用 IndexedDB 本地缓存播放（${indexedDBCheck.mode === 'service-worker' ? 'Service Worker' : 'Blob 降级'} 模式）:`,
          episodeTitle
        );
      }
    }

    // 如果没有 File System API / IndexedDB 本地文件，检查服务器端本地下载
    if (!fileSystemCheck.hasLocal && !indexedDBCheck.hasLocal) {
      const hasLocalFile = await checkLocalDownload(currentSource, currentId, episodeIndex);
      if (requestSeq !== videoUrlRequestSeqRef.current) {
        return;
      }

      if (hasLocalFile) {
        // 使用本地代理接口,URL以.m3u8结尾以便Artplayer自动识别
        newUrl = `/api/offline-download/local/${currentSource}/${currentId}/${episodeIndex}/playlist.m3u8`;
        nextPlaybackSourceBadge = 'offline';
        console.log('使用服务器端本地下载文件播放:', newUrl);
      } else {
        const isM3u8 = isVodProxyPlaylist(newUrl);

        if (sourceProxyMode && newUrl && isM3u8 && videoMediaTypeRef.current !== 'file') {
          // 如果视频源启用了代理模式,且不是本地下载,则通过代理播放
          newUrl = getVodProxyPlaybackUrl(newUrl, currentSource);
          console.log('使用代理模式播放:', newUrl);
        } else if (currentSource === 'directplay' && newUrl && isM3u8) {
          // 直链播放模式：检查 localStorage 是否记录了该域名需要代理
          if (isDirectplayDomainProxied(newUrl)) {
            const tokenParam = proxyToken ? `&token=${encodeURIComponent(proxyToken)}` : '';
            newUrl = `/api/proxy-m3u8?url=${encodeURIComponent(newUrl)}&source=directplay${tokenParam}`;
            console.log('直链播放（域名已记忆）使用代理模式:', newUrl);
          } else {
            console.log('直链播放默认直连模式，不使用代理:', newUrl);
          }
        } else if (!isM3u8) {
          console.log('非 m3u8 格式，豁免代理框架，直接播放原始URL:', newUrl);
        }
      }
    }

    if (isEpisodeSwitchRequest || newUrl !== videoUrl) {
      if (requestSeq !== videoUrlRequestSeqRef.current) {
        return;
      }
      bridgePlayback.current = isTVBoxBridgeSource(detailData.source)
        ? { seq: requestSeq, url: newUrl }
        : null;
      setVideoUrl(newUrl);
      setResolvedVideoKey(requestKey);
    }
    setPlaybackSourceBadge(nextPlaybackSourceBadge);
  };

  // 处理下载指定集数（支持批量下载）
  const handleDownloadEpisode = async (episodeIndexes: number[], offlineMode = false) => {
    if (!detail || !detail.episodes || episodeIndexes.length === 0) {
      if (artPlayerRef.current) {
        artPlayerRef.current.notice.show = '无法获取视频地址';
      }
      return;
    }

    const tokenParam = proxyToken ? `&token=${encodeURIComponent(proxyToken)}` : '';
    const origin = `${window.location.protocol}//${window.location.host}`;

    let successCount = 0;
    let failCount = 0;

    // 批量处理下载
    for (const episodeIndex of episodeIndexes) {
      if (episodeIndex >= detail.episodes.length) {
        failCount++;
        continue;
      }

      const episodeUrl = detail.episodes[episodeIndex];

      // 离线下载模式：无论是否开启去广告，都走非去广告逻辑
      const proxyUrl = offlineMode
        ? episodeUrl  // 离线下载不使用代理，直接使用原始URL
        : (externalPlayerAdBlock
          ? `${origin}/api/proxy-m3u8?url=${encodeURIComponent(episodeUrl)}&source=${encodeURIComponent(currentSource)}${tokenParam}`
          : episodeUrl);

      const isM3u8 = episodeUrl.toLowerCase().includes('.m3u8') || episodeUrl.toLowerCase().includes('/m3u8/');

      if (offlineMode && isM3u8) {
        // 离线下载模式 - 调用服务器API
        try {
          const downloadTitle = `${videoTitle}_第${episodeIndex + 1}集`;
          const response = await fetch('/api/offline-download', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              source: currentSource,
              videoId: currentId,
              episodeIndex,
              title: downloadTitle,
              m3u8Url: proxyUrl,
              metadata: detail ? {
                videoTitle: detail.title,
                cover: detail.poster,
                description: detail.desc,
                year: detail.year,
                rating: undefined, // SearchResult 没有 rating 字段
                totalEpisodes: detail.episodes?.length,
              } : undefined,
            }),
          });

          const data = await response.json();

          if (response.ok) {
            successCount++;
          } else {
            console.error(`离线下载任务创建失败 (第${episodeIndex + 1}集):`, data.error);
            failCount++;
          }
        } catch (error) {
          console.error(`离线下载任务创建失败 (第${episodeIndex + 1}集):`, error);
          failCount++;
        }
      } else if (isM3u8) {
        // M3U8格式 - 使用新的下载器，TS 格式
        try {
          const downloadTitle = `${videoTitle}_第${episodeIndex + 1}集`;
          await addDownloadTask(proxyUrl, downloadTitle, 'TS', {
            source: currentSource || undefined,
            videoId: currentId || undefined,
            episodeIndex,
          });
          successCount++;
        } catch (error) {
          console.error(`添加下载任务失败 (第${episodeIndex + 1}集):`, error);
          failCount++;
        }
      } else {
        // 普通视频格式 - 直接下载
        try {
          const a = document.createElement('a');
          a.href = proxyUrl;
          a.download = `${videoTitle}_第${episodeIndex + 1}集.mp4`;
          a.target = '_blank';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          successCount++;
          // 添加延迟避免浏览器阻止多个下载
          await new Promise(resolve => setTimeout(resolve, 300));
        } catch (error) {
          console.error(`下载失败 (第${episodeIndex + 1}集):`, error);
          failCount++;
        }
      }
    }

    // 显示结果通知
    if (artPlayerRef.current) {
      if (failCount === 0) {
        artPlayerRef.current.notice.show = offlineMode
          ? `已创建 ${successCount} 个离线下载任务！`
          : `已添加 ${successCount} 个下载任务！`;
      } else if (successCount === 0) {
        artPlayerRef.current.notice.show = '下载失败，请重试';
      } else {
        artPlayerRef.current.notice.show = `成功 ${successCount} 个，失败 ${failCount} 个`;
      }
    }
  };

  const ensureVideoSource = (video: HTMLVideoElement | null, url: string) => {
    if (!video || !url) return;
    const sources = Array.from(video.getElementsByTagName('source'));
    const isHlsJsActive = !!(video as any).hls;
    const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const isIOSWebKit =
      /iPad|iPhone|iPod/i.test(userAgent) ||
      (/Macintosh/i.test(userAgent) &&
        typeof navigator !== 'undefined' &&
        navigator.maxTouchPoints > 1);
    const isSafari =
      isIOSWebKit ||
      (/Safari/i.test(userAgent) &&
        !/Chrome|Chromium|Edg|OPR|Android/i.test(userAgent));
    const isHlsLikeSource =
      videoMediaTypeRef.current !== 'file' &&
      (videoMediaTypeRef.current === 'hls' || /\.m3u8?($|\?)/i.test(url) ||
        url.includes('/api/proxy-m3u8') ||
        url.includes('/api/proxy/vod/m3u8'));

    // Do not start the unfiltered bridge while the custom HLS handler is pending.
    if (isHlsLikeSource && !isHlsJsActive && blockAdEnabledRef.current &&
        isTVBoxBridgeSource(currentSourceRef.current) && isBridgeStream(url) &&
        video.getAttribute('src') !== url) return;
    if (isSafari && isHlsJsActive && isHlsLikeSource) {
      // HLS 由 hls.js 接管时，不能再给 <video> 塞原始 m3u8 source，
      // 否则 Safari 可能切回原生 HLS，和 MSE/hls.js 抢同一个播放器。
      sources.forEach((s) => s.remove());
    } else {
      const existedSource = sources.find((s) => s.src === url);
      if (existedSource) {
        if (isHlsLikeSource) {
          existedSource.type = 'application/vnd.apple.mpegurl';
        }
      } else {
        // 移除旧的 source，保持唯一
        sources.forEach((s) => s.remove());
        const sourceEl = document.createElement('source');
        sourceEl.src = url;
        if (isHlsLikeSource) {
          sourceEl.type = 'application/vnd.apple.mpegurl';
        }
        video.appendChild(sourceEl);
      }
    }

    // 始终允许远程播放（AirPlay / Cast）
    video.disableRemotePlayback = false;
    // 如果曾经有禁用属性，移除之
    if (video.hasAttribute('disableRemotePlayback')) {
      video.removeAttribute('disableRemotePlayback');
    }

    // 确保 playsinline 属性存在（iOS 兼容性）
    video.setAttribute('playsinline', 'true');
    video.setAttribute('webkit-playsinline', 'true');
    // 使用 property 方式也设置一次，确保兼容性
    (video as any).playsInline = true;
    (video as any).webkitPlaysInline = true;

    // openlist/emby/xiaoya/netdisk：CORS 模式加载，需配套「moontvplus 扩展」注入 ACAO 后 Anime4K 才能读帧
    applyVideoCrossOrigin(video, currentSourceRef.current);
  };

  const prepareHarmonyHlsReinit = () => {
    const player = artPlayerRef.current;
    if (player) {
      const currentTime = Number(player.currentTime) || 0;
      resumeTimeRef.current = currentTime > 0 ? currentTime : null;
      resumePlayingAfterHlsModeSwitchRef.current = !player.paused;
    }

    videoErrorRetryRef.current = null;
    setVideoError(null);
    setCorsFailedUrl(null);
    setVideoLoadingStage('sourceChanging');
    setIsVideoLoading(true);
    setPlayerReady(false);
  };

  const buildNativeHlsPlaybackUrl = (
    url: string, source = currentSourceRef.current, filterAds = nativeHlsAdBlockEnabled
  ) => {
    if (!url || typeof window === 'undefined') return url;

    try {
      const isAbsoluteUrl = /^https?:\/\//i.test(url);
      const parsedUrl = new URL(url, window.location.origin);

      // 已经走服务端去广告代理时，只切换过滤参数，避免重复嵌套代理。
      if (parsedUrl.pathname === '/api/proxy-m3u8') {
        if (filterAds) {
          parsedUrl.searchParams.delete('adblock');
        } else {
          parsedUrl.searchParams.set('adblock', 'false');
        }
        return isAbsoluteUrl
          ? parsedUrl.toString()
          : `${parsedUrl.pathname}${parsedUrl.search}${parsedUrl.hash}`;
      }

      if (!filterAds) return url;

      let originalUrl = url;
      let proxySegments = false;

      // 保留视频源原有的全量代理能力，同时改由 proxy-m3u8 执行去广告。
      if (parsedUrl.pathname === '/api/proxy/vod/m3u8') {
        originalUrl = parsedUrl.searchParams.get('url') || '';
        proxySegments = true;
      } else if (parsedUrl.pathname === '/api/proxy/m3u8') {
        originalUrl = parsedUrl.searchParams.get('url') || '';
      }

      if (!/^https?:\/\//i.test(originalUrl)) return url;

      const params = new URLSearchParams({
        url: originalUrl,
        source,
      });
      if (proxyToken) params.set('token', proxyToken);
      if (proxySegments) params.set('proxySegments', 'true');
      return `/api/proxy-m3u8?${params.toString()}`;
    } catch (error) {
      console.warn('[Harmony HLS] 构建原生去广告地址失败:', error);
      return url;
    }
  };

  const switchHarmonyHlsPlaybackMode = (mode: HarmonyHlsPlaybackMode) => {
    if (mode === harmonyHlsPlaybackMode) return;

    prepareHarmonyHlsReinit();

    try {
      localStorage.setItem(HARMONY_HLS_PLAYBACK_MODE_KEY, mode);
    } catch {
      // 隐私模式等场景可能禁用 localStorage，但不应阻止本次切换。
    }
    setHarmonyHlsPlaybackMode(mode);
  };

  const switchNetdiskHlsPlaybackMode = (mode: NetdiskHlsPlaybackMode) => {
    if (mode === netdiskHlsPlaybackMode) return;

    prepareHarmonyHlsReinit();

    try {
      localStorage.setItem(NETDISK_HLS_PLAYBACK_MODE_KEY, mode);
    } catch {
      // 隐私模式等场景可能禁用 localStorage，但不应阻止本次切换。
    }
    setNetdiskHlsPlaybackMode(mode);
  };

  const toggleToolbarAdBlock = () => {
    if (
      isHarmonyOS &&
      harmonyHlsPlaybackMode === 'native' &&
      isHlsPlaybackUrl(videoUrl)
    ) {
      prepareHarmonyHlsReinit();
    }
    setExternalPlayerAdBlock(!externalPlayerAdBlock);
  };

  // Wake Lock 相关函数
  const requestWakeLock = async () => {
    try {
      if ('wakeLock' in navigator) {
        wakeLockRef.current = await (navigator as any).wakeLock.request(
          'screen'
        );
        console.log('Wake Lock 已启用');
      }
    } catch (err) {
      console.warn('Wake Lock 请求失败:', err);
    }
  };

  const releaseWakeLock = async () => {
    try {
      if (wakeLockRef.current) {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
        console.log('Wake Lock 已释放');
      }
    } catch (err) {
      console.warn('Wake Lock 释放失败:', err);
    }
  };

  // 清理播放器资源的统一函数
  const cleanupPlayer = () => {
    nativeBridgeRequest.current?.abort();
    nativeBridgeRequest.current = null;
    revokeCustomSubtitle();
    // 位图字幕渲染器可能独立于 customSubtitle 存在（源字幕切换路径），兜底销毁
    clearBitsubSubtitle();

    // A mode switch can replace the player without changing the URL.
    clearRefreshTimer();
    setIsRefreshingUrl(false);

    // 先清理Anime4K，避免GPU纹理错误
    cleanupAnime4K();

    const player = artPlayerRef.current;
    if (player) {
      try {
        // 在销毁前先移除弹幕显示/隐藏事件监听器，避免 destroy 时触发 hide 事件导致状态被错误保存
        player.off('artplayerPluginDanmuku:show');
        player.off('artplayerPluginDanmuku:hide');

        // 在销毁前从弹幕插件读取最新配置并保存
        if (danmakuPluginRef.current?.option && player.storage) {
          // 获取当前弹幕设置的快照，避免循环引用
          const currentDanmakuSettings = danmakuSettingsRef.current;
          const danmakuPluginOption = danmakuPluginRef.current.option;

          const currentSettings = {
            ...currentDanmakuSettings,
            opacity: danmakuPluginOption.opacity || currentDanmakuSettings.opacity,
            fontSize: danmakuPluginOption.fontSize || currentDanmakuSettings.fontSize,
            speed: danmakuPluginOption.speed || currentDanmakuSettings.speed,
            marginTop: (danmakuPluginOption.margin && danmakuPluginOption.margin[0]) ?? currentDanmakuSettings.marginTop,
            marginBottom: (danmakuPluginOption.margin && danmakuPluginOption.margin[1]) ?? currentDanmakuSettings.marginBottom,
          };

          // 保存到 localStorage 和 art.storage
          saveDanmakuSettings(currentSettings);
          player.storage.set('danmaku_settings', currentSettings);

          console.log('播放器销毁前保存弹幕设置:', currentSettings);
        }

        // 网页全屏时 Artplayer 会把 $player 挂到 document.body（FULLSCREEN_WEB_IN_BODY 默认开启），
        // 而 destroy 只清空 $container，残留的 $player 会以 z-index:9999 盖住新播放器，
        // 造成 WebKit（iOS/iPad）换集重建后黑屏只有声音。先退出网页全屏移回容器再销毁。
        restoreWebFullscreenOnReadyRef.current = !!player.fullscreenWeb;
        if (restoreWebFullscreenOnReadyRef.current) {
          try {
            player.fullscreenWeb = false;
          } catch (err) {
            console.warn('销毁前退出网页全屏失败:', err);
            restoreWebFullscreenOnReadyRef.current = false;
          }
        }
      } catch (err) {
        console.warn('保存旧播放器设置失败:', err);
      } finally {
        artPlayerRef.current = null;
        const video = player.video as HTMLVideoElement;
        // Artplayer resets src and calls load(). Remove the cast fallback first
        // or the detached, autoplay-enabled element can reload the old stream.
        video.autoplay = false;
        video.muted = true;
        video.pause();
        video.querySelectorAll('source').forEach(source => source.remove());
        try {
          video.hls?.destroy();
        } catch (err) {
          console.warn('销毁旧 HLS 实例失败:', err);
        }
        delete video.hls;
        video.removeAttribute('src');
        try {
          player.destroy();
        } catch (err) {
          video.load();
          console.warn('清理播放器资源时出错:', err);
        }
        if (artRef.current) artRef.current.innerHTML = '';
      }
    }

    // 兜底清理：移除残留到 body 的网页全屏播放器元素，避免盖住新播放器（黑屏只有声音）。
    // 此时旧实例已销毁、新实例尚未创建，body 直接子级里的 .art-fullscreen-web 必为遗留元素。
    if (typeof document !== 'undefined') {
      document
        .querySelectorAll<HTMLDivElement>('body > .art-fullscreen-web')
        .forEach((el) => el.remove());
    }
  };

  // 初始化Anime4K超分
  const initAnime4K = async () => {
    const player = artPlayerRef.current as ArtplayerInstance | null;
    if (!player) return;

    let outputCanvas: HTMLCanvasElement | null = null; // 在外层声明，以便错误处理中清理

    try {
      if (anime4kRef.current) {
        anime4kRef.current.controller?.stop?.();
        anime4kRef.current = null;
        // 等待旧实例完全停止，避免双重渲染
        await new Promise(resolve => setTimeout(resolve, 100));
      }

      const { video } = player;

      // 等待视频元数据加载完成
      if (!video.videoWidth || !video.videoHeight) {
        console.warn('视频尺寸未就绪，等待loadedmetadata事件');
        await new Promise<void>((resolve) => {
          const handler = () => {
            video.removeEventListener('loadedmetadata', handler);
            resolve();
          };
          video.addEventListener('loadedmetadata', handler);
          // 如果已经加载过了，立即resolve
          if (video.videoWidth && video.videoHeight) {
            video.removeEventListener('loadedmetadata', handler);
            resolve();
          }
        });
      }

      // 再次检查视频尺寸
      if (!video.videoWidth || !video.videoHeight) {
        throw new Error('无法获取视频尺寸');
      }

      // 使用用户选择的超分倍数
      const scale = anime4kScaleRef.current;

      // 创建输出canvas（显示给用户的）
      outputCanvas = document.createElement('canvas');
      const container = player.template.$player;

      outputCanvas.width = Math.floor(video.videoWidth * scale); // 确保是整数
      outputCanvas.height = Math.floor(video.videoHeight * scale);

      // 验证outputCanvas尺寸
      console.log('输出Canvas尺寸:', outputCanvas.width, 'x', outputCanvas.height);
      if (!outputCanvas.width || !outputCanvas.height ||
        !isFinite(outputCanvas.width) || !isFinite(outputCanvas.height)) {
        throw new Error(`outputCanvas尺寸无效: ${outputCanvas.width}x${outputCanvas.height}, scale: ${scale}`);
      }

      outputCanvas.style.position = 'absolute';
      outputCanvas.style.inset = '0';
      syncAnime4KCanvasAspectRatio(player, outputCanvas);
      outputCanvas.style.cursor = 'pointer';
      outputCanvas.style.zIndex = '1';
      // 确保canvas背景透明，避免Firefox中的渲染问题
      outputCanvas.style.backgroundColor = 'transparent';

      outputCanvas.addEventListener('click', () => {
        if (artPlayerRef.current) {
          artPlayerRef.current.toggle();
        }
      });
      outputCanvas.addEventListener('dblclick', () => {
        if (artPlayerRef.current) {
          artPlayerRef.current.fullscreen = !artPlayerRef.current.fullscreen;
        }
      });

      // 隐藏原始video元素（使用opacity而不是display:none以保持视频解码）
      // Firefox在display:none时可能会停止视频解码，导致黑屏
      video.style.opacity = '0';
      video.style.pointerEvents = 'none';
      video.style.position = 'absolute';
      video.style.zIndex = '-1';

      // 插入outputCanvas到容器
      container.insertBefore(outputCanvas, video);

      // 动态导入 anime4k-webgpu 及对应的模式
      const { ModeA, ModeB, ModeC, ModeAA, ModeBB, ModeCA } = await import('anime4k-webgpu');

      let ModeClass: any;
      const modeName = anime4kModeRef.current;

      switch (modeName) {
        case 'ModeA':
          ModeClass = ModeA;
          break;
        case 'ModeB':
          ModeClass = ModeB;
          break;
        case 'ModeC':
          ModeClass = ModeC;
          break;
        case 'ModeAA':
          ModeClass = ModeAA;
          break;
        case 'ModeBB':
          ModeClass = ModeBB;
          break;
        case 'ModeCA':
          ModeClass = ModeCA;
          break;
        default:
          ModeClass = ModeA;
      }

      // 使用自管理的 WebGPU 渲染器。内部自动处理各浏览器的帧源差异：
      // 直接从 <video> 拷贝（Chrome/Edge），或退回 createImageBitmap 中转（Firefox）。
      console.log('开始初始化Anime4K渲染器...');
      console.log('视频尺寸:', video.videoWidth, 'x', video.videoHeight);
      console.log('输出Canvas尺寸:', outputCanvas.width, 'x', outputCanvas.height);

      const controller = await createAnime4KRenderer({
        video,
        canvas: outputCanvas,
        scale,
        pipelineClass: ModeClass,
      });
      console.log('Anime4K渲染器初始化成功');

      anime4kRef.current = {
        controller,
        canvas: outputCanvas,
      };
      syncAnime4KCanvasAspectRatio(player, outputCanvas);
      syncAnime4KCanvasFlip();

      console.log('Anime4K超分已启用，模式:', anime4kModeRef.current, '倍数:', scale);
      if (artPlayerRef.current) {
        artPlayerRef.current.notice.show = `超分已启用 (${anime4kModeRef.current}, ${scale}x)`;
      }
    } catch (err) {
      console.error('初始化Anime4K失败:', err);
      if (artPlayerRef.current) {
        artPlayerRef.current.notice.show = '超分启用失败：' + (err instanceof Error ? err.message : '未知错误');
      }

      // 移除outputCanvas（如果已创建）
      if (outputCanvas && outputCanvas.parentNode) {
        outputCanvas.parentNode.removeChild(outputCanvas);
      }

      // 恢复video显示
      if (artPlayerRef.current?.video) {
        artPlayerRef.current.video.style.opacity = '1';
        artPlayerRef.current.video.style.pointerEvents = 'auto';
        artPlayerRef.current.video.style.position = '';
        artPlayerRef.current.video.style.zIndex = '';
      }
    }
  };

  // 清理Anime4K
  const cleanupAnime4K = () => {
    if (anime4kRef.current) {
      try {
        // 停止渲染循环并释放 WebGPU 资源
        anime4kRef.current.controller?.stop?.();

        // 移除canvas
        if (anime4kRef.current.canvas && anime4kRef.current.canvas.parentNode) {
          anime4kRef.current.canvas.parentNode.removeChild(anime4kRef.current.canvas);
        }

        anime4kRef.current = null;

        // 恢复原始video显示
        if (artPlayerRef.current?.video) {
          artPlayerRef.current.video.style.opacity = '1';
          artPlayerRef.current.video.style.pointerEvents = 'auto';
          artPlayerRef.current.video.style.position = '';
          artPlayerRef.current.video.style.zIndex = '';
        }

        console.log('Anime4K已清理');
      } catch (err) {
        console.warn('清理Anime4K时出错:', err);
      }
    }
  };

  // 切换Anime4K状态
  const toggleAnime4K = async (enabled: boolean) => {
    try {
      if (enabled) {
        await initAnime4K();
      } else {
        cleanupAnime4K();
      }
      setAnime4kEnabled(enabled);
      localStorage.setItem('enable_anime4k', String(enabled));
    } catch (err) {
      console.error('切换超分状态失败:', err);
    }
  };

  // 更改Anime4K模式
  const changeAnime4KMode = async (mode: string) => {
    try {
      setAnime4kMode(mode);
      localStorage.setItem('anime4k_mode', mode);

      if (anime4kEnabledRef.current) {
        cleanupAnime4K();
        await initAnime4K();
      }
    } catch (err) {
      console.error('更改超分模式失败:', err);
    }
  };

  // 更改Anime4K分辨率倍数
  const changeAnime4KScale = async (scale: number) => {
    try {
      setAnime4kScale(scale);
      localStorage.setItem('anime4k_scale', scale.toString());

      if (anime4kEnabledRef.current) {
        cleanupAnime4K();
        await initAnime4K();
      }
    } catch (err) {
      console.error('更改超分倍数失败:', err);
    }
  };

  // 跳过片头片尾配置相关函数
  const handleSkipConfigChange = async (newConfig: {
    enable: boolean;
    intro_time: number;
    outro_time: number;
  }) => {
    const source = currentSourceRef.current;
    const id = currentIdRef.current;
    if (!source || !id) return;

    try {
      setSkipConfig(newConfig);
      if (!newConfig.enable && !newConfig.intro_time && !newConfig.outro_time) {
        await queuePlayerWrite(skipWrites, () => deleteSkipConfig(source, id));

        // 安全地更新播放器设置，仅在播放器存在时执行
        if (artPlayerRef.current && artPlayerRef.current.setting) {
          try {
            artPlayerRef.current.setting.update({
              name: '跳过片头片尾',
              html: '跳过片头片尾',
              switch: skipConfigRef.current.enable,
              onSwitch: function (item: any) {
                const newConfig = {
                  ...skipConfigRef.current,
                  enable: !item.switch,
                };
                handleSkipConfigChange(newConfig);
                return !item.switch;
              },
            });
            artPlayerRef.current.setting.update({
              name: '跳过配置',
              html: '跳过配置',
              icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="5" cy="12" r="2" fill="#ffffff"/><path d="M9 12L15 12" stroke="#ffffff" stroke-width="2"/><circle cx="19" cy="12" r="2" fill="#ffffff"/></svg>',
              tooltip:
                skipConfigRef.current.intro_time === 0 && skipConfigRef.current.outro_time === 0
                  ? '设置跳过配置'
                  : `片头: ${formatTime(skipConfigRef.current.intro_time)} | 片尾: ${formatTime(Math.abs(skipConfigRef.current.outro_time))}`,
            });
          } catch (settingErr) {
            console.warn('更新播放器设置失败:', settingErr);
          }
        }
      } else {
        await queuePlayerWrite(skipWrites, () => saveSkipConfig(source, id, newConfig));
      }
      console.log('跳过片头片尾配置已保存:', newConfig);
    } catch (err) {
      console.error('保存跳过片头片尾配置失败:', err);
    }
  };

  const formatTime = (seconds: number): string => {
    if (seconds === 0) return '00:00';

    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainingSeconds = Math.round(seconds % 60);

    if (hours === 0) {
      // 不到一小时，格式为 00:00
      return `${minutes.toString().padStart(2, '0')}:${remainingSeconds
        .toString()
        .padStart(2, '0')}`;
    } else {
      // 超过一小时，格式为 00:00:00
      return `${hours.toString().padStart(2, '0')}:${minutes
        .toString()
        .padStart(2, '0')}:${remainingSeconds.toString().padStart(2, '0')}`;
    }
  };

  // 线路选定就写记录，不等媒体开始播放；缓冲/解析失败也不会丢掉线路选择。
  const persistTVBoxPlaybackLine = async (
    selected: SearchResult, episodeIndex: number, startupRecord?: PlayRecord
  ) => {
    const line = getActiveTVBoxBridgeLine(selected)?.name;
    if (!line) return;
    try {
      const records = getCachedPlayRecordsSnapshot();
      const existing = records[generateStorageKey(selected.source, selected.id)] ?? startupRecord;
      const sameEpisode = existing?.index === episodeIndex + 1;
      await savePlayRecord(selected.source, selected.id, {
        ...existing,
        title: selected.title || videoTitleRef.current,
        source_name: selected.source_name || '',
        year: selected.year || '',
        cover: selected.poster || '',
        index: episodeIndex + 1,
        total_episodes: selected.episodes.length,
        play_time: sameEpisode ? existing.play_time : 0,
        total_time: sameEpisode ? existing.total_time : 0,
        save_time: Date.now(),
        search_title: searchTitle,
        line,
      });
    } catch (error) {
      console.warn('[Play] 保存选定线路失败:', error);
    }
  };

  // 当集数索引变化时自动更新视频地址
  useEffect(() => {
    updateVideoUrl(detail, currentEpisodeIndex);
  }, [detail, currentEpisodeIndex]);

  // 进入页面时直接获取全部源信息
  useEffect(() => {
    const lifecycle = new AbortController();
    const { signal } = lifecycle;
    const fetchSourceDetail = async (
      source: string,
      id: string,
      title: string,
      fileNameParam?: string
    ): Promise<SearchResult[]> => {
      try {
        const params = new URLSearchParams({ source, id, title });
        if (fileNameParam) params.set('fileName', fileNameParam);
        const url = appendSpecialSourceParam(`/api/source-detail?${params}`);
        const detailResponse = await fetch(url, { signal });
        if (!detailResponse.ok) {
          throw new Error('获取视频详情失败');
        }
        const detailData = (await detailResponse.json()) as SearchResult;
        const sourcesWithCorrections = applyCorrectionsToSources([detailData]);
        if (!isTVBoxBridgeSource(detailData.source)) {
          setAvailableSources(sourcesWithCorrections);
        }
        return sourcesWithCorrections;
      } catch (err) {
        console.error('获取视频详情失败:', err);
        return [];
      } finally {
        setSourceSearchLoading(false);
      }
    };

    const buildFallbackRecommendations = (items: SearchResult[], query: string): PlayFallbackRecommendation[] => {
      const typedItems = searchType ? items.filter((item) => inferPlayType(item) === searchType) : items;
      const preliminaryMap = new Map<string, SearchResult[]>();

      typedItems.forEach((item) => {
        const preliminaryKey = `${normalizePlayTitle(item.title).toLowerCase()}-${inferPlayType(item)}`;
        const group = preliminaryMap.get(preliminaryKey) || [];
        group.push(item);
        preliminaryMap.set(preliminaryKey, group);
      });

      const finalRecommendations: PlayFallbackRecommendation[] = [];

      preliminaryMap.forEach((group, preliminaryKey) => {
        const withYear = new Map<string, SearchResult[]>();
        const withoutYear: SearchResult[] = [];

        group.forEach((item) => {
          if (item.year && item.year.trim() !== '' && item.year !== 'unknown' && /^\d{4}$/.test(item.year)) {
            const yearGroup = withYear.get(item.year) || [];
            yearGroup.push(item);
            withYear.set(item.year, yearGroup);
          } else {
            withoutYear.push(item);
          }
        });

        const emitGroup = (groupKey: string, mergedGroup: SearchResult[]) => {
          const sourceNames = Array.from(new Set(mergedGroup.map((item) => item.source_name).filter(Boolean)));
          const episodeCountMap = new Map<number, number>();
          const doubanCountMap = new Map<number, number>();

          mergedGroup.forEach((item) => {
            const episodeCount = item.episodes?.length || 0;
            if (episodeCount > 0) {
              episodeCountMap.set(episodeCount, (episodeCountMap.get(episodeCount) || 0) + 1);
            }
            if (item.douban_id && item.douban_id > 0) {
              doubanCountMap.set(item.douban_id, (doubanCountMap.get(item.douban_id) || 0) + 1);
            }
          });

          let episodes = 0;
          let episodeVotes = 0;
          episodeCountMap.forEach((votes, count) => {
            if (votes > episodeVotes) {
              episodeVotes = votes;
              episodes = count;
            }
          });

          let doubanId: number | undefined;
          let doubanVotes = 0;
          doubanCountMap.forEach((votes, id) => {
            if (votes > doubanVotes) {
              doubanVotes = votes;
              doubanId = id;
            }
          });

          const representative = mergedGroup.slice().sort((a, b) => {
            const aPoster = a.poster ? 1 : 0;
            const bPoster = b.poster ? 1 : 0;
            if (bPoster !== aPoster) return bPoster - aPoster;
            return (b.weight ?? 0) - (a.weight ?? 0);
          })[0];

          finalRecommendations.push({
            key: groupKey,
            item: representative,
            episodes: episodes || undefined,
            sourceNames,
            doubanId,
          });
        };

        if (withYear.size > 0) {
          withYear.forEach((yearGroup, year) => {
            emitGroup(`${preliminaryKey}-${year}`, [...yearGroup, ...withoutYear]);
          });
        } else if (withoutYear.length > 0) {
          emitGroup(`${preliminaryKey}-unknown`, withoutYear);
        }
      });

      const normalizedQuery = normalizePlayTitle(query).toLowerCase();

      return finalRecommendations
        .sort((a, b) => {
          const aContains = normalizePlayTitle(a.item.title).toLowerCase().includes(normalizedQuery) ? 1 : 0;
          const bContains = normalizePlayTitle(b.item.title).toLowerCase().includes(normalizedQuery) ? 1 : 0;
          if (bContains !== aContains) return bContains - aContains;
          if (b.sourceNames.length !== a.sourceNames.length) return b.sourceNames.length - a.sourceNames.length;
          return (b.item.weight ?? 0) - (a.item.weight ?? 0);
        })
        .slice(0, 12);
    };

    const bangumiId = searchParams.get('bangumi') || '';
    const hasBangumiId = /^[1-9]\d{0,9}$/.test(bangumiId);
    const resolveScheduleTitle = initialLoadParams.resolveScheduleTitle && tmdbConfigured;
    const anime: AnimeSourceIdentity | undefined = hasBangumiId || resolveScheduleTitle
      ? { titles: new Set([animeTitleKey(videoTitle)]), awaitingType: true } : undefined;
    let mainlandLookup: ReturnType<typeof getMainlandAnimeTitle> | undefined;
    let scheduleLookup: Promise<string | undefined> | undefined;
    const shortDramaCandidates = new Map<string, SearchResult>();

    const cachedTerms = new Set<string>();
    const requestedTerms = new Set<string>();
    const fetchSourcesData = async (query: string, onBatch?: SourceBatch, refresh = false): Promise<SearchResult[]> => {
      // 根据搜索词获取全部源信息
      setHasCompletedSearchRequest(false);
      setFallbackRecommendations([]);

      const confirmed = new Map<string, SearchResult>();
      let finished = false;
      let flushTimer: ReturnType<typeof setTimeout> | undefined;
      const publish = (items: SearchResult[]) => {
        if (signal.aborted || finished) return;
        const fresh = items.filter((item) => {
          const key = buildSourceTestKey(item.source, item.id);
          if (confirmed.has(key)) return false;
          confirmed.set(key, item);
          if (isHongguoEntry) shortDramaCandidates.set(key, item);
          return true;
        });
        if (!fresh.length) return;
        onBatch?.(fresh);
        if (!flushTimer) {
          flushTimer = setTimeout(() => {
            flushTimer = undefined;
            if (!signal.aborted) setSearchedSources(applyCorrectionsToSources(Array.from(confirmed.values())), true);
          }, 100);
        }
      };
      const createMatcher = () => createPlaySourceMatcher(
        { title: videoTitleRef.current, year: anime ? initialEpisodeProgressYear : videoYearRef.current, type: searchType, shortDrama: isHongguoEntry, anime },
        (item) => signal.aborted ? Promise.resolve(undefined) : loadBridgeDetail(item, signal),
        publish
      );
      let matchBatch = createMatcher();
      let orderedResults: SearchResult[] | undefined;
      let failed = false;

      const seen = new Map<string, SearchResult>();
      const receive = (items: SearchResult[]) => {
        for (const item of items) seen.set(buildSourceTestKey(item.source, item.id), item);
        return matchBatch(items);
      };
      const search = async (term: string, privateQuery = term) => {
        const cached = refresh ? null : readPlaySearchCache(privateQuery);
        const cachedMatches = cached && receive(cached.results);
        if (cached?.status === 'complete') {
          const matches = await cachedMatches;
          if (signal.aborted) return [];
          const primarySeason = !anime && term === videoSearchTerm(query) && animeSeriesQuery(query);
          if (matches?.length || (!isHongguoEntry && !primarySeason)) {
            cachedTerms.add(term);
            return matches ?? [];
          }
          matchBatch = createMatcher();
        }
        requestedTerms.add(term);
        const results = await fetchPlaySearch(
          term, signal, onBatch ? items => { void receive(items); } : undefined,
          refresh || cached?.status === 'complete', privateQuery
        );
        const matches = await receive(results);
        await cachedMatches;
        if (!signal.aborted) writePlaySearchCache(privateQuery, results, 'complete');
        return matches;
      };
      try {
        setSourceSearchError(null);
        setSourceSearchLoading(true);
        if (anime) {
          let searchError: unknown;
          const searches = new Map<string, Promise<SearchResult[] | void>>();
          const searchTitle = (term: string) => {
            const key = animeTitleKey(term);
            const existing = searches.get(key);
            if (existing || signal.aborted) return existing;
            const task = search(term).catch(error => { searchError = error; });
            searches.set(key, task);
            return task;
          };
          const hasTitle = (key: string) =>
            Array.from(confirmed.values()).some(item => animeTitleKey(item.title) === key);
          const searchDisplayTitle = () => searchTitle(query);

          // Give the verified domestic name a head start. A slow catalogue or
          // empty search must not leave the player idle while sources are available.
          const fallbackTimer = setTimeout(() => {
            if (!confirmed.size) searchDisplayTitle();
          }, 500);
          try {
            if (hasBangumiId) {
              mainlandLookup ??= getMainlandAnimeTitle(bangumiId, searchParams.get('bgmMonth') || '', videoTitle, signal);
            }
            const record = await mainlandLookup;
            if (signal.aborted) return [];
            anime.awaitingType = false;
            if (record) {
              anime.movie = record.movie;
              anime.titles.add(animeTitleKey(record.title));
              if (record.releaseTitle) anime.titles.add(animeTitleKey(record.releaseTitle));
            }
            const domesticKey = record && animeTitleKey(record.title);
            const distinctTitle = record && domesticKey !== animeTitleKey(query);
            const earlyMatches = matchBatch(Array.from(seen.values()));
            const domesticSearch = distinctTitle ? searchTitle(record.title) : searchDisplayTitle();
            const base = record && animeSeriesQuery(record.title);
            const releaseBase = record?.releaseTitle && animeSeriesQuery(record.releaseTitle);
            // When the two catalogues differ at the end of the name, look up
            // their shared series title too. It is never added as a matching title.
            const sharedBase = base && releaseBase && base !== releaseBase
              ? [base, releaseBase].find(term => base.startsWith(term) && releaseBase.startsWith(term))
              : undefined;
            const seriesSearch = sharedBase ? searchTitle(sharedBase) : undefined;
            await Promise.all([earlyMatches, domesticSearch, seriesSearch]);
            if (base && !sharedBase && domesticKey && !hasTitle(domesticKey)) {
              await searchTitle(base);
            }
            if (record?.releaseTitle && domesticKey && !hasTitle(domesticKey) &&
                !hasTitle(animeTitleKey(record.releaseTitle))) {
              await searchTitle(record.releaseTitle);
            }
            if (resolveScheduleTitle && !confirmed.size && !signal.aborted) {
              scheduleLookup ??= fetchChineseTitle(videoTitle, signal);
              const translated = await scheduleLookup;
              if (signal.aborted) return [];
              if (translated && sameAnimeEdition(videoTitle, translated)) {
                anime.titles.add(animeTitleKey(translated));
                await matchBatch(Array.from(seen.values()));
                await searchTitle(translated);
              }
            }
            if (distinctTitle && (preferStrategy === 'full' || confirmed.size < (onBatch ? 2 : 1))) searchDisplayTitle();
          } finally {
            clearTimeout(fallbackTimer);
          }
          await Promise.all(searches.values());
          if (searchError) throw searchError;
        } else if (refresh) {
          orderedResults = await search(videoSearchTerm(query), query);
        } else if (isHongguoEntry || animeSeriesQuery(query) || (!initialLoadParams.source && !initialLoadParams.id && !searchTitle)) {
          orderedResults = await searchCatalogTitle(query, signal, search, preferStrategy);
        } else {
          orderedResults = await search(query);
        }
        if (signal.aborted) return [];
        setHasCompletedSearchRequest(true);
      } catch (err) {
        if (signal.aborted) return [];
        failed = true;
        setSourceSearchError(err instanceof Error ? err.message : '搜索失败');
        await matchBatch(Array.from(seen.values()));
      } finally {
        if (!signal.aborted) {
          setFallbackRecommendations(buildFallbackRecommendations(Array.from(seen.values()), query));
          setSearchedSources(applyCorrectionsToSources(orderedResults ?? Array.from(confirmed.values())), failed || refresh);
        }
        finished = true;
        clearTimeout(flushTimer);
        if (!signal.aborted) setSourceSearchLoading(false);
      }
      return orderedResults ?? Array.from(confirmed.values());
    };

    // A user-requested search bypasses both session and HTTP caches. Keep the
    // current playback and merge late sources as they arrive.
    fetchSourcesDataRef.current = query => fetchSourcesData(query, () => undefined, true);

    const getCachedSourcesData = (query: string): SearchResult[] => {
      const cachedPayload = readPlaySearchCache(query) ?? readPlaySearchCache(videoSearchTerm(query));
      if (!cachedPayload) {
        return [];
      }

      return applyCorrectionsToSources(
        cachedPayload.results.filter((item) =>
          (anime ? matchesAnimeSource(item, anime, initialEpisodeProgressYear) : matchesPlayTitleAndYear(item, videoTitleRef.current, videoYearRef.current)) &&
          (!searchType || inferPlayType(item) === searchType)
        )
      );
    };

    const initAll = async () => {
      if (currentSource === 'directplay') {
        if (!currentId) {
          setError('缺少直链地址');
          setLoading(false);
          return;
        }

        setLoading(true);
        setLoadingStage('fetching');
        setLoadingMessage('🎬 正在准备直链播放...');

        let directUrl = '';
        try {
          directUrl = base58Decode(currentId);
        } catch (decodeError) {
          console.error('直链地址解析失败:', decodeError);
          setError('直链地址解析失败');
          setLoading(false);
          return;
        }

        const directDetail: SearchResult = {
          id: currentId,
          title: '直链播放',
          poster: '',
          episodes: [directUrl],
          episodes_titles: ['直链'],
          source: 'directplay',
          source_name: '直链',
          class: '',
          year: '',
          desc: '',
          type_name: '',
          douban_id: 0,
        };

        setNeedPrefer(false);
        setCurrentSource('directplay');
        setCurrentId(currentId);
        setVideoTitle('直链播放');
        setVideoYear('');
        setVideoCover('');
        setVideoDoubanId(0);
        setCorrectedDesc('');
        setDetail(directDetail);
        setSourceProxyMode(false);
        setAvailableSources([directDetail]);
        setCurrentEpisodeIndex(0);
        setSourceSearchError(null);
        setSourceSearchLoading(false);
        setBackgroundSourcesLoading(false);

        const newUrl = new URL(window.location.href);
        newUrl.searchParams.set('source', 'directplay');
        newUrl.searchParams.set('id', currentId);
        newUrl.searchParams.delete('prefer');
        newUrl.searchParams.delete('fileName');
        window.history.replaceState({}, '', newUrl.toString());

        setLoadingStage('ready');
        setLoadingMessage('✨ 准备就绪，即将开始播放...');
        setTimeout(() => {
          setLoading(false);
        }, 500);
        return;
      }

      if (!currentSource && !currentId && !videoTitle && !searchTitle) {
        setError('缺少必要参数');
        setLoading(false);
        return;
      }
      setLoading(true);
      setLoadingStage(currentSource && currentId ? 'fetching' : 'searching');
      setLoadingMessage(
        currentSource && currentId
          ? '🎬 正在获取视频详情...'
          : '🔍 正在搜索播放源...'
      );

      // 如果已经有了source和id，优先通过单个详情接口快速获取
      let detailData: SearchResult | null = null;
      let sourcesInfo: SearchResult[] = [];
      let selectedLine: string | undefined;
      let backgroundSearch: Promise<SearchResult[]> | undefined;
      let onBackgroundBatch: SourceBatch | undefined;
      const backgroundMatches: SearchResult[] = [];
      const discoverBackground = async (onBatch: SourceBatch) => {
        onBackgroundBatch = onBatch;
        onBatch(backgroundMatches);
        const results = await backgroundSearch ?? [];
        onBatch(results);
        return results;
      };
      let fallbackEpisode: number | undefined;
      let recoveryRecord: PlayRecord | undefined;
      let trial = false;

      // 测速和续播共用本次进入页面时的记录，避免测了第一集却播放另一集。
      const startupRecords = getPlaybackRecords();
      // Allow a late read until a source is first probed. Once measured, all
      // its lines and the player must use the same episode and resume point.
      type History = ReturnType<Awaited<typeof startupRecords>['snapshot']>;
      const probedHistory = new Map<string, History>();
      const historyFor = async (source: string, id: string, measure = false) => {
        const reader = await startupRecords;
        const key = generateStorageKey(source, id);
        const snapshot = probedHistory.get(key) ?? reader.snapshot();
        if (measure) probedHistory.set(key, snapshot);
        return snapshot;
      };
      const requestedEpisode = searchParams.get('episode');
      const startupEpisode = async (source: SearchResult, count: number, probe = false, snapshot?: Record<string, PlayRecord>) => {
        const forced = requestedEpisode ? currentEpisodeIndex : fallbackEpisode;
        if (forced !== undefined) {
          if (forced >= 0 && forced < count) return forced;
          // Compare the requested episode wherever available. If no line has it,
          // the eventual trial must still start at a valid index.
          return probe ? -1 : 0;
        }
        const records = snapshot ?? (await historyFor(source.source, source.id, probe && count > 0)).records;
        const record = records[generateStorageKey(source.source, source.id)];
        const fileIndex = source.initialEpisodeIndex;
        const index = fileIndex !== undefined && Number.isSafeInteger(fileIndex) &&
          fileIndex >= 0 && fileIndex < count ? fileIndex : (record?.index ?? 1) - 1;
        return index >= 0 && index < count ? index : 0;
      };

      const streamPreference = optimizationEnabled &&
        (!currentSource || !currentId) && !initialLoadParams.line;

      if (streamPreference) {
        let selecting = true;
        const query = searchTitle || videoTitle;
        let selection = await preferBestSource([], 'sources', signal, startupEpisode, (onBatch) =>
          fetchSourcesData(query, (batch) => {
            if (selecting && batch.length) {
              setLoadingStage('preferring');
              setLoadingMessage(preferStrategy === 'full' ? '⚡ 正在完整测速并比较播放源...' : '⚡ 正在优选最佳播放源...');
              onBatch(batch);
            }
          }),
          undefined, () => cachedTerms.size === 0
        ).finally(() => { selecting = false; });

        // A completed search can contain only failed sources. Refresh a cached
        // list once, or discover by series while still matching the full season.
        const primary = videoSearchTerm(query);
        const recovery = cachedTerms.has(primary) ? primary : animeSeriesQuery(query);
        if (selection?.trial && !signal.aborted && !anime && !isHongguoEntry &&
            recovery && !requestedTerms.has(recovery)) {
          const fresh = await preferBestSource([], 'sources', signal, startupEpisode, onBatch =>
            // The same CMS ID may now point to a new URL. Deduplicate within this fresh round only.
            fetchSourcesData(recovery, onBatch, true)
          );
          if (fresh && !fresh.trial) selection = fresh;
        }
        detailData = selection?.source ?? null;
        selectedLine = selection?.selectedLine;
        trial = !!selection?.trial;
        if (signal.aborted) return;
        if (detailData) sourcesInfo = [detailData];
      } else if (currentSource && currentId) {
        const cachedSources = getCachedSourcesData(searchTitle || videoTitle);
        const cachedTarget = cachedSources.find(
          (source) => source.source === currentSource && source.id === currentId
        );

        if (cachedTarget?.episodes?.length) {
          detailData = cachedTarget;
          sourcesInfo = cachedSources;
          setSearchedSources(cachedSources);
          setSourceSearchLoading(false);
        } else {
          // 先快速获取当前源的详情
          try {
            // currentSource 已经是完整格式（如 'emby_wumei'）
            // 如果是小雅源且有fileName参数，传递给API
            const currentSourceDetail = await fetchSourceDetail(
              currentSource,
              currentId,
              searchTitle || videoTitle,
              currentSource === 'xiaoya' ? fileName : undefined
            );
            if (currentSourceDetail.length > 0) {
              detailData = currentSourceDetail[0];
              sourcesInfo = currentSourceDetail;
            }
          } catch (err) {
            console.error('获取当前源详情失败:', err);
          }
        }

        if (signal.aborted) return;
        // A saved ID can expire or have been truncated by an older client.
        // Search once with the original title and keep the saved episode.
        if (!detailData?.episodes?.length && !needsPrivateSourceCrossOrigin(currentSource)) {
          recoveryRecord = (await startupRecords).snapshot().records[generateStorageKey(currentSource, currentId)];
          if (signal.aborted) return;
          if (recoveryRecord) {
            fallbackEpisode = Math.max(0, recoveryRecord.index - 1);
            detailData = null;
            sourcesInfo = [];
            setLoadingStage('searching');
            setLoadingMessage('原播放源暂时不可用，正在查找同集片源...');
          }
        }

        // 异步获取其他源信息，不阻塞播放
        setBackgroundSourcesLoading(true);
        backgroundSearch = fetchSourcesData(searchTitle || videoTitle, (batch) => {
          backgroundMatches.push(...batch);
          onBackgroundBatch?.(batch);
        }, !!recoveryRecord).then((sources) => {
          // 合并当前源和搜索到的其他源。
          // 注意：命中缓存时 sourcesInfo 已经是完整源列表，直接拼接会和搜索结果重复，
          // 必须按 source+id 去重（当前源的详情保留在前，信息更全）。
          const mergedSources = new Map<string, SearchResult>();
          [...sourcesInfo, ...sources].forEach((source) => {
            const key = `${source.source}-${source.id}`;
            if (!mergedSources.has(key)) {
              mergedSources.set(key, source);
            }
          });
          const merged = applyCorrectionsToSources(Array.from(mergedSources.values()));
          if (!signal.aborted) setSearchedSources(merged, true);
          return merged;
        }).catch((err) => {
          console.error('异步获取其他源失败:', err);
          return sourcesInfo;
        }).finally(() => {
          if (!signal.aborted) setBackgroundSourcesLoading(false);
        });
      } else {
        // 没有source和id，正常搜索流程
        sourcesInfo = await fetchSourcesData(searchTitle || videoTitle);
      }

      if (recoveryRecord && backgroundSearch) {
        const episode = requestedEpisode ? currentEpisodeIndex : fallbackEpisode ?? 0;
        const supportsEpisode = (item: SearchResult) =>
          !!item.episodes?.[episode] || getTVBoxBridgeLines(item).some(line => !!line.episodes[episode]);
        const candidates = (items: SearchResult[]) => items.filter(item =>
          supportsEpisode(item) || (isTVBoxBridgeSource(item.source) && !item.episodes?.length &&
            (item.source !== currentSource || item.id !== currentId))
        );
        if (optimizationEnabled) {
          const selection = await preferBestSource(
            [], 'sources', signal, startupEpisode,
            onBatch => discoverBackground(batch => onBatch(candidates(batch))),
            supportsEpisode
          );
          onBackgroundBatch = undefined;
          if (selection && supportsEpisode(selection.source)) {
            detailData = selection.source;
            selectedLine = selection.selectedLine;
            trial = !!selection.trial;
          }
        } else {
          for (const item of candidates(await backgroundSearch)) {
            if (signal.aborted) return;
            const candidate = item.episodes?.length ? item : await loadBridgeDetail(item, signal).catch(() => undefined);
            if (candidate && supportsEpisode(candidate)) {
              detailData = candidate;
              break;
            }
          }
        }
        if (signal.aborted) return;
        if (detailData) {
          const lines = getTVBoxBridgeLines(detailData);
          const preferred = lines.find(line => line.name === (selectedLine || detailData?.activeLine));
          selectedLine = preferred?.episodes[episode]
            ? preferred.name
            : lines.find(line => line.episodes[episode])?.name;
        }
      }

      if (!recoveryRecord && !detailData && !sourcesInfo.length && backgroundSearch && needPreferRef.current) {
        sourcesInfo = await backgroundSearch;
        if (signal.aborted) return;
      }
      if (!detailData && sourcesInfo.length === 0) {
        setError('未找到匹配结果');
        setLoading(false);
        return;
      }

      if (!detailData) {
        detailData = sourcesInfo[0];
      }
      // 指定源和id且无需优选
      if (currentSource && currentId && !needPreferRef.current && !recoveryRecord) {
        const target = sourcesInfo.find(
          (source) => source.source === currentSource && source.id === currentId
        );
        if (target) {
          detailData = target;

          // 这类源统一通过详情接口补全播放数据
          if (isLazyDetailSource(detailData.source) && (!detailData.episodes || detailData.episodes.length === 0)) {
            console.log('[Play] Fetching lazy detail for selected source...');
            // currentSource 已经是完整格式
            const detailSources = await fetchSourceDetail(currentSource, currentId, searchTitle || videoTitle);
            if (detailSources.length > 0) {
              detailData = detailSources[0];
            }
          }
        } else {
          setError('未找到匹配结果');
          setLoading(false);
          return;
        }
      }

      // 未指定源和 id 或需要优选，且开启优选开关
      if (
        (!currentSource || !currentId || needPreferRef.current) &&
        optimizationEnabled && !streamPreference && !initialLoadParams.line && !recoveryRecord
      ) {
        setLoadingStage('preferring');
        setLoadingMessage(preferStrategy === 'full' ? '⚡ 正在完整测速并比较播放源...' : '⚡ 正在优选最佳播放源...');

        const selection = await preferBestSource(
          sourcesInfo, 'sources', signal, startupEpisode, backgroundSearch ? discoverBackground : undefined
        );
        onBackgroundBatch = undefined;
        if (!selection) return;
        detailData = selection.source;
        selectedLine = selection.selectedLine;
        trial = !!selection.trial;
      }

      console.log(detailData.source, detailData.id);

      // 这类源统一通过详情接口补全播放数据
      if (
        (isLazyDetailSource(detailData.source) && !detailData.episodes?.length) ||
        (isTVBoxBridgeSource(detailData.source) &&
          getTVBoxBridgeLines(detailData).length === 0)
      ) {
        setLoadingStage('fetching');
        setLoadingMessage('🎬 正在获取所选源的剧集详情...');
        console.log('[Play] Fetching lazy detail after source selection...');
        const detailSources = await fetchSourceDetail(detailData.source, detailData.id, detailData.title || videoTitleRef.current);
        if (detailSources.length > 0) {
          detailData = detailSources[0];
        }
      }

      // 先恢复线路再发布详情；URL、播放地址、选集和卡片都使用同一份结果。
      const requestedLine =
        !recoveryRecord && detailData.source === currentSource && detailData.id === currentId
          ? initialLoadParams.line
          : null;
      const selectedSource = detailData.source;
      const selectedId = detailData.id;
      detailData = await restoreTVBoxBridgePlaybackLine(
        detailData,
        requestedLine || selectedLine || null,
        async () => (await historyFor(selectedSource, selectedId)).records[generateStorageKey(selectedSource, selectedId)]?.line
      );

      // 自动优选在恢复历史线路后执行，以实测线路为准。
      const preferCurrentLines =
        !recoveryRecord && shouldPreferCurrentTVBoxLines &&
        detailData.source === initialLoadParams.source &&
        detailData.id === initialLoadParams.id;
      if (isTVBoxBridgeSource(detailData.source)) {
        printLinePreferenceLog('入口判断', {
          source: detailData.source,
          id: detailData.id,
          优选开关: optimizationEnabled,
          策略: preferStrategy,
          入口指定线路: initialLoadParams.line,
          入口多源优选: initialLoadParams.prefer === 'true',
          恢复的线路: detailData.activeLine,
          可用线路: getTVBoxBridgeLines(detailData).map((line) => line.name),
          执行当前源线路优选: preferCurrentLines,
        });
      }
      if (preferCurrentLines) {
        setLoadingStage('preferring');
        setLoadingMessage('⚡ 正在优选当前源的播放线路...');
        let selection = await preferBestSource([detailData], 'current-source-lines', signal, startupEpisode);
        if (selection?.trial && !signal.aborted) {
          setLoadingMessage('当前源线路未测通，正在检查其他匹配片源...');
          fallbackEpisode = await startupEpisode(detailData, detailData.episodes.length);
          const alternate = await preferBestSource([], 'sources', signal, startupEpisode, onBatch =>
            discoverBackground(batch => onBatch(batch.filter(
              source => source.source !== selectedSource || source.id !== selectedId
            )))
          );
          onBackgroundBatch = undefined;
          if (alternate && !alternate.trial) selection = alternate;
        }
        if (signal.aborted) return;
        if (!selection) return;
        trial = !!selection.trial;
        detailData = await restoreTVBoxBridgePlaybackLine(
          selection.source, selection.selectedLine || null, async () => undefined
        );
      }

      if (signal.aborted) return;
      if (isHongguoEntry && detailData.episodes?.length && !isDuanjuVerticalDisabled() && !playSyncRef.current?.isInRoom) {
        const params = new URLSearchParams({ source: detailData.source, id: detailData.id, title: videoTitle || detailData.title,
          stype: 'tv', hongguo: hongguoId });
        if (initialEpisodeProgressYear) params.set('year', initialEpisodeProgressYear);
        writePlaySearchCache(videoTitle || detailData.title, [detailData, ...Array.from(shortDramaCandidates.values())], 'partial');
        if (requestedEpisode) params.set('episode', String(await startupEpisode(detailData, detailData.episodes.length)));
        if (signal.aborted) return;
        if (detailData.activeLine) params.set('line', detailData.activeLine);
        router.replace(appendSpecialSourceParam(`/duanju/play?${params}`));
        return;
      }
      setNeedPrefer(false);
      // 直接使用 detailData.source（已经是完整格式）
      setCurrentSource(detailData.source);
      setCurrentId(detailData.id);

      // 如果是小雅源，检查并应用纠错信息
      if (detailData.source === 'xiaoya') {
        const correction = getXiaoyaCorrection(detailData.source, detailData.id);
        if (correction) {
          console.log('发现小雅源纠错信息，正在应用...', correction);
          detailData = applyCorrection(detailData, correction);
          // 同时设置纠错后的描述
          if (correction.overview) {
            setCorrectedDesc(correction.overview);
          }
        }
      }

      // 更新所有相关状态（在应用纠错信息之后）
      setVideoYear(detailData.year);
      setVideoTitle(detailData.title || videoTitleRef.current);
      setVideoCover(detailData.poster);
      setVideoDoubanId(detailData.douban_id || 0);

      const history = await historyFor(detailData.source, detailData.id);
      const initialIndex = await startupEpisode(detailData, detailData.episodes.length, false, history.records);
      if (signal.aborted) return;
      const selectedFile = !!fileName && detailData.initialEpisodeIndex === initialIndex &&
        Number.isSafeInteger(initialIndex) && initialIndex >= 0 && initialIndex < detailData.episodes.length;
      fallbackRecord.current = unconfirmedEpisode(
        history.confirmed || !!requestedEpisode || !!recoveryRecord || selectedFile,
        detailData.source, detailData.id, initialIndex
      );
      setCurrentEpisodeIndex(initialIndex);
      currentEpisodeIndexRef.current = initialIndex;
      detailRef.current = detailData;
      setDetail(detailData);
      setSourceProxyMode(detailData.proxyMode || false); // 从 detail 数据中读取代理模式

      // 搜索可能先完成或后完成，均保留恢复后的当前播放卡。
      if (getTVBoxBridgeLines(detailData).length > 0) {
        const selectedDetail = detailData;
        sourcesInfo = mergeTVBoxBridgePlaybackSources(
          sourcesInfo,
          selectedDetail
        );
        setAvailableSources((prev) =>
          mergeTVBoxBridgePlaybackSources(prev, selectedDetail)
        );
      }

      // 规范URL参数
      const newUrl = new URL(window.location.href);
      newUrl.searchParams.set('source', detailData.source);
      newUrl.searchParams.set('id', detailData.id);
      newUrl.searchParams.set('year', detailData.year);
      newUrl.searchParams.set('title', detailData.title);
      // 线路参数与当前生效线路保持一致
      const activeLineName = detailData.activeLine || '';
      if (activeLineName) {
        newUrl.searchParams.set('line', activeLineName);
      } else {
        newUrl.searchParams.delete('line');
      }
      if (requestedEpisode) newUrl.searchParams.set('episode', String(initialIndex + 1));
      newUrl.searchParams.delete('prefer');
      // 只有当元数据不是从文件获取时，才删除fileName参数
      if (detailData.metadataSource !== 'file') {
        newUrl.searchParams.delete('fileName');
      }
      window.history.replaceState({}, '', newUrl.toString());

      setStartupTrial(trial);
      setLoadingStage('ready');
      setLoadingMessage(trial ? '测速未确认，正在试播备选线路...' : '✨ 准备就绪，即将开始播放...');

      // Never let a missing remote snapshot overwrite saved progress with zero.
      const allRecords = history.records;
      try {
        const detailEpisodeProgressContentKey = buildEpisodeProgressContentKey({
          doubanId: detailData.douban_id,
          tmdbId: detailData.tmdb_id,
          title: initialEpisodeProgressTitle,
          year: initialEpisodeProgressYear,
          searchType,
        });
        const key = generateStorageKey(detailData.source, detailData.id);
        const record = recoveryRecord ?? allRecords?.[key];

        resumeTimeRef.current = record?.index === initialIndex + 1
          ? getEpisodeResumeTime(
              record.play_time, record.total_time,
              skipConfigRef.current.enable ? skipConfigRef.current.outro_time : 0
            )
          : loadLocalEpisodeProgress(detailEpisodeProgressContentKey, initialIndex);
      } catch (err) {
        console.error('读取播放记录失败:', err);
      }

      if (recoveryRecord && (currentSource !== detailData.source || currentId !== detailData.id)) {
        pendingRecovery.current = {
          fromSource: currentSource,
          fromId: currentId,
          targetKey: generateStorageKey(detailData.source, detailData.id),
          episode: initialIndex,
          playing: false,
        };
      }
      if (!trial && !recoveryRecord && history.confirmed) {
        const selected = detailData;
        const previous = allRecords[generateStorageKey(selected.source, selected.id)];
        void queuePlaybackSnapshot(recordWrites, [generateStorageKey(selected.source, selected.id)],
          () => persistTVBoxPlaybackLine(selected, initialIndex, previous));
      }
      if (isTVBoxBridgeSource(detailData.source)) {
        printLinePreferenceLog('播放线路已应用', {
          source: detailData.source,
          id: detailData.id,
          线路: detailData.activeLine,
          集数: currentEpisodeIndexRef.current + 1,
        });
      }

      setLoading(false);
    };

    void initAll().catch((error) => {
      if (signal.aborted) return;
      setError(error instanceof Error ? error.message : '播放初始化失败');
      setLoading(false);
    });
    return () => lifecycle.abort();
  }, []);

  // 跳过片头片尾配置处理
  useEffect(() => {
    // 仅在初次挂载时检查跳过片头片尾配置
    const initSkipConfig = async () => {
      if (!currentSource || !currentId) return;

      try {
        const config = await getSkipConfig(currentSource, currentId);
        if (config && currentSourceRef.current === currentSource && currentIdRef.current === currentId) {
          setSkipConfig(config);
        }
      } catch (err) {
        console.error('读取跳过片头片尾配置失败:', err);
      }
    };

    initSkipConfig();
  }, []);

  // 监听 URL 参数变化，处理换源和换视频（用于房员跟随房主操作）
  useEffect(() => {
    // 初始化负责发布优选结果并回填 URL，完成前不把旧 URL 当作换源请求。
    if (loading) return;

    const urlSource = normalizeNetdiskSource(searchParams.get('source'));
    const urlId = searchParams.get('id');

    // 只在URL参数存在且与当前状态不同时才处理
    if (urlSource && urlId && (urlSource !== currentSource || urlId !== currentId)) {
      // 检查新的source和id是否在可用源列表中
      // 如果 availableSources 还是空的，说明数据还在加载中，不做处理
      if (availableSources.length === 0) {
        return;
      }

      const targetSource = availableSources.find(
        (source) => source.source === urlSource && source.id === urlId
      );

      if (targetSource) {
        switchRequest.current++;
        // 记录当前播放进度
        const currentPlayTime = artPlayerRef.current?.currentTime || 0;

        // 获取URL中的episode参数
        const episodeParam = searchParams.get('episode');
        const targetEpisode = episodeParam ? parseInt(episodeParam, 10) - 1 : 0;

        // 更新视频源信息（urlSource 已经是完整格式）
        setCurrentSource(urlSource);
        setCurrentId(urlId);
        setVideoTitle(targetSource.title);
        setVideoYear(targetSource.year);
        setVideoCover(targetSource.poster);
        setVideoDoubanId(targetSource.douban_id || 0);
        setDetail(targetSource);
        setSourceProxyMode(targetSource.proxyMode || false); // 从 detail 数据中读取代理模式

        // 更新集数
        if (targetEpisode >= 0 && targetEpisode < targetSource.episodes.length) {
          setCurrentEpisodeIndex(targetEpisode);

          // 如果是同一集,保存播放进度以便恢复
          if (targetEpisode === currentEpisodeIndex && currentPlayTime > 1) {
            resumeTimeRef.current = currentPlayTime;
          } else {
            resumeTimeRef.current = null;
          }
        }
      } else {
        // 如果新源不在可用列表中,强制刷新页面重新加载
        window.location.reload();
      }
    }
  }, [searchParams, currentSource, currentId, availableSources, currentEpisodeIndex, loading]);

  // 监听 detail 和 currentEpisodeIndex 变化，动态更新字幕
  useEffect(() => {
    if (!artPlayerRef.current || !detail) return;

    revokeCustomSubtitle();
    const currentSubtitles = (detail.subtitles?.[currentEpisodeIndex] || []) as SourceSubtitleItem[];

    // 如果有字幕，更新播放器字幕
    if (currentSubtitles.length > 0) {
      currentSubtitleLabelRef.current = currentSubtitles[0].label;
      void switchSourceSubtitle(currentSubtitles[0]).catch((error) => {
        console.warn('[Subtitle] 源字幕加载失败:', error);
        artPlayerRef.current.subtitle.show = false;
        currentSubtitleLabelRef.current = '关闭';
      });
    } else {
      artPlayerRef.current.subtitle.show = false;
      currentSubtitleLabelRef.current = '关闭';
    }

    updateSubtitleSetting();
  }, [detail, currentEpisodeIndex]);

  const getSourceSwitchResumeTime = async (
    episodeIndex: number,
    currentPlayTime: number
  ): Promise<number | null> => {
    if (currentPlayTime > 1) {
      return currentPlayTime;
    }

    if (!currentSourceRef.current || !currentIdRef.current) {
      return null;
    }

    try {
      const allRecords = getCachedPlayRecordsSnapshot();
      const currentRecord = allRecords[
        generateStorageKey(currentSourceRef.current, currentIdRef.current)
      ];

      if (
        currentRecord &&
        currentRecord.index - 1 === episodeIndex &&
        currentRecord.play_time > 1
      ) {
        return getEpisodeResumeTime(currentRecord.play_time, currentRecord.total_time);
      }
    } catch (error) {
      console.warn('[Play] Failed to read source-switch play record:', error);
    }

    return loadLocalEpisodeProgress(
      episodeProgressContentKey,
      episodeIndex
    );
  };

  // TVBox 换源/换线路沿用已获播放授权的 video，与切集共用挂载和就绪校验。
  const prepareBridgeSwitch = (target: SearchResult, index: number) => {
    const player = artPlayerRef.current;
    if (!player || !isTVBoxBridgeSource(currentSourceRef.current) || !isTVBoxBridgeSource(target.source)) return;
    const key = `${target.source}|${target.id}|${index}|${target.activeLine || ''}`;
    if (key === lastVideoRequestKeyRef.current) return;
    episodeTransitionRef.current = {
      key, attached: false,
      resumeOnReady: episodeTransitionRef.current?.resumeOnReady ?? (!!videoError || !player.video.paused),
    };
    restoringPlaybackRateRef.current = true;
    setNeedsPlaybackGesture(false);
  };

  const loadSourceChangeDetail = async (
    source: SearchResult,
    signal?: AbortSignal
  ) => {
    let nextDetail = source;
    const needsDetail = isTVBoxBridgeSource(source.source)
      ? getTVBoxBridgeLines(source).length === 0
      : isLazyDetailSource(source.source) && !source.episodes?.length;
    if (needsDetail) {
      try {
        const params = new URLSearchParams({
          source: source.source,
          id: source.id,
          title: source.title,
        });
        const response = await fetch(
          appendSpecialSourceParam(`/api/source-detail?${params}`),
          { signal }
        );
        if (!response.ok) throw new Error('获取视频详情失败');
        const loaded = (await response.json()) as SearchResult | null;
        if (!loaded) throw new Error('获取的详情数据为空');
        nextDetail = { ...source, ...loaded, source: source.source, id: source.id };
      } catch (err) {
        if (!signal?.aborted) console.error('获取视频详情失败:', err);
        throw new Error('获取视频详情失败，请重试');
      }
    }

    return nextDetail;
  };

  // 处理换源
  const handleSourceChange = async (
    newSource: string,
    newId: string,
    newTitle: string,
    newLine?: string,
    selectedDetail?: SearchResult | Promise<SearchResult | null>,
    prepared?: { playback: LazyEpisodePlayback | null; signal: AbortSignal; episode: number }
  ) => {
    if (prepared) {
      if (prepared.signal.aborted || prepared.episode !== currentEpisodeIndexRef.current) return;
    } else {
      smartSourceCheckRef.current?.abort();
    }
    const request = ++switchRequest.current;
    beginSwitch(request);
    try {
      // 标记正在换源，防止 title 变化触发页面刷新
      isSourceChangingRef.current = true;

      // 显示换源加载状态
      setVideoLoadingStage('sourceChanging');
      setIsVideoLoading(true);
      setCorsFailedUrl(null);
      proxyAttemptedRef.current = false;

      let newDetail = selectedDetail ? await selectedDetail : availableSources.find(
        source => source.source === newSource && source.id === newId
      );
      if (request !== switchRequest.current) return;
      if (!newDetail || newDetail.source !== newSource || newDetail.id !== newId) {
        throw new Error('获取目标源详情失败，请重试');
      }

      if (!selectedDetail || !newDetail.episodes?.length) {
        newDetail = await loadSourceChangeDetail(newDetail, prepared?.signal);
      }
      if (request !== switchRequest.current || prepared?.signal.aborted) return;

      // 指定了线路：把该线路的剧集换到生效位置（播放地址里已带 flag）
      if (newLine) {
        const lineInfo = getTVBoxBridgeLines(newDetail).find(
          (item) => item.name === newLine
        );
        if (isTVBoxBridgeSource(newDetail.source) && !lineInfo) {
          throw new Error('未找到所选线路，请重试');
        }
        if (lineInfo) {
          newDetail = applyTVBoxPlaybackLine(newDetail, lineInfo);
        }
      }

      if (!Array.isArray(newDetail.episodes) || newDetail.episodes.length === 0) {
        throw new Error('该播放源没有可播放的剧集');
      }

      const newEpisodeProgressContentKey = buildEpisodeProgressContentKey({
        doubanId: newDetail.douban_id,
        tmdbId: newDetail.tmdb_id,
        title: initialEpisodeProgressTitle,
        year: initialEpisodeProgressYear,
        searchType,
      });

      // 尝试跳转到当前正在播放的集数
      const previousEpisodeIndex = currentEpisodeIndexRef.current;
      const previousSource = currentSourceRef.current;
      const previousId = currentIdRef.current;
      let targetIndex = previousEpisodeIndex;

      // 如果新源的集数跟旧源的集数不一致，清除当前剧集的所有弹幕缓存
      const oldEpisodeCount = detail?.episodes?.length || 0;
      const newEpisodeCount = newDetail.episodes?.length || 0;
      if (oldEpisodeCount > 0 && newEpisodeCount > 0 && oldEpisodeCount !== newEpisodeCount) {
        const titleForCache = detail?.title || videoTitle;
        console.log(`换源集数不一致 (${oldEpisodeCount} -> ${newEpisodeCount})，清除弹幕缓存: ${titleForCache}`);
        clearDanmakuCacheByTitle(titleForCache).catch((err) => {
          console.error('清除弹幕缓存失败:', err);
        });
      }

      // 如果当前集数超出新源的范围，则跳转到第一集
      if (!newDetail.episodes || targetIndex >= newDetail.episodes.length) {
        targetIndex = 0;
      }

      const isSameEpisodeSwitch = targetIndex === previousEpisodeIndex;
      let resumeTime = isSameEpisodeSwitch
        ? await getSourceSwitchResumeTime(previousEpisodeIndex, artPlayerRef.current?.currentTime || 0)
        : loadLocalEpisodeProgress(newEpisodeProgressContentKey, targetIndex);
      if (request !== switchRequest.current) return;
      // Detail and history reads may take seconds while the previous source keeps playing.
      if (prepared?.signal.aborted) return;
      const positionAtCommit = artPlayerRef.current?.currentTime || 0;
      if (isSameEpisodeSwitch && positionAtCommit > 1) resumeTime = positionAtCommit;
      resumeTimeRef.current = resumeTime;

      // 更新URL参数（不刷新页面）
      const newUrl = new URL(window.location.href);
      newUrl.searchParams.set('source', newSource);
      newUrl.searchParams.set('id', newId);
      if (newUrl.searchParams.has('episode')) newUrl.searchParams.set('episode', String(targetIndex + 1));
      newUrl.searchParams.set('year', newDetail.year);
      newUrl.searchParams.set('title', newDetail.title || newTitle);
      // 线路跟着源走：tvbox 带当前线路，其它源清掉
      if (newDetail.activeLine) {
        newUrl.searchParams.set('line', newDetail.activeLine);
      } else {
        newUrl.searchParams.delete('line');
      }
      window.history.replaceState({}, '', newUrl.toString());

      // 如果是小雅源，检查并应用纠错信息
      let finalTitle = newDetail.title || newTitle;
      let finalCover = newDetail.poster;
      let finalDesc = '';

      if (newDetail.source === 'xiaoya') {
        const correction = getXiaoyaCorrection(newDetail.source, newDetail.id);
        if (correction) {
          console.log('换源到小雅源，发现纠错信息，正在应用...', correction);
          if (correction.title) {
            finalTitle = correction.title;
          }
          if (correction.posterPath) {
            finalCover = processImageUrl(getTMDBImageUrl(correction.posterPath));
          }
          if (correction.overview) {
            finalDesc = correction.overview;
          }
          // 应用纠错信息到 newDetail
          newDetail = applyCorrection(newDetail, correction);
        }
      }

      setVideoTitle(finalTitle);
      setVideoYear(newDetail.year);
      setVideoCover(finalCover);
      setCorrectedDesc(finalDesc);
      setVideoDoubanId(newDetail.douban_id || 0);

      let recordWrite: (() => Promise<void>) | undefined;
      if (isSameEpisodeSwitch && resumeTime && resumeTime > 1) {
        const currentDuration = artPlayerRef.current?.duration || 0;
        saveLocalEpisodeProgress(
          newEpisodeProgressContentKey,
          targetIndex,
          resumeTime,
          currentDuration
        );

        const migratedRecord = {
          title: finalTitle,
          source_name: newDetail.source_name || '',
          year: newDetail.year || '',
          cover: finalCover || '',
          index: targetIndex + 1,
          total_episodes: newDetail.episodes?.length || 1,
          play_time: Math.floor(resumeTime),
          total_time: Math.floor(currentDuration),
          save_time: Date.now(),
          search_title: searchTitle,
          // 换到 tvbox 的某条线路时一起记下来（同集换源时原记录才会迁移）
          line: newDetail.activeLine || undefined,
        };

        const preserveSource = fallbackRecord.current?.key === generateStorageKey(previousSource, previousId) &&
          fallbackRecord.current.index === previousEpisodeIndex + 1;
        recordWrite = () => previousSource && previousId && !preserveSource
          ? migratePlayRecord(previousSource, previousId, newSource, newId, migratedRecord)
          : savePlayRecord(newSource, newId, migratedRecord);
      }

      if (prepared?.playback) {
        preparedPlaybackRef.current = { detail: newDetail, episodeIndex: targetIndex, playback: prepared.playback };
      }
      prepareBridgeSwitch(newDetail, targetIndex);
      // newSource 已经是完整格式
      setCurrentSource(newSource);
      setCurrentId(newId);
      setDetail(newDetail);
      setSourceProxyMode(newDetail.proxyMode || false); // 从 detail 数据中读取代理模式
      setCurrentEpisodeIndex(targetIndex);

      // 同步卡片上的选中线路，让卡内线路选择器与刚换到的源一致
      setAvailableSources((prev) =>
        prev.map((item) =>
          item.source === newSource && item.id === newId
            ? {
                ...item,
                lines: newDetail?.lines ?? item.lines,
                activeLine: newDetail?.activeLine ?? item.activeLine,
                episodes: newDetail?.episodes ?? item.episodes,
                episodes_titles:
                  newDetail?.episodes_titles ?? item.episodes_titles,
              }
            : item
        )
      );
      // The URL and player can switch now. Persist one history entry for this transition.
      const selected = newDetail;
      const recordKeys = [generateStorageKey(newSource, newId)];
      if (recordWrite && previousSource && previousId) recordKeys.push(generateStorageKey(previousSource, previousId));
      void queuePlaybackSnapshot(recordWrites, recordKeys, recordWrite ?? (() => persistTVBoxPlaybackLine(selected, targetIndex)))
        .catch(error => console.warn('[Play] 保存换源记录失败:', error));
      if (previousSource && previousId && (previousSource !== newSource || previousId !== newId)) {
        const config = { ...skipConfigRef.current };
        void queuePlayerWrite(skipWrites, async () => {
          await deleteSkipConfig(previousSource, previousId);
          await saveSkipConfig(newSource, newId, config);
        }).catch(error => console.warn('[Play] 迁移片头片尾配置失败:', error));
      }
    } catch (err) {
      if (request !== switchRequest.current) return;
      // 换源失败只影响播放器；保留详情、URL 和换源面板，并重试失败的目标源。
      isSourceChangingRef.current = false;
      failedSourceKeysRef.current.add(buildSourceTestKey(newSource, newId, newLine));
      videoErrorRetryRef.current = () =>
        handleSourceChange(newSource, newId, newTitle, newLine);
      setIsVideoLoading(false);
      setVideoError(err instanceof Error ? err.message : '换源失败');
    } finally {
      if (pendingSwitch.current === request) pendingSwitch.current = null;
    }
  };

  const currentTVBoxLines = detail && isTVBoxBridgeSource(currentSource)
    ? getTVBoxBridgeLines(detail)
    : [];
  const activeTVBoxLine = detail && isTVBoxBridgeSource(currentSource)
    ? getActiveTVBoxBridgeLine(detail)?.name ?? detail.activeLine
    : undefined;
  const hasTVBoxAlternative = currentTVBoxLines.some(
    (line) => line.name !== activeTVBoxLine && !!line.episodes[currentEpisodeIndex]
  );

  const handleSmartSourceChange = async () => {
    if (
      playSync.shouldDisableControls ||
      isSourceChangingRef.current ||
      smartSourceCheckRef.current
    ) return;

    const controller = new AbortController();
    const { signal } = controller;
    smartSourceCheckRef.current = controller;
    setIsCheckingSmartSources(true);

    const episodeIndex = currentEpisodeIndex;
    const failedSourceKeys = failedSourceKeysRef.current;
    failedSourceKeys.add(buildSourceTestKey(currentSource, currentId, activeTVBoxLine));
    const probes = probesForEpisode(episodeIndex);
    const rate = getRoomRemotePlaybackRate() ?? lastPlaybackRateRef.current;
    const seen = new Set<string>();
    const queue: SearchResult[] = [];
    const addCandidate = (candidate: SearchResult) => {
      const key = sourceProbeKey(candidate);
      if (seen.has(key) || failedSourceKeys.has(key)) return;
      const info = probes.snapshot().get(key);
      if (info?.unsupported || info?.frameCheck === 'decode-error') return;
      seen.add(key);
      queue.push(candidate);
    };
    const addLines = (source: SearchResult) => {
      const lines = getTVBoxBridgeLines(source);
      if (!lines.length) {
        if (source.episodes?.[episodeIndex] || !source.episodes?.length) addCandidate(source);
        return;
      }
      for (const line of lines) {
        if (line.episodes[episodeIndex]) addCandidate(applyTVBoxPlaybackLine(source, line));
      }
    };
    if (detail) addLines(detail);
    const sites = new Map<string, SearchResult>();
    for (const source of [...availableSources, ...smartSourcesRef.current]) {
      if (source.source !== currentSource || source.id !== currentId) {
        sites.set(buildSourceTestKey(source.source, source.id), source);
      }
    }
    sites.forEach(addLines);

    // Share the panel's episode-specific evidence and rank each alternate
    // line independently. Only unverified candidates need a first-frame check.
    const checkedUrls = new Set<string>();
    const probeEpisode = async (candidate: SearchResult, probeSignal: AbortSignal) => {
      const episodeUrl = candidate.episodes[episodeIndex];
      const playback = isLazyEpisodePlaybackUrl(episodeUrl)
        ? await resolveLazyEpisodePlayback(episodeUrl, probeSignal)
        : null;
      if (probeSignal.aborted || playback?.needsParse) return;
      let url = playback ? playback.url : episodeUrl;
      if (!url) return;
      const key = sourceProbeKey(candidate);
      const known = probes.snapshot().get(key);
      if (known?.firstFrameMs && !known.sampledOnly && !known.unstable && !known.hasError) {
        return { playback };
      }
      let sourceType = webProbeSourceType(url, playback?.mediaType);
      if (sourceType === 'm3u8') {
        if (candidate.proxyMode && !isHlsProxyUrl(url)) url = getVodProxyPlaybackUrl(url, candidate.source);
        if (isNetdiskNativeHlsActive(candidate.source)) {
          sourceType = 'native';
        } else if (isHarmonyOS && harmonyHlsPlaybackMode === 'native') {
          url = buildNativeHlsPlaybackUrl(url, candidate.source);
          sourceType = 'native';
        }
      }
      const mediaKey = JSON.stringify([sourceType, url, customAdFilterCodeRef.current ? candidate.source : '']);
      if (checkedUrls.has(mediaKey)) return;
      checkedUrls.add(mediaKey);
      const frame = await probeMedia({
        url, sourceType, firstFrameOnly: true,
        deadline: performance.now() + TVBOX_LINE_PROBE_TIMEOUT_MS,
        adFilter: blockAdEnabledRef.current
          ? { source: candidate.source, code: customAdFilterCodeRef.current }
          : undefined,
      }, TVBOX_LINE_PROBE_TIMEOUT_MS, probeSignal);
      if (probeSignal.aborted) return;
      if (probes.snapshot().get(key) === known) {
        probes.set(key, {
          ...frame,
          loadSpeed: frame.loadSpeed === '未知' ? known?.loadSpeed ?? '未知' : frame.loadSpeed,
          bitrate: frame.bitrate === '未知' ? known?.bitrate ?? '未知' : frame.bitrate,
        });
      }
      return { playback };
    };

    const takeNext = () => {
      const results = probes.snapshot();
      queue.sort((a, b) => compareProbeResults(
        results.get(sourceProbeKey(a)), results.get(sourceProbeKey(b)), rate
      ) || (b.weight ?? 0) - (a.weight ?? 0));
      return queue.shift();
    };

    try {
      const winner = await firstPlayableCandidate(signal, takeNext, async (candidate, next) => {
        if (!candidate.episodes?.length) {
          const loaded = await loadSourceChangeDetail(candidate, next);
          if (!next.aborted && (loaded.episodes?.length || getTVBoxBridgeLines(loaded).length)) {
            seen.delete(sourceProbeKey(candidate));
            addLines(loaded);
          }
          return;
        }
        const checked = await probeEpisode(candidate, next);
        return checked && { candidate, playback: checked.playback };
      });
      if (signal.aborted || episodeIndex !== currentEpisodeIndexRef.current) return;
      if (winner) {
        const { candidate, playback } = winner;
        await handleSourceChange(
          candidate.source, candidate.id, candidate.title, candidate.activeLine, candidate,
          { playback, signal, episode: episodeIndex }
        );
        return;
      }

      if (!signal.aborted) {
        setToast({
          message: '当前剧集暂无其他可用的播放源',
          type: 'info',
          onClose: () => setToast(null),
        });
      }
    } finally {
      if (smartSourceCheckRef.current === controller) {
        smartSourceCheckRef.current = null;
        setIsCheckingSmartSources(false);
      }
    }
  };

  /**
   * 卡内切换线路（tvbox 一源一卡 + 卡内线路选择器）。
   *
   * 线路只是同一部剧的不同播放地址，因此不重置播放进度、不迁移播放记录，
   * 只把该线路的剧集换到生效位置；集号按序号保持，线路集数不够时落到最后一集。
   */
  const handleLineChange = async (
    source: string,
    id: string,
    line: string,
    selectedDetail?: SearchResult
  ) => {
    if (!isTVBoxBridgeSource(source)) return;
    smartSourceCheckRef.current?.abort();
    const current = detailRef.current;
    const request = ++switchRequest.current;
    if (!videoError && current?.source === source && current.id === id &&
        getActiveTVBoxBridgeLine(current)?.name === line) {
      if (pendingSwitch.current !== null) {
        pendingSwitch.current = null;
        isSourceChangingRef.current = false;
        const previous = previousSwitchError.current;
        previousSwitchError.current = null;
        if (previous) {
          videoErrorRetryRef.current = previous.retry;
          setVideoError(previous.message);
          setIsVideoLoading(false);
        } else if (!videoUrl) {
          setVideoLoadingStage('initing');
          await updateVideoUrl(current, currentEpisodeIndexRef.current);
        } else if (!episodeTransitionRef.current) {
          setIsVideoLoading(false);
        }
      }
      return;
    }
    beginSwitch(request);
    setVideoLoadingStage('sourceChanging');
    setIsVideoLoading(true);

    try {
      let target = selectedDetail ?? availableSources.find(
        (item) => item.source === source && item.id === id
      );

      // 搜索结果里 tvbox 源没有线路，先补详情
      if (!target || getTVBoxBridgeLines(target).length === 0) {
        try {
          const response = await fetch(
            appendSpecialSourceParam(
              `/api/source-detail?source=${encodeURIComponent(
                source
              )}&id=${encodeURIComponent(id)}&title=${encodeURIComponent(
                detailRef.current?.title || videoTitle
              )}`
            )
          );
          if (!response.ok) throw new Error('获取线路失败');
          const detailData = (await response.json()) as SearchResult;
          if (detailData) target = detailData;
        } catch (err) {
          console.error('获取 TVBox 线路失败:', err);
          throw new Error('获取线路失败，请重试');
        }
      }

      if (request !== switchRequest.current) return;
      if (!target || target.source !== source || target.id !== id) {
        throw new Error('未找到匹配结果');
      }

      const lineInfo = getTVBoxBridgeLines(target).find(
        (item) => item.name === line
      );
      if (!lineInfo || lineInfo.episodes.length === 0) {
        throw new Error('该线路没有可播放的剧集');
      }

      const nextDetail = applyTVBoxPlaybackLine(target, lineInfo);

      // 按序号保持集号
      const targetIndex = resolveEpisodeIndexForLine(
        lineInfo.episodes.length,
        currentEpisodeIndexRef.current
      );
      // 和换源一样记住当前进度：同集号就续播当前位置，换了集号就退回本地单集进度。
      // 还要走一遍切集的准备（保存单集进度、显示加载、恢复音量倍速），
      // 否则重建播放器后进度停在 0、音量回到 0.7。
      const currentPlayTime = artPlayerRef.current?.currentTime || 0;
      prepareEpisodeSwitch();
      resumeTimeRef.current =
        targetIndex === currentEpisodeIndexRef.current && currentPlayTime > 1
          ? currentPlayTime
          : loadLocalEpisodeProgress(
              episodeProgressContentKey,
              targetIndex
            );

      // URL 带上网选线路，分享/刷新都从这条线路进
      const newUrl = new URL(window.location.href);
      if (newUrl.searchParams.has('episode')) newUrl.searchParams.set('episode', String(targetIndex + 1));
      newUrl.searchParams.set('line', lineInfo.name);
      window.history.replaceState({}, '', newUrl.toString());

      const sameEpisode = targetIndex === currentEpisodeIndexRef.current;
      const switchDuration = sameEpisode ? Math.floor(artPlayerRef.current?.duration || 0) : 0;
      const switchPosition = resumeTimeRef.current;
      prepareBridgeSwitch(nextDetail, targetIndex);
      // 同一集号换线路不必切集：清掉「切集中」标记，让进度走续播而不是切集恢复
      suppressPlayRecordJumpOnNextEpisodeChangeRef.current = false;

      setDetail(nextDetail);
      setSourceProxyMode(nextDetail.proxyMode || false);
      setCurrentEpisodeIndex(targetIndex);
      setCurrentSource(source);
      setCurrentId(id);

      // 同步卡片上的选中线路与集数，让线路选择器与卡片信息跟着变
      setAvailableSources((prev) =>
        prev.map((item) =>
          item.source === source && item.id === id
            ? {
                ...item,
                lines: nextDetail.lines,
                activeLine: nextDetail.activeLine,
                episodes: nextDetail.episodes,
                episodes_titles: nextDetail.episodes_titles,
              }
            : item
        )
      );
      const fallback = retargetUnconfirmedEpisode(fallbackRecord.current, source, id, targetIndex);
      fallbackRecord.current = fallback;
      // 立即把线路写进播放记录：选集沿用原记录，只换线路
      void queuePlaybackSnapshot(recordWrites, [generateStorageKey(source, id)], async () => {
        const allRecords = getCachedPlayRecordsSnapshot();
        const existing = allRecords[generateStorageKey(source, id)];
        const sameRecord = existing?.index === targetIndex + 1;
        await savePlayRecord(source, id, {
          ...existing,
          title: nextDetail.title || videoTitle,
          source_name: nextDetail.source_name || '',
          year: nextDetail.year || '',
          cover: nextDetail.poster || '',
          index: targetIndex + 1,
          total_episodes: lineInfo.episodes.length,
          play_time: Math.floor(switchPosition ?? (sameRecord ? existing.play_time : 0)),
          total_time: switchDuration || (sameRecord ? existing.total_time : 0),
          search_title: searchTitle,
          save_time: Date.now(),
          line: lineInfo.name,
        }, undefined, fallback);
      }).catch(err => console.warn('[Play] 保存线路到播放记录失败:', err));
    } catch (err) {
      if (request !== switchRequest.current) return;
      console.error('切换线路失败:', err);
      videoErrorRetryRef.current = () => handleLineChange(source, id, line);
      setIsVideoLoading(false);
      setVideoError(err instanceof Error ? err.message : '切换线路失败');
    } finally {
      if (pendingSwitch.current === request) pendingSwitch.current = null;
    }
  };

  useEffect(() => {
    document.addEventListener('keydown', handleKeyboardShortcuts);
    return () => {
      document.removeEventListener('keydown', handleKeyboardShortcuts);
    };
  }, []);

  // ---------------------------------------------------------------------------
  // 集数切换
  // ---------------------------------------------------------------------------
  const getRecordedPlayTime = (video: HTMLVideoElement) => {
    const { currentTime, duration } = video;
    const { enable, outro_time } = skipConfigRef.current;
    // 自然结束和跳片尾都保留一条满进度记录，重看后可用新的观看位置覆盖。
    if (Number.isFinite(duration) && duration > 0 &&
      (video.ended || (enable && outro_time < 0 && currentTime > duration + outro_time))) {
      return duration;
    }
    return currentTime;
  };

  const saveCurrentEpisodeLocalProgressOnly = () => {
    if (!artPlayerRef.current) {
      return;
    }

    const currentTime = getRecordedPlayTime(artPlayerRef.current.video);
    const duration = artPlayerRef.current.duration || 0;

    if (currentTime < 1 || !duration) {
      return;
    }

    try {
      saveLocalEpisodeProgress(
        episodeProgressContentKey,
        currentEpisodeIndexRef.current,
        currentTime,
        duration
      );
    } catch (error) {
      console.warn('[Play] Failed to save local episode progress before episode switch:', error);
    }
  };

  const primeEpisodeResumeState = (targetEpisodeIndex: number) => {
    if (!currentSourceRef.current || !currentIdRef.current) {
      resumeTimeRef.current = null;
      return;
    }

    // 切集路径只读取本地单集进度，避免阻塞式读取全局播放记录/远端数据库。
    // 首次进入页面的全局播放记录恢复逻辑保持不变。
    resumeTimeRef.current = loadLocalEpisodeProgress(
      episodeProgressContentKey,
      targetEpisodeIndex
    );
  };

  const prepareEpisodeSwitch = () => {
    smartSourceCheckRef.current?.abort();
    if (artPlayerRef.current) {
      lastVolumeRef.current =
        artPlayerRef.current.volume ?? lastVolumeRef.current;
      restoringPlaybackRateRef.current = true;

      if (!episodeTransitionRef.current) saveCurrentEpisodeLocalProgressOnly();
    }

    suppressPlayRecordJumpOnNextEpisodeChangeRef.current = true;
    setVideoLoadingStage('episodeChanging');
    setIsVideoLoading(true);
    setVideoError(null);
    videoErrorRetryRef.current = null;
  };

  // 处理集数切换
  const handleEpisodeChange = async (episodeNumber: number) => {
    const current = detailRef.current;
    if (!current || episodeNumber < 0 || episodeNumber >= current.episodes.length ||
      episodeNumber === currentEpisodeIndexRef.current) return;
    const key = `${current.source}|${current.id}|${episodeNumber}|${current.activeLine || ''}`;
    if (episodeTransitionRef.current?.key === key) return;
    switchRequest.current++;
    prepareEpisodeSwitch();
    fallbackRecord.current = null;
    primeEpisodeResumeState(episodeNumber);
    episodeTransitionRef.current = { key, attached: false };
    setNeedsPlaybackGesture(false);
    const url = new URL(window.location.href);
    if (url.searchParams.has('episode')) {
      url.searchParams.set('episode', String(episodeNumber + 1));
      window.history.replaceState(window.history.state, '', url);
    }
    setCurrentEpisodeIndex(episodeNumber);
  };

  const handlePreviousEpisode = () => handleEpisodeChange(currentEpisodeIndexRef.current - 1);

  // 检查集数是否被过滤
  const isEpisodeFilteredByTitle = (title: string): boolean => {
    return isEpisodeHiddenByFilter(title, episodeFilterConfigRef.current);
  };

  const handleNextEpisode = async () => {
    const d = detailRef.current;
    const idx = currentEpisodeIndexRef.current;

    if (!d || !d.episodes || idx >= d.episodes.length - 1) {
      return;
    }

    // 查找下一个未被过滤的集数
    let nextIdx = idx + 1;
    while (nextIdx < d.episodes.length) {
      const episodeTitle = d.episodes_titles?.[nextIdx];
      const isFiltered = episodeTitle && isEpisodeFilteredByTitle(episodeTitle);

      if (!isFiltered) {
        await handleEpisodeChange(nextIdx);
        return;
      }
      nextIdx++;
    }

    // 所有后续集数都被屏蔽
    if (artPlayerRef.current) {
      artPlayerRef.current.notice.show = '后续集数均已屏蔽';
      artPlayerRef.current.pause();
    }
  };

  // ---------------------------------------------------------------------------
  // 弹幕处理函数
  // ---------------------------------------------------------------------------

  /**
   * 智能过滤弹幕源：优先匹配年份和标题完全相同的源
   * @param animes 所有搜索到的弹幕源
   * @param videoTitle 视频标题
   * @param videoYear 视频年份（如 "2024"）
   * @returns 过滤后的弹幕源列表
   */
  const filterDanmakuSources = (
    animes: DanmakuAnime[],
    videoTitle: string,
    videoYear?: string
  ): DanmakuAnime[] => {
    if (animes.length <= 1) return animes;

    // 标准化标题：移除空格、全角转半角
    const normalizeTitle = (title: string): string => {
      return title
        .replace(/\s+/g, '')
        .replace(/[\uff01-\uff5e]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
        .toLowerCase();
    };

    // 从日期字符串中提取年份（如 "2024-01" -> "2024"）
    const extractYear = (dateStr?: string): string | null => {
      if (!dateStr) return null;
      const match = dateStr.match(/^(\d{4})/);
      return match ? match[1] : null;
    };

    const normalizedVideoTitle = normalizeTitle(videoTitle);

    // 第一步：尝试同时匹配年份和标题
    if (videoYear) {
      const exactMatches = animes.filter((anime) => {
        const animeYear = extractYear(anime.startDate);
        const normalizedAnimeTitle = normalizeTitle(anime.animeTitle);
        return animeYear === videoYear && normalizedAnimeTitle === normalizedVideoTitle;
      });

      if (exactMatches.length > 0) {
        console.log(`[弹幕匹配] 找到 ${exactMatches.length} 个年份和标题完全匹配的源`);
        return exactMatches;
      }
    }

    // 第二步：如果没有完全匹配，尝试只匹配标题
    const titleMatches = animes.filter((anime) => {
      const normalizedAnimeTitle = normalizeTitle(anime.animeTitle);
      return normalizedAnimeTitle === normalizedVideoTitle;
    });

    if (titleMatches.length > 0) {
      console.log(`[弹幕匹配] 找到 ${titleMatches.length} 个标题完全匹配的源`);
      return titleMatches;
    }

    // 第三步：如果只匹配年份
    if (videoYear) {
      const yearMatches = animes.filter((anime) => {
        const animeYear = extractYear(anime.startDate);
        return animeYear === videoYear;
      });

      if (yearMatches.length > 0) {
        console.log(`[弹幕匹配] 找到 ${yearMatches.length} 个年份匹配的源`);
        return yearMatches;
      }
    }

    // 如果都没有匹配，返回所有源
    console.log('[弹幕匹配] 未找到精确匹配，返回所有源');
    return animes;
  };

  // 加载弹幕到播放器
  const loadDanmaku = async (episodeId: number, metadata?: {
    animeId?: number;
    animeTitle?: string;
    episodeTitle?: string;
    searchKeyword?: string;
    danmakuCount?: number;
    bypassCache?: boolean;
  }, match?: DanmakuMatchContext) => {
    if (!danmakuPluginRef.current) {
      console.warn('弹幕插件未初始化');
      return;
    }

    if (match && !match.isCurrent()) return;

    const title = videoTitleRef.current;
    const episodeIndex = currentEpisodeIndexRef.current;
    const request = Symbol();
    danmakuCommentsRequestRef.current = request;
    const isCurrent = () =>
      danmakuCommentsRequestRef.current === request &&
      videoTitleRef.current === title &&
      currentEpisodeIndexRef.current === episodeIndex &&
      (!match || match.isCurrent());
    danmakuTimelineRef.current = null;
    setDanmakuLoading(true);

    try {
      // 先清空当前弹幕（使用 reset 方法，不触发显示/隐藏事件）
      danmakuPluginRef.current.reset();
      // 强制清空屏幕上的弹幕
      danmakuPluginRef.current.config({ danmuku: [] });
      danmakuPluginRef.current.load();
      setDanmakuCount(0);

      // 通知热力图：弹幕已清空，立即擦除上一集曲线（避免换集后残留）
      if (artPlayerRef.current) {
        artPlayerRef.current.emit('danmaku:loaded');
      }

      console.log(`[弹幕加载] episodeId=${episodeId}, title="${title}", episodeIndex=${episodeIndex}`);

      const comments = await getDanmakuById(
        episodeId,
        title,
        episodeIndex,
        {
          bypassCache: metadata?.bypassCache === true,
          episodeOffset: match?.episodeOffset,
        },
        metadata
      );
      if (!isCurrent()) return;

      if (comments.length === 0) {
        console.warn('未获取到弹幕数据');
        return;
      }

      // 转换弹幕格式
      let danmakuData = convertDanmakuFormat(comments);

      // 手动应用过滤规则（因为缓存的弹幕不会经过播放器的 filter 函数）
      const filterConfig = danmakuFilterConfigRef.current;
      if (filterConfig && filterConfig.rules.length > 0) {
        const originalCount = danmakuData.length;
        danmakuData = danmakuData.filter((danmu) => {
          for (const rule of filterConfig.rules) {
            // 跳过未启用的规则
            if (!rule.enabled) continue;

            try {
              if (rule.type === 'normal') {
                // 普通模式：字符串包含匹配
                if (danmu.text.includes(rule.keyword)) {
                  return false;
                }
              } else if (rule.type === 'regex') {
                // 正则模式：正则表达式匹配
                if (new RegExp(rule.keyword).test(danmu.text)) {
                  return false;
                }
              }
            } catch (e) {
              console.error('弹幕过滤规则错误:', e);
            }
          }
          return true;
        });
        const filteredCount = originalCount - danmakuData.length;
        if (filteredCount > 0) {
          console.log(`弹幕过滤: 原始 ${originalCount} 条，过滤 ${filteredCount} 条，剩余 ${danmakuData.length} 条`);
        }
      }

      // 应用弹幕数量限制
      const maxCount = typeof window !== 'undefined' ? parseInt(localStorage.getItem('danmakuMaxCount') || '5000', 10) : 0;
      let calculatedOriginalCount = 0;
      if (maxCount > 0 && danmakuData.length > maxCount) {
        const originalCount = danmakuData.length;
        const step = danmakuData.length / maxCount;
        const limitedData = [];
        for (let i = 0; i < maxCount; i++) {
          limitedData.push(danmakuData[Math.floor(i * step)]);
        }
        danmakuData = limitedData;
        calculatedOriginalCount = originalCount;
        setDanmakuOriginalCount(originalCount);
        console.log(`弹幕数量限制: 原始 ${originalCount} 条，限制到 ${danmakuData.length} 条`);
      } else {
        setDanmakuOriginalCount(0);
      }

      const count = applyDanmakuTimeline(danmakuData);
      console.log(`弹幕加载成功，共 ${count} 条`);

      // 更新当前选择状态，包含弹幕数量
      if (metadata) {
        setCurrentDanmakuSelection({
          animeId: metadata.animeId || 0,
          episodeId: episodeId,
          animeTitle: metadata.animeTitle || '',
          episodeTitle: metadata.episodeTitle || '',
          searchKeyword: metadata.searchKeyword,
          danmakuCount: count,
          danmakuOriginalCount: calculatedOriginalCount > 0 ? calculatedOriginalCount : undefined,
        });
      }

      // 延迟一下让用户看到弹幕数量
      await new Promise((resolve) => setTimeout(resolve, 1500));
    } catch (error) {
      console.error('加载弹幕失败:', error);
      if (isCurrent()) setDanmakuCount(0);
    } finally {
      if (isCurrent()) setDanmakuLoading(false);
      if (danmakuCommentsRequestRef.current === request) {
        danmakuCommentsRequestRef.current = null;
      }
    }
  };

  // 预加载下一集弹幕（完全复制 loadDanmakuForCurrentEpisode 的逻辑）
  const preloadNextEpisodeDanmaku = async () => {
    try {
      if (isDirectPlay) return;
      if (isDanmakuAutoLoadDisabled()) return;

      const title = videoTitleRef.current;
      if (!title) {
        return;
      }

      const currentIdx = currentEpisodeIndexRef.current;
      const nextEpisodeIndex = currentIdx + 1;
      const episodeOffset = danmakuOffsetsRef.current.episodes;
      const currentDetail = detailRef.current;
      const nextVideoEpisodeTitle = currentDetail?.episodes_titles?.[nextEpisodeIndex];

      // 1. 检查是否有下一集
      const episodes = currentDetail?.episodes;
      if (!episodes || nextEpisodeIndex >= episodes.length) {
        return;
      }

      // 2. 检查缓存是否已存在
      const manualEpisodeId = getManualDanmakuSelection(title, nextEpisodeIndex);
      const cachedData = await getCachedEpisodeDanmaku(title, nextEpisodeIndex, episodeOffset, manualEpisodeId);
      if (cachedData && cachedData.comments.length > 0) {
        return;
      }

      // 3. 检查是否有手动选择的剧集 ID
      if (manualEpisodeId) {
        try {
          await getDanmakuById(manualEpisodeId, title, nextEpisodeIndex, { episodeOffset: 0 });
          return;
        } catch (error) {
          // 继续执行后续逻辑
        }
      }

      // 4. 尝试使用保存的动漫ID自动匹配剧集
      const savedAnimeId = getDanmakuAnimeId(title);
      if (savedAnimeId) {
        try {
          const episodesResult = await getEpisodes(savedAnimeId);

          if (episodesResult.success && episodesResult.bangumi.episodes.length > 0) {
            const episode = matchDanmakuEpisode(
              nextEpisodeIndex,
              episodesResult.bangumi.episodes,
              nextVideoEpisodeTitle,
              episodeOffset
            );

            if (episode) {
              await getDanmakuById(
                episode.episodeId,
                title,
                nextEpisodeIndex,
                { episodeOffset },
                {
                  animeId: savedAnimeId,
                  animeTitle: episodesResult.bangumi.animeTitle,
                  episodeTitle: episode.episodeTitle,
                }
              );
              return;
            }
          }
        } catch (error) {
          // 继续执行后续逻辑
        }
      }

      // 5. 执行自动搜索弹幕
      const savedKeyword = getDanmakuSearchKeyword(title);
      const searchKeyword = savedKeyword || title;

      const searchResult = await searchAnime(searchKeyword);
      if (!searchResult.success || searchResult.animes.length === 0) {
        return;
      }

      // 应用智能过滤
      const videoYear = currentDetail?.year;
      const filteredAnimes = filterDanmakuSources(searchResult.animes, title, videoYear);

      if (filteredAnimes.length === 0) {
        return;
      }

      // 检查是否有记忆的选择
      let selectedAnime = filteredAnimes[0];
      if (filteredAnimes.length > 1) {
        const rememberedIndex = getDanmakuSourceIndex(title);
        if (rememberedIndex !== null && rememberedIndex < filteredAnimes.length) {
          selectedAnime = filteredAnimes[rememberedIndex];
        }
      }

      // 获取剧集列表并匹配
      const episodesResult = await getEpisodes(selectedAnime.animeId);
      if (episodesResult.success && episodesResult.bangumi.episodes.length > 0) {
        const episode = matchDanmakuEpisode(
          nextEpisodeIndex,
          episodesResult.bangumi.episodes,
          nextVideoEpisodeTitle,
          episodeOffset
        );

        if (episode) {
          await getDanmakuById(
            episode.episodeId,
            title,
            nextEpisodeIndex,
            { episodeOffset },
            {
              animeId: selectedAnime.animeId,
              animeTitle: selectedAnime.animeTitle,
              episodeTitle: episode.episodeTitle,
              searchKeyword: searchKeyword,
            }
          );
        }
      }
    } catch (error) {
      // 静默处理失败
    }
  };

  // 处理上传弹幕
  const handleUploadDanmaku = async (comments: DanmakuComment[]) => {
    const title = videoTitleRef.current;
    const episodeIndex = currentEpisodeIndexRef.current;
    danmakuLoadVersionRef.current++;
    danmakuLoadInFlightRef.current = null;
    const request = Symbol();
    danmakuCommentsRequestRef.current = request;
    const isCurrent = () =>
      danmakuCommentsRequestRef.current === request &&
      videoTitleRef.current === title &&
      currentEpisodeIndexRef.current === episodeIndex;
    setDanmakuLoading(true);

    try {
      // 缓存到IndexedDB
      if (title) {
        const { saveDanmakuToCache } = await import('@/lib/danmaku/cache');
        await saveDanmakuToCache(title, episodeIndex, comments);
      }
      if (!isCurrent()) return;

      // 转换弹幕格式
      let danmakuData = convertDanmakuFormat(comments);

      // 应用过滤规则
      const filterConfig = danmakuFilterConfigRef.current;
      if (filterConfig && filterConfig.rules.length > 0) {
        danmakuData = danmakuData.filter((danmu) => {
          for (const rule of filterConfig.rules) {
            if (!rule.enabled) continue;
            try {
              if (rule.type === 'normal') {
                if (danmu.text.includes(rule.keyword)) return false;
              } else if (rule.type === 'regex') {
                if (new RegExp(rule.keyword).test(danmu.text)) return false;
              }
            } catch (e) {
              console.error('弹幕过滤规则错误:', e);
            }
          }
          return true;
        });
      }

      // 应用弹幕数量限制
      const maxCount = typeof window !== 'undefined' ? parseInt(localStorage.getItem('danmakuMaxCount') || '5000', 10) : 0;
      if (maxCount > 0 && danmakuData.length > maxCount) {
        const originalCount = danmakuData.length;
        const step = danmakuData.length / maxCount;
        const limitedData = [];
        for (let i = 0; i < maxCount; i++) {
          limitedData.push(danmakuData[Math.floor(i * step)]);
        }
        danmakuData = limitedData;
        setDanmakuOriginalCount(originalCount);
        console.log(`弹幕数量限制: 原始 ${originalCount} 条，限制到 ${danmakuData.length} 条`);
      } else {
        setDanmakuOriginalCount(0);
      }

      const count = applyDanmakuTimeline(danmakuData);
      setCurrentDanmakuSelection(null);
      if (artPlayerRef.current) {
        artPlayerRef.current.notice.show = `上传成功，共 ${count} 条弹幕`;
      }

      await new Promise((resolve) => setTimeout(resolve, 1500));
    } catch (error) {
      console.error('上传弹幕失败:', error);
      if (isCurrent() && artPlayerRef.current) {
        artPlayerRef.current.notice.show = '弹幕加载失败';
      }
    } finally {
      if (isCurrent()) setDanmakuLoading(false);
      if (danmakuCommentsRequestRef.current === request) {
        danmakuCommentsRequestRef.current = null;
      }
    }
  };

  // 处理弹幕选择
  const handleDanmakuSelect = async (
    selection: DanmakuSelection,
    isManual = false,
    match?: DanmakuMatchContext
  ) => {
    if (match && !match.isCurrent()) return;
    if (isManual) {
      danmakuLoadVersionRef.current++;
      danmakuLoadInFlightRef.current = null;
    }
    console.log(`[弹幕选择] isManual=${isManual}, selection:`, selection);
    setCurrentDanmakuSelection(selection);

    // 只有手动选择时才保存到 sessionStorage
    if (isManual) {
      const title = videoTitleRef.current;
      const episodeIndex = currentEpisodeIndexRef.current;
      if (title && episodeIndex >= 0) {
        saveManualDanmakuSelection(title, episodeIndex, selection.episodeId);

        // 保存用户手动选择的动漫ID（用于换集时自动匹配）
        saveDanmakuAnimeId(title, selection.animeId);

        // 保存搜索关键词（如果有的话）
        if (selection.searchKeyword) {
          saveDanmakuSearchKeyword(title, selection.searchKeyword);
          console.log(`[弹幕记忆] 保存手动搜索关键词: ${selection.searchKeyword}`);
        }
      }
    }

    // 加载弹幕，传递元信息
    await loadDanmaku(selection.episodeId, {
      animeId: selection.animeId,
      animeTitle: selection.animeTitle,
      episodeTitle: selection.episodeTitle,
      searchKeyword: selection.searchKeyword,
      danmakuCount: selection.danmakuCount,
      bypassCache: isManual,
    }, match);
  };

  // 处理用户选择弹幕源
  const handleDanmakuSourceSelect = async (selectedAnime: DanmakuAnime, selectedIndex?: number, isManualSearch = false) => {
    setShowDanmakuSourceSelector(false);

    try {
      const title = videoTitleRef.current;
      const episodeIndex = currentEpisodeIndexRef.current;
      const episodeOffset = danmakuOffsetsRef.current.episodes;
      const version = danmakuLoadVersionRef.current;
      const isCurrent = () =>
        videoTitleRef.current === title &&
        currentEpisodeIndexRef.current === episodeIndex &&
        danmakuOffsetsRef.current.episodes === episodeOffset &&
        danmakuLoadVersionRef.current === version;
      console.log('[弹幕] 用户选择弹幕源 - 视频:', title, '弹幕源:', selectedAnime.animeTitle);

      // 如果提供了下标，保存到 sessionStorage
      if (selectedIndex !== undefined && title) {
        saveDanmakuSourceIndex(title, selectedIndex);
      }

      // 获取剧集列表
      const episodesResult = await getEpisodes(selectedAnime.animeId);
      if (!isCurrent()) return;

      if (
        episodesResult.success &&
        episodesResult.bangumi.episodes.length > 0
      ) {
        // 根据当前集数选择对应的弹幕
        const videoEpTitle = detailRef.current?.episodes_titles?.[episodeIndex];
        const episode = matchDanmakuEpisode(episodeIndex, episodesResult.bangumi.episodes, videoEpTitle, episodeOffset);

        if (episode) {
          const selection: DanmakuSelection = {
            animeId: selectedAnime.animeId,
            episodeId: episode.episodeId,
            animeTitle: selectedAnime.animeTitle,
            episodeTitle: episode.episodeTitle,
          };

          // 设置剧集列表
          applyDanmakuEpisodes(episodesResult.bangumi.episodes);

          console.log('用户选择弹幕源:', selection);

          // 通过统一的 handleDanmakuSelect 处理弹幕加载
          // 只有从弹幕面板手动搜索选择时才标记为手动选择
          await handleDanmakuSelect(
            selection,
            isManualSearch,
            isManualSearch ? undefined : { episodeOffset, isCurrent }
          );
        } else if (episodeOffset !== 0 && artPlayerRef.current) {
          artPlayerRef.current.notice.show = '偏移后没有对应的弹幕集数';
        }
      } else {
        console.warn('未找到剧集信息');
      }
    } catch (error) {
      console.error('加载弹幕失败:', error);
    }
  };

  // 手动重新选择弹幕源（忽略记忆）- 保留供将来使用
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _handleReselectDanmakuSource = async () => {
    const title = videoTitleRef.current;
    if (!title) {
      console.warn('视频标题为空，无法搜索弹幕');
      return;
    }

    console.log('[弹幕] 用户手动重新选择弹幕源 - 视频:', title);
    setDanmakuLoading(true);

    try {
      const searchResult = await searchAnime(title);

      if (searchResult.success && searchResult.animes.length > 0) {
        // 应用智能过滤：优先匹配年份和标题
        const videoYear = detailRef.current?.year;
        const filteredAnimes = filterDanmakuSources(
          searchResult.animes,
          title,
          videoYear
        );

        // 如果有多个匹配结果，让用户选择
        if (filteredAnimes.length > 1) {
          console.log(`[弹幕] 找到 ${filteredAnimes.length} 个弹幕源`);
          setDanmakuMatches(filteredAnimes);
          setShowDanmakuSourceSelector(true);
          setDanmakuLoading(false);
          return;
        }

        // 只有一个结果，直接使用
        const anime = filteredAnimes[0];
        await handleDanmakuSourceSelect(anime);
      } else {
        console.warn('[弹幕] 未找到匹配的弹幕');
        if (artPlayerRef.current) {
          artPlayerRef.current.notice.show = '未找到匹配的弹幕源';
        }
        setDanmakuLoading(false);
      }
    } catch (error) {
      console.error('[弹幕] 搜索失败:', error);
      setDanmakuLoading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // 键盘快捷键
  // ---------------------------------------------------------------------------
  // 处理全局快捷键
  const handleKeyboardShortcuts = (e: KeyboardEvent) => {
    // 忽略输入框中的按键事件
    if (
      (e.target as HTMLElement).tagName === 'INPUT' ||
      (e.target as HTMLElement).tagName === 'TEXTAREA'
    )
      return;

    // Alt + 左箭头 = 上一集
    if (e.altKey && e.key === 'ArrowLeft') {
      if (detailRef.current && currentEpisodeIndexRef.current > 0) {
        handlePreviousEpisode();
        e.preventDefault();
      }
    }

    // Alt + 右箭头 = 下一集
    if (e.altKey && e.key === 'ArrowRight') {
      const d = detailRef.current;
      const idx = currentEpisodeIndexRef.current;
      if (d && idx < d.episodes.length - 1) {
        handleNextEpisode();
        e.preventDefault();
      }
    }

    // P = 使用当前配置快捷快进
    if (!e.altKey && e.key.toLowerCase() === 'p') {
      if (seekQuickForward()) {
        e.preventDefault();
      }
    }

    // 左箭头 = 按「快进/倒退时间」快退
    if (!e.altKey && e.key === 'ArrowLeft') {
      if (artPlayerRef.current) {
        artPlayerRef.current.currentTime = calculateSeekTime(
          artPlayerRef.current.currentTime,
          artPlayerRef.current.duration,
          -1,
          seekStepSecondsRef.current
        );
        artPlayerRef.current.notice.show = `快退 ${formatQuickForwardDuration(
          seekStepSecondsRef.current
        )}`;
        e.preventDefault();
      }
    }

    // 右箭头 = 按「快进/倒退时间」快进
    if (!e.altKey && e.key === 'ArrowRight') {
      if (artPlayerRef.current) {
        artPlayerRef.current.currentTime = calculateSeekTime(
          artPlayerRef.current.currentTime,
          artPlayerRef.current.duration,
          1,
          seekStepSecondsRef.current
        );
        artPlayerRef.current.notice.show = `快进 ${formatQuickForwardDuration(
          seekStepSecondsRef.current
        )}`;
        e.preventDefault();
      }
    }

    // 上箭头 = 音量+
    if (e.key === 'ArrowUp') {
      if (artPlayerRef.current && artPlayerRef.current.volume < 1) {
        artPlayerRef.current.volume =
          Math.round((artPlayerRef.current.volume + 0.1) * 10) / 10;
        artPlayerRef.current.notice.show = `音量: ${Math.round(
          artPlayerRef.current.volume * 100
        )}`;
        e.preventDefault();
      }
    }

    // 下箭头 = 音量-
    if (e.key === 'ArrowDown') {
      if (artPlayerRef.current && artPlayerRef.current.volume > 0) {
        artPlayerRef.current.volume =
          Math.round((artPlayerRef.current.volume - 0.1) * 10) / 10;
        artPlayerRef.current.notice.show = `音量: ${Math.round(
          artPlayerRef.current.volume * 100
        )}`;
        e.preventDefault();
      }
    }

    // 空格 = 播放/暂停
    if (e.key === ' ') {
      if (artPlayerRef.current) {
        artPlayerRef.current.toggle();
        e.preventDefault();
      }
    }

    // 小键盘 + = 倍速+
    if (e.code === 'NumpadAdd') {
      if (adjustPlaybackRateByStep(1)) {
        e.preventDefault();
      }
    }

    // 小键盘 - = 倍速-
    if (e.code === 'NumpadSubtract') {
      if (adjustPlaybackRateByStep(-1)) {
        e.preventDefault();
      }
    }

    // 小键盘 / = 恢复 1x
    if (e.code === 'NumpadDivide') {
      if (resetPlaybackRate()) {
        e.preventDefault();
      }
    }

    // f 键 = 切换全屏
    if (e.key === 'f' || e.key === 'F') {
      if (artPlayerRef.current) {
        artPlayerRef.current.fullscreen = !artPlayerRef.current.fullscreen;
        e.preventDefault();
      }
    }
  };

  // ---------------------------------------------------------------------------
  // 播放记录相关
  // ---------------------------------------------------------------------------
  // 保存播放进度
  const saveCurrentPlayProgress = async (startedPlaying = false) => {
    if (
      episodeTransitionRef.current ||
      !artPlayerRef.current ||
      !currentSourceRef.current ||
      !currentIdRef.current ||
      !videoTitleRef.current ||
      !detailRef.current?.source_name
    ) {
      return;
    }

    const source = currentSourceRef.current;
    const id = currentIdRef.current;
    const pending = pendingRecovery.current;
    const recovery = pending && pending.targetKey === generateStorageKey(source, id) &&
      pending.episode === currentEpisodeIndexRef.current ? pending : null;
    // Seeking to the saved position may fire timeupdate before playback succeeds.
    if (recovery) {
      if (startedPlaying) recovery.playing = true;
      if (!recovery.playing) return;
    }

    const player = artPlayerRef.current;
    const currentTime = getRecordedPlayTime(player.video);
    const duration = player.duration || 0;
    const playTime = Math.floor(currentTime);

    // A confirmed recovery may restart at zero after the previous viewing ended.
    if ((!recovery && currentTime < 1) || !duration) {
      return;
    }

    const saveKey = JSON.stringify([
      currentSourceRef.current, currentIdRef.current, currentEpisodeIndexRef.current,
      getActiveTVBoxBridgeLine(detailRef.current)?.name, playTime,
    ]);
    if (lastSavedPlayRecordKeyRef.current === saveKey) {
      return;
    }

    try {
      saveLocalEpisodeProgress(
        episodeProgressContentKey,
        currentEpisodeIndexRef.current,
        currentTime,
        duration
      );

      const record = {
        title: videoTitleRef.current,
        source_name: detailRef.current?.source_name || '',
        year: detailRef.current?.year,
        cover: detailRef.current?.poster || '',
        index: currentEpisodeIndexRef.current + 1, // 转换为1基索引
        total_episodes: detailRef.current?.episodes.length || 1,
        play_time: playTime,
        total_time: Math.floor(duration),
        save_time: Date.now(),
        search_title: searchTitle,
        is_anime: isAnimeCategoryText(
          detailRef.current?.type_name,
          detailRef.current?.class
        ),
        // 短剧内容在这里也打标，免得续看记录被普通页写掉后回不到竖屏页；
        // 判断不出就不表态（undefined），别把竖屏页打的标记冲掉
        is_duanju:
          isHongguoEntry || isDuanjuTypeName(
            detailRef.current?.type_name || detailRef.current?.class || ''
          ) || undefined,
        // 记住线路，下次续播还从这条线路进
        line: getActiveTVBoxBridgeLine(detailRef.current)?.name,
      };
      const fallback = fallbackRecord.current;
      const recordKeys = [generateStorageKey(source, id)];
      if (recovery) recordKeys.push(generateStorageKey(recovery.fromSource, recovery.fromId));
      await queuePlaybackSnapshot(recordWrites, recordKeys, async () => {
        // Concurrent playing/pause/timeupdate callbacks share the same queue.
        if (recovery && pendingRecovery.current === recovery) {
          await migratePlayRecord(recovery.fromSource, recovery.fromId, source, id, record);
          pendingRecovery.current = null;
        } else {
          await savePlayRecord(source, id, record, undefined, fallback);
        }
      });

      lastSavedPlayRecordKeyRef.current = saveKey;
      lastSaveTimeRef.current = Date.now();
      console.log('播放进度已保存:', {
        title: videoTitleRef.current,
        episode: currentEpisodeIndexRef.current + 1,
        year: detailRef.current?.year,
        progress: `${Math.floor(currentTime)}/${Math.floor(duration)}`,
      });
    } catch (err) {
      console.error('保存播放进度失败:', err);
    }
  };

  useEffect(() => {
    // 页面即将卸载时保存播放进度和清理资源
    const handleBeforeUnload = () => {
      saveCurrentPlayProgress();
      releaseWakeLock();
      cleanupPlayer();
    };

    // 页面可见性变化时保存播放进度和释放 Wake Lock
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        saveCurrentPlayProgress();
        releaseWakeLock();
      } else if (document.visibilityState === 'visible') {
        // 页面重新可见时，如果正在播放则重新请求 Wake Lock
        if (artPlayerRef.current && !artPlayerRef.current.paused) {
          requestWakeLock();
        }
      }
    };

    // 添加事件监听器
    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      // 清理事件监听器
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [currentEpisodeIndex, detail]);

  // 清理定时器
  useEffect(() => {
    return () => {
      if (saveIntervalRef.current) {
        clearInterval(saveIntervalRef.current);
      }
    };
  }, []);

  // ---------------------------------------------------------------------------
  // 收藏相关
  // ---------------------------------------------------------------------------
  // 每当 source 或 id 变化时检查收藏状态
  useEffect(() => {
    if (!currentSource || !currentId) return;
    (async () => {
      try {
        const fav = await isFavorited(currentSource, currentId);
        setFavorited(fav);
      } catch (err) {
        console.error('检查收藏状态失败:', err);
      }
    })();
  }, [currentSource, currentId]);

  // 监听收藏数据更新事件
  useEffect(() => {
    if (!currentSource || !currentId) return;

    const unsubscribe = subscribeToDataUpdates(
      'favoritesUpdated',
      (favorites: Record<string, any>) => {
        const key = generateStorageKey(currentSource, currentId);
        const isFav = !!favorites[key];
        setFavorited(isFav);
      }
    );

    return unsubscribe;
  }, [currentSource, currentId]);

  // 切换收藏
  const handleToggleFavorite = async () => {
    if (
      !videoTitleRef.current ||
      !detailRef.current ||
      !currentSourceRef.current ||
      !currentIdRef.current
    )
      return;

    try {
      if (favorited) {
        // 如果已收藏，删除收藏
        await deleteFavorite(currentSourceRef.current, currentIdRef.current);
        setFavorited(false);
      } else {
        // 如果未收藏，添加收藏
        await saveFavorite(currentSourceRef.current, currentIdRef.current, {
          title: videoTitleRef.current,
          source_name: detailRef.current?.source_name || '',
          year: detailRef.current?.year || 'unknown',
          cover: detailRef.current?.poster || '',
          total_episodes: detailRef.current?.episodes.length || 1,
          save_time: Date.now(),
          search_title: searchTitle,
          is_completed: getSeriesStatus(detailRef.current) === 'completed',
          vod_remarks: detailRef.current?.vod_remarks,
        });
        setFavorited(true);
      }
    } catch (err) {
      console.error('切换收藏失败:', err);
    }
  };

  // 纠错成功后的回调
  const handleCorrectSuccess = () => {
    if (!detail || detail.source !== 'xiaoya') return;

    // 从 localStorage 读取纠错信息
    const correction = getXiaoyaCorrection(detail.source, detail.id);
    if (correction) {
      console.log('应用纠错信息:', correction);

      // 只更新显示相关的状态，不更新 detail（避免触发其他 useEffect）
      if (correction.title) {
        setVideoTitle(correction.title);
      }
      if (correction.posterPath) {
        const fullPosterUrl = processImageUrl(getTMDBImageUrl(correction.posterPath));
        setVideoCover(fullPosterUrl);
      }
      if (correction.overview) {
        setCorrectedDesc(correction.overview);
      }
      if (correction.doubanId) {
        const doubanIdNum = typeof correction.doubanId === 'string'
          ? parseInt(correction.doubanId, 10)
          : correction.doubanId;
        setVideoDoubanId(doubanIdNum);
      }

      // 更新 detailRef，这样其他地方使用 detailRef 时能获取到最新信息
      if (detailRef.current) {
        detailRef.current = applyCorrection(detailRef.current, correction);
      }

      // 更新 availableSources 中的小雅源信息
      setAvailableSources(prevSources => applyCorrectionsToSources(prevSources));

      console.log('已应用纠错信息');
    }
  };

  useEffect(() => {
    if (
      !videoUrl ||
      loading ||
      currentEpisodeIndex === null ||
      !artRef.current
    ) {
      return;
    }

    // 这类源会先异步补全详情，如果 episodes 为空则跳过
    if (isLazyDetailSource(currentSource || detail?.source) && (!detail || !detail.episodes || detail.episodes.length === 0)) {
      return;
    }

    // 确保选集索引有效
    if (
      !detail ||
      !detail.episodes ||
      currentEpisodeIndex >= detail.episodes.length ||
      currentEpisodeIndex < 0
    ) {
      setError(`选集索引无效，当前共 ${totalEpisodes} 集`);
      return;
    }

    if (!videoUrl) {
      setError('视频地址无效');
      return;
    }
    console.log(videoUrl);

    // 检测是否为WebKit浏览器
    const isWebkit = /AppleWebKit/i.test(navigator.userAgent) &&
      (!/Chrome|Chromium|Edg|OPR|Android/i.test(navigator.userAgent) ||
        /iPhone|iPad|iPod/i.test(navigator.userAgent));

    // 检测是否为 iOS 设备（iPhone、iPad、iPod）
    const isIOS = (() => {
      if (typeof window === 'undefined') return false;

      const ua = navigator.userAgent;

      // 排除 Windows Phone（它的 UA 中也包含 iPhone）
      if ((window as any).MSStream) return false;

      // 方法1：检测 UA 中的 iOS 设备标识
      if (/iPad|iPhone|iPod/.test(ua)) {
        console.log('[设备检测] iOS 设备（通过 UA）:', ua);
        return true;
      }

      // 方法2：检测 iPad（iOS 13+ 桌面模式）
      // 条件：UA 包含 Mac + 支持触摸 + 不是 Windows/Linux
      const isMacUA = ua.includes('Mac OS X');
      const hasTouch = 'ontouchend' in document;
      const isNotWindows = !ua.includes('Windows');
      const isNotLinux = !ua.includes('Linux');

      if (isMacUA && hasTouch && isNotWindows && isNotLinux) {
        console.log('[设备检测] iPad 桌面模式:', { ua, hasTouch });
        return true;
      }

      console.log('[设备检测] 非 iOS 设备:', { ua, hasTouch });
      return false;
    })();

    // 辅助函数：检测代理 URL 是否需要显式声明 m3u8 类型
    // Artplayer 通过 URL 扩展名自动检测类型，但代理 URL（如 /api/proxy-m3u8?url=...）没有 .m3u8 扩展名
    const getVideoType = (url: string): string | undefined => {
      if (!url) return undefined;
      // 单文件直链（mkv/mp4 等，mediaType=file）：走原生播放，勿强声明 m3u8
      if (videoMediaTypeRef.current === 'file') return undefined;
      // 如果 URL 路径中已包含 .m3u8 扩展名，Artplayer 可自动检测，无需显式设置
      const urlPath = url.split('?')[0];
      if (urlPath.includes('.m3u8')) return undefined;
      // Extensionless TVBox streams need the HLS loader when filtering ads.
      if (isTVBoxBridgeSource(currentSourceRef.current) && videoMediaTypeRef.current === 'hls' &&
          (blockAdEnabled || !isWebkit || !supportsNativeHls)) {
        return 'm3u8';
      }
      // 代理 URL 返回的是 m3u8 内容，需要显式声明类型
      if (url.includes('/api/proxy-m3u8') || url.includes('/api/proxy/vod/m3u8')) {
        return 'm3u8';
      }
      return undefined;
    };

    const needsHarmonyHlsModeReinit =
      isHarmonyOS &&
      (activeHarmonyHlsPlaybackModeRef.current !== harmonyHlsPlaybackMode ||
        (harmonyHlsPlaybackMode === 'native' &&
          activeNativeHlsAdBlockRef.current !== nativeHlsAdBlockEnabled));

    // 网盘挂载切换 HLS 模式时同样需要整体重建（customType 闭包捕获旧模式）
    const needsNetdiskHlsModeReinit =
      isNetdiskMountSource(currentSourceRef.current) &&
      supportsNativeHls &&
      activeNetdiskHlsPlaybackModeRef.current !== null &&
      activeNetdiskHlsPlaybackModeRef.current !== netdiskHlsPlaybackMode;

    const transition = episodeTransitionRef.current;
    const switchingEpisode = !!transition && transition.key === resolvedVideoKey;
    if (transition && !switchingEpisode && resolvedVideoKey === lastVideoRequestKeyRef.current) {
      episodeTransitionRef.current = null;
    }
    // 同一播放模式下换集沿用已获用户授权的媒体元素。

    if (
      (!isWebkit || switchingEpisode) &&
      artPlayerRef.current &&
      !needsHarmonyHlsModeReinit &&
      !needsNetdiskHlsModeReinit
    ) {
      nativeBridgeRequest.current?.abort();
      nativeBridgeRequest.current = null;
      // 显式设置类型，确保代理 URL 能被 HLS.js 正确处理
      const videoType = getVideoType(videoUrl);
      if (videoType) {
        artPlayerRef.current.option.type = videoType;
      } else {
        artPlayerRef.current.option.type = '';
      }
      // switch 前先对齐 crossOrigin，避免私人影库直链以非 CORS 模式缓存后无法超分
      if (artPlayerRef.current?.video) {
        applyVideoCrossOrigin(
          artPlayerRef.current.video as HTMLVideoElement,
          currentSourceRef.current
        );
      }
      // switch 自身不回收上一个 HLS 实例，只有新地址仍是 m3u8 时 customType 才会接管并销毁它。
      // 切到直链（mp4 等）时旧实例会残留并继续拉分片，所以这里统一先销毁。
      const previousVideo = artPlayerRef.current.video as
        | (HTMLVideoElement & { hls?: { destroy?: () => void } })
        | undefined;
      if (previousVideo?.hls) {
        try {
          previousVideo.hls.destroy?.();
        } catch (err) {
          console.warn('切换视频源时销毁旧 HLS 实例失败:', err);
        }
        delete previousVideo.hls;
      }
      if (switchingEpisode) {
        transition.attached = true;
        // Artplayer.switchUrl 只在旧视频仍 playing 时续播；自然结束时必须显式表达续播意图。
        artPlayerRef.current.url = videoUrl;
      } else {
        artPlayerRef.current.switch = videoUrl;
      }
      artPlayerRef.current.title = `${videoTitle} - ${playerEpisodeLabel}`;
      artPlayerRef.current.poster = videoCover;
      if (artPlayerRef.current?.video) {
        const exposedVideoUrl =
          isNetdiskNativeHlsActive(currentSourceRef.current)
            ? videoUrl
            : isHarmonyOS && harmonyHlsPlaybackMode === 'native'
              ? buildNativeHlsPlaybackUrl(videoUrl)
              : videoUrl;
        ensureVideoSource(
          artPlayerRef.current.video as HTMLVideoElement,
          exposedVideoUrl
        );
      }
      return;
    }

    if (switchingEpisode) transition.attached = true;
    restoringPlaybackRateRef.current = true;
    // 首次创建或播放模式变更时重建。
    const container = artRef.current;
    let cancelled = false;
    const isStale = () => cancelled || artRef.current !== container ||
      resolvedVideoKey !== lastVideoRequestKeyRef.current;
    const initPlayer = async () => {
      try {
        if (isStale()) return;
        if (artPlayerRef.current) cleanupPlayer();

        // WebKit needs a turn to release the old media element.
        await new Promise(resolve => setTimeout(resolve, 100));
        if (isStale()) return;

        // 再次确保容器为空
        if (artRef.current) {
          artRef.current.innerHTML = '';
        }

        // 兜底：清理残留到 body 的网页全屏播放器元素，避免盖住新播放器（黑屏只有声音）
        if (typeof document !== 'undefined') {
          document
            .querySelectorAll<HTMLDivElement>('body > .art-fullscreen-web')
            .forEach((el) => el.remove());
        }

        // 动态导入播放器库
        const [ArtplayerModule, HlsModule, DanmukuPlugin, AutoThumbnailPlugin] = await Promise.all([
          import('artplayer'),
          import('hls.js'),
          import('artplayer-plugin-danmuku'),
          import('@/lib/artplayer-plugin-auto-thumbnail'),
        ]);

        if (isStale()) return;
        const Artplayer = ArtplayerModule.default;
        const Hls = HlsModule.default;
        const artplayerPluginDanmuku = DanmukuPlugin.default as any;
        const artplayerPluginAutoThumbnail = AutoThumbnailPlugin.default as any;
        const playerTimeouts = new Set<number>();
        const clearTrackedTimeout = (timeoutId: number | null) => {
          if (timeoutId == null) {
            return;
          }

          window.clearTimeout(timeoutId);
          playerTimeouts.delete(timeoutId);
        };
        const schedulePlayerTimeout = (callback: () => void, delay: number) => {
          const timeoutId = window.setTimeout(() => {
            playerTimeouts.delete(timeoutId);
            callback();
          }, delay);
          playerTimeouts.add(timeoutId);
          return timeoutId;
        };
        const clearPlayerTimeouts = () => {
          playerTimeouts.forEach((timeoutId) => {
            window.clearTimeout(timeoutId);
          });
          playerTimeouts.clear();
        };

        const syncPlaybackPitch = () => {
          if (!isWebkit || !artPlayerRef.current?.video) {
            return;
          }

          const video = artPlayerRef.current.video as HTMLVideoElement & {
            webkitPreservesPitch?: boolean;
          };
          const shouldPreservePitch = true;

          if ('preservesPitch' in video) {
            video.preservesPitch = shouldPreservePitch;
          }
          if ('webkitPreservesPitch' in video) {
            video.webkitPreservesPitch = shouldPreservePitch;
          }
        };

        const shouldRescueWebkitHls = (
          video: HTMLVideoElement & {
            hls?: {
              detachMedia?: () => void;
              attachMedia?: (video: HTMLVideoElement) => void;
              startLoad?: (startPosition?: number) => void;
              bufferController?: {
                mediaSource?: {
                  readyState?: string;
                };
              };
            };
          }
        ) => {
          const hls = video.hls;
          if (!hls) {
            return false;
          }

          let hasBufferedData = false;
          try {
            hasBufferedData = video.buffered.length > 0;
          } catch {
            hasBufferedData = false;
          }

          if (video.readyState > 0 || hasBufferedData) {
            return false;
          }

          const currentSrc = video.currentSrc || video.src || '';
          const mediaSourceState = hls.bufferController?.mediaSource?.readyState || '';
          const usingBlobMsePath = currentSrc.startsWith('blob:') && mediaSourceState !== 'closed';

          return !usingBlobMsePath;
        };

        const rescueWebkitHlsBootstrap = (
          reason: string,
          retryDelays: number[] = [1500, 3500, 6000]
        ) => {
          if (!isWebkit || !artPlayerRef.current?.video) {
            return;
          }

          const video = artPlayerRef.current.video as HTMLVideoElement & {
            hls?: {
              detachMedia?: () => void;
              attachMedia?: (video: HTMLVideoElement) => void;
              startLoad?: (startPosition?: number) => void;
            };
          };

          const rescueKey = lastVideoRequestKeyRef.current;
          retryDelays.forEach((delay) => {
            schedulePlayerTimeout(() => {
              if (lastVideoRequestKeyRef.current !== rescueKey || artPlayerRef.current?.video !== video) {
                return;
              }

              const hls = video.hls;
              if (!shouldRescueWebkitHls(video)) {
                return;
              }

              console.warn(
                `[HLS] Safari bootstrap rescue triggered (${reason}, ${delay}ms)`
              );

              try {
                hls.detachMedia?.();
                hls.attachMedia?.(video);
                hls.startLoad?.(-1);
                video.play().catch((error) => {
                  console.warn('[HLS] Safari rescue play failed:', error);
                });
              } catch (error) {
                console.warn('[HLS] Safari bootstrap rescue failed:', error);
              }
            }, delay);
          });
        };

        // 创建自定义 HLS loader（去广告逻辑见 lib/hls-ad-filter.client）
        const CustomHlsJsLoader = createAdFilteringHlsLoader(
          Hls,
          () => currentSourceRef.current,
          () => customAdFilterCodeRef.current
        );

        // 创建新的播放器实例
        Artplayer.PLAYBACK_RATE = PLAYBACK_RATE_OPTIONS;
        Artplayer.ASPECT_RATIO = ['default', '21:9', '16:9', '16:10', '4:3', '1:1', '9:16'];
        Artplayer.USE_RAF = true;

        // 获取当前集的字幕
        const currentSubtitles = (detailRef.current?.subtitles?.[currentEpisodeIndex] || []) as SourceSubtitleItem[];
        const defaultSubtitle = currentSubtitles[0];
        const shouldUseNativeInitialSubtitle = !!defaultSubtitle && !isCustomRendererSourceSubtitle(defaultSubtitle);
        const savedSubtitleSize = typeof window !== 'undefined' ? localStorage.getItem('subtitleSize') || '2em' : '2em';
        currentSubtitleLabelRef.current = defaultSubtitle?.label || '关闭';
        const isRoomMember = playSyncRef.current?.shouldDisableControls ?? false;

        const player = new Artplayer({
          container,
          url: videoUrl,
          ...(getVideoType(videoUrl) ? { type: getVideoType(videoUrl) } : {}),
          poster: videoCover,
          volume: 1,
          isLive: false,
          muted: false,
          autoplay: true,
          pip: true,
          autoSize: false,
          autoMini: false,
          screenshot: true,
          setting: true,
          loop: false,
          flip: true,
          // 观影室房员隐藏倍速设置，由房主同步控制
          playbackRate: !playSync.shouldDisableControls,
          aspectRatio: true,
          fullscreen: !isIOS,  // iOS 禁用原生全屏按钮，避免触发系统播放器
          fullscreenWeb: true,  // 保留网页全屏按钮（所有平台）
          ...(shouldUseNativeInitialSubtitle ? {
            subtitle: {
              url: defaultSubtitle!.url,
              type: 'vtt',
              style: {
                color: '#fff',
                fontSize: savedSubtitleSize,
              },
              encoding: 'utf-8',
            }
          } : {}),
          subtitleOffset: false,
          miniProgressBar: false,
          mutex: true,
          playsInline: true,
          autoPlayback: false,
          airplay: true,
          theme: '#22c55e',
          lang: 'zh-cn',
          hotkey: false,
          // 观影室房员禁用长按加速（会临时改变倍速）
          fastForward: !playSync.shouldDisableControls,
          autoOrientation: true,
          lock: true,
          ...(videoQualities.length > 0 ? {
            quality: videoQualities.map((q, index) => ({
              default: index === 0,
              html: q.name,
              url: q.url,
            })),
          } : {}),
          moreVideoAttr: {
            playsInline: true,
            'webkit-playsinline': 'true',
            referrerpolicy: 'no-referrer',
            // 私人影库/网盘直链：配合同级 moontvplus-extension 注入 ACAO，供 Anime4K 读帧。
            // 单文件直链（mediaType=file）与网盘挂载原生 HLS 也先乐观 CORS，
            // 无 ACAO 的 CDN 首次播放 error 时一次性回退 no-cors（见 error 处理器）。
            ...(needsPrivateSourceCrossOrigin(currentSourceRef.current) &&
            !mediaCorsFallbackRef.current
              ? { crossOrigin: 'anonymous' }
              : {}),
          } as any,
          // HLS 支持配置
          customType: {
            m3u8: function (video: HTMLVideoElement, url: string) {
              // Artplayer invokes custom types asynchronously, even after destroy.
              if (artPlayerRef.current?.video !== video) return;
              // 网盘挂载原生 HLS：直接把 m3u8 交给浏览器原生播放器（Edge/Safari），
              // 直连网盘 CDN，无需代理与去广告。此时 video 已乐观带上 crossOrigin
              // （配合扩展注入 ACAO 供 Anime4K 读帧）；无 ACAO 时首次播放 error
              // 会触发一次性 no-cors 回退，见 error 处理器。
              if (isNetdiskNativeHlsActive(currentSourceRef.current)) {
                if (video.hls) {
                  video.hls.destroy();
                  delete video.hls;
                }

                video.src = url;
                ensureVideoSource(video, url);
                video.load();
                return;
              }

              if (isHarmonyOS && harmonyHlsPlaybackMode === 'native') {
                if (video.hls) {
                  video.hls.destroy();
                  delete video.hls;
                }

                // 不 attach MediaSource，直接把 m3u8 交给 ArkWeb/浏览器原生播放器。
                // currentSrc 会保留实际播放地址，供浏览器内置投屏功能读取。
                const nativePlaybackUrl = buildNativeHlsPlaybackUrl(url);
                video.src = nativePlaybackUrl;
                ensureVideoSource(video, nativePlaybackUrl);
                video.load();
                return;
              }

              if (!Hls) {
                console.error('HLS.js 未加载');
                return;
              }

              if (video.hls) {
                video.hls.destroy();
              }

              const shouldUseCustomLoader = blockAdEnabledRef.current;
              if (isTVBoxBridgeSource(currentSourceRef.current) && supportsNativeHls && !Hls.isSupported()) {
                delete video.hls;
                if (shouldUseCustomLoader && isBridgeStream(url)) {
                  const playback = bridgePlayback.current;
                  if (!playback || playback.url !== url) return;
                  nativeBridgeRequest.current?.abort();
                  const controller = new AbortController();
                  nativeBridgeRequest.current = controller;
                  const { signal } = controller;
                  const isCurrent = () => !signal.aborted &&
                    bridgePlayback.current?.seq === playback.seq &&
                    artPlayerRef.current?.video === video;
                  const attach = (target: string) => {
                    if (!isCurrent()) return;
                    video.src = target;
                    ensureVideoSource(video, target);
                    video.load();
                  };
                  void filteredBridgeVod(url, currentSourceRef.current, customAdFilterCodeRef.current, signal)
                    .then(target => {
                      if (!isCurrent()) return;
                      if (target !== url) {
                        // Some native players reject data playlists. Retry the bridge once.
                        video.addEventListener('error', event => {
                          if (!isCurrent() || video.src !== target) return;
                          event.stopImmediatePropagation();
                          const position = video.currentTime;
                          if (Number.isFinite(position) && position > 0) {
                            resumeTimeRef.current ??= position;
                          }
                          attach(url);
                        }, { capture: true, once: true, signal });
                      }
                      attach(target);
                    });
                  return;
                }
                const nativeUrl = buildNativeHlsPlaybackUrl(url, currentSourceRef.current, shouldUseCustomLoader);
                video.src = nativeUrl;
                ensureVideoSource(video, nativeUrl);
                video.load();
                return;
              }

              // 从localStorage读取缓冲策略
              const bufferStrategy = typeof window !== 'undefined'
                ? localStorage.getItem('bufferStrategy') || 'medium'
                : 'medium';

              // 根据缓冲策略配置不同的缓冲参数
              const getBufferConfig = (strategy: string) => {
                switch (strategy) {
                  case 'low':
                    return {
                      maxBufferLength: 15,
                      backBufferLength: 15,
                      maxBufferSize: 30 * 1000 * 1000, // ~30MB
                    };
                  case 'medium':
                    return {
                      maxBufferLength: 30,
                      backBufferLength: 30,
                      maxBufferSize: 60 * 1000 * 1000, // ~60MB
                    };
                  case 'high':
                    return {
                      maxBufferLength: 60,
                      backBufferLength: 40,
                      maxBufferSize: 120 * 1000 * 1000, // ~120MB
                    };
                  case 'ultra':
                    return {
                      maxBufferLength: 120,
                      backBufferLength: 60,
                      maxBufferSize: 240 * 1000 * 1000, // ~240MB
                    };
                  default:
                    return {
                      maxBufferLength: 30,
                      backBufferLength: 30,
                      maxBufferSize: 60 * 1000 * 1000,
                    };
                }
              };

              const bufferConfig = getBufferConfig(bufferStrategy);

              // 选择合适的 Loader
              let loaderClass;
              if (shouldUseCustomLoader) {
                // 使用自定义广告过滤 Loader
                loaderClass = CustomHlsJsLoader;
              } else {
                // 使用默认 Loader
                loaderClass = Hls.DefaultConfig.loader;
              }

              const hls = new Hls({
                debug: false, // 关闭日志
                enableWorker: true, // WebWorker 解码，降低主线程压力
                // 点播播放不需要 LL-HLS，小缓冲在 Safari 高倍速下更容易抖动。
                lowLatencyMode: false,
                autoStartLoad: true,

                /* 缓冲/内存相关 - 根据用户设置的缓冲策略动态调整 */
                maxBufferLength: bufferConfig.maxBufferLength, // 前向缓冲长度
                backBufferLength: bufferConfig.backBufferLength, // 已播放内容保留长度
                maxBufferSize: bufferConfig.maxBufferSize, // 最大缓冲大小

                /* 自定义loader */
                loader: loaderClass as any,
              });

              const kickStartHlsPlayback = () => {
                try {
                  hls.startLoad(-1);
                } catch (error) {
                  console.warn('[HLS] startLoad failed:', error);
                }

                if (!video.paused) {
                  video.play().catch((error) => {
                    console.warn('[HLS] play after attach failed:', error);
                  });
                }
              };

              hls.on(Hls.Events.MEDIA_ATTACHED, () => {
                kickStartHlsPlayback();
              });

              // 先暴露真实 m3u8 source，供浏览器的投屏/外部播放器在
              // hls.js 将 video.currentSrc 切换为 blob: URL 前完成识别。
              hls.on(Hls.Events.FRAG_LOADED, (_event, data) => {
                if (video.hls === hls) recordPlayingFragment(hls, data);
              });
              video.hls = hls;
              ensureVideoSource(video, url);
              hls.loadSource(url);
              hls.attachMedia(video);

              if (isWebkit) {
                schedulePlayerTimeout(() => {
                  if (video.hls !== hls || !shouldRescueWebkitHls(video)) {
                    return;
                  }

                  console.warn('[HLS] Safari attach watchdog triggered, forcing reattach');
                  try {
                    hls.detachMedia();
                    hls.attachMedia(video);
                    kickStartHlsPlayback();
                  } catch (error) {
                    console.warn('[HLS] Safari attach reattach failed:', error);
                  }
                }, 3000);
              }

              // 额外确保 iOS 内联播放属性（防止全屏时使用系统播放器）
              video.setAttribute('playsinline', 'true');
              video.setAttribute('webkit-playsinline', 'true');
              (video as any).playsInline = true;
              (video as any).webkitPlaysInline = true;

              // 监听Manifest加载完成事件，启动xiaoya链接定时刷新
              hls.on(Hls.Events.MANIFEST_PARSED, () => {
                if (video.hls !== hls || artPlayerRef.current?.video !== video) return;
                console.log('[HLS] Manifest解析完成');

                const player = artPlayerRef.current;
                if (video.paused && (player?.option.autoplay || player?.loading)) {
                  try {
                    Promise.resolve(player?.play?.()).catch((error) => {
                      console.warn('[HLS] play after manifest parsed failed:', error);
                    });
                  } catch (error) {
                    console.warn('[HLS] play after manifest parsed failed:', error);
                  }
                }

                // 兜底：若 updateVideoUrl 时尚未启定时器，在 manifest 解析后再启
                // xiaoya：仅 m3u8；openlist：refresh14m 即可（此回调本身已在 HLS 路径）
                if (
                  isInitialLoadRef.current &&
                  currentXiaoyaUrlRef.current &&
                  shouldStartLinkRefreshTimer(url)
                ) {
                  isInitialLoadRef.current = false;
                  startRefreshTimer(hls, video);
                }
              });

              hls.on(Hls.Events.ERROR, function (event: any, data: any) {
                console.error('HLS Error:', event, data);
                if (data.fatal) {
                  switch (data.type) {
                    case Hls.ErrorTypes.NETWORK_ERROR:
                      // 检查是否是 manifest 加载错误（通常是 403/404/CORS 错误）
                      if (data.details === 'manifestLoadError') {
                        console.log('Manifest 加载失败：可能是 403/404 或 CORS 错误');

                        const statusCode = data.response?.code || data.response?.status;

                        // 如果是403且是xiaoya源的m3u8，尝试自动刷新
                        if (statusCode === 403 && currentXiaoyaUrlRef.current) {
                          const isM3u8 = url.includes('.m3u8') || url.includes('m3u8');
                          if (isM3u8) {
                            console.log('[HLS错误] 检测到403，尝试刷新链接');
                            refreshXiaoyaUrl(hls, video, false);
                            return; // 不执行后续的错误处理
                          }
                        }

                        // 原有的错误处理逻辑
                        hls.destroy();
                        if (statusCode === 403) {
                          setVideoError('访问被拒绝 (403)');
                        } else if (statusCode === 404) {
                          setVideoError('视频不存在 (404)');
                        } else if (statusCode === 415) {
                          setVideoError('视频格式不兼容 (415)');
                        } else if (statusCode) {
                          setVideoError(`HTTP ${statusCode} 错误`);
                        } else {
                          // CORS 错误或其他网络错误
                          // 如果是直链直连模式（URL 不含代理前缀），记录原始 URL 以便用户一键启用代理
                          if (currentSourceRef.current === 'directplay' && !url.includes('/api/proxy-m3u8') && !url.includes('/api/proxy/vod/m3u8')) {
                            setCorsFailedUrl(url);
                          }
                          setVideoError('无法访问视频源（可能是跨域限制或访问被拒绝）');
                        }
                        return;
                      }
                      // 检查其他 HTTP 错误状态码
                      {
                        const statusCode = data.response?.code || data.response?.status;
                        if (statusCode && statusCode >= 400) {
                          console.log(`HTTP ${statusCode} 错误`);
                          hls.destroy();
                          setVideoError(`HTTP ${statusCode} 错误`);
                          return;
                        }
                      }
                      console.log('网络错误，尝试恢复...');
                      hls.startLoad();
                      break;
                    case Hls.ErrorTypes.MEDIA_ERROR:
                      console.log('媒体错误，尝试恢复...');
                      hls.recoverMediaError();
                      break;
                    default:
                      console.log('无法恢复的错误');
                      hls.destroy();
                      setVideoError('视频加载错误');
                      break;
                  }
                }
              });
            },
          },
          plugins: [
            ...(isPlaybackThumbnailDisabled()
              ? []
              : [
                  artplayerPluginAutoThumbnail({
                    width: 160,
                    number: 100,
                    scale: 1,
                  }),
                ]),
            artplayerPluginDanmuku({
              danmuku: [],
              speed: danmakuSettingsRef.current.speed,
              opacity: danmakuSettingsRef.current.opacity,
              fontSize: danmakuSettingsRef.current.fontSize,
              color: '#FFFFFF',
              mode: 0,
              margin: [danmakuSettingsRef.current.marginTop, danmakuSettingsRef.current.marginBottom],
              antiOverlap: true,
              synchronousPlayback: danmakuSettingsRef.current.synchronousPlayback,
              emitter: false,
              heatmap: false, // 禁用 artplayer 自带热力图，使用自定义热力图
              // 主题
              theme: 'dark',
              // 根据保存的显示状态设置初始可见性
              visible: danmakuDisplayStateRef.current,
              filter: (danmu: any) => {
                // 应用过滤规则
                const filterConfig = danmakuFilterConfigRef.current;
                if (filterConfig && filterConfig.rules.length > 0) {
                  for (const rule of filterConfig.rules) {
                    // 跳过未启用的规则
                    if (!rule.enabled) continue;

                    try {
                      if (rule.type === 'normal') {
                        // 普通模式：字符串包含匹配
                        if (danmu.text.includes(rule.keyword)) {
                          return false;
                        }
                      } else if (rule.type === 'regex') {
                        // 正则模式：正则表达式匹配
                        if (new RegExp(rule.keyword).test(danmu.text)) {
                          return false;
                        }
                      }
                    } catch (e) {
                      console.error('弹幕过滤规则错误:', e);
                    }
                  }
                }
                return true;
              },
            }),
          ],
          icons: {
            loading:
              '<img src="data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI1MCIgaGVpZ2h0PSI1MCIgdmlld0JveD0iMCAwIDUwIDUwIj48cGF0aCBkPSJNMjUuMjUxIDYuNDYxYy0xMC4zMTggMC0xOC42ODMgOC4zNjUtMTguNjgzIDE4LjY4M2g0LjA2OGMwLTguMDcgNi41NDUtMTQuNjE1IDE0LjYxNS0xNC42MTVWNi40NjF6IiBmaWxsPSIjMDA5Njg4Ij48YW5pbWF0ZVRyYW5zZm9ybSBhdHRyaWJ1dGVOYW1lPSJ0cmFuc2Zvcm0iIGF0dHJpYnV0ZVR5cGU9IlhNTCIgZHVyPSIxcyIgZnJvbT0iMCAyNSAyNSIgcmVwZWF0Q291bnQ9ImluZGVmaW5pdGUiIHRvPSIzNjAgMjUgMjUiIHR5cGU9InJvdGF0ZSIvPjwvcGF0aD48L3N2Zz4=">',
          },
          settings: [
            {
              name: 'auto-play-next',
              html: '自动连播',
              icon: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" style="fill: none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 15 3-3-3-3"/><path d="m8 15 3-3-3-3"/><circle cx="12" cy="12" r="10"/></svg>',
              switch: !isRoomMember && autoPlayNextRef.current,
              tooltip: isRoomMember ? '等待房主同步' : '',
              mounted(element) {
                element.setAttribute(
                  'aria-disabled',
                  String(playSyncRef.current?.shouldDisableControls ?? false)
                );
              },
              onSwitch() {
                if (playSyncRef.current?.shouldDisableControls) return false;

                const enabled = !autoPlayNextRef.current;
                autoPlayNextRef.current = enabled;
                try {
                  localStorage.setItem(
                    AUTO_PLAY_NEXT_STORAGE_KEY,
                    String(enabled)
                  );
                } catch {
                  // 无法写入本地设置时，本次切换仍然生效。
                }
                return enabled;
              },
            },
            {
              html: '去广告',
              icon: '<text x="50%" y="50%" font-size="20" font-weight="bold" text-anchor="middle" dominant-baseline="middle" fill="#ffffff">AD</text>',
              tooltip: blockAdEnabled ? '已开启' : '已关闭',
              onClick() {
                const newVal = !blockAdEnabled;
                try {
                  localStorage.setItem('enable_blockad', String(newVal));
                  if (artPlayerRef.current) {
                    resumeTimeRef.current = artPlayerRef.current.currentTime;
                    cleanupPlayer();
                  }
                  setBlockAdEnabled(newVal);
                } catch (_) {
                  // ignore
                }
                return newVal ? '当前开启' : '当前关闭';
              },
            },
            {
              html: '弹幕过滤',
              icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z" fill="#ffffff"/><path d="M8 12h8" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/></svg>',
              tooltip: '配置弹幕过滤规则',
              onClick() {
                // 如果播放器处于全屏状态，先退出全屏
                if (artPlayerRef.current && artPlayerRef.current.fullscreen) {
                  artPlayerRef.current.fullscreen = false;
                  // 延迟一下再显示弹窗，确保全屏退出动画完成
                  setTimeout(() => {
                    setShowDanmakuFilterSettings(true);
                  }, 300);
                } else {
                  setShowDanmakuFilterSettings(true);
                }
                return '打开设置';
              },
            },
            // 热力图开关（仅在未禁用时显示）
            ...(!danmakuHeatmapDisabledRef.current ? [{
              name: '弹幕热力',
              html: '弹幕热力',
              icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z" fill="#ffffff"/></svg>',
              switch: danmakuHeatmapEnabledRef.current,
              onSwitch: function (item: any) {
                const newVal = !item.switch;
                try {
                  localStorage.setItem('danmaku_heatmap_enabled', String(newVal));
                  setDanmakuHeatmapEnabled(newVal);
                  console.log('弹幕热力已', newVal ? '开启' : '关闭');
                } catch (err) {
                  console.error('切换弹幕热力失败:', err);
                }
                return newVal;
              },
            }] : []),
            {
              name: 'Anime4K超分',
              html: 'Anime4K超分',
              icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 2L2 7v10c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V7l-10-5zm0 18c-4 0-7-3-7-7V9l7-3.5L19 9v4c0 4-3 7-7 7z" fill="#ffffff"/><path d="M10 12l2 2 4-4" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
              ...(webGPUSupported ? {
                switch: anime4kEnabledRef.current,
                onSwitch: async function (item: any) {
                  const newVal = !item.switch;
                  await toggleAnime4K(newVal);
                  return newVal;
                },
              } : {
                tooltip: '环境不支持',
                onClick: function () {
                  return '环境不支持';
                },
              }),
            },
            ...(webGPUSupported ? [
              {
                name: '超分模式',
                html: '超分模式',
                selector: [
                  {
                    html: 'ModeA (快速)',
                    value: 'ModeA',
                    default: anime4kModeRef.current === 'ModeA',
                  },
                  {
                    html: 'ModeB (平衡)',
                    value: 'ModeB',
                    default: anime4kModeRef.current === 'ModeB',
                  },
                  {
                    html: 'ModeC (质量)',
                    value: 'ModeC',
                    default: anime4kModeRef.current === 'ModeC',
                  },
                  {
                    html: 'ModeAA (增强快速)',
                    value: 'ModeAA',
                    default: anime4kModeRef.current === 'ModeAA',
                  },
                  {
                    html: 'ModeBB (增强平衡)',
                    value: 'ModeBB',
                    default: anime4kModeRef.current === 'ModeBB',
                  },
                  {
                    html: 'ModeCA (最高质量)',
                    value: 'ModeCA',
                    default: anime4kModeRef.current === 'ModeCA',
                  },
                ],
                onSelect: async function (item: any) {
                  await changeAnime4KMode(item.value);
                  return item.html;
                },
              },
              {
                name: '超分倍数',
                html: '超分倍数',
                selector: [
                  {
                    html: '1.5x',
                    value: '1.5',
                    default: anime4kScaleRef.current === 1.5,
                  },
                  {
                    html: '2.0x',
                    value: '2.0',
                    default: anime4kScaleRef.current === 2.0,
                  },
                  {
                    html: '3.0x',
                    value: '3.0',
                    default: anime4kScaleRef.current === 3.0,
                  },
                  {
                    html: '4.0x',
                    value: '4.0',
                    default: anime4kScaleRef.current === 4.0,
                  },
                ],
                onSelect: async function (item: any) {
                  await changeAnime4KScale(parseFloat(item.value));
                  return item.html;
                },
              }
            ] : []),
            {
              name: '跳过片头片尾',
              html: '跳过片头片尾',
              switch: skipConfigRef.current.enable,
              onSwitch: function (item) {
                const newConfig = {
                  ...skipConfigRef.current,
                  enable: !item.switch,
                };
                handleSkipConfigChange(newConfig);
                return !item.switch;
              },
            },
            {
              name: '快捷快进配置',
              html: '快捷快进配置',
              icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 5v14" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/><path d="m16 17 5-5-5-5" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 12H9" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/></svg>',
              tooltip: `${formatQuickForwardDuration(quickForwardSecondsRef.current)}`,
              onClick: async function () {
                const player = artPlayerRef.current;
                if (player?.fullscreen) {
                  player.fullscreen = false;
                  await new Promise(resolve => setTimeout(resolve, 300));
                }

                const existingDialog = document.querySelector('.quick-forward-settings-dialog');
                existingDialog?.remove();

                const container = document.createElement('div');
                container.className = 'quick-forward-settings-dialog';
                container.style.cssText = `
                  position: fixed;
                  inset: 0;
                  z-index: 10000;
                  display: flex;
                  align-items: center;
                  justify-content: center;
                  padding: 16px;
                  background: rgba(0, 0, 0, 0.6);
                  backdrop-filter: blur(3px);
                `;
                container.innerHTML = `
                  <div role="dialog" aria-modal="true" style="width: min(360px, 100%); background: #1f2937; color: #fff; border: 1px solid rgba(255,255,255,.12); border-radius: 12px; padding: 20px; box-shadow: 0 16px 48px rgba(0,0,0,.45);">
                    <div style="font-size: 17px; font-weight: 600; margin-bottom: 8px;">快捷快进设置</div>
                    <div style="color: #9ca3af; font-size: 13px; line-height: 1.5; margin-bottom: 16px;">设置点击底部按钮或按 P 键时向前跳转的时间。</div>
                    <label for="quick-forward-input" style="display: block; color: #d1d5db; font-size: 13px; margin-bottom: 6px;">快进时长（秒）</label>
                    <input id="quick-forward-input" type="number" min="1" step="1" value="${quickForwardSecondsRef.current}" style="box-sizing: border-box; width: 100%; height: 40px; padding: 0 10px; border: 1px solid #4b5563; border-radius: 6px; background: #111827; color: #fff; font-size: 14px; outline: none;" />
                    <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px;">
                      <button type="button" data-action="cancel" style="height: 36px; padding: 0 14px; border: 0; border-radius: 6px; background: #374151; color: #fff; cursor: pointer;">取消</button>
                      <button type="button" data-action="confirm" style="height: 36px; padding: 0 14px; border: 0; border-radius: 6px; background: #0d9488; color: #fff; cursor: pointer;">保存</button>
                    </div>
                  </div>
                `;
                document.body.appendChild(container);

                const input = container.querySelector('#quick-forward-input') as HTMLInputElement;
                const cancelButton = container.querySelector('[data-action="cancel"]');
                const confirmButton = container.querySelector('[data-action="confirm"]');
                const cleanup = () => container.remove();
                const save = () => {
                  const normalizedSeconds = normalizeStoredSeconds(Number(input.value));
                  if (normalizedSeconds === null) {
                    input.focus();
                    if (artPlayerRef.current) {
                      artPlayerRef.current.notice.show = '请输入大于 0 的有效秒数';
                    }
                    return;
                  }

                  setQuickForwardSeconds(normalizedSeconds);
                  quickForwardSecondsRef.current = normalizedSeconds;
                  localStorage.setItem(QUICK_FORWARD_STORAGE_KEY, String(normalizedSeconds));
                  if (artPlayerRef.current) {
                    artPlayerRef.current.notice.show = `快捷快进已设置为${formatQuickForwardDuration(normalizedSeconds)}`;
                  }
                  cleanup();
                };

                cancelButton?.addEventListener('click', cleanup);
                confirmButton?.addEventListener('click', save);
                container.addEventListener('click', (event) => {
                  if (event.target === container) cleanup();
                });
                input.addEventListener('keydown', (event) => {
                  if (event.key === 'Enter') save();
                  if (event.key === 'Escape') cleanup();
                });
                input.focus();
                input.select();
                return '打开设置';
              },
            },
            {
              name: '快进/倒退时间',
              html: '快进/倒退时间',
              icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="m4 12 6-6v12l-6-6Z" fill="#ffffff"/><path d="m20 12-6-6v12l6-6Z" fill="#ffffff"/></svg>',
              tooltip: `${formatQuickForwardDuration(seekStepSecondsRef.current)}`,
              onClick: async function () {
                const player = artPlayerRef.current;
                if (player?.fullscreen) {
                  player.fullscreen = false;
                  await new Promise(resolve => setTimeout(resolve, 300));
                }

                const existingDialog = document.querySelector('.seek-step-settings-dialog');
                existingDialog?.remove();

                const container = document.createElement('div');
                container.className = 'seek-step-settings-dialog';
                container.style.cssText = `
                  position: fixed;
                  inset: 0;
                  z-index: 10000;
                  display: flex;
                  align-items: center;
                  justify-content: center;
                  padding: 16px;
                  background: rgba(0, 0, 0, 0.6);
                  backdrop-filter: blur(3px);
                `;
                container.innerHTML = `
                  <div role="dialog" aria-modal="true" style="width: min(360px, 100%); background: #1f2937; color: #fff; border: 1px solid rgba(255,255,255,.12); border-radius: 12px; padding: 20px; box-shadow: 0 16px 48px rgba(0,0,0,.45);">
                    <div style="font-size: 17px; font-weight: 600; margin-bottom: 8px;">快进/倒退时间</div>
                    <div style="color: #9ca3af; font-size: 13px; line-height: 1.5; margin-bottom: 16px;">设置左右方向键快进 / 快退的时间。</div>
                    <label for="seek-step-input" style="display: block; color: #d1d5db; font-size: 13px; margin-bottom: 6px;">时长（秒）</label>
                    <input id="seek-step-input" type="number" min="1" step="1" value="${seekStepSecondsRef.current}" style="box-sizing: border-box; width: 100%; height: 40px; padding: 0 10px; border: 1px solid #4b5563; border-radius: 6px; background: #111827; color: #fff; font-size: 14px; outline: none;" />
                    <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px;">
                      <button type="button" data-action="cancel" style="height: 36px; padding: 0 14px; border: 0; border-radius: 6px; background: #374151; color: #fff; cursor: pointer;">取消</button>
                      <button type="button" data-action="confirm" style="height: 36px; padding: 0 14px; border: 0; border-radius: 6px; background: #0d9488; color: #fff; cursor: pointer;">保存</button>
                    </div>
                  </div>
                `;
                document.body.appendChild(container);

                const input = container.querySelector('#seek-step-input') as HTMLInputElement;
                const cancelButton = container.querySelector('[data-action="cancel"]');
                const confirmButton = container.querySelector('[data-action="confirm"]');
                const cleanup = () => container.remove();
                const save = () => {
                  const normalizedSeconds = normalizeStoredSeconds(Number(input.value));
                  if (normalizedSeconds === null) {
                    input.focus();
                    if (artPlayerRef.current) {
                      artPlayerRef.current.notice.show = '请输入大于 0 的有效秒数';
                    }
                    return;
                  }

                  setSeekStepSeconds(normalizedSeconds);
                  seekStepSecondsRef.current = normalizedSeconds;
                  localStorage.setItem(SEEK_STEP_STORAGE_KEY, String(normalizedSeconds));
                  if (artPlayerRef.current) {
                    artPlayerRef.current.notice.show = `快进/倒退时间已设为${formatQuickForwardDuration(normalizedSeconds)}`;
                  }
                  cleanup();
                };

                cancelButton?.addEventListener('click', cleanup);
                confirmButton?.addEventListener('click', save);
                container.addEventListener('click', (event) => {
                  if (event.target === container) cleanup();
                });
                input.addEventListener('keydown', (event) => {
                  if (event.key === 'Enter') save();
                  if (event.key === 'Escape') cleanup();
                });
                input.focus();
                input.select();
                return '打开设置';
              },
            },
            {
              name: '跳过配置',
              html: '跳过配置',
              icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="5" cy="12" r="2" fill="#ffffff"/><path d="M9 12L15 12" stroke="#ffffff" stroke-width="2"/><circle cx="19" cy="12" r="2" fill="#ffffff"/></svg>',
              tooltip:
                skipConfigRef.current.intro_time === 0 && skipConfigRef.current.outro_time === 0
                  ? '设置跳过配置'
                  : `片头: ${formatTime(skipConfigRef.current.intro_time)} | 片尾: ${formatTime(Math.abs(skipConfigRef.current.outro_time))}`,
              onClick: async function () {
                const player = artPlayerRef.current;
                if (player) {
                  // 如果处于全屏状态，先退出全屏
                  if (player.fullscreen) {
                    player.fullscreen = false;
                    // 等待全屏退出动画完成
                    await new Promise(resolve => setTimeout(resolve, 300));
                  }

                  // 使用 ArtPlayer 的 prompt 功能创建输入弹窗
                  const currentIntro = skipConfigRef.current.intro_time || 0;
                  const currentOutro = Math.abs(skipConfigRef.current.outro_time) || 0;

                  // 创建一个自定义的提示框
                  const container = document.createElement('div');
                  container.style.cssText = `
                  position: fixed;
                  top: 50%;
                  left: 50%;
                  transform: translate(-50%, -50%);
                  background: rgba(0, 0, 0, 0.9);
                  padding: 20px;
                  border-radius: 8px;
                  z-index: 9999;
                  min-width: 300px;
                  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
                `;

                  container.innerHTML = `
                  <div style="color: white; margin-bottom: 15px; font-size: 16px; font-weight: bold; border-bottom: 1px solid #444; padding-bottom: 10px;">
                    跳过配置
                  </div>
                  <div style="color: #aaa; font-size: 13px; margin-bottom: 15px; line-height: 1.5;">
                    设置片头片尾跳过时间，到达时间自动跳过
                  </div>
                  <div style="margin-bottom: 10px;">
                    <label style="color: white; display: block; margin-bottom: 5px; font-size: 14px; font-weight: 500;">
                      片头时间 (秒)
                      <span style="color: #888; font-size: 12px; font-weight: normal; margin-left: 8px;">从视频开始跳过的时长</span>
                    </label>
                    <div style="display: flex; gap: 8px;">
                      <input id="intro-input" type="number" min="0" step="1" value="${currentIntro}" placeholder="如: 90"
                             style="flex: 1; padding: 8px; border-radius: 4px; border: 1px solid #444; background: #222; color: white; font-size: 14px;" />
                      <button id="set-intro-btn" style="padding: 8px 12px; border-radius: 4px; border: none; background: #007bff; color: white; cursor: pointer; font-size: 14px; white-space: nowrap;">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="vertical-align: middle; margin-right: 4px;">
                          <circle cx="12" cy="12" r="10" stroke="white" stroke-width="2"/>
                          <path d="M12 6v6l4 4" stroke="white" stroke-width="2" stroke-linecap="round"/>
                        </svg>
                        当前时间
                      </button>
                    </div>
                  </div>
                  <div style="margin-bottom: 15px;">
                    <label style="color: white; display: block; margin-bottom: 5px; font-size: 14px; font-weight: 500;">
                      片尾时间 (秒)
                      <span style="color: #888; font-size: 12px; font-weight: normal; margin-left: 8px;">从视频结尾向前跳过的时长</span>
                    </label>
                    <div style="display: flex; gap: 8px;">
                      <input id="outro-input" type="number" min="0" step="1" value="${currentOutro}" placeholder="如: 120"
                             style="flex: 1; padding: 8px; border-radius: 4px; border: 1px solid #444; background: #222; color: white; font-size: 14px;" />
                      <button id="set-outro-btn" style="padding: 8px 12px; border-radius: 4px; border: none; background: #007bff; color: white; cursor: pointer; font-size: 14px; white-space: nowrap;">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="vertical-align: middle; margin-right: 4px;">
                          <circle cx="12" cy="12" r="10" stroke="white" stroke-width="2"/>
                          <path d="M12 6v6l4 4" stroke="white" stroke-width="2" stroke-linecap="round"/>
                        </svg>
                        当前时间
                      </button>
                    </div>
                  </div>
                  <div style="background: rgba(0, 123, 255, 0.1); border-left: 3px solid #007bff; padding: 10px; margin-bottom: 15px; border-radius: 4px;">
                    <div style="color: #88c0ff; font-size: 12px; line-height: 1.6;">
                      <div style="margin-bottom: 4px;">💡 <strong>提示：</strong></div>
                      <div>• 点击"当前时间"可快速设置为播放位置</div>
                      <div>• 片头90秒表示跳过前1分30秒</div>
                      <div>• 片尾120秒表示跳过最后2分钟</div>
                    </div>
                  </div>
                  <div style="display: flex; gap: 10px; justify-content: flex-end; border-top: 1px solid #444; padding-top: 15px;">
                    <button id="cancel-btn" style="padding: 8px 16px; border-radius: 4px; border: none; background: #444; color: white; cursor: pointer; font-size: 14px; transition: background 0.2s;" onmouseover="this.style.background='#555'" onmouseout="this.style.background='#444'">取消</button>
                    <button id="clear-btn" style="padding: 8px 16px; border-radius: 4px; border: none; background: #d9534f; color: white; cursor: pointer; font-size: 14px; transition: background 0.2s;" onmouseover="this.style.background='#c9302c'" onmouseout="this.style.background='#d9534f'">清除</button>
                    <button id="confirm-btn" style="padding: 8px 16px; border-radius: 4px; border: none; background: #5cb85c; color: white; cursor: pointer; font-size: 14px; transition: background 0.2s;" onmouseover="this.style.background='#4cae4c'" onmouseout="this.style.background='#5cb85c'">确定</button>
                  </div>
                `;

                  document.body.appendChild(container);

                  const introInput = container.querySelector('#intro-input') as HTMLInputElement;
                  const outroInput = container.querySelector('#outro-input') as HTMLInputElement;
                  const setIntroBtn = container.querySelector('#set-intro-btn');
                  const setOutroBtn = container.querySelector('#set-outro-btn');
                  const cancelBtn = container.querySelector('#cancel-btn');
                  const clearBtn = container.querySelector('#clear-btn');
                  const confirmBtn = container.querySelector('#confirm-btn');

                  const cleanup = () => {
                    document.body.removeChild(container);
                  };

                  // 设置片头为当前时间
                  setIntroBtn?.addEventListener('click', () => {
                    const currentTime = player.currentTime || 0;
                    if (currentTime > 0) {
                      introInput.value = Math.floor(currentTime).toString();
                    }
                  });

                  // 设置片尾为当前时间到结束的时长
                  setOutroBtn?.addEventListener('click', () => {
                    if (player.duration && player.currentTime) {
                      const outroTime = player.duration - player.currentTime;
                      if (outroTime > 0) {
                        outroInput.value = Math.floor(outroTime).toString();
                      }
                    }
                  });

                  cancelBtn?.addEventListener('click', cleanup);

                  clearBtn?.addEventListener('click', () => {
                    handleSkipConfigChange({
                      enable: false,
                      intro_time: 0,
                      outro_time: 0,
                    });
                    cleanup();
                  });

                  confirmBtn?.addEventListener('click', () => {
                    const introTime = parseFloat(introInput.value) || 0;
                    const outroTime = parseFloat(outroInput.value) || 0;

                    const newConfig = {
                      ...skipConfigRef.current,
                      intro_time: introTime,
                      outro_time: outroTime > 0 ? -outroTime : 0,
                    };

                    handleSkipConfigChange(newConfig);
                    cleanup();
                  });

                  // 支持 Enter 键确认
                  const handleEnter = (e: KeyboardEvent) => {
                    if (e.key === 'Enter') {
                      confirmBtn?.dispatchEvent(new Event('click'));
                    } else if (e.key === 'Escape') {
                      cancelBtn?.dispatchEvent(new Event('click'));
                    }
                  };

                  introInput.addEventListener('keydown', handleEnter);
                  outroInput.addEventListener('keydown', handleEnter);
                }
                return '';
              },
            },
          ],
          // 控制栏配置
          controls: [
            {
              position: 'left',
              index: 40,
              html: `<i class="art-icon flex quick-forward-control"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 5v14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="m16 17 5-5-5-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 12H9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></i>`,
              tooltip: '快捷快进',
              mounted: ($el: HTMLElement) => {
                $el.classList.add('quick-forward-control-wrapper');
                if (!document.getElementById('quick-forward-control-style')) {
                  const style = document.createElement('style');
                  style.id = 'quick-forward-control-style';
                  style.textContent = `
                    @media (max-width: 767px) and (orientation: portrait) {
                      .quick-forward-control-wrapper {
                        display: none !important;
                      }
                    }
                  `;
                  document.head.appendChild(style);
                }
              },
              click: function () {
                seekQuickForward();
              },
            },
            {
              position: 'left',
              index: 13,
              html: '<i class="art-icon flex"><svg width="22" height="22" viewBox="0 0 22 22" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" fill="currentColor"/></svg></i>',
              tooltip: '播放下一集',
              click: function () {
                // 房员禁用下一集按钮
                if (playSync.shouldDisableControls) {
                  if (artPlayerRef.current) {
                    artPlayerRef.current.notice.show = '房员无法切换集数，请等待房主操作';
                  }
                  return;
                }
                handleNextEpisode();
              },
            },
            // iOS 设备上添加自定义全屏按钮（横屏和竖屏都显示）
            ...(isIOS ? [{
              position: 'right',
              index: 100,  // 大数字确保在设置按钮右边
              html: '<i class="art-icon ios-portrait-fullscreen"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z" fill="currentColor"/></svg></i>',
              tooltip: '全屏',
              style: {
                color: '#fff',
              },
              mounted: function ($el: HTMLElement) {
                // 添加 CSS 样式：横屏和竖屏都显示
                const style = document.createElement('style');
                style.textContent = `
                /* iOS 自定义全屏按钮在所有方向都显示 */
                .ios-portrait-fullscreen {
                  display: inline-flex !important;
                }
                /* iOS 全屏选择对话框样式（遵循项目统一风格） */
                .ios-fullscreen-dialog {
                  position: fixed;
                  top: 0;
                  left: 0;
                  right: 0;
                  bottom: 0;
                  background: rgba(0, 0, 0, 0.6);
                  backdrop-filter: blur(4px);
                  z-index: 1000;
                  display: flex;
                  align-items: center;
                  justify-content: center;
                  padding: 16px;
                }
                .ios-fullscreen-dialog-content {
                  background: white;
                  border-radius: 16px;
                  max-width: 480px;
                  width: 100%;
                  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
                  overflow: hidden;
                }
                .dark .ios-fullscreen-dialog-content {
                  background: rgb(31, 41, 55);
                }

                /* 标题栏 */
                .ios-fullscreen-dialog-header {
                  background: linear-gradient(135deg, #22c55e 0%, #16a34a 100%);
                  padding: 20px 24px;
                }
                .ios-fullscreen-dialog-title {
                  font-size: 20px;
                  font-weight: 700;
                  color: white;
                  display: flex;
                  align-items: center;
                  gap: 10px;
                  margin-bottom: 6px;
                }
                .ios-fullscreen-dialog-title svg {
                  stroke: white;
                }
                .ios-fullscreen-dialog-subtitle {
                  font-size: 14px;
                  color: rgba(255, 255, 255, 0.9);
                  margin: 0;
                }

                /* 选项列表 */
                .ios-fullscreen-dialog-options {
                  padding: 16px;
                  display: flex;
                  flex-direction: column;
                  gap: 12px;
                }
                .ios-fullscreen-option {
                  display: flex;
                  align-items: center;
                  gap: 16px;
                  padding: 16px;
                  background: rgb(249, 250, 251);
                  border: 2px solid transparent;
                  border-radius: 12px;
                  cursor: pointer;
                  transition: all 0.2s;
                  text-align: left;
                }
                .dark .ios-fullscreen-option {
                  background: rgba(55, 65, 81, 0.5);
                }
                .ios-fullscreen-option:hover {
                  background: rgb(243, 244, 246);
                  border-color: #22c55e;
                  box-shadow: 0 4px 12px rgba(34, 197, 94, 0.15);
                }
                .dark .ios-fullscreen-option:hover {
                  background: rgb(55, 65, 81);
                }
                .ios-fullscreen-option:active {
                  transform: scale(0.98);
                }

                /* 推荐选项 */
                .ios-fullscreen-option-recommended {
                  border-color: #22c55e;
                }

                /* 选项图标 */
                .ios-fullscreen-option-icon {
                  flex-shrink: 0;
                  width: 48px;
                  height: 48px;
                  display: flex;
                  align-items: center;
                  justify-content: center;
                  background: white;
                  border-radius: 10px;
                  color: #22c55e;
                }
                .dark .ios-fullscreen-option-icon {
                  background: rgb(31, 41, 55);
                }
                .ios-fullscreen-option-recommended .ios-fullscreen-option-icon {
                  background: #22c55e;
                  color: white;
                }

                /* 选项内容 */
                .ios-fullscreen-option-content {
                  flex: 1;
                }
                .ios-fullscreen-option-title {
                  font-size: 16px;
                  font-weight: 600;
                  color: rgb(17, 24, 39);
                  margin-bottom: 4px;
                  display: flex;
                  align-items: center;
                  gap: 8px;
                }
                .dark .ios-fullscreen-option-title {
                  color: white;
                }
                .ios-fullscreen-option-badge {
                  display: inline-block;
                  padding: 2px 8px;
                  background: #22c55e;
                  color: white;
                  font-size: 12px;
                  font-weight: 500;
                  border-radius: 4px;
                }
                .ios-fullscreen-option-desc {
                  font-size: 13px;
                  color: rgb(107, 114, 128);
                  line-height: 1.4;
                }
                .dark .ios-fullscreen-option-desc {
                  color: rgb(156, 163, 175);
                }

                /* 箭头图标 */
                .ios-fullscreen-option-arrow {
                  flex-shrink: 0;
                  color: rgb(209, 213, 219);
                  transition: transform 0.2s;
                }
                .dark .ios-fullscreen-option-arrow {
                  color: rgb(75, 85, 99);
                }
                .ios-fullscreen-option:hover .ios-fullscreen-option-arrow {
                  transform: translateX(4px);
                  color: #22c55e;
                }

                /* 底部提示 */
                .ios-fullscreen-dialog-footer {
                  padding: 16px 24px;
                  background: rgb(249, 250, 251);
                  border-top: 1px solid rgb(229, 231, 235);
                  display: flex;
                  align-items: flex-start;
                  gap: 10px;
                  font-size: 12px;
                  color: rgb(107, 114, 128);
                  line-height: 1.5;
                }
                .dark .ios-fullscreen-dialog-footer {
                  background: rgba(17, 24, 39, 0.5);
                  border-top-color: rgb(55, 65, 81);
                  color: rgb(156, 163, 175);
                }
                .ios-fullscreen-dialog-footer svg {
                  flex-shrink: 0;
                  margin-top: 2px;
                  stroke: currentColor;
                }
              `;
                document.head.appendChild(style);
              },
              click: function () {
                if (!artPlayerRef.current) return;

                // 检测是否在 PWA 模式下
                const isPWA = window.matchMedia('(display-mode: standalone)').matches ||
                  window.matchMedia('(display-mode: fullscreen)').matches ||
                  (window.navigator as any).standalone === true;

                // 检查是否已经在原生全屏状态
                const isInNativeFullscreen = !!(document.fullscreenElement || (document as any).webkitFullscreenElement);

                // 如果已经在原生全屏状态，退出原生全屏
                if (isInNativeFullscreen) {
                  const exitFullscreen = (document as any).exitFullscreen ||
                    (document as any).webkitExitFullscreen ||
                    (document as any).mozCancelFullScreen ||
                    (document as any).msExitFullscreen;
                  if (exitFullscreen) {
                    try {
                      const result = exitFullscreen.call(document);
                      if (result && typeof result.catch === 'function') {
                        result.catch((err: Error) => console.error('退出全屏失败:', err));
                      }
                    } catch (err) {
                      console.error('退出全屏失败:', err);
                    }
                  }
                  return;
                }

                // 如果已经在网页全屏状态，退出网页全屏
                if (artPlayerRef.current.fullscreenWeb) {
                  artPlayerRef.current.fullscreenWeb = false;
                  return;
                }

                // PWA 下自绘全屏：iPhone 上 requestFullscreen 对普通元素无效；
                // 原来这里调 $container.webkitEnterFullscreen() 是死代码（div 没这方法），
                // 恒为假 → 永远退化成 fullscreenWeb → 竖屏不转、画面缩在中间。
                if (isPWA) {
                  if (isImmersiveFullscreen()) {
                    exitImmersiveFullscreen();
                  } else {
                    enterImmersiveFullscreen();
                  }
                  return;
                }

                // 非 PWA 模式：创建对话框（使用项目统一风格）
                const dialog = document.createElement('div');
                dialog.className = 'ios-fullscreen-dialog';
                dialog.innerHTML = `
                <div class="ios-fullscreen-dialog-content">
                  <!-- 标题栏 -->
                  <div class="ios-fullscreen-dialog-header">
                    <h3 class="ios-fullscreen-dialog-title">
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                        <path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z" stroke="currentColor" stroke-width="2" fill="none"/>
                      </svg>
                      选择全屏模式
                    </h3>
                    <p class="ios-fullscreen-dialog-subtitle">
                      由于 iOS 系统限制，原生全屏会使用系统播放器，将无法显示弹幕及使用部分播放器功能。网页全屏可能无法完全占满屏幕，但可保留所有功能。
                    </p>
                  </div>

                  <!-- 选项列表 -->
                  <div class="ios-fullscreen-dialog-options">
                    <!-- 网页全屏选项 -->
                    <button class="ios-fullscreen-option ios-fullscreen-option-recommended" data-action="web">
                      <div class="ios-fullscreen-option-icon">
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                          <rect x="3" y="3" width="18" height="18" rx="2" stroke="currentColor" stroke-width="2"/>
                          <path d="M7 10h2v7H7zm4-3h2v10h-2zm4 6h2v4h-2z" fill="currentColor"/>
                        </svg>
                      </div>
                      <div class="ios-fullscreen-option-content">
                        <div class="ios-fullscreen-option-title">
                          网页全屏
                          <span class="ios-fullscreen-option-badge">推荐</span>
                        </div>
                        <div class="ios-fullscreen-option-desc">
                          保留弹幕、控制栏等所有功能
                        </div>
                      </div>
                      <svg class="ios-fullscreen-option-arrow" width="20" height="20" viewBox="0 0 24 24" fill="none">
                        <path d="M9 5l7 7-7 7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                      </svg>
                    </button>

                    <!-- 原生全屏选项 -->
                    <button class="ios-fullscreen-option" data-action="native">
                      <div class="ios-fullscreen-option-icon">
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                          <path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z" stroke="currentColor" stroke-width="2"/>
                        </svg>
                      </div>
                      <div class="ios-fullscreen-option-content">
                        <div class="ios-fullscreen-option-title">
                          原生全屏
                        </div>
                        <div class="ios-fullscreen-option-desc">
                          使用系统播放器，部分功能不可用
                        </div>
                      </div>
                      <svg class="ios-fullscreen-option-arrow" width="20" height="20" viewBox="0 0 24 24" fill="none">
                        <path d="M9 5l7 7-7 7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                      </svg>
                    </button>
                  </div>

                  <!-- 底部提示 -->
                  <div class="ios-fullscreen-dialog-footer">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                      <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2"/>
                      <path d="M12 16v-4m0-4h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                    </svg>
                    <span>将网站添加到主屏幕（PWA）后，网页全屏可以完全全屏</span>
                  </div>
                </div>
              `;

                // 添加到页面
                document.body.appendChild(dialog);

                // 点击背景关闭
                dialog.addEventListener('click', (e) => {
                  if (e.target === dialog) {
                    document.body.removeChild(dialog);
                  }
                });

                // 按钮点击事件
                const buttons = dialog.querySelectorAll('.ios-fullscreen-option');
                buttons.forEach(button => {
                  button.addEventListener('click', () => {
                    const action = button.getAttribute('data-action');

                    if (action === 'web') {
                      // 网页全屏
                      if (artPlayerRef.current) {
                        artPlayerRef.current.fullscreenWeb = true;
                      }
                    } else if (action === 'native') {
                      // 原生全屏（尝试使用浏览器的全屏 API）
                      if (artPlayerRef.current && artPlayerRef.current.template.$video) {
                        const videoElement = artPlayerRef.current.template.$video;
                        if (videoElement.requestFullscreen) {
                          videoElement.requestFullscreen();
                        } else if ((videoElement as any).webkitEnterFullscreen) {
                          (videoElement as any).webkitEnterFullscreen();
                        }
                      }
                    }

                    // 关闭对话框
                    document.body.removeChild(dialog);
                  });
                });
              },
            }] : []),
          ],
        });

        artPlayerRef.current = player;
        // 首次创建沿用 Artplayer 加载的个人音量，重建时恢复当前会话的音量。
        if (lastVolumeRef.current !== null) {
          player.volume = lastVolumeRef.current;
        }
        lastVolumeRef.current = player.volume;

        player.on('aspectRatio', (ratio) => {
          videoAspectRatioRef.current = ratio;
          const canvas = anime4kRef.current?.canvas;
          if (canvas) syncAnime4KCanvasAspectRatio(player, canvas);
        });

        if (videoAspectRatioRef.current !== 'default') {
          player.aspectRatio = videoAspectRatioRef.current;
          player.notice.show = '';
        }

        // 选集面板展开或收起时，播放器会变宽或变窄，此时窗口尺寸不变。
        const aspectRatioResizeObserver = typeof ResizeObserver === 'undefined'
          ? null
          : new ResizeObserver(() => {
            if (player.aspectRatio !== 'default') player.emit('resize');
          });
        aspectRatioResizeObserver?.observe(player.template.$player);

        player.on('destroy', () => {
          aspectRatioResizeObserver?.disconnect();
          clearPlayerTimeouts();
        });

        artPlayerRef.current.on('flip', syncAnime4KCanvasFlip);

        // 监听播放器事件
        artPlayerRef.current.on('ready', async () => {
          setError(null);

          // 换集重建前处于网页全屏则恢复，避免用户换集时被踢出全屏
          if (restoreWebFullscreenOnReadyRef.current && artPlayerRef.current) {
            restoreWebFullscreenOnReadyRef.current = false;
            try {
              artPlayerRef.current.fullscreenWeb = true;
            } catch (err) {
              console.warn('恢复网页全屏失败:', err);
            }
          }

          rescueWebkitHlsBootstrap('player-ready');

          // 标记播放器已就绪，触发 usePlaySync 设置事件监听器
          setPlayerReady(true);
          console.log('[PlayPage] Player ready, triggering sync setup');

          // 应用进度条图标配置 - 尽早执行
          const applyProgressThumbConfig = () => {
            try {
              const config = (window as any).RUNTIME_CONFIG;

              if (!config || config.PROGRESS_THUMB_TYPE === 'default') {
                // 使用默认样式，移除自定义样式
                const oldStyle = document.getElementById('custom-progress-thumb-style');
                if (oldStyle) oldStyle.remove();
                return;
              }

              let thumbUrl = '';
              let thumbColor = '#22c55e'; // 默认绿色

              if (config.PROGRESS_THUMB_TYPE === 'preset' && config.PROGRESS_THUMB_PRESET_ID) {
                const presetConfig: Record<string, { url: string; color: string }> = {
                  renako: { url: '/icons/q/renako.png', color: '#ec4899' }, // 粉色
                  irena: { url: '/icons/q/irena.png', color: '#f8fafc' }, // 雪白色
                  emilia: { url: '/icons/q/emilia.png', color: '#f8fafc' }, // 雪白色
                };
                const preset = presetConfig[config.PROGRESS_THUMB_PRESET_ID];
                if (preset) {
                  thumbUrl = preset.url;
                  thumbColor = preset.color;
                }
              } else if (config.PROGRESS_THUMB_TYPE === 'custom' && config.PROGRESS_THUMB_CUSTOM_URL) {
                thumbUrl = config.PROGRESS_THUMB_CUSTOM_URL;
              }

              // 修改 ArtPlayer 的主题色
              if (artPlayerRef.current) {
                artPlayerRef.current.theme = thumbColor;
              }

              if (thumbUrl) {
                // 根据预设ID确定尺寸
                let width = '30px';
                let height = '30px';
                let marginLeft = '-15px';

                // renako 图标特殊处理（288x404比例，放大1.25倍）
                if (config.PROGRESS_THUMB_TYPE === 'preset' && config.PROGRESS_THUMB_PRESET_ID === 'renako') {
                  width = '26.875px'; // 21.5 * 1.25
                  height = '37.5px'; // 30 * 1.25
                  marginLeft = '-13.4375px'; // 10.75 * 1.25
                }

                // 动态设置背景图片
                const style = document.createElement('style');
                style.id = 'custom-progress-thumb-style';
                style.textContent = `
                /* 替换默认的进度条圆点为自定义图标 */
                .art-video-player .art-progress-indicator {
                  width: ${width} !important;
                  height: ${height} !important;
                  background-image: url('${thumbUrl}') !important;
                  background-size: contain !important;
                  background-repeat: no-repeat !important;
                  background-position: center !important;
                  background-color: transparent !important;
                  border-radius: 0 !important;
                  margin-left: ${marginLeft} !important;
                }
              `;

                // 移除旧样式
                const oldStyle = document.getElementById('custom-progress-thumb-style');
                if (oldStyle) oldStyle.remove();

                document.head.appendChild(style);
              }
            } catch (error) {
              console.error('[进度条图标] 应用配置失败:', error);
            }
          };

          applyProgressThumbConfig();

          // 添加字幕切换和本地字幕上传功能；ASS/SSA/PGS 需要播放器 ready 后挂载专用渲染器
          const readySubtitles = (detailRef.current?.subtitles?.[currentEpisodeIndexRef.current] || []) as SourceSubtitleItem[];
          const readyDefaultSubtitle = readySubtitles[0];
          if (readyDefaultSubtitle && isCustomRendererSourceSubtitle(readyDefaultSubtitle)) {
            void switchSourceSubtitle(readyDefaultSubtitle)
              .catch((error) => {
                console.warn('[Subtitle] 高级字幕自动加载失败:', error);
                if (artPlayerRef.current) {
                  artPlayerRef.current.subtitle.show = false;
                }
                currentSubtitleLabelRef.current = '关闭';
              })
              .finally(updateSubtitleSetting);
          } else {
            updateSubtitleSetting();
          }

          // 添加字幕大小设置
          if (artPlayerRef.current) {
            const savedSubtitleSize = typeof window !== 'undefined' ? localStorage.getItem('subtitleSize') || '2em' : '2em';
            const defaultOption = savedSubtitleSize === '1em' ? '小' : savedSubtitleSize === '3em' ? '大' : savedSubtitleSize === '4em' ? '超大' : '中';

            artPlayerRef.current.setting.add({
              html: '字幕大小',
              icon: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" style="fill: none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/></svg>',
              selector: [
                { html: '小', size: '1em' },
                { html: '中', size: '2em' },
                { html: '大', size: '3em' },
                { html: '超大', size: '4em' },
              ],
              onSelect: function (item: any) {
                if (artPlayerRef.current) {
                  artPlayerRef.current.subtitle.style({
                    fontSize: item.size,
                  });
                  // 保存到 localStorage
                  if (typeof window !== 'undefined') {
                    localStorage.setItem('subtitleSize', item.size);
                  }
                }
                return item.html;
              },
              default: defaultOption,
            });
          }

          // 控制截图按钮在小屏幕竖屏时隐藏
          const updateScreenshotVisibility = () => {
            const screenshotBtn = document.querySelector('.art-control-screenshot') as HTMLElement;
            if (screenshotBtn) {
              const isPortrait = window.innerHeight > window.innerWidth;
              const isSmallScreen = window.innerWidth < 768;
              screenshotBtn.style.display = (isPortrait && isSmallScreen) ? 'none' : '';
            }
          };
          updateScreenshotVisibility();
          window.addEventListener('resize', updateScreenshotVisibility);
          artPlayerRef.current.on('fullscreen', updateScreenshotVisibility);
          artPlayerRef.current.on('fullscreenWeb', updateScreenshotVisibility);

          // iOS 设备：动态调整弹幕设置面板位置，避免被遮挡
          if (isIOS && artPlayerRef.current) {
            // 使用 MutationObserver 监听弹幕设置面板的显示
            let isAdjusting = false; // 防止重复调整的标记
            const observer = new MutationObserver(() => {
              if (isAdjusting) return; // 如果正在调整，跳过

              const panel = document.querySelector('.apd-config-panel') as HTMLElement;
              if (panel && panel.style.display !== 'none') {
                // 获取当前的 left 值
                const currentLeft = parseInt(panel.style.left || '0', 10);

                // 如果 left 值异常小（iOS 上只有 -5px），调整为正常值（-246px，比标准位置再往左 100px）
                if (currentLeft > -50) {
                  isAdjusting = true; // 设置标记，防止重复触发
                  const adjustedLeft = -246;
                  panel.style.left = `${adjustedLeft}px`;
                  console.log('[iOS] 已调整弹幕设置面板位置: 从', currentLeft, '调整为', adjustedLeft);

                  // 延迟重置标记
                  setTimeout(() => {
                    isAdjusting = false;
                  }, 100);
                }
              }
            });

            // 监听整个播放器容器的 DOM 变化
            if (artRef.current) {
              observer.observe(artRef.current, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['style', 'class']
              });
            }

            // 清理函数
            artPlayerRef.current.on('destroy', () => {
              observer.disconnect();
            });
          }

          // iOS 设备：监听屏幕方向变化，自动调整全屏状态
          if (isIOS && artPlayerRef.current) {
            const handleOrientationChange = () => {
              if (!artPlayerRef.current) return;

              // 获取当前屏幕方向
              const isLandscape = window.matchMedia('(orientation: landscape)').matches;
              const isPortrait = window.matchMedia('(orientation: portrait)').matches;

              console.log('[iOS] 屏幕方向变化:', {
                isLandscape,
                isPortrait,
                fullscreenWeb: artPlayerRef.current.fullscreenWeb
              });

              // 如果在网页全屏状态下旋转到横屏，切换到正常全屏
              if (artPlayerRef.current.fullscreenWeb && isLandscape) {
                console.log('[iOS] 横屏模式：从网页全屏切换到正常全屏');
                // 先退出网页全屏
                artPlayerRef.current.fullscreenWeb = false;
                // 延迟一下再进入正常全屏，确保布局已更新
                setTimeout(() => {
                  if (artPlayerRef.current) {
                    artPlayerRef.current.fullscreenWeb = true;
                  }
                }, 100);
              }
            };

            // 监听屏幕方向变化
            window.addEventListener('orientationchange', handleOrientationChange);
            // 也监听 resize 事件（某些设备上更可靠）
            window.addEventListener('resize', handleOrientationChange);

            // 清理函数
            artPlayerRef.current.on('destroy', () => {
              window.removeEventListener('orientationchange', handleOrientationChange);
              window.removeEventListener('resize', handleOrientationChange);
            });
          }

          // 从 art.storage 读取弹幕设置并应用
          if (artPlayerRef.current) {
            const storedDanmakuSettings = artPlayerRef.current.storage.get('danmaku_settings');
            if (storedDanmakuSettings) {
              // 合并存储的设置到当前设置
              const mergedSettings = {
                ...danmakuSettingsRef.current,
                ...storedDanmakuSettings,
              };
              setDanmakuSettings(mergedSettings);
              saveDanmakuSettings(mergedSettings);
            }
          }

          // 保存弹幕插件引用
          if (artPlayerRef.current?.plugins?.artplayerPluginDanmuku) {
            danmakuPluginRef.current = artPlayerRef.current.plugins.artplayerPluginDanmuku;

            // 监听弹幕配置变化事件
            artPlayerRef.current.on('artplayerPluginDanmuku:config', () => {
              if (danmakuPluginRef.current?.option) {
                const newSettings = {
                  ...danmakuSettingsRef.current,
                  opacity: danmakuPluginRef.current.option.opacity || danmakuSettingsRef.current.opacity,
                  fontSize: danmakuPluginRef.current.option.fontSize || danmakuSettingsRef.current.fontSize,
                  speed: danmakuPluginRef.current.option.speed || danmakuSettingsRef.current.speed,
                  marginTop: (danmakuPluginRef.current.option.margin && danmakuPluginRef.current.option.margin[0]) ?? danmakuSettingsRef.current.marginTop,
                  marginBottom: (danmakuPluginRef.current.option.margin && danmakuPluginRef.current.option.margin[1]) ?? danmakuSettingsRef.current.marginBottom,
                };

                // 保存到 localStorage 和 art.storage
                setDanmakuSettings(newSettings);
                saveDanmakuSettings(newSettings);
                if (artPlayerRef.current?.storage) {
                  artPlayerRef.current.storage.set('danmaku_settings', newSettings);
                }

                console.log('弹幕设置已更新并保存:', newSettings);
              }
            });

            // 自动加载弹幕（与剧集切换共用同一入口，内部有并发去重与插件就绪重试，
            // 避免换集重建播放器后重复搜索导致选择弹窗弹出两次）
            const timeline = danmakuTimelineRef.current;
            if (timeline?.title === videoTitleRef.current &&
                timeline.episodeIndex === currentEpisodeIndexRef.current) {
              renderDanmakuTimeline(timeline.data);
            }
            await loadDanmakuForEpisode(currentEpisodeIndexRef.current);


            if (artPlayerRef.current) {
              // 监听弹幕显示/隐藏事件，保存开关状态到 localStorage
              artPlayerRef.current.on('artplayerPluginDanmuku:show', () => {
                danmakuDisplayStateRef.current = true;
                saveDanmakuDisplayState(true);
              });

              artPlayerRef.current.on('artplayerPluginDanmuku:hide', () => {
                danmakuDisplayStateRef.current = false;
                saveDanmakuDisplayState(false);
              });
            }

          }

          // 播放器就绪后，如果正在播放则请求 Wake Lock
          if (artPlayerRef.current && !artPlayerRef.current.paused) {
            requestWakeLock();
          }
        });

        // 监听播放状态变化，控制 Wake Lock
        artPlayerRef.current.on('play', () => {
          requestWakeLock();
        });

        artPlayerRef.current.on('pause', () => {
          releaseWakeLock();
          saveCurrentPlayProgress();
        });

        artPlayerRef.current.on('video:ended', () => {
          releaseWakeLock();
          void saveCurrentPlayProgress();
        });

        // 如果播放器初始化时已经在播放状态，则请求 Wake Lock
        if (artPlayerRef.current && !artPlayerRef.current.paused) {
          requestWakeLock();
        }

        artPlayerRef.current.on('video:volumechange', () => {
          lastVolumeRef.current = artPlayerRef.current.volume;
        });
        artPlayerRef.current.on('video:ratechange', () => {
          const currentRate = artPlayerRef.current.playbackRate;

          // 观影室同步来的倍速不写入个人偏好，退出房间后仍使用自己的倍速
          if (isRemoteRoomRateActive()) {
            syncPlaybackPitch();
            return;
          }

          const video = artPlayerRef.current.video as HTMLVideoElement;
          if (restoringPlaybackRateRef.current) return;
          lastPlaybackRateRef.current = currentRate;
          if (video.defaultPlaybackRate !== currentRate) {
            video.defaultPlaybackRate = currentRate;
          }
          persistPlaybackRate(currentRate);
          syncPlaybackPitch();
        });
        const playbackVideo = artPlayerRef.current.video;
        artPlayerRef.current.on('video:playing', () => {
          if (artPlayerRef.current?.video !== playbackVideo) return;
          setNeedsPlaybackGesture(false);
          if (pendingRecovery.current && !pendingRecovery.current.playing) {
            void saveCurrentPlayProgress(true);
          }
        });

        // 监听网页全屏事件，控制导航栏显示隐藏
        artPlayerRef.current.on('fullscreenWeb', (isFullscreen: boolean) => {
          console.log('网页全屏状态变化:', isFullscreen);
          setIsWebFullscreen(isFullscreen);
        });

        // 添加自定义热力图到播放器控制层
        if (!danmakuHeatmapDisabledRef.current) {
          artPlayerRef.current.controls.add({
            name: 'custom-heatmap',
            position: 'top',
            html: '<canvas id="custom-heatmap-canvas" style="width: 100%; height: 100%; display: block;"></canvas>',
            style: {
              position: 'absolute',
              bottom: '5px',
              left: '0',
              height: '60px',
              pointerEvents: 'none',
              zIndex: '30',
              display: danmakuHeatmapEnabledRef.current ? 'block' : 'none',
            },
            mounted: ($el: HTMLElement) => {
              const canvas = $el.querySelector('#custom-heatmap-canvas') as HTMLCanvasElement;
              if (!canvas) {
                return;
              }

              // 根据实际显示尺寸和设备像素比设置 canvas 分辨率
              const updateCanvasSize = () => {
                const rect = canvas.getBoundingClientRect();
                const dpr = window.devicePixelRatio || 1;
                const newWidth = Math.round(rect.width * dpr);
                const newHeight = Math.round(rect.height * dpr);

                // 只在尺寸真正改变时才更新，避免闪烁
                if (canvas.width !== newWidth || canvas.height !== newHeight) {
                  canvas.width = newWidth;
                  canvas.height = newHeight;
                  return true; // 返回 true 表示尺寸已更新
                }
                return false; // 返回 false 表示尺寸未变化
              };

              // 动态获取进度条的实际位置并调整热力图
              const adjustHeatmapPosition = () => {
                const progressBar = document.querySelector('.art-control-progress') as HTMLElement;

                if (!progressBar) {
                  return;
                }

                if (!$el.parentElement) {
                  return;
                }

                if (progressBar && $el.parentElement) {
                  const rect = progressBar.getBoundingClientRect();
                  const parentRect = $el.parentElement.getBoundingClientRect();

                  // 调整热力图位置以完全匹配进度条
                  $el.style.left = `${rect.left - parentRect.left}px`;
                  $el.style.bottom = `${parentRect.bottom - rect.bottom + 5}px`;
                  $el.style.width = `${rect.width}px`;

                  // 更新 canvas 分辨率
                  updateCanvasSize();
                }
              };

              // 初始调整
              setTimeout(adjustHeatmapPosition, 500);

              // 监听进度条尺寸变化
              const progressBar = document.querySelector('.art-control-progress') as HTMLElement;
              let progressResizeObserver: ResizeObserver | null = null;
              if (progressBar && typeof ResizeObserver !== 'undefined') {
                progressResizeObserver = new ResizeObserver(() => {
                  adjustHeatmapPosition();
                  // 进度条长度变化时也需要重新计算和绘制热力图
                  setTimeout(updateHeatmapData, 100);
                });
                progressResizeObserver.observe(progressBar);
              }

              // 监听全屏状态变化
              if (artPlayerRef.current) {
                artPlayerRef.current.on('fullscreen', () => {
                  setTimeout(adjustHeatmapPosition, 300);
                });

                artPlayerRef.current.on('fullscreenWeb', () => {
                  setTimeout(adjustHeatmapPosition, 300);
                });
              }

              // 监听窗口大小变化
              const resizeHandler = () => {
                adjustHeatmapPosition();
              };
              window.addEventListener('resize', resizeHandler);

              let heatmapData: number[] = [];
              let isHovering = false;
              let hoverTime = 0;
              let tooltipEl: HTMLElement | null = null;

              // 监听热力图开关状态变化
              let lastEnabled = localStorage.getItem('danmaku_heatmap_enabled') === 'true';
              const updateVisibility = () => {
                const enabled = localStorage.getItem('danmaku_heatmap_enabled') === 'true';

                // 只在状态真正改变时才更新 DOM
                if (enabled !== lastEnabled) {
                  $el.style.display = enabled ? 'block' : 'none';

                  // 如果从关闭变为打开，重新调整位置和尺寸
                  if (enabled) {
                    setTimeout(() => {
                      adjustHeatmapPosition();
                      drawHeatmap();
                    }, 50);
                  }

                  lastEnabled = enabled;
                }
              };

              // 定期检查开关状态
              const visibilityInterval = setInterval(updateVisibility, 500);

              // 计算热力图数据（按视频长度的5%分段，使热力图更平滑）
              const calculateHeatmapData = (danmakuList: any[], duration: number) => {
                if (!duration || duration <= 0 || danmakuList.length === 0) {
                  return [];
                }

                // 按视频长度的5%分段，最少20段
                const segments = Math.max(20, Math.ceil(duration * 0.05));
                const segmentDuration = duration / segments;
                const heatData = new Array(segments).fill(0);

                danmakuList.forEach((danmaku: any) => {
                  const segmentIndex = Math.floor(danmaku.time / segmentDuration);
                  if (segmentIndex >= 0 && segmentIndex < segments) {
                    heatData[segmentIndex]++;
                  }
                });

                const maxCount = Math.max(...heatData, 1);
                return heatData.map((count: number) => count / maxCount);
              };

              // 绘制热力图
              const drawHeatmap = () => {
                // 检查热力图是否启用（与初始状态逻辑保持一致）
                const storedValue = localStorage.getItem('danmaku_heatmap_enabled');
                const enabled = storedValue !== null ? storedValue === 'true' : true; // 默认开启
                if (!enabled) {
                  // 热力图已关闭，跳过绘制
                  return;
                }

                if (!artPlayerRef.current) {
                  return;
                }

                const ctx = canvas.getContext('2d');
                if (!ctx) {
                  return;
                }

                const dpr = window.devicePixelRatio || 1;
                const width = canvas.width / dpr;
                const height = canvas.height / dpr;

                ctx.save();
                ctx.scale(dpr, dpr);
                ctx.clearRect(0, 0, width, height);

                // 没有弹幕数据时，清空画布后直接返回，避免残留上一集的热力曲线
                if (heatmapData.length === 0) {
                  ctx.restore();
                  return;
                }

                const duration = artPlayerRef.current.duration || 0;
                const currentTime = artPlayerRef.current.currentTime || 0;

                const progressRatio = duration > 0 ? currentTime / duration : 0;
                const progressX = progressRatio * width;

                // 绘制未播放部分的曲线
                ctx.beginPath();
                ctx.moveTo(0, height);

                heatmapData.forEach((value: number, index: number) => {
                  const x = (index / heatmapData.length) * width;
                  const y = height - (value * height);

                  if (index === 0) {
                    ctx.lineTo(x, y);
                  } else {
                    // 使用二次贝塞尔曲线使线条平滑
                    const prevX = ((index - 1) / heatmapData.length) * width;
                    const prevY = height - (heatmapData[index - 1] * height);
                    const cpX = (prevX + x) / 2;
                    const cpY = (prevY + y) / 2;
                    ctx.quadraticCurveTo(prevX, prevY, cpX, cpY);
                    ctx.lineTo(x, y);
                  }
                });

                ctx.lineTo(width, height);
                ctx.closePath();
                ctx.fillStyle = 'rgba(128, 128, 128, 0.3)';
                ctx.fill();

                // 绘制已播放部分的曲线（深色）
                if (progressRatio > 0) {
                  ctx.save();
                  ctx.beginPath();
                  ctx.rect(0, 0, progressX, height);
                  ctx.clip();

                  ctx.beginPath();
                  ctx.moveTo(0, height);

                  heatmapData.forEach((value: number, index: number) => {
                    const x = (index / heatmapData.length) * width;
                    const y = height - (value * height);

                    if (index === 0) {
                      ctx.lineTo(x, y);
                    } else {
                      const prevX = ((index - 1) / heatmapData.length) * width;
                      const prevY = height - (heatmapData[index - 1] * height);
                      const cpX = (prevX + x) / 2;
                      const cpY = (prevY + y) / 2;
                      ctx.quadraticCurveTo(prevX, prevY, cpX, cpY);
                      ctx.lineTo(x, y);
                    }
                  });

                  ctx.lineTo(width, height);
                  ctx.closePath();
                  ctx.fillStyle = 'rgba(128, 128, 128, 0.6)';
                  ctx.fill();

                  ctx.restore();
                }

                ctx.restore();
              };

              // 格式化时间
              const formatTime = (seconds: number): string => {
                const h = Math.floor(seconds / 3600);
                const m = Math.floor((seconds % 3600) / 60);
                const s = Math.floor(seconds % 60);

                if (h > 0) {
                  return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
                }
                return `${m}:${s.toString().padStart(2, '0')}`;
              };

              // 获取弹幕密度
              const getDensity = (time: number): string => {
                if (heatmapData.length === 0 || !artPlayerRef.current) return '';
                const duration = artPlayerRef.current.duration || 0;
                if (duration <= 0) return '';

                // 按视频长度的5%分段
                const segments = Math.max(20, Math.ceil(duration * 0.05));
                const segmentDuration = duration / segments;
                const segmentIndex = Math.floor(time / segmentDuration);

                if (segmentIndex >= 0 && segmentIndex < heatmapData.length) {
                  const density = heatmapData[segmentIndex];
                  if (density < 0.2) return '低';
                  if (density < 0.5) return '中';
                  if (density < 0.8) return '高';
                  return '极高';
                }
                return '';
              };

              // 鼠标移动事件
              canvas.addEventListener('mousemove', (e: MouseEvent) => {
                if (!artPlayerRef.current) return;

                const rect = canvas.getBoundingClientRect();
                const x = e.clientX - rect.left;
                const percentage = x / rect.width;
                const duration = artPlayerRef.current.duration || 0;
                hoverTime = percentage * duration;
                isHovering = true;

                // 创建或更新提示框
                if (!tooltipEl) {
                  tooltipEl = document.createElement('div');
                  tooltipEl.style.cssText = `
                  position: absolute;
                  bottom: 100%;
                  transform: translateX(-50%);
                  margin-bottom: 8px;
                  padding: 4px 8px;
                  background: rgba(0, 0, 0, 0.8);
                  color: white;
                  font-size: 12px;
                  border-radius: 4px;
                  white-space: nowrap;
                  pointer-events: none;
                  z-index: 30;
                `;
                  $el.appendChild(tooltipEl);
                }

                tooltipEl.textContent = `${formatTime(hoverTime)} - 弹幕密度: ${getDensity(hoverTime)}`;
                tooltipEl.style.left = `${percentage * 100}%`;
                tooltipEl.style.display = 'block';
              });

              // 鼠标离开事件
              canvas.addEventListener('mouseleave', () => {
                isHovering = false;
                if (tooltipEl) {
                  tooltipEl.style.display = 'none';
                }
              });

              // 点击跳转
              canvas.addEventListener('click', (e: MouseEvent) => {
                if (!artPlayerRef.current) return;

                const rect = canvas.getBoundingClientRect();
                const x = e.clientX - rect.left;
                const percentage = x / rect.width;
                const duration = artPlayerRef.current.duration || 0;
                const time = percentage * duration;

                artPlayerRef.current.currentTime = time;
              });

              // 监听时间更新
              artPlayerRef.current.on('video:timeupdate', drawHeatmap);

              // 监听弹幕数据更新
              const updateHeatmapData = () => {
                if (!artPlayerRef.current) {
                  return;
                }

                if (!danmakuPluginRef.current) {
                  return;
                }

                const duration = artPlayerRef.current.duration || 0;

                // 直接从弹幕插件获取弹幕数据
                const danmakuList = danmakuPluginRef.current.option?.danmuku || [];

                if (danmakuList.length > 0 && duration > 0) {
                  heatmapData = calculateHeatmapData(danmakuList, duration);
                } else {
                  // 无弹幕（换集后下一集无弹幕/加载失败）时清空热力图数据，避免残留上一集曲线
                  heatmapData = [];
                }
                // 立即绘制热力图（无数据时会清空画布）
                drawHeatmap();
                // 强制再次绘制，确保显示
                setTimeout(drawHeatmap, 100);
              };

              artPlayerRef.current.on('video:loadedmetadata', updateHeatmapData);

              // 监听弹幕加载完成事件
              artPlayerRef.current.on('danmaku:loaded', () => {
                updateHeatmapData();
              });

              // 监听弹幕插件的配置变化
              if (danmakuPluginRef.current) {
                const originalConfig = danmakuPluginRef.current.config;
                danmakuPluginRef.current.config = function (...args: any[]) {
                  const result = originalConfig.apply(this, args);
                  setTimeout(updateHeatmapData, 100);
                  return result;
                };
              }

              // 使用轮询机制等待弹幕插件准备好（替代固定延迟）
              let pollAttempts = 0;
              const maxPollAttempts = 120; // 最多尝试 120 次（60 秒）
              const pollInterval = 500; // 每 500ms 检查一次

              const pollForDanmakuPlugin = () => {
                const pluginDanmuku = danmakuPluginRef.current?.option?.danmuku;
                if (
                  danmakuPluginRef.current &&
                  Array.isArray(pluginDanmuku) &&
                  pluginDanmuku.length > 0
                ) {
                  // 弹幕插件已准备好且有真实数据
                  updateHeatmapData();
                  return; // 成功，停止轮询
                }

                pollAttempts++;
                if (pollAttempts < maxPollAttempts) {
                  // 继续轮询
                  setTimeout(pollForDanmakuPlugin, pollInterval);
                }
              };

              // 开始轮询
              setTimeout(pollForDanmakuPlugin, 500);

              // 清理
              return () => {
                clearInterval(visibilityInterval);
                window.removeEventListener('resize', resizeHandler);
                if (progressResizeObserver) {
                  progressResizeObserver.disconnect();
                }
                if (tooltipEl && tooltipEl.parentNode) {
                  tooltipEl.parentNode.removeChild(tooltipEl);
                }
              };
            },
          });
        }

        // 添加全屏快进快退按钮
        artPlayerRef.current.layers.add({
          name: 'seek-buttons',
          html: `
          <div class="seek-buttons-container" style="display: none;">
            <button class="seek-button seek-backward" style="position: fixed; left: 20px; top: 40%; transform: translateY(-50%); width: 48px; height: 48px; background: rgba(0,0,0,0.7); border: none; border-radius: 50%; display: flex; align-items: center; justify-content: center; cursor: pointer; z-index: 9999; transition: opacity 0.2s;">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M11 18V6l-8.5 6 8.5 6zm.5-6l8.5 6V6l-8.5 6z" fill="white"/>
              </svg>
            </button>
            <button class="seek-button seek-forward" style="position: fixed; right: 20px; top: 40%; transform: translateY(-50%); width: 48px; height: 48px; background: rgba(0,0,0,0.7); border: none; border-radius: 50%; display: flex; align-items: center; justify-content: center; cursor: pointer; z-index: 9999; transition: opacity 0.2s;">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M4 18l8.5-6L4 6v12zm9-12v12l8.5-6L13 6z" fill="white"/>
              </svg>
            </button>
          </div>
        `,
          mounted: ($el: HTMLElement) => {
            const container = $el.querySelector('.seek-buttons-container') as HTMLElement;
            const backwardBtn = $el.querySelector('.seek-backward') as HTMLElement;
            const forwardBtn = $el.querySelector('.seek-forward') as HTMLElement;

            // 按「快进/倒退时间」配置快退
            backwardBtn.onclick = () => {
              if (artPlayerRef.current) {
                artPlayerRef.current.currentTime = calculateSeekTime(
                  artPlayerRef.current.currentTime,
                  artPlayerRef.current.duration,
                  -1,
                  seekStepSecondsRef.current
                );
                artPlayerRef.current.notice.show = `快退 ${formatQuickForwardDuration(
                  seekStepSecondsRef.current
                )}`;
              }
            };

            // 按「快进/倒退时间」配置快进
            forwardBtn.onclick = () => {
              if (artPlayerRef.current) {
                artPlayerRef.current.currentTime = calculateSeekTime(
                  artPlayerRef.current.currentTime,
                  artPlayerRef.current.duration,
                  1,
                  seekStepSecondsRef.current
                );
                artPlayerRef.current.notice.show = `快进 ${formatQuickForwardDuration(
                  seekStepSecondsRef.current
                )}`;
              }
            };

            // 监听全屏状态变化
            const updateVisibility = () => {
              const isFullscreen = artPlayerRef.current?.fullscreen || artPlayerRef.current?.fullscreenWeb || !!document.fullscreenElement;
              const isMobile = Math.min(window.innerWidth, window.innerHeight) < 768;
              const controlsVisible = !artPlayerRef.current?.template?.$player?.classList.contains('art-hide-cursor');

              if (container) {
                const shouldShow = isFullscreen && isMobile && controlsVisible;
                container.style.display = shouldShow ? 'block' : 'none';
              }
            };

            artPlayerRef.current.on('fullscreen', updateVisibility);
            artPlayerRef.current.on('fullscreenWeb', updateVisibility);
            document.addEventListener('fullscreenchange', updateVisibility);
            window.addEventListener('resize', updateVisibility);

            // 监听鼠标移动和视频事件来检测控件显示/隐藏
            artPlayerRef.current.on('video:timeupdate', updateVisibility);
            if (artPlayerRef.current.template?.$player) {
              const observer = new MutationObserver(updateVisibility);
              observer.observe(artPlayerRef.current.template.$player, {
                attributes: true,
                attributeFilter: ['class']
              });
            }

            updateVisibility();
          },
        });

        // 监听视频可播放事件，这时恢复播放进度更可靠
        artPlayerRef.current.on('video:canplay', () => {
          const transition = episodeTransitionRef.current;
          if (transition && !transition.attached) return;
          const readyVideo = artPlayerRef.current.video as HTMLVideoElement;
          const readyKey = lastVideoRequestKeyRef.current;
          const isCurrentMedia = () => artPlayerRef.current?.video === readyVideo &&
            lastVideoRequestKeyRef.current === readyKey;
          let restoredResumeTime = false;

          // 若存在需要恢复的播放进度，则跳转
          if (resumeTimeRef.current && resumeTimeRef.current > 0) {
            try {
              const duration = artPlayerRef.current.duration || 0;
              const target = getEpisodeResumeTime(
                resumeTimeRef.current, duration,
                skipConfigRef.current.enable ? skipConfigRef.current.outro_time : 0
              );
              if (target !== null) {
                artPlayerRef.current.currentTime = target;
                restoredResumeTime = true;
              }
            } catch (err) {
              console.warn('恢复播放进度失败:', err);
            }
          }
          resumeTimeRef.current = null;

          const shouldResumePlaying =
            resumePlayingAfterHlsModeSwitchRef.current ?? transition?.resumeOnReady;
          resumePlayingAfterHlsModeSwitchRef.current = null;
          if (transition) episodeTransitionRef.current = null;
          if (shouldResumePlaying === false) {
            artPlayerRef.current.pause();
          } else if (transition && !playSyncRef.current?.shouldDisableControls) {
            readyVideo.play().catch((error) => {
              if (isCurrentMedia() && error.name === 'NotAllowedError' && readyVideo.paused) {
                setNeedsPlaybackGesture(true);
                artPlayerRef.current.notice.show = '点击继续播放';
              }
            });
          } else if (shouldResumePlaying === true) {
            Promise.resolve(artPlayerRef.current.play()).catch((error) => {
              console.warn('[Harmony HLS] 恢复播放失败:', error);
            });
          }

          schedulePlayerTimeout(() => {
            if (!isCurrentMedia()) return;

            const restorePlaybackRate = () => {
              if (!isCurrentMedia()) return;
              const targetRate = getRoomRemotePlaybackRate() ?? lastPlaybackRateRef.current;
              if (restoringPlaybackRateRef.current) {
                readyVideo.defaultPlaybackRate = targetRate;
                if (Math.abs(readyVideo.playbackRate - targetRate) > 0.01) {
                  readyVideo.playbackRate = targetRate;
                }
              }
              restoringPlaybackRateRef.current = false;
            };

            // Safari 在 seek 刚发生时立刻恢复 3x，容易卡进持续 seeking 状态。
            // 这里等 seek 稳定后再恢复倍速，避免恢复进度和变速互相打架。
            if (restoredResumeTime && isWebkit && artPlayerRef.current?.video) {
              const video = artPlayerRef.current.video as HTMLVideoElement;
              const applyRateAfterSeek = () => {
                restorePlaybackRate();
              };

              if (video.seeking) {
                const handleSeeked = () => {
                  clearTrackedTimeout(seekedTimeout);
                  applyRateAfterSeek();
                };
                const seekedTimeout = schedulePlayerTimeout(() => {
                  video.removeEventListener('seeked', handleSeeked);
                  applyRateAfterSeek();
                }, 300);

                video.addEventListener(
                  'seeked',
                  handleSeeked,
                  { once: true }
                );
              } else {
                restorePlaybackRate();
              }
            } else {
              restorePlaybackRate();
            }
            syncPlaybackPitch();
            artPlayerRef.current.notice.show = '';
          }, 0);

          // 旧播放器的就绪事件不能清除正在展示的换源失败提示。
          if (!videoErrorRetryRef.current) {
            setIsVideoLoading(false);
            setVideoError(null);
            setCorsFailedUrl(null);
          }
        });

        artPlayerRef.current.on('video:loadeddata', readPlayingVideoInfo);
        artPlayerRef.current.on('video:resize', readPlayingVideoInfo);

        // 监听视频播放事件，检查是否需要显示播放记录跳转按钮
        artPlayerRef.current.on('video:playing', () => {
          if (!isSourceChangingRef.current && !videoErrorRetryRef.current) {
            failedSourceKeysRef.current.clear();
          }
          // 检查是否需要显示播放记录跳转按钮
          // 条件：当前播放时间 < 10秒 且 播放记录时间 > 10秒
          const checkPlayRecordJump = async () => {
            try {
              // 短剧不显示"上次播放到"提示（短剧单集太短，提示意义不大）
              if (isHongguoEntry || searchParams.get('duanju') === '1') {
                playRecordJumpInitialCheckRef.current = false;
                return;
              }

              // 仅在进入播放后的首次检查时处理，避免本次会话新生成的记录触发恢复按钮
              if (!playRecordJumpInitialCheckRef.current) {
                return;
              }

              // 如果用户已经关闭过跳转按钮，不再显示
              if (playRecordJumpDismissedRef.current) {
                return;
              }

              const currentTime = artPlayerRef.current?.currentTime || 0;

              // 如果当前播放时间已经大于等于10秒，不显示跳转按钮
              if (currentTime >= 10) {
                // 标记已经进行过首次检查，避免切集后再显示
                playRecordJumpInitialCheckRef.current = false;
                if (playRecordJumpLayerRef.current) {
                  artPlayerRef.current.layers.remove('play-record-jump');
                  playRecordJumpLayerRef.current = null;
                }
                return;
              }

              // 获取播放记录
              const allRecords = getCachedPlayRecordsSnapshot();
              const key = generateStorageKey(
                currentSourceRef.current,
                currentIdRef.current
              );
              const record = allRecords[key];

              if (record) {
                const recordIndex = record.index - 1;
                const recordTime = getEpisodeResumeTime(
                  record.play_time, record.total_time || artPlayerRef.current?.duration,
                  skipConfigRef.current.enable ? skipConfigRef.current.outro_time : 0
                );

                // 检查是否是当前集数且播放记录时间大于10秒且当前时间小于10秒
                if (
                  recordIndex === currentEpisodeIndexRef.current &&
                  recordTime !== null && recordTime > 10 &&
                  currentTime < 10
                ) {
                  // 如果已经添加过，不重复添加
                  if (playRecordJumpLayerRef.current) {
                    return;
                  }

                  // 标记已经进行过首次检查
                  playRecordJumpInitialCheckRef.current = false;

                  // 格式化时间显示
                  const formatTime = (seconds: number): string => {
                    const h = Math.floor(seconds / 3600);
                    const m = Math.floor((seconds % 3600) / 60);
                    const s = Math.floor(seconds % 60);
                    if (h > 0) {
                      return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
                    }
                    return `${m}:${s.toString().padStart(2, '0')}`;
                  };

                  // 添加到播放器 layers
                  playRecordJumpLayerRef.current = artPlayerRef.current.layers.add({
                    name: 'play-record-jump',
                    html: `
                      <div id="play-record-jump-container" style="
                        position: absolute;
                        left: 16px;
                        bottom: 60px;
                        z-index: 20;
                        display: flex;
                        align-items: center;
                        gap: 8px;
                        padding: 8px 12px;
                        background-color: rgba(0, 0, 0, 0.75);
                        border-radius: 6px;
                        color: white;
                        font-size: 14px;
                        font-family: system-ui, -apple-system, sans-serif;
                        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
                        backdrop-filter: blur(4px);
                        pointer-events: auto;
                      ">
                        <span style="margin-right: 4px;">
                          上次播放到 ${formatTime(recordTime)}
                        </span>
                        <button id="play-record-jump-btn" style="
                          padding: 4px 12px;
                          background-color: rgba(255, 255, 255, 0.2);
                          border: 1px solid rgba(255, 255, 255, 0.3);
                          border-radius: 4px;
                          color: white;
                          font-size: 13px;
                          cursor: pointer;
                          transition: all 0.2s;
                          font-weight: 500;
                        ">
                          跳转
                        </button>
                        <button id="play-record-dismiss-btn" style="
                          padding: 4px 8px;
                          background-color: transparent;
                          border: none;
                          color: rgba(255, 255, 255, 0.7);
                          font-size: 18px;
                          cursor: pointer;
                          line-height: 1;
                          transition: color 0.2s;
                        " title="关闭">
                          ×
                        </button>
                      </div>
                    `,
                    style: {
                      position: 'absolute',
                      left: 0,
                      bottom: 0,
                      width: '100%',
                      height: '100%',
                      pointerEvents: 'none',
                    },
                  });

                  // 绑定事件
                  const jumpBtn = document.getElementById('play-record-jump-btn');
                  const dismissBtn = document.getElementById('play-record-dismiss-btn');

                  if (jumpBtn) {
                    jumpBtn.addEventListener('mouseenter', () => {
                      jumpBtn.style.backgroundColor = 'rgba(255, 255, 255, 0.3)';
                    });
                    jumpBtn.addEventListener('mouseleave', () => {
                      jumpBtn.style.backgroundColor = 'rgba(255, 255, 255, 0.2)';
                    });
                    jumpBtn.addEventListener('click', () => {
                      if (artPlayerRef.current) {
                        artPlayerRef.current.currentTime = recordTime;
                        artPlayerRef.current.notice.show = `已跳转到 ${formatTime(recordTime)}`;
                      }
                      playRecordJumpDismissedRef.current = true;
                      if (playRecordJumpLayerRef.current) {
                        artPlayerRef.current.layers.remove('play-record-jump');
                        playRecordJumpLayerRef.current = null;
                      }
                    });
                  }

                  if (dismissBtn) {
                    dismissBtn.addEventListener('mouseenter', () => {
                      dismissBtn.style.color = 'white';
                    });
                    dismissBtn.addEventListener('mouseleave', () => {
                      dismissBtn.style.color = 'rgba(255, 255, 255, 0.7)';
                    });
                    dismissBtn.addEventListener('click', () => {
                      playRecordJumpDismissedRef.current = true;
                      if (playRecordJumpLayerRef.current) {
                        artPlayerRef.current.layers.remove('play-record-jump');
                        playRecordJumpLayerRef.current = null;
                      }
                    });
                  }

                  console.log('[PlayRecordJump] 显示跳转按钮，当前时间:', currentTime, '记录时间:', recordTime);
                } else {
                  // 不满足显示条件，也标记为已检查过
                  playRecordJumpInitialCheckRef.current = false;
                }
              } else {
                // 没有播放记录，也标记为已检查过
                playRecordJumpInitialCheckRef.current = false;
              }
            } catch (err) {
              console.error('[PlayRecordJump] 检查播放记录失败:', err);
              // 即使出错也标记为已检查过
              playRecordJumpInitialCheckRef.current = false;
            }
          };

          // 延迟检查，确保播放器已经稳定
          setTimeout(checkPlayRecordJump, 500);
        });

        // 监听视频时间更新事件，实现跳过片头片尾
        artPlayerRef.current.on('video:timeupdate', () => {
          if (!skipConfigRef.current.enable) return;

          const currentTime = artPlayerRef.current.currentTime || 0;
          const duration = artPlayerRef.current.duration || 0;
          const now = Date.now();

          // 限制跳过检查频率为1.5秒一次
          if (now - lastSkipCheckRef.current < 1500) return;
          lastSkipCheckRef.current = now;

          // 跳过片头
          if (
            skipConfigRef.current.intro_time > 0 &&
            currentTime < skipConfigRef.current.intro_time
          ) {
            artPlayerRef.current.currentTime = skipConfigRef.current.intro_time;
            artPlayerRef.current.notice.show = `已跳过片头 (${formatTime(
              skipConfigRef.current.intro_time
            )})`;
          }

          // 跳过片尾
          if (
            !playSyncRef.current?.shouldDisableControls &&
            skipConfigRef.current.outro_time < 0 &&
            duration > 0 &&
            currentTime >
            artPlayerRef.current.duration + skipConfigRef.current.outro_time
          ) {
            if (
              autoPlayNextRef.current &&
              currentEpisodeIndexRef.current <
              (detailRef.current?.episodes?.length || 1) - 1
            ) {
              if (!episodeTransitionRef.current && !playSyncRef.current?.shouldDisableControls) {
                void handleNextEpisode();
              }
            } else {
              artPlayerRef.current.pause();
            }
            artPlayerRef.current.notice.show = `已跳过片尾 (${formatTime(
              skipConfigRef.current.outro_time
            )})`;
          }
        });

        artPlayerRef.current.on('error', (err: any) => {
          console.error('播放器错误:', err);
          // CORS 回退（单文件直链/网盘挂载原生 HLS）：乐观设置的 crossOrigin 在
          // 无 ACAO 的 CDN 上首次播放即失败，去掉 crossOrigin 以 no-cors 重试一次。
          // 必须放在 currentTime 守卫与 HLS 分流之前，覆盖原生 HLS 的 m3u8 失败。
          {
            const fallbackVideo = artPlayerRef.current
              ?.video as HTMLVideoElement | undefined;
            if (
              fallbackVideo &&
              (artPlayerRef.current?.currentTime || 0) === 0 &&
              fallbackVideo.crossOrigin === 'anonymous' &&
              !mediaCorsFallbackRef.current &&
              (videoMediaTypeRef.current === 'file' ||
                isNetdiskNativeHlsActive(currentSourceRef.current))
            ) {
              mediaCorsFallbackRef.current = true;
              console.warn(
                '[play] CORS 模式播放失败，回退 no-cors（无扩展/无 ACAO 的 CDN）'
              );
              try {
                fallbackVideo.crossOrigin = null;
              } catch {
                // ignore
              }
              const fallbackUrl =
                artPlayerRef.current?.option?.url || videoUrl;
              ensureVideoSource(fallbackVideo, fallbackUrl);
              fallbackVideo.load();
              try {
                const playPromise = fallbackVideo.play();
                if (playPromise && typeof playPromise.catch === 'function') {
                  playPromise.catch(() => undefined);
                }
              } catch {
                // ignore
              }
              return;
            }
          }
          // 如果已经成功播放过一段时间，忽略后续错误（可能是短暂网络波动）
          if (artPlayerRef.current && artPlayerRef.current.currentTime > 0) {
            return;
          }
          // 原生 <video> 播放失败（非 HLS.js 管理的场景，如无后缀的直链）
          // 需要触发播放失败 UI，否则会永远卡在"加载中"
          const currentUrl = artPlayerRef.current?.option?.url || videoUrl;
          const isUsingHls = currentUrl.includes('/api/proxy-m3u8') || currentUrl.includes('/api/proxy/vod/m3u8') || currentUrl.toLowerCase().includes('.m3u8') || currentUrl.toLowerCase().includes('.m3u');
          if (!isUsingHls) {
            // 非 HLS 场景下的原生视频错误，显示错误 UI
            if (proxyAttemptedRef.current) {
              // 代理已经尝试过（走了 415→直连 的路径），直连也失败了，不再提供代理按钮
              setVideoError('视频无法在浏览器中播放（已尝试代理，格式不兼容）');
            } else if (currentSourceRef.current === 'directplay' && !currentUrl.includes('/api/proxy-m3u8')) {
              setCorsFailedUrl(currentUrl);
              setVideoError('视频播放失败');
            } else {
              setVideoError('视频播放失败');
            }
          }
        });

        // 监听视频播放结束事件，自动播放下一集（房员禁用）
        artPlayerRef.current.on('video:ended', () => {
          if (playSyncRef.current?.shouldDisableControls) {
            player.notice.show = '等待房主切换下一集';
            return;
          }
          if (!autoPlayNextRef.current) return;

          if (!episodeTransitionRef.current) void handleNextEpisode();
        });

        artPlayerRef.current.on('video:timeupdate', () => {
          const now = Date.now();
          let interval = 5000;
          if (process.env.NEXT_PUBLIC_STORAGE_TYPE === 'upstash') {
            interval = 20000;
          }
          if (now - lastSaveTimeRef.current > interval) {
            saveCurrentPlayProgress();
            lastSaveTimeRef.current = now;
          }

          // 下集预缓冲逻辑
          const nextEpisodePreCacheEnabled = typeof window !== 'undefined'
            ? localStorage.getItem('nextEpisodePreCache') === 'true'
            : false;

          if (nextEpisodePreCacheEnabled && !nextEpisodePreCacheTriggeredRef.current) {
            const video = artPlayerRef.current?.video;
            const current = detailRef.current;
            let next = currentEpisodeIndexRef.current + 1;
            while (current && next < current.episodes.length &&
              isEpisodeFilteredByTitle(current.episodes_titles?.[next] || '')) next++;
            const url = current?.episodes[next];
            if (video && url && Number.isFinite(video.duration) && video.duration > 0) {
              const bridge = url.startsWith('/api/tvbox-bridge/play');
              const { enable, outro_time } = skipConfigRef.current;
              const end = video.duration + (enable ? Math.min(0, outro_time || 0) : 0);
              const remaining = end - video.currentTime;
              // 桥接地址复用 15 秒，按实际倍速在临近切集时才解析。
              if (bridge && remaining >= 0 && remaining <= 10 * video.playbackRate) {
                nextEpisodePreCacheTriggeredRef.current = true;
                void resolveTVBoxBridgePlaybackUrl(url).catch(() => undefined);
              } else if (!bridge && url.includes('m3u8') && video.currentTime >= end * 0.9 &&
                  video.buffered.length && video.buffered.end(video.buffered.length - 1) >= Math.min(end, video.currentTime + 5 * video.playbackRate)) {
                nextEpisodePreCacheTriggeredRef.current = true;
                const controller = new AbortController();
                nextEpisodePreloadRef.current = controller;
                void (async () => {
                  const manifest = await fetch(url, { signal: controller.signal });
                  if (!manifest.ok) return;
                  const first = (await manifest.text()).split(/\r?\n/).map(line => line.trim())
                    .find(line => line && !line.startsWith('#'));
                  if (first) await fetch(new URL(first, manifest.url), { signal: controller.signal });
                })().catch(() => undefined);
              }
            }
          }

          // 下集弹幕预加载逻辑
          const nextEpisodeDanmakuPreloadEnabled = typeof window !== 'undefined'
            ? localStorage.getItem('nextEpisodeDanmakuPreload') === 'true'
            : false;

          if (nextEpisodeDanmakuPreloadEnabled) {
            const currentTime = artPlayerRef.current?.currentTime || 0;
            const duration = artPlayerRef.current?.duration || 0;
            const progress = duration > 0 ? currentTime / duration : 0;

            // 检查是否已经到达90%播放进度
            if (duration > 0 && progress >= 0.9 && !nextEpisodeDanmakuPreloadTriggeredRef.current) {
              // 标记已触发，防止重复执行
              nextEpisodeDanmakuPreloadTriggeredRef.current = true;

              // 异步执行弹幕预加载
              preloadNextEpisodeDanmaku();
            }
          }
        });

        // A replacement player needs its own renewal timer, bound to the new media.
        if (!refreshTimerRef.current && currentXiaoyaUrlRef.current && shouldStartLinkRefreshTimer(videoUrl)) {
          startRefreshTimer();
        }

        activeHarmonyHlsPlaybackModeRef.current = isHarmonyOS
          ? harmonyHlsPlaybackMode
          : 'hlsjs';
        activeNativeHlsAdBlockRef.current = nativeHlsAdBlockEnabled;
        activeNetdiskHlsPlaybackModeRef.current = isNetdiskMountSource(
          currentSourceRef.current
        )
          ? netdiskHlsPlaybackMode
          : null;

        if (artPlayerRef.current?.video) {
          const exposedVideoUrl =
            isNetdiskNativeHlsActive(currentSourceRef.current)
              ? videoUrl
              : isHarmonyOS && harmonyHlsPlaybackMode === 'native'
                ? buildNativeHlsPlaybackUrl(videoUrl)
                : videoUrl;
          ensureVideoSource(
            artPlayerRef.current.video as HTMLVideoElement,
            exposedVideoUrl
          );
        }
      } catch (err) {
        console.error('创建播放器失败:', err);
        setError('播放器初始化失败');
      }
    };

    // 调用异步初始化函数
    void initPlayer();
    return () => { cancelled = true; };
  }, [
    videoUrl,
    resolvedVideoKey,
    loading,
    blockAdEnabled,
    harmonyHlsPlaybackMode,
    nativeHlsAdBlockEnabled,
    netdiskHlsPlaybackMode,
  ]);

  useEffect(() => {
    const container = artRef.current;
    const source = detailRef.current;
    if (!container || loading || !source || !resolvedVideoKey || resolvedVideoKey !== lastVideoRequestKeyRef.current) return;
    const key = buildSourceTestKey(source.source, source.id, getActiveTVBoxBridgeLine(source)?.name);
    const probes = probesForEpisode(currentEpisodeIndexRef.current);
    return observePlaybackQuality(container, () => {
      if (lastVideoRequestKeyRef.current !== resolvedVideoKey || playSyncRef.current?.shouldDisableControls) return;
      const tested = probes.snapshot();
      const current = tested.get(key);
      if (current) probes.set(key, { ...current, unstable: true });
      const alternative = Array.from(tested).some(([other, info]) =>
        other !== key && !info.sampledOnly && !info.hasError && !info.unsupported);
      if (alternative) setToast({ message: '当前线路连续卡顿，可在换源面板选择已测通的备线。', type: 'info', onClose: () => setToast(null) });
    });
  }, [loading, resolvedVideoKey, probesForEpisode]);

  // 当组件卸载时清理定时器、Wake Lock 和播放器资源
  useEffect(() => {
    return () => {
      switchRequest.current++;
      // 清理定时器
      if (saveIntervalRef.current) {
        clearInterval(saveIntervalRef.current);
      }

      // 释放 Wake Lock
      releaseWakeLock();

      videoUrlRequestSeqRef.current++;
      currentXiaoyaUrlRef.current = '';
      void saveCurrentPlayProgress();
      cleanupPlayer();
    };
  }, []);

  // 初始化加载样式的步骤模型（说明见文件顶部 LOADING_STEP_META 上方注释）
  // 入口参数用首帧定格的 initialLoadParams，不读 searchParams：详见其声明处注释。
  const loadEntry: LoadingStepKey =
    initialLoadParams.source === 'directplay'
      ? 'direct'
      : initialLoadParams.source && initialLoadParams.id
        ? 'detail'
        : 'search';
  // 搜索入口、显式 prefer 或未指定线路的 TVBox 单源入口会执行优选。
  const willPrefer =
    optimizationEnabled &&
    loadEntry !== 'direct' &&
    (loadEntry === 'search' ||
      initialLoadParams.prefer === 'true' ||
      showCurrentTVBoxLinePreference);
  const loadSteps: LoadingStepKey[] =
    loadEntry === 'direct'
      ? ['direct', 'ready']
      : willPrefer
        ? [loadEntry, 'prefer', 'ready']
        : [loadEntry, 'ready'];
  const activeStepKey: LoadingStepKey =
    loadingStage === 'ready'
      ? 'ready'
      : loadingStage === 'preferring'
        ? 'prefer'
        : loadEntry;
  const activeStepIdx = Math.max(0, loadSteps.indexOf(activeStepKey));
  // 方格/符阵不出现 emoji：阶段语义由描边图标承担，文案只留纯中文
  const plainLoadingMessage = loadingMessage
    .replace(/^[^一-龥]+/, '')
    .replace(/[\s.．。]+$/, '');

  // 播放器遮罩的两步（定义见文件顶部 VIDEO_LOAD_STEPS）
  const videoLoadStepIdx = videoLoadingStage === 'initing' ? 0 : 1;
  const videoLoadMessage =
    videoLoadingStage === 'sourceChanging'
      ? '切换播放源'
      : videoLoadingStage === 'episodeChanging'
        ? '切换剧集'
        : startupTrial ? '测速未确认，正在试播备选线路' : '视频加载中';

  if (loading) {
    return (
      <PageLayout activePath='/play' hideNavigation={isWebFullscreen}>
        {/* fixed 铺满视口：main 在移动端有 3rem 顶距和底部安全区，
            用 min-h-screen 会把内容整体压到视口中心偏下 */}
        <div className='mtv-load-overlay fixed inset-0 flex items-center justify-center pointer-events-none'>
          <div className='text-center max-w-md mx-auto px-6'>
            {/* 三种加载款式（旧版那一套各页自备） */}
            <LoadingStyle
              steps={loadSteps.map((stepKey) => LOADING_STEP_META[stepKey])}
              activeStepIdx={activeStepIdx}
              message={plainLoadingMessage}
              legacy={
                <>
                  {/* 动画影院图标 */}
                  <div className='relative mb-8'>
                    <div className='relative mx-auto w-24 h-24 bg-gradient-to-r from-green-500 to-emerald-600 rounded-2xl shadow-2xl flex items-center justify-center transform hover:scale-105 transition-transform duration-300'>
                      <div className='text-white text-4xl'>
                        {loadingStage === 'searching' && '🔍'}
                        {loadingStage === 'preferring' && '⚡'}
                        {loadingStage === 'fetching' && '🎬'}
                        {loadingStage === 'ready' && '✨'}
                      </div>
                      {/* 旋转光环 */}
                      <div className='absolute -inset-2 bg-gradient-to-r from-green-500 to-emerald-600 rounded-2xl opacity-20 animate-spin'></div>
                    </div>

                    {/* 浮动粒子效果 */}
                    <div className='absolute top-0 left-0 w-full h-full pointer-events-none'>
                      <div className='absolute top-2 left-2 w-2 h-2 bg-green-400 rounded-full animate-bounce'></div>
                      <div
                        className='absolute top-4 right-4 w-1.5 h-1.5 bg-emerald-400 rounded-full animate-bounce'
                        style={{ animationDelay: '0.5s' }}
                      ></div>
                      <div
                        className='absolute bottom-3 left-6 w-1 h-1 bg-lime-400 rounded-full animate-bounce'
                        style={{ animationDelay: '1s' }}
                      ></div>
                    </div>
                  </div>

                  {/* 进度指示器 */}
                  <div className='mb-6 w-80 mx-auto'>
                    <div className='flex justify-center space-x-2 mb-4'>
                      <div
                        className={`w-3 h-3 rounded-full transition-all duration-500 ${loadingStage === 'searching' || loadingStage === 'fetching'
                          ? 'bg-green-500 scale-125'
                          : loadingStage === 'preferring' ||
                            loadingStage === 'ready'
                            ? 'bg-green-500'
                            : 'bg-gray-300'
                          }`}
                      ></div>
                      <div
                        className={`w-3 h-3 rounded-full transition-all duration-500 ${loadingStage === 'preferring'
                          ? 'bg-green-500 scale-125'
                          : loadingStage === 'ready'
                            ? 'bg-green-500'
                            : 'bg-gray-300'
                          }`}
                      ></div>
                      <div
                        className={`w-3 h-3 rounded-full transition-all duration-500 ${loadingStage === 'ready'
                          ? 'bg-green-500 scale-125'
                          : 'bg-gray-300'
                          }`}
                      ></div>
                    </div>

                    {/* 进度条 */}
                    <div className='w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2 overflow-hidden'>
                      <div
                        className='h-full bg-gradient-to-r from-green-500 to-emerald-600 rounded-full transition-all duration-1000 ease-out'
                        style={{
                          width:
                            loadingStage === 'searching' ||
                              loadingStage === 'fetching'
                              ? '33%'
                              : loadingStage === 'preferring'
                                ? '66%'
                                : '100%',
                        }}
                      ></div>
                    </div>
                  </div>

                  {/* 加载消息 */}
                  <div className='space-y-2'>
                    <p className='text-xl font-semibold text-gray-800 dark:text-gray-200 animate-pulse'>
                      {loadingMessage}
                    </p>
                  </div>
                </>
              }
            />
          </div>
        </div>
      </PageLayout>
    );
  }

  if (error) {
    return (
      <PageLayout activePath='/play' hideNavigation={isWebFullscreen}>
        <div className='flex min-h-screen w-full items-center justify-center overflow-x-hidden bg-transparent px-4 py-6'>
          <div className='flex w-full flex-col items-center'>
            <div className='w-full max-w-md text-center'>
              {/* 错误图标 */}
              <div className='relative mb-8'>
                {/* 失败态款式（旧版那一套各页自备） */}
                <LoadingErrorStyle
                  steps={loadSteps.map((stepKey) => LOADING_STEP_META[stepKey])}
                  activeStepIdx={activeStepIdx}
                  message={error}
                  legacy={
                    <>
                      <div className='relative mx-auto flex h-24 w-24 items-center justify-center rounded-2xl bg-gradient-to-r from-red-500 to-orange-500 shadow-2xl transition-transform duration-300 hover:scale-105'>
                        <div className='text-4xl text-white'>😵</div>
                        {/* 脉冲效果 */}
                        <div className='absolute -inset-2 animate-pulse rounded-2xl bg-gradient-to-r from-red-500 to-orange-500 opacity-20'></div>
                      </div>

                      {/* 浮动错误粒子 */}
                      <div className='pointer-events-none absolute left-0 top-0 h-full w-full'>
                        <div className='absolute left-2 top-2 h-2 w-2 animate-bounce rounded-full bg-red-400'></div>
                        <div
                          className='absolute right-4 top-4 h-1.5 w-1.5 animate-bounce rounded-full bg-orange-400'
                          style={{ animationDelay: '0.5s' }}
                        ></div>
                        <div
                          className='absolute bottom-3 left-6 h-1 w-1 animate-bounce rounded-full bg-yellow-400'
                          style={{ animationDelay: '1s' }}
                        ></div>
                      </div>
                    </>
                  }
                />
              </div>

              {/* 错误信息 */}
              <div className='mb-8 space-y-4'>
                <h2 className='text-2xl font-bold text-gray-800 dark:text-gray-200'>
                  哎呀，出现了一些问题
                </h2>
                <div className='mtv-err-box rounded-lg border border-red-200 bg-red-50 p-4 dark:border-red-800 dark:bg-red-900/20'>
                  <p className='font-medium text-red-600 dark:text-red-400'>
                    {error}
                  </p>
                </div>
                <p className='text-sm text-gray-500 dark:text-gray-400'>
                  {error === '未找到匹配结果' && hasCompletedSearchRequest
                    ? isHongguoEntry
                      ? `本次搜索未找到《${videoTitle}》的同名短剧片源。可重新尝试或返回搜索。`
                      : '当前来源没有与片名、年份和类型匹配的结果，可以返回搜索查看其他来源。'
                    : '请检查网络连接或尝试刷新页面'}
                </p>
              </div>

              {/* 操作按钮 */}
              <div className='space-y-3'>
                <button
                  onClick={() =>
                    videoTitle
                      ? router.push(`/search?q=${encodeURIComponent(videoTitle)}`)
                      : router.back()
                  }
                  className='flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-green-500 to-emerald-600 px-6 py-3 font-medium text-white shadow-lg transition-all duration-200 hover:scale-105 hover:from-green-600 hover:to-emerald-700 hover:shadow-xl'
                >
                  {videoTitle ? (
                    <>
                      <Search className='h-4 w-4 flex-shrink-0' />
                      返回搜索
                    </>
                  ) : (
                    <>
                      <ArrowLeft className='h-4 w-4 flex-shrink-0' />
                      返回上页
                    </>
                  )}
                </button>

                <button
                  onClick={() => window.location.reload()}
                  className='flex w-full items-center justify-center gap-2 rounded-xl bg-gray-100 px-6 py-3 font-medium text-gray-700 transition-colors duration-200 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600'
                >
                  <RefreshCw className='h-4 w-4 flex-shrink-0' />
                  重新尝试
                </button>
              </div>
            </div>

            {hasCompletedSearchRequest && fallbackRecommendations.length > 0 && (
              <div className='mt-4 w-full max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-gray-200 bg-white/70 p-3 text-left dark:border-gray-700 dark:bg-gray-800/70 sm:max-w-3xl lg:max-w-5xl'>
                <div className='mb-3 flex items-center gap-2'>
                  <Sparkles className='h-4 w-4 flex-shrink-0 text-amber-500' />
                  <h3 className='text-sm font-semibold text-gray-800 dark:text-gray-200'>
                    也许你想看
                  </h3>
                </div>
                <div
                  ref={fallbackRecommendationsRowRef}
                  className='w-full overflow-x-auto overflow-y-hidden pb-1 cursor-grab active:cursor-grabbing'
                  onWheel={handleFallbackRecommendationsWheel}
                  onMouseDown={handleFallbackRecommendationsMouseDown}
                  onMouseMove={handleFallbackRecommendationsMouseMove}
                  onMouseUp={stopFallbackRecommendationsDragging}
                  onMouseLeave={stopFallbackRecommendationsDragging}
                >
                  <div className='inline-flex gap-2.5 sm:gap-3'>
                    {fallbackRecommendations.map((recommendation) => (
                      <div
                        key={recommendation.key}
                        className='w-[118px] min-w-[118px] flex-shrink-0 sm:w-[150px] sm:min-w-[150px]'
                      >
                        <VideoCard
                          title={recommendation.item.title}
                          query={searchTitle || videoTitle}
                          poster={recommendation.item.poster}
                          episodes={recommendation.episodes}
                          source_names={recommendation.sourceNames}
                          year={recommendation.item.year}
                          douban_id={recommendation.doubanId}
                          from='search'
                          isAggregate
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </PageLayout>
    );
  }


  return (
    <PageLayout activePath='/play' hideNavigation={isWebFullscreen}>
      {/* TMDB背景图 */}
      {tmdbBackdrop && (
        <div
          className='fixed inset-0 z-0'
          style={{
            backgroundImage: `url(${tmdbBackdrop})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            backgroundRepeat: 'no-repeat',
            filter: 'blur(5px) brightness(0.7)',
          }}
        />
      )}
      {/* 弹幕源选择对话框 */}
      {showDanmakuSourceSelector && danmakuMatches.length > 0 && (
        <div className='fixed inset-0 z-[1000] flex items-center justify-center bg-black/60 backdrop-blur-sm'>
          <div className='relative w-full max-w-2xl max-h-[80vh] mx-4 bg-white dark:bg-gray-800 rounded-2xl shadow-2xl overflow-hidden'>
            {/* 标题栏 */}
            <div className='sticky top-0 z-10 bg-gradient-to-r from-green-500 to-emerald-600 px-6 py-4'>
              <h3 className='text-xl font-bold text-white flex items-center gap-2'>
                <svg className='w-6 h-6' fill='none' stroke='currentColor' viewBox='0 0 24 24'>
                  <path strokeLinecap='round' strokeLinejoin='round' strokeWidth={2} d='M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z' />
                </svg>
                选择弹幕源
              </h3>
              <p className='text-sm text-white/90 mt-1'>
                找到 {danmakuMatches.length} 个匹配的弹幕源，请选择一个
              </p>
            </div>

            {/* 列表区域 */}
            <div className='overflow-y-auto max-h-[60vh] p-4'>
              <div className='space-y-4'>
                {danmakuMatches.map((anime, index) => (
                  <button
                    key={anime.animeId}
                    onClick={() => handleDanmakuSourceSelect(anime, index)}
                    className='w-full flex flex-col p-5 bg-gray-50 dark:bg-gray-700/50
                             hover:bg-gray-100 dark:hover:bg-gray-700 rounded-xl transition-all
                             duration-200 text-left group border-2 border-transparent
                             hover:border-green-500 hover:shadow-lg'
                  >
                    {/* 顶部：序号和标题 */}
                    <div className='flex items-start gap-3 mb-3'>
                      {/* 序号 */}
                      <div className='flex-shrink-0 w-8 h-8 rounded-full bg-green-500 text-white
                                    flex items-center justify-center font-bold text-sm
                                    group-hover:bg-green-600 transition-colors duration-200'>
                        {index + 1}
                      </div>

                      {/* 标题 */}
                      <h4 className='flex-1 text-lg font-bold text-gray-900 dark:text-white
                                   group-hover:text-green-600 dark:group-hover:text-green-400
                                   transition-colors duration-200 leading-tight'>
                        {anime.animeTitle}
                      </h4>

                      {/* 选择图标 */}
                      <div className='flex-shrink-0'>
                        <svg className='w-6 h-6 text-gray-400 group-hover:text-green-500
                                      transition-colors duration-200'
                          fill='none' stroke='currentColor' viewBox='0 0 24 24'>
                          <path strokeLinecap='round' strokeLinejoin='round' strokeWidth={2}
                            d='M9 5l7 7-7 7' />
                        </svg>
                      </div>
                    </div>

                    {/* 主体内容 */}
                    <div className='flex gap-4'>
                      {/* 封面 */}
                      {anime.imageUrl && (
                        <div className='flex-shrink-0 w-20 h-28 rounded-lg overflow-hidden shadow-md
                                      group-hover:shadow-xl transition-shadow duration-200'>
                          <img
                            src={anime.imageUrl}
                            alt={anime.animeTitle}
                            className='w-full h-full object-cover'
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                          />
                        </div>
                      )}

                      {/* 详细信息 */}
                      <div className='flex-1 space-y-2'>
                        {/* 基本信息标签 */}
                        <div className='flex flex-wrap gap-2'>
                          {anime.typeDescription && (
                            <span className='inline-flex items-center px-2.5 py-1 rounded-md
                                           bg-blue-100 dark:bg-blue-900/30 text-blue-700
                                           dark:text-blue-300 text-sm font-medium'>
                              📺 {anime.typeDescription}
                            </span>
                          )}
                          {anime.episodeCount && (
                            <span className='inline-flex items-center px-2.5 py-1 rounded-md
                                           bg-purple-100 dark:bg-purple-900/30 text-purple-700
                                           dark:text-purple-300 text-sm font-medium'>
                              🎬 {anime.episodeCount} 集
                            </span>
                          )}
                          {anime.startDate && (
                            <span className='inline-flex items-center px-2.5 py-1 rounded-md
                                           bg-gray-100 dark:bg-gray-600 text-gray-700
                                           dark:text-gray-300 text-sm font-medium'>
                              📅 {anime.startDate}
                            </span>
                          )}
                        </div>

                        {/* 动漫ID */}
                        <div className='text-xs text-gray-500 dark:text-gray-400'>
                          弹幕库 ID: {anime.animeId}
                        </div>

                        {/* 提示信息 */}
                        <div className='text-sm text-gray-600 dark:text-gray-300 pt-1
                                      opacity-0 group-hover:opacity-100 transition-opacity duration-200'>
                          点击选择此弹幕源
                        </div>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* 底部操作栏 */}
            <div className='sticky bottom-0 z-10 bg-white dark:bg-gray-800 border-t
                          border-gray-200 dark:border-gray-700 px-6 py-4'>
              <button
                onClick={() => {
                  setShowDanmakuSourceSelector(false);
                  setDanmakuMatches([]);
                }}
                className='w-full px-4 py-2.5 bg-gray-100 dark:bg-gray-700
                         hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700
                         dark:text-gray-300 rounded-lg font-medium transition-colors
                         duration-200'
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}

      <div className='relative z-10 flex flex-col gap-3 py-4 px-5 lg:px-[3rem] 2xl:px-20'>
        {/* 第一行：影片标题 */}
        <div className='py-1'>
          <h1 className={`text-xl font-semibold flex items-center gap-2 flex-wrap ${tmdbBackdrop ? 'text-white' : 'text-gray-900 dark:text-gray-100'}`}>
            <span>
              {videoTitle || '影片标题'}
              {shouldShowEpisodeLabel && (
                <span className={tmdbBackdrop ? 'text-white opacity-80' : 'text-gray-500 dark:text-gray-400'}>
                  {` > ${episodeLabel}`}
                </span>
              )}
            </span>
            {/* 完结状态标识 */}
            {detail && totalEpisodes > 1 && (() => {
              const status = getSeriesStatus(detail);
              if (status === 'unknown') return null;

              return (
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${status === 'completed'
                    ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300'
                    : 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300'
                    }`}
                >
                  {status === 'completed' ? '已完结' : '连载中'}
                </span>
              );
            })()}
            {playbackSourceBadge && (
              <span className='inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-300'>
                {playbackSourceBadge === 'local' ? '本地播放' : '离线播放'}
              </span>
            )}
          </h1>
        </div>
        {/* 第二行：播放器和选集 */}
        <div className='space-y-2'>
          {/* 折叠控制 - 仅在 lg 及以上屏幕显示 */}
          <div className='hidden lg:flex justify-end'>
            <button
              onClick={() =>
                setIsEpisodeSelectorCollapsed(!isEpisodeSelectorCollapsed)
              }
              className='group relative flex items-center space-x-1.5 px-3 py-1.5 rounded-full bg-white/80 hover:bg-white dark:bg-gray-800/80 dark:hover:bg-gray-800 backdrop-blur-sm border border-gray-200/50 dark:border-gray-700/50 shadow-sm hover:shadow-md transition-all duration-200'
              title={
                isEpisodeSelectorCollapsed ? '显示选集面板' : '隐藏选集面板'
              }
            >
              <svg
                className={`w-3.5 h-3.5 text-gray-500 dark:text-gray-400 transition-transform duration-200 ${isEpisodeSelectorCollapsed ? 'rotate-180' : 'rotate-0'
                  }`}
                fill='none'
                stroke='currentColor'
                viewBox='0 0 24 24'
              >
                <path
                  strokeLinecap='round'
                  strokeLinejoin='round'
                  strokeWidth='2'
                  d='M9 5l7 7-7 7'
                />
              </svg>
              <span className='text-xs font-medium text-gray-600 dark:text-gray-300'>
                {isEpisodeSelectorCollapsed ? '显示' : '隐藏'}
              </span>

              {/* 精致的状态指示点 */}
              <div
                className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full transition-all duration-200 ${isEpisodeSelectorCollapsed
                  ? 'bg-orange-400 animate-pulse'
                  : 'bg-green-400'
                  }`}
              ></div>
            </button>
          </div>

          <div
            className={`grid gap-4 lg:h-[500px] xl:h-[650px] 2xl:h-[750px] transition-all duration-300 ease-in-out ${isEpisodeSelectorCollapsed
              ? 'grid-cols-1'
              : 'grid-cols-1 md:grid-cols-4'
              }`}
          >
            {/* 播放器 */}
            <div
              className={`transition-all duration-300 ease-in-out rounded-xl border border-white/0 dark:border-white/30 flex flex-col ${isEpisodeSelectorCollapsed ? 'col-span-1' : 'md:col-span-3'
                }`}
            >
              {/* 播放器容器 */}
              <div className='relative w-full h-[300px] lg:flex-1 lg:min-h-0'>
                <div
                  ref={artRef}
                  className='bg-black w-full h-full rounded-xl overflow-hidden shadow-lg'
                ></div>

                {needsPlaybackGesture && !isVideoLoading && !videoError && (
                  <button
                    type="button"
                    className="absolute inset-0 z-20 m-auto h-fit w-fit rounded-full bg-black/80 px-5 py-3 text-white"
                    onClick={() => {
                      artPlayerRef.current?.video.play().catch(() => {
                        setNeedsPlaybackGesture(true);
                      });
                    }}
                  >
                    点击继续播放
                  </button>
                )}

                {/* 换源加载蒙层 */}
                {(isVideoLoading || videoError) && (
                  <div className='absolute inset-0 bg-black/85 backdrop-blur-sm rounded-xl flex items-center justify-center z-[500] transition-all duration-300'>
                    <div className='text-center max-w-md mx-auto px-6'>
                      {videoError ? (
                        // 错误显示
                        <>
                          {/* 错误图标：跟页面级失败态同款，遮罩是深色底所以钉暗色 */}
                          <div className='relative mb-4 lg:mb-8'>
                            {/* 失败态款式（旧版那一套各页自备） */}
                            <LoadingErrorStyle
                              steps={VIDEO_LOAD_STEPS}
                              activeStepIdx={videoLoadStepIdx}
                              message={videoError}
                              onDark
                              legacy={
                                <>
                                  <div className='relative mx-auto w-24 h-24 bg-gradient-to-r from-red-500 to-rose-600 rounded-2xl shadow-2xl flex items-center justify-center'>
                                    <div className='text-white text-4xl'>⚠️</div>
                                  </div>
                                </>
                              }
                            />
                          </div>

                          {/* 错误消息 */}
                          <div className='space-y-2 lg:space-y-4'>
                            <p className='text-xl font-semibold text-white'>
                              播放失败
                            </p>
                            <p className='mtv-err-box text-base text-gray-300'>
                              {videoError}
                            </p>
                            <button
                              onClick={() => {
                                smartSourceCheckRef.current?.abort();
                                if (videoErrorRetryRef.current) {
                                  void videoErrorRetryRef.current();
                                  return;
                                }
                                setVideoError(null);
                                setIsVideoLoading(true);
                                // 重新加载视频
                                if (artPlayerRef.current) {
                                  artPlayerRef.current.url = videoUrl;
                                }
                              }}
                              className='mt-4 px-6 py-2 bg-gradient-to-r from-green-500 to-emerald-600 text-white rounded-lg hover:from-green-600 hover:to-emerald-700 transition-all duration-200'
                            >
                              重试
                            </button>
                            {!isDirectPlay &&
                              !playSync.shouldDisableControls &&
                              (hasTVBoxAlternative || availableSources.some(
                                (source) => source.source !== currentSource || source.id !== currentId
                              )) && (
                                <button
                                  type='button'
                                  onClick={handleSmartSourceChange}
                                  disabled={isCheckingSmartSources}
                                  aria-busy={isCheckingSmartSources}
                                  className='mt-4 ml-3 px-6 py-2 bg-blue-600 text-white rounded-lg enabled:hover:bg-blue-700 disabled:opacity-60 transition-colors duration-200'
                                >
                                  智能切源
                                </button>
                              )}
                            {/* 直链播放 CORS 失败时，显示"使用代理播放"按钮 */}
                            {!proxyAttemptedRef.current && (corsFailedUrl || (isDirectPlay && videoUrl && !videoUrl.includes('/api/proxy-m3u8'))) && (
                              <button
                                onClick={() => {
                                  const originalUrl = corsFailedUrl || videoUrl;
                                  // 记忆域名到 localStorage
                                  addDirectplayProxyDomain(originalUrl);
                                  // 构建代理 URL
                                  const tokenParam = proxyToken ? `&token=${encodeURIComponent(proxyToken)}` : '';
                                  const proxyUrl = `/api/proxy-m3u8?url=${encodeURIComponent(originalUrl)}&source=directplay${tokenParam}`;
                                  // 清除错误状态并重新播放
                                  videoErrorRetryRef.current = null;
                                  setVideoError(null);
                                  setCorsFailedUrl(null);
                                  setIsVideoLoading(true);
                                  proxyAttemptedRef.current = true;
                                  setVideoUrl(proxyUrl);
                                }}
                                className='mt-4 ml-3 px-6 py-2 bg-gradient-to-r from-blue-500 to-indigo-600 text-white rounded-lg hover:from-blue-600 hover:to-indigo-700 transition-all duration-200'
                              >
                                使用代理播放
                              </button>
                            )}
                            {isCheckingSmartSources && (
                              <p role='status' className='text-sm text-gray-300'>
                                正在检测可用源…
                              </p>
                            )}
                          </div>
                        </>
                      ) : (
                        // 加载显示（三种款式见 components/LoadingStyle）
                        <LoadingStyle
                          steps={VIDEO_LOAD_STEPS}
                          activeStepIdx={videoLoadStepIdx}
                          message={videoLoadMessage}
                          onDark
                          legacy={
                            <>
                              {/* 动画影院图标 */}
                              <div className='relative mb-8'>
                                <div className='relative mx-auto w-24 h-24 bg-gradient-to-r from-green-500 to-emerald-600 rounded-2xl shadow-2xl flex items-center justify-center transform hover:scale-105 transition-transform duration-300'>
                                  <div className='text-white text-4xl'>🎬</div>
                                  {/* 旋转光环 */}
                                  <div className='absolute -inset-2 bg-gradient-to-r from-green-500 to-emerald-600 rounded-2xl opacity-20 animate-spin'></div>
                                </div>

                                {/* 浮动粒子效果 */}
                                <div className='absolute top-0 left-0 w-full h-full pointer-events-none'>
                                  <div className='absolute top-2 left-2 w-2 h-2 bg-green-400 rounded-full animate-bounce'></div>
                                  <div
                                    className='absolute top-4 right-4 w-1.5 h-1.5 bg-emerald-400 rounded-full animate-bounce'
                                    style={{ animationDelay: '0.5s' }}
                                  ></div>
                                  <div
                                    className='absolute bottom-3 left-6 w-1 h-1 bg-lime-400 rounded-full animate-bounce'
                                    style={{ animationDelay: '1s' }}
                                  ></div>
                                </div>
                              </div>

                              {/* 换源消息 */}
                              <div className='space-y-2'>
                                <p className='text-xl font-semibold text-white animate-pulse'>
                                  🔄 {videoLoadMessage}...
                                </p>
                              </div>
                            </>
                          }
                        />
                      )}
                    </div>
                  </div>
                )}

                {/* 链接刷新提示（右上角，无遮罩） */}
                {isRefreshingUrl && (
                  <div className='absolute top-3 right-3 z-50 pointer-events-none'>
                    <div className='bg-black/70 text-white px-3 py-1.5 rounded-md flex items-center gap-2 text-sm border border-green-500/30 shadow-lg'>
                      <svg className='animate-spin h-4 w-4' viewBox='0 0 24 24'>
                        <circle className='opacity-25' cx='12' cy='12' r='10' stroke='currentColor' strokeWidth='4' fill='none' />
                        <path className='opacity-75' fill='currentColor' d='M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z' />
                      </svg>
                      <span>正在刷新链接...</span>
                    </div>
                  </div>
                )}

                {/* 弹幕加载蒙层 */}
                {danmakuLoading && (
                  <div className='absolute top-0 right-0 m-4 bg-black/80 backdrop-blur-sm rounded-lg px-4 py-2 z-[600] flex items-center gap-2 border border-green-500/30'>
                    {danmakuCount > 0 ? (
                      <>
                        <svg
                          className='w-4 h-4 text-green-500'
                          fill='none'
                          stroke='currentColor'
                          viewBox='0 0 24 24'
                        >
                          <path
                            strokeLinecap='round'
                            strokeLinejoin='round'
                            strokeWidth={2}
                            d='M5 13l4 4L19 7'
                          />
                        </svg>
                        <span className='text-sm font-medium text-green-400'>
                          {danmakuOriginalCount > 0
                            ? `已加载 ${danmakuCount} 条弹幕（原始 ${danmakuOriginalCount} 条）`
                            : `已加载 ${danmakuCount} 条弹幕`
                          }
                        </span>
                      </>
                    ) : (
                      <>
                        <div className='w-4 h-4 border-2 border-green-500 border-t-transparent rounded-full animate-spin'></div>
                        <span className='text-sm font-medium text-green-400'>
                          加载弹幕中...
                        </span>
                      </>
                    )}
                  </div>
                )}

              </div>

              {/* 第三方应用打开按钮 - 观影室同步状态下隐藏 */}
              {videoUrl && !playSync.isInRoom && (
                <div className='mt-3 px-2 lg:flex-shrink-0'>
                  <div className='bg-white/50 dark:bg-gray-800/50 backdrop-blur-sm rounded-lg p-2 border border-gray-200/50 dark:border-gray-700/50 w-full lg:w-auto overflow-x-auto'>
                    <div className='flex gap-1.5 flex-nowrap lg:flex-wrap items-center'>
                      <div className='flex gap-1.5 flex-nowrap lg:flex-wrap lg:justify-end lg:flex-1'>
                        {/* 下载按钮 */}
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            setShowDownloadSelector(true);
                          }}
                          className='group relative flex items-center justify-center gap-1 w-8 h-8 lg:w-auto lg:h-auto lg:px-2 lg:py-1.5 bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 text-xs font-medium rounded-md transition-all duration-200 shadow-sm hover:shadow-md cursor-pointer overflow-hidden border border-green-400 flex-shrink-0'
                          title='下载视频'
                        >
                          <svg
                            className='w-4 h-4 flex-shrink-0 text-white'
                            fill='none'
                            stroke='currentColor'
                            viewBox='0 0 24 24'
                          >
                            <path
                              strokeLinecap='round'
                              strokeLinejoin='round'
                              strokeWidth='2'
                              d='M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4'
                            />
                          </svg>
                          <span className='hidden lg:inline max-w-0 group-hover:max-w-[100px] overflow-hidden whitespace-nowrap transition-all duration-200 ease-in-out text-white'>
                            下载
                          </span>
                        </button>

                        {/* 复制视频链接按钮 */}
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            // 如果当前是代理播放模式，使用原始 URL；否则使用当前 videoUrl
                            let urlToUse = videoUrl;
                            if (sourceProxyMode && detail?.episodes && currentEpisodeIndex < detail.episodes.length) {
                              urlToUse = detail.episodes[currentEpisodeIndex];
                            }
                            // 使用代理 URL（与外部播放器逻辑一致）
                            const tokenParam = proxyToken ? `&token=${encodeURIComponent(proxyToken)}` : '';
                            const proxyUrl = externalPlayerAdBlock
                              ? `${window.location.origin}/api/proxy-m3u8?url=${encodeURIComponent(urlToUse)}&source=${encodeURIComponent(currentSource)}${tokenParam}`
                              : urlToUse;

                            // 如果链接是相对路径，补充完整的 base URL
                            let finalUrl = proxyUrl;
                            if (proxyUrl && !proxyUrl.startsWith('http://') && !proxyUrl.startsWith('https://')) {
                              finalUrl = `${window.location.origin}${proxyUrl.startsWith('/') ? '' : '/'}${proxyUrl}`;
                            }

                            // 复制到剪贴板
                            navigator.clipboard.writeText(finalUrl).then(() => {
                              setToast({
                                message: '视频链接已复制到剪贴板',
                                type: 'success',
                                onClose: () => setToast(null),
                              });
                            }).catch((err) => {
                              console.error('复制失败:', err);
                              setToast({
                                message: '复制失败，请重试',
                                type: 'error',
                                onClose: () => setToast(null),
                              });
                            });
                          }}
                          className='group relative flex items-center justify-center gap-1 w-8 h-8 lg:w-auto lg:h-auto lg:px-2 lg:py-1.5 bg-blue-500 hover:bg-blue-600 text-white text-xs font-medium rounded-md transition-all duration-200 shadow-sm hover:shadow-md cursor-pointer overflow-hidden border border-blue-400 flex-shrink-0'
                          title='复制视频链接'
                        >
                          <svg
                            className='w-4 h-4 flex-shrink-0 text-white'
                            fill='none'
                            stroke='currentColor'
                            viewBox='0 0 24 24'
                          >
                            <path
                              strokeLinecap='round'
                              strokeLinejoin='round'
                              strokeWidth='2'
                              d='M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z'
                            />
                          </svg>
                          <span className='hidden lg:inline max-w-0 group-hover:max-w-[100px] overflow-hidden whitespace-nowrap transition-all duration-200 ease-in-out text-white'>
                            复制链接
                          </span>
                        </button>

                        {/* App打开 */}
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            // 获取当前浏览器URL去除域名部分，并去除开头的/
                            const currentPath = (window.location.pathname + window.location.search).replace(/^\//, '');
                            // 打开moontvplus协议
                            window.open(`moontvplus://${currentPath}`, '_blank');
                          }}
                          className='group relative flex items-center justify-center gap-1 w-8 h-8 lg:w-auto lg:h-auto lg:px-2 lg:py-1.5 bg-blue-500 hover:bg-blue-600 dark:bg-blue-600 dark:hover:bg-blue-700 text-xs font-medium rounded-md transition-all duration-200 shadow-sm hover:shadow-md cursor-pointer overflow-hidden border border-blue-600 dark:border-blue-700 flex-shrink-0'
                          title='App打开'
                        >
                          <svg
                            className='w-4 h-4 flex-shrink-0 text-white'
                            fill='none'
                            stroke='currentColor'
                            viewBox='0 0 24 24'
                            xmlns='http://www.w3.org/2000/svg'
                          >
                            <path
                              strokeLinecap='round'
                              strokeLinejoin='round'
                              strokeWidth={2}
                              d='M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z'
                            />
                          </svg>
                          <span className='hidden lg:inline max-w-0 group-hover:max-w-[100px] overflow-hidden whitespace-nowrap transition-all duration-200 ease-in-out text-white'>
                            App打开
                          </span>
                        </button>

                        {/* PC Client 打开 */}
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            const currentPath = (window.location.pathname + window.location.search).replace(/^\//, '');
                            window.open(`moontvpluspc://${currentPath}`, '_blank');
                          }}
                          className='group relative flex items-center justify-center gap-1 w-8 h-8 lg:w-auto lg:h-auto lg:px-2 lg:py-1.5 bg-emerald-500 hover:bg-emerald-600 dark:bg-emerald-600 dark:hover:bg-emerald-700 text-xs font-medium rounded-md transition-all duration-200 shadow-sm hover:shadow-md cursor-pointer overflow-hidden border border-emerald-600 dark:border-emerald-700 flex-shrink-0'
                          title='PC Client打开'
                        >
                          <svg
                            className='w-4 h-4 flex-shrink-0 text-white'
                            fill='none'
                            stroke='currentColor'
                            viewBox='0 0 24 24'
                            xmlns='http://www.w3.org/2000/svg'
                          >
                            <path
                              strokeLinecap='round'
                              strokeLinejoin='round'
                              strokeWidth={2}
                              d='M4 5a2 2 0 012-2h12a2 2 0 012 2v10a2 2 0 01-2 2H6a2 2 0 01-2-2V5zm-2 15h20M8 20h8'
                            />
                          </svg>
                          <span className='hidden lg:inline max-w-0 group-hover:max-w-[120px] overflow-hidden whitespace-nowrap transition-all duration-200 ease-in-out text-white'>
                            PC Client打开
                          </span>
                        </button>

                        {/* 创建观影室（观影室开启且未加入房间时显示） */}
                        {watchRoomContext?.isEnabled && watchRoomContext.isConnected && (
                          <button
                            onClick={(e) => {
                              e.preventDefault();
                              handleCreateWatchRoom();
                            }}
                            disabled={isCreatingRoom}
                            className='group relative flex items-center justify-center gap-1 w-8 h-8 lg:w-auto lg:h-auto lg:px-2 lg:py-1.5 bg-purple-500 hover:bg-purple-600 dark:bg-purple-600 dark:hover:bg-purple-700 text-xs font-medium rounded-md transition-all duration-200 shadow-sm hover:shadow-md cursor-pointer overflow-hidden border border-purple-600 dark:border-purple-700 flex-shrink-0 disabled:opacity-60 disabled:cursor-wait'
                            title='创建观影室'
                          >
                            {isCreatingRoom ? (
                              <Loader2 className='w-4 h-4 flex-shrink-0 text-white animate-spin' />
                            ) : (
                              <Users className='w-4 h-4 flex-shrink-0 text-white' />
                            )}
                            <span className='hidden lg:inline max-w-0 group-hover:max-w-[120px] overflow-hidden whitespace-nowrap transition-all duration-200 ease-in-out text-white'>
                              {isCreatingRoom ? '创建中' : '创建观影室'}
                            </span>
                          </button>
                        )}

                        {showExternalTranscodeButton && (
                          <button
                            onClick={async (e) => {
                              e.preventDefault();
                              await handleCreateTranscodeSession();
                            }}
                            disabled={isTranscoding}
                            className={`group relative flex items-center justify-center gap-1 w-8 h-8 lg:w-auto lg:h-auto lg:px-2 lg:py-1.5 text-xs font-medium rounded-md transition-all duration-200 shadow-sm hover:shadow-md overflow-hidden border flex-shrink-0 ${
                              isTranscoding
                                ? 'bg-amber-400 text-white border-amber-400 cursor-wait'
                                : 'bg-amber-500 hover:bg-amber-600 text-white border-amber-500 cursor-pointer'
                            }`}
                            title='转码播放'
                          >
                            {isTranscoding ? (
                              <Loader2 className='w-4 h-4 flex-shrink-0 text-white animate-spin' />
                            ) : (
                              <Router className='w-4 h-4 flex-shrink-0 text-white' />
                            )}
                            <span className='hidden lg:inline max-w-0 group-hover:max-w-[100px] overflow-hidden whitespace-nowrap transition-all duration-200 ease-in-out text-white'>
                              {isTranscoding ? '转码中' : '转码'}
                            </span>
                          </button>
                        )}

                        {/* 短剧模式：分类名命中短剧时，切到竖屏沉浸播放页
                            （本地设置禁用竖屏模式、或处于观影室内时不出这个入口） */}
                        {currentSource &&
                          currentId &&
                          !duanjuVerticalDisabled &&
                          !watchRoomContext?.currentRoom &&
                          isDuanjuTypeName(detail?.type_name || detail?.class || '') && (
                            <button
                              onClick={(e) => {
                                e.preventDefault();
                                saveCurrentPlayProgress();
                                const params = new URLSearchParams({
                                  source: currentSource,
                                  id: currentId,
                                  title: videoTitle || detail?.title || '',
                                });
                                const y = videoYear || detail?.year;
                                if (y) params.set('year', y);
                                if (fileName) params.set('fileName', fileName);
                                router.push(`/duanju/play?${params.toString()}`);
                              }}
                              className='group relative flex items-center justify-center gap-1 w-8 h-8 lg:w-auto lg:h-auto lg:px-2 lg:py-1.5 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-xs font-medium rounded-md transition-all duration-200 shadow-sm hover:shadow-md cursor-pointer overflow-hidden border border-emerald-400 flex-shrink-0'
                              title='切换到短剧竖屏模式'
                              aria-label='切换到短剧竖屏模式'
                            >
                              <svg
                                className='w-4 h-4 flex-shrink-0 text-white'
                                viewBox='0 0 24 24'
                                fill='none'
                                stroke='currentColor'
                                strokeWidth='2'
                                strokeLinecap='round'
                                strokeLinejoin='round'
                              >
                                <rect x='7' y='2' width='10' height='20' rx='2' />
                                <path d='M12 18h.01' />
                              </svg>
                              <span className='hidden lg:inline max-w-0 group-hover:max-w-[100px] overflow-hidden whitespace-nowrap transition-all duration-200 ease-in-out text-white'>
                                短剧模式
                              </span>
                            </button>
                          )}

                        {/* 快捷键说明 */}
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            setShowShortcutDialog(true);
                          }}
                          className='group relative flex items-center justify-center gap-1 w-8 h-8 lg:w-auto lg:h-auto lg:px-2 lg:py-1.5 bg-gray-200 hover:bg-gray-300 dark:bg-gray-500 dark:hover:bg-gray-400 text-xs font-medium rounded-md transition-all duration-200 shadow-sm hover:shadow-md cursor-pointer overflow-hidden border border-gray-300 dark:border-gray-500 flex-shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-gray-950'
                          title='快捷键说明'
                          aria-label='查看播放快捷键说明'
                        >
                          <Keyboard className='w-4 h-4 flex-shrink-0 text-gray-700 dark:text-gray-200' />
                          <span className='hidden lg:inline max-w-0 group-hover:max-w-[100px] overflow-hidden whitespace-nowrap transition-all duration-200 ease-in-out text-gray-700 dark:text-gray-200'>
                            快捷键
                          </span>
                        </button>

                        {/* PotPlayer */}
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            // 如果当前是代理播放模式，使用原始 URL；否则使用当前 videoUrl
                            let urlToUse = videoUrl;
                            if (sourceProxyMode && detail?.episodes && currentEpisodeIndex < detail.episodes.length) {
                              urlToUse = detail.episodes[currentEpisodeIndex];
                            }
                            // 使用代理 URL
                            const tokenParam = proxyToken ? `&token=${encodeURIComponent(proxyToken)}` : '';
                            const proxyUrl = externalPlayerAdBlock
                              ? `${window.location.origin}/api/proxy-m3u8?url=${encodeURIComponent(urlToUse)}&source=${encodeURIComponent(currentSource)}${tokenParam}`
                              : urlToUse;
                            // URL encode 避免冒号被吃掉
                            window.open(`potplayer://${proxyUrl}`, '_blank');
                          }}
                          className='group relative flex items-center justify-center gap-1 w-8 h-8 lg:w-auto lg:h-auto lg:px-2 lg:py-1.5 bg-white hover:bg-gray-100 dark:bg-gray-700 dark:hover:bg-gray-600 text-xs font-medium rounded-md transition-all duration-200 shadow-sm hover:shadow-md cursor-pointer overflow-hidden border border-gray-300 dark:border-gray-600 flex-shrink-0'
                          title='PotPlayer'
                        >
                          <img
                            src='/players/potplayer.png'
                            alt='PotPlayer'
                            className='w-4 h-4 flex-shrink-0'
                          />
                          <span className='hidden lg:inline max-w-0 group-hover:max-w-[100px] overflow-hidden whitespace-nowrap transition-all duration-200 ease-in-out text-gray-700 dark:text-gray-200'>
                            PotPlayer
                          </span>
                        </button>

                        {/* VLC */}
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            // 如果当前是代理播放模式，使用原始 URL；否则使用当前 videoUrl
                            let urlToUse = videoUrl;
                            if (sourceProxyMode && detail?.episodes && currentEpisodeIndex < detail.episodes.length) {
                              urlToUse = detail.episodes[currentEpisodeIndex];
                            }
                            // 使用代理 URL
                            const tokenParam = proxyToken ? `&token=${encodeURIComponent(proxyToken)}` : '';
                            const proxyUrl = externalPlayerAdBlock
                              ? `${window.location.origin}/api/proxy-m3u8?url=${encodeURIComponent(urlToUse)}&source=${encodeURIComponent(currentSource)}${tokenParam}`
                              : urlToUse;
                            // URL encode 避免冒号被吃掉
                            window.open(`vlc://${proxyUrl}`, '_blank');
                          }}
                          className='group relative flex items-center justify-center gap-1 w-8 h-8 lg:w-auto lg:h-auto lg:px-2 lg:py-1.5 bg-white hover:bg-gray-100 dark:bg-gray-700 dark:hover:bg-gray-600 text-xs font-medium rounded-md transition-all duration-200 shadow-sm hover:shadow-md cursor-pointer overflow-hidden border border-gray-300 dark:border-gray-600 flex-shrink-0'
                          title='VLC'
                        >
                          <img
                            src='/players/vlc.png'
                            alt='VLC'
                            className='w-4 h-4 flex-shrink-0'
                          />
                          <span className='hidden lg:inline max-w-0 group-hover:max-w-[100px] overflow-hidden whitespace-nowrap transition-all duration-200 ease-in-out text-gray-700 dark:text-gray-200'>
                            VLC
                          </span>
                        </button>

                        {/* MPV */}
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            // 如果当前是代理播放模式，使用原始 URL；否则使用当前 videoUrl
                            let urlToUse = videoUrl;
                            if (sourceProxyMode && detail?.episodes && currentEpisodeIndex < detail.episodes.length) {
                              urlToUse = detail.episodes[currentEpisodeIndex];
                            }
                            // 使用代理 URL
                            const tokenParam = proxyToken ? `&token=${encodeURIComponent(proxyToken)}` : '';
                            const proxyUrl = externalPlayerAdBlock
                              ? `${window.location.origin}/api/proxy-m3u8?url=${encodeURIComponent(urlToUse)}&source=${encodeURIComponent(currentSource)}${tokenParam}`
                              : urlToUse;
                            // URL encode 避免冒号被吃掉
                            window.open(`mpv://${proxyUrl}`, '_blank');
                          }}
                          className='group relative flex items-center justify-center gap-1 w-8 h-8 lg:w-auto lg:h-auto lg:px-2 lg:py-1.5 bg-white hover:bg-gray-100 dark:bg-gray-700 dark:hover:bg-gray-600 text-xs font-medium rounded-md transition-all duration-200 shadow-sm hover:shadow-md cursor-pointer overflow-hidden border border-gray-300 dark:border-gray-600 flex-shrink-0'
                          title='MPV'
                        >
                          <img
                            src='/players/mpv.png'
                            alt='MPV'
                            className='w-4 h-4 flex-shrink-0'
                          />
                          <span className='hidden lg:inline max-w-0 group-hover:max-w-[100px] overflow-hidden whitespace-nowrap transition-all duration-200 ease-in-out text-gray-700 dark:text-gray-200'>
                            MPV
                          </span>
                        </button>

                        {/* MX Player */}
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            // 如果当前是代理播放模式，使用原始 URL；否则使用当前 videoUrl
                            let urlToUse = videoUrl;
                            if (sourceProxyMode && detail?.episodes && currentEpisodeIndex < detail.episodes.length) {
                              urlToUse = detail.episodes[currentEpisodeIndex];
                            }
                            // 使用代理 URL
                            const tokenParam = proxyToken ? `&token=${encodeURIComponent(proxyToken)}` : '';
                            const proxyUrl = externalPlayerAdBlock
                              ? `${window.location.origin}/api/proxy-m3u8?url=${encodeURIComponent(urlToUse)}&source=${encodeURIComponent(currentSource)}${tokenParam}`
                              : urlToUse;
                            window.open(
                              `intent://${proxyUrl}#Intent;package=com.mxtech.videoplayer.ad;S.title=${encodeURIComponent(
                                videoTitle
                              )};end`,
                              '_blank'
                            );
                          }}
                          className='group relative flex items-center justify-center gap-1 w-8 h-8 lg:w-auto lg:h-auto lg:px-2 lg:py-1.5 bg-white hover:bg-gray-100 dark:bg-gray-700 dark:hover:bg-gray-600 text-xs font-medium rounded-md transition-all duration-200 shadow-sm hover:shadow-md cursor-pointer overflow-hidden border border-gray-300 dark:border-gray-600 flex-shrink-0'
                          title='MX Player'
                        >
                          <img
                            src='/players/mxplayer.png'
                            alt='MX Player'
                            className='w-4 h-4 flex-shrink-0'
                          />
                          <span className='hidden lg:inline max-w-0 group-hover:max-w-[100px] overflow-hidden whitespace-nowrap transition-all duration-200 ease-in-out text-gray-700 dark:text-gray-200'>
                            MX Player
                          </span>
                        </button>

                        {/* nPlayer */}
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            // 如果当前是代理播放模式，使用原始 URL；否则使用当前 videoUrl
                            let urlToUse = videoUrl;
                            if (sourceProxyMode && detail?.episodes && currentEpisodeIndex < detail.episodes.length) {
                              urlToUse = detail.episodes[currentEpisodeIndex];
                            }
                            // 使用代理 URL
                            const tokenParam = proxyToken ? `&token=${encodeURIComponent(proxyToken)}` : '';
                            const proxyUrl = externalPlayerAdBlock
                              ? `${window.location.origin}/api/proxy-m3u8?url=${encodeURIComponent(urlToUse)}&source=${encodeURIComponent(currentSource)}${tokenParam}`
                              : urlToUse;
                            window.open(`nplayer-${proxyUrl}`, '_blank');
                          }}
                          className='group relative flex items-center justify-center gap-1 w-8 h-8 lg:w-auto lg:h-auto lg:px-2 lg:py-1.5 bg-white hover:bg-gray-100 dark:bg-gray-700 dark:hover:bg-gray-600 text-xs font-medium rounded-md transition-all duration-200 shadow-sm hover:shadow-md cursor-pointer overflow-hidden border border-gray-300 dark:border-gray-600 flex-shrink-0'
                          title='nPlayer'
                        >
                          <img
                            src='/players/nplayer.png'
                            alt='nPlayer'
                            className='w-4 h-4 flex-shrink-0'
                          />
                          <span className='hidden lg:inline max-w-0 group-hover:max-w-[100px] overflow-hidden whitespace-nowrap transition-all duration-200 ease-in-out text-gray-700 dark:text-gray-200'>
                            nPlayer
                          </span>
                        </button>

                        {/* IINA */}
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            // 如果当前是代理播放模式，使用原始 URL；否则使用当前 videoUrl
                            let urlToUse = videoUrl;
                            if (sourceProxyMode && detail?.episodes && currentEpisodeIndex < detail.episodes.length) {
                              urlToUse = detail.episodes[currentEpisodeIndex];
                            }
                            // 使用代理 URL
                            const tokenParam = proxyToken ? `&token=${encodeURIComponent(proxyToken)}` : '';
                            const proxyUrl = externalPlayerAdBlock
                              ? `${window.location.origin}/api/proxy-m3u8?url=${encodeURIComponent(urlToUse)}&source=${encodeURIComponent(currentSource)}${tokenParam}`
                              : urlToUse;
                            window.open(
                              `iina://weblink?url=${encodeURIComponent(
                                proxyUrl
                              )}`,
                              '_blank'
                            );
                          }}
                          className='group relative flex items-center justify-center gap-1 w-8 h-8 lg:w-auto lg:h-auto lg:px-2 lg:py-1.5 bg-white hover:bg-gray-100 dark:bg-gray-700 dark:hover:bg-gray-600 text-xs font-medium rounded-md transition-all duration-200 shadow-sm hover:shadow-md cursor-pointer overflow-hidden border border-gray-300 dark:border-gray-600 flex-shrink-0'
                          title='IINA'
                        >
                          <img
                            src='/players/iina.png'
                            alt='IINA'
                            className='w-4 h-4 flex-shrink-0'
                          />
                          <span className='hidden lg:inline max-w-0 group-hover:max-w-[100px] overflow-hidden whitespace-nowrap transition-all duration-200 ease-in-out text-gray-700 dark:text-gray-200'>
                            IINA
                          </span>
                        </button>
                      </div>

                      {/* 去广告开关 */}
                      <button
                        onClick={toggleToolbarAdBlock}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all duration-200 shadow-sm hover:shadow-md cursor-pointer border flex-shrink-0 ${externalPlayerAdBlock
                          ? 'bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 text-white border-blue-400'
                          : 'bg-white hover:bg-gray-100 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600'
                          }`}
                        title={externalPlayerAdBlock ? '去广告已开启' : '去广告已关闭'}
                      >
                        <svg
                          className='w-4 h-4 flex-shrink-0'
                          fill='none'
                          stroke='currentColor'
                          viewBox='0 0 24 24'
                        >
                          {externalPlayerAdBlock ? (
                            <path
                              strokeLinecap='round'
                              strokeLinejoin='round'
                              strokeWidth='2'
                              d='M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z'
                            />
                          ) : (
                            <path
                              strokeLinecap='round'
                              strokeLinejoin='round'
                              strokeWidth='2'
                              d='M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636'
                            />
                          )}
                        </svg>
                        <span className='whitespace-nowrap'>
                          {externalPlayerAdBlock ? '去广告' : '去广告'}
                        </span>
                      </button>

                      {/* 鸿蒙 HLS.js 开关：关闭后使用原生 HLS，便于浏览器投屏 */}
                      {isHarmonyOS && isHlsPlaybackUrl(videoUrl) && (
                        <button
                          type='button'
                          onClick={() =>
                            switchHarmonyHlsPlaybackMode(
                              harmonyHlsPlaybackMode === 'hlsjs'
                                ? 'native'
                                : 'hlsjs'
                            )
                          }
                          aria-pressed={harmonyHlsPlaybackMode === 'hlsjs'}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all duration-200 shadow-sm hover:shadow-md cursor-pointer border flex-shrink-0 ${harmonyHlsPlaybackMode === 'hlsjs'
                            ? 'bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 text-white border-blue-400'
                            : 'bg-white hover:bg-gray-100 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600'
                            }`}
                          title={
                            harmonyHlsPlaybackMode === 'hlsjs'
                              ? 'HLS.js 已开启，点击切换为原生 HLS'
                              : 'HLS.js 已关闭，当前使用原生 HLS'
                          }
                        >
                          <svg
                            className='w-4 h-4 flex-shrink-0'
                            fill='none'
                            stroke='currentColor'
                            viewBox='0 0 24 24'
                          >
                            {harmonyHlsPlaybackMode === 'hlsjs' ? (
                              <path
                                strokeLinecap='round'
                                strokeLinejoin='round'
                                strokeWidth='2'
                                d='M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z'
                              />
                            ) : (
                              <path
                                strokeLinecap='round'
                                strokeLinejoin='round'
                                strokeWidth='2'
                                d='M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636'
                              />
                            )}
                          </svg>
                          <span className='whitespace-nowrap'>HLS.js</span>
                        </button>
                      )}

                      {/* 网盘挂载原生 HLS 开关：关闭 HLS.js 使用浏览器原生 HLS 直连，更快且无需代理/去广告 */}
                      {isNetdiskMountSource(currentSource) &&
                        supportsNativeHls &&
                        isHlsPlaybackUrl(videoUrl) && (
                          <button
                            type='button'
                            onClick={() =>
                              switchNetdiskHlsPlaybackMode(
                                netdiskHlsPlaybackMode === 'native'
                                  ? 'hlsjs'
                                  : 'native'
                              )
                            }
                            aria-pressed={netdiskHlsPlaybackMode === 'native'}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all duration-200 shadow-sm hover:shadow-md cursor-pointer border flex-shrink-0 ${netdiskHlsPlaybackMode === 'native'
                              ? 'bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white border-emerald-400'
                              : 'bg-white hover:bg-gray-100 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600'
                              }`}
                            title={
                              netdiskHlsPlaybackMode === 'native'
                                ? '原生 HLS 已开启（直连网盘，最快），点击切换为 HLS.js'
                                : '原生 HLS 已关闭（当前使用 HLS.js），点击切换为原生直连'
                            }
                          >
                            <svg
                              className='w-4 h-4 flex-shrink-0'
                              fill='none'
                              stroke='currentColor'
                              viewBox='0 0 24 24'
                            >
                              {netdiskHlsPlaybackMode === 'native' ? (
                                <path
                                  strokeLinecap='round'
                                  strokeLinejoin='round'
                                  strokeWidth='2'
                                  d='M13 10V3L4 14h7v7l9-11h-7z'
                                />
                              ) : (
                                <path
                                  strokeLinecap='round'
                                  strokeLinejoin='round'
                                  strokeWidth='2'
                                  d='M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636'
                                />
                              )}
                            </svg>
                            <span className='whitespace-nowrap'>原生HLS</span>
                          </button>
                        )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 选集和换源 - 在移动端始终显示，在 lg 及以上可折叠 */}
            <div
              className={`relative z-10 h-[350px] lg:h-full md:overflow-hidden transition-all duration-300 ease-in-out ${isEpisodeSelectorCollapsed
                ? 'md:col-span-1 lg:hidden lg:opacity-0 lg:scale-95'
                : 'md:col-span-1 lg:opacity-100 lg:scale-100'
                }`}
            >
              <EpisodeSelector
                totalEpisodes={totalEpisodes}
                episodes_titles={detail?.episodes_titles || []}
                richEpisodeNames={richEpisodeNames}
                value={currentEpisodeIndex + 1}
                onChange={playSync.shouldDisableControls ? () => { /* disabled */ } : handleEpisodeChange}
                onSourceChange={playSync.shouldDisableControls ? () => { /* disabled */ } : handleSourceChange}
                onLineChange={playSync.shouldDisableControls ? () => { /* disabled */ } : handleLineChange}
                isRoomMember={playSync.shouldDisableControls}
                currentSource={currentSource}
                currentId={currentId}
                episodeProgressContentKey={episodeProgressContentKey || undefined}
                videoTitle={searchTitle || videoTitle}
                availableSources={availableSources}
                sourceSearchLoading={sourceSearchLoading}
                sourceSearchError={sourceSearchError}
                onRetrySourceSearch={
                  sourceSearchLoading ? undefined : handleRetrySourceActivate
                }
                playbackLoading={!videoError && (isVideoLoading || !resolvedVideoKey ||
                  resolvedVideoKey !== lastVideoRequestKeyRef.current)}
                backgroundSourcesLoading={backgroundSourcesLoading}
                onBridgeDetail={(filled) => {
                  // 当前就是这张 tvbox 卡：把线路/剧集补进详情，选集与换源才有数据。
                  // 只在详情还没有线路时才回填：一旦有了线路，activeLine 就是以
                  // URL / 播放记录里的选中线路为准，不能被补回来的「默认第一条」顶掉。
                  setDetail((prev) =>
                    prev &&
                    prev.source === filled.source &&
                    prev.id === filled.id &&
                    getTVBoxBridgeLines(prev).length === 0
                      ? {
                          ...prev,
                          episodes: filled.episodes?.length ? filled.episodes : prev.episodes,
                          episodes_titles: filled.episodes_titles?.length
                            ? filled.episodes_titles
                            : prev.episodes_titles,
                          lines: filled.lines,
                          activeLine: filled.activeLine ?? prev.activeLine,
                        }
                      : prev
                  );
                }}
                smartSourcesRef={smartSourcesRef}
                probes={probesForEpisode(currentEpisodeIndex)}
                playingKey={detail ? sourceProbeKey(detail) : buildSourceTestKey(currentSource, currentId)}
                playerContainer={artRef}
                probeAdFilter={blockAdEnabled ? customAdFilterCodeRef : undefined}
                playbackFailed={!!videoError}
                collapsed={isEpisodeSelectorCollapsed}
                useLightTextOnBackdrop={!!tmdbBackdrop}
                onDanmakuSelect={(selection) => handleDanmakuSelect(selection, true)}
                onDanmakuEpisodesLoaded={applyDanmakuEpisodes}
                currentDanmakuSelection={currentDanmakuSelection}
                danmakuOffsets={videoTitle ? danmakuOffsets : undefined}
                onDanmakuOffsetChange={handleDanmakuOffsetChange}
                onUploadDanmaku={handleUploadDanmaku}
                episodeFilterConfig={episodeFilterConfig}
                onFilterConfigUpdate={setEpisodeFilterConfig}
                onShowToast={(message, type) => {
                  setToast({ message, type, onClose: () => setToast(null) });
                }}
              />
            </div>
          </div>
        </div>

        {!isDirectPlay && (
          <>
            {/* 详情展示 */}
            <div className='grid grid-cols-1 md:grid-cols-5 lg:grid-cols-6 gap-4'>
              {/* 文字区 */}
              <div className='md:col-span-4 lg:col-span-5'>
                <div className='p-6 flex flex-col min-h-0'>
                  {/* 标题 */}
                  <h1 className={`text-3xl font-bold mb-2 tracking-wide flex items-center flex-shrink-0 text-center md:text-left w-full flex-wrap gap-2 ${tmdbBackdrop ? 'text-white' : 'text-gray-900 dark:text-gray-100'}`}>
                    <span className={doubanAka.length > 0 ? 'relative group cursor-help' : ''}>
                      {videoTitle || '影片标题'}
                      {/* aka 悬浮提示 */}
                      {doubanAka.length > 0 && (
                        <div className='absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-3 py-2 bg-gray-800 dark:bg-gray-900 text-white text-sm rounded-lg shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 ease-out whitespace-nowrap z-[100] pointer-events-none'>
                          <div className='font-semibold text-xs text-gray-400 mb-1'>又名：</div>
                          {doubanAka.map((name, index) => (
                            <div key={index} className='text-sm'>
                              {name}
                            </div>
                          ))}
                          <div className='absolute top-full left-1/2 transform -translate-x-1/2 w-0 h-0 border-l-4 border-r-4 border-t-4 border-transparent border-t-gray-800 dark:border-t-gray-900'></div>
                        </div>
                      )}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleFavorite();
                      }}
                      className='flex-shrink-0 hover:opacity-80 transition-opacity'
                    >
                      <FavoriteIcon filled={favorited} />
                    </button>
                    {/* 网盘搜索按钮 */}
                    {netdiskSearchEnabled && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          openDrawer('pansou');
                        }}
                        className='flex-shrink-0 hover:opacity-80 transition-opacity'
                        title='搜索网盘资源'
                      >
                        <Cloud className='h-6 w-6 text-gray-700 dark:text-gray-300' />
                      </button>
                    )}
                    {/* AI问片按钮 */}
                    {aiEnabled && detail && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          openDrawer('aiChat');
                        }}
                        className='flex-shrink-0 hover:opacity-80 transition-opacity'
                        title='AI问片'
                      >
                        <Sparkles className='h-6 w-6 text-gray-700 dark:text-gray-300' />
                      </button>
                    )}
                    {/* 详情按钮 */}
                    {detail && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          openDrawer('detail');
                        }}
                        className='flex-shrink-0 hover:opacity-80 transition-opacity px-2 py-1 text-base font-medium text-gray-700 dark:text-gray-300'
                        title='详情'
                      >
                        详
                      </button>
                    )}
                    {/* 纠错按钮 - 仅小雅源显示 */}
                    {detail && detail.source === 'xiaoya' && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          openDrawer('correct');
                        }}
                        className='flex-shrink-0 hover:opacity-80 transition-opacity'
                        title='纠错'
                      >
                        <AlertCircle className='h-6 w-6 text-gray-700 dark:text-gray-300' />
                      </button>
                    )}
                    {/* 豆瓣评分显示 */}
                    {doubanRating && doubanRating.value > 0 && (
                      <div className='flex items-center gap-2 text-base font-normal'>
                        {/* 星级显示 */}
                        <div className='flex items-center gap-1'>
                          {[1, 2, 3, 4, 5].map((star) => {
                            const starValue = doubanRating.value / 2; // 转换为5星制
                            const isFullStar = star <= Math.floor(starValue);
                            const isHalfStar = !isFullStar && star <= Math.ceil(starValue) && starValue % 1 >= 0.25;

                            return (
                              <div key={star} className='relative w-5 h-5'>
                                {isFullStar ? (
                                  // 全星
                                  <svg
                                    className='w-5 h-5 text-yellow-400 fill-yellow-400'
                                    viewBox='0 0 24 24'
                                    xmlns='http://www.w3.org/2000/svg'
                                  >
                                    <path d='M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z' />
                                  </svg>
                                ) : isHalfStar ? (
                                  // 半星
                                  <>
                                    {/* 空星背景 */}
                                    <svg
                                      className='absolute w-5 h-5 text-gray-300 dark:text-gray-600 fill-gray-300 dark:fill-gray-600'
                                      viewBox='0 0 24 24'
                                      xmlns='http://www.w3.org/2000/svg'
                                    >
                                      <path d='M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z' />
                                    </svg>
                                    {/* 半星遮罩 */}
                                    <svg
                                      className='absolute w-5 h-5 text-yellow-400 fill-yellow-400'
                                      viewBox='0 0 24 24'
                                      xmlns='http://www.w3.org/2000/svg'
                                      style={{ clipPath: 'inset(0 50% 0 0)' }}
                                    >
                                      <path d='M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z' />
                                    </svg>
                                  </>
                                ) : (
                                  // 空星
                                  <svg
                                    className='w-5 h-5 text-gray-300 dark:text-gray-600 fill-gray-300 dark:fill-gray-600'
                                    viewBox='0 0 24 24'
                                    xmlns='http://www.w3.org/2000/svg'
                                  >
                                    <path d='M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z' />
                                  </svg>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        {/* 评分数值 */}
                        <span className={`font-semibold ${tmdbBackdrop ? 'text-white' : 'text-gray-700 dark:text-gray-300'}`}>
                          {doubanRating.value.toFixed(1)}
                        </span>
                        {/* 评分人数 */}
                        <span className={`text-sm ${tmdbBackdrop ? 'text-white/80' : 'text-gray-500 dark:text-gray-400'}`}>
                          ({doubanRating.count.toLocaleString()}人评价)
                        </span>
                      </div>
                    )}
                  </h1>

                  {/* 关键信息行 */}
                  <div className={`flex flex-wrap items-center gap-3 text-base mb-4 opacity-80 flex-shrink-0 ${tmdbBackdrop ? 'text-white' : ''}`}>
                    {detail?.class && (
                      <span className='text-green-600 font-semibold'>
                        {detail.class}
                      </span>
                    )}
                    {/* 优先使用 doubanYear，如果没有则使用 detail.year 或 videoYear */}
                    {(doubanYear || netdiskTMDBMeta?.year || detail?.year || videoYear) && (
                      <span>{doubanYear || netdiskTMDBMeta?.year || detail?.year || videoYear}</span>
                    )}
                    {detail?.source_name && (
                      <span
                        className={`relative group cursor-pointer border px-2 py-[1px] rounded ${detail.source === 'xiaoya' ? 'border-blue-500' : isNetdiskSource(detail.source) ? 'border-purple-500' : detail.source === 'openlist' || detail.source === 'emby' || detail.source?.startsWith('emby_') ? 'border-yellow-500' : isTVBoxBridgeSource(detail.source) ? 'border-cyan-500' : 'border-gray-500/60'
                          }`}
                        onClick={readPlayingVideoInfo}
                      >
                        {detail.source_name}
                        {/* 视频信息悬浮提示 */}
                        {currentSourceVideoInfo && (
                          <div className='absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-3 py-2 bg-gray-800 dark:bg-gray-900 text-white text-sm rounded-lg shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 ease-out whitespace-nowrap z-[100] pointer-events-none'>
                            <div className='text-sm'>
                              <div>分辨率: {currentSourceVideoInfo.quality}</div>
                              <div>码率: {currentSourceVideoInfo.bitrate}</div>
                            </div>
                            <div className='absolute top-full left-1/2 transform -translate-x-1/2 w-0 h-0 border-l-4 border-r-4 border-t-4 border-transparent border-t-gray-800 dark:border-t-gray-900'></div>
                          </div>
                        )}
                      </span>
                    )}
                    {detail?.type_name && <span>{detail.type_name}</span>}
                  </div>
                  {/* 剧情简介 */}
                  {(doubanCardSubtitle || netdiskTMDBMeta?.desc || correctedDesc || detail?.desc) && (
                    <div
                      className={`mt-0 text-base leading-relaxed opacity-90 overflow-y-auto pr-2 flex-1 min-h-0 scrollbar-hide ${tmdbBackdrop ? 'text-white' : ''}`}
                      style={{ whiteSpace: 'pre-line' }}
                    >
                      {/* card_subtitle 在前，desc 在后 */}
                      {doubanCardSubtitle && (
                        <div className='mb-3 pb-3 border-b border-gray-300 dark:border-gray-700'>
                          {doubanCardSubtitle}
                        </div>
                      )}
                      {netdiskTMDBMeta?.desc || correctedDesc || detail?.desc}
                    </div>
                  )}
                </div>
              </div>

              {/* 封面展示 */}
              <div className='hidden md:block md:col-span-1 md:order-first'>
                <div className='pl-0 py-4 pr-6 max-w-sm mx-auto'>
                  <div className='relative bg-gray-300 dark:bg-gray-700 aspect-[2/3] flex items-center justify-center rounded-xl overflow-hidden'>
                    {videoCover ? (
                      <>
                        <ProxyImage
                          originalSrc={videoCover}
                          alt={videoTitle}
                          className='w-full h-full object-cover'
                        />

                        {/* 豆瓣链接按钮 */}
                        {videoDoubanId !== 0 && (
                          <a
                            href={`https://movie.douban.com/subject/${videoDoubanId.toString()}`}
                            target='_blank'
                            rel='noopener noreferrer'
                            className='absolute top-3 left-3'
                          >
                            <div className='bg-green-500 text-white text-xs font-bold w-8 h-8 rounded-full flex items-center justify-center shadow-md hover:bg-green-600 hover:scale-[1.1] transition-all duration-300 ease-out'>
                              <svg
                                width='16'
                                height='16'
                                viewBox='0 0 24 24'
                                fill='none'
                                stroke='currentColor'
                                strokeWidth='2'
                                strokeLinecap='round'
                                strokeLinejoin='round'
                              >
                                <path d='M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71'></path>
                                <path d='M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'></path>
                              </svg>
                            </div>
                          </a>
                        )}
                      </>
                    ) : (
                      isNetdiskSource(detail?.source) ? (
                        <div className='flex flex-col items-center justify-center text-gray-500 dark:text-gray-400'>
                          <Cloud className='w-16 h-16 opacity-80' />
                        </div>
                      ) : (
                        <span className='text-gray-600 dark:text-gray-400'>
                          封面图片
                        </span>
                      )
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* 推荐区域 */}
            <SmartRecommendations
              doubanId={videoDoubanId !== 0 ? videoDoubanId : undefined}
              videoTitle={videoTitle}
            />

            {/* 豆瓣评论区域 */}
            {videoDoubanId !== 0 && enableComments && (
              <div className='mt-6 -mx-3 md:mx-0 md:px-4'>
                <div className='bg-white/50 dark:bg-gray-800/50 backdrop-blur-sm rounded-xl border border-gray-200/50 dark:border-gray-700/50 overflow-hidden'>
                  {/* 标题 */}
                  <div className='px-3 md:px-6 py-4 border-b border-gray-200 dark:border-gray-700'>
                    <h3 className='text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2'>
                      <svg className='w-5 h-5' fill='currentColor' viewBox='0 0 24 24'>
                        <path d='M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z' />
                      </svg>
                      豆瓣评论
                    </h3>
                  </div>

                  {/* 评论内容 */}
                  <div className='p-3 md:p-6'>
                    <DoubanComments doubanId={videoDoubanId} />
                  </div>
                </div>
              </div>
            )}

            {/* AI评论区域 */}
            {videoTitle && enableAIComments && (
              <div className='mt-6 -mx-3 md:mx-0 md:px-4'>
                <div className='bg-white/50 dark:bg-gray-800/50 backdrop-blur-sm rounded-xl border border-blue-200/50 dark:border-blue-700/50 overflow-hidden'>
                  {/* 标题 */}
                  <div className='px-3 md:px-6 py-4 border-b border-blue-200 dark:border-blue-700'>
                    <h3 className='text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2'>
                      <svg className='w-5 h-5 text-blue-600 dark:text-blue-400' fill='currentColor' viewBox='0 0 24 24'>
                        <path d='M13 10V3L4 14h7v7l9-11h-7z' />
                      </svg>
                      AI生成评论
                    </h3>
                  </div>

                  {/* 评论内容 */}
                  <div className='p-3 md:p-6'>
                    <AIComments movieName={videoTitle} />
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Toast通知 */}
      {toast && <Toast {...toast} />}

      <input
        ref={customSubtitleInputRef}
        type='file'
        accept={CUSTOM_SUBTITLE_ACCEPT}
        className='hidden'
        onChange={handleCustomSubtitleFileChange}
      />

      {/* 下载选集面板 */}
      <DownloadEpisodeSelector
        isOpen={showDownloadSelector}
        onClose={() => setShowDownloadSelector(false)}
        totalEpisodes={totalEpisodes}
        episodesTitles={detail?.episodes_titles || []}
        videoTitle={videoTitle}
        currentEpisodeIndex={currentEpisodeIndex}
        onDownload={handleDownloadEpisode}
        enableOfflineDownload={enableOfflineDownload}
        hasOfflinePermission={hasOfflinePermission}
      />

      {/* 弹幕过滤设置对话框 */}
      <DanmakuFilterSettings
        isOpen={showDanmakuFilterSettings}
        onClose={() => setShowDanmakuFilterSettings(false)}
        onConfigUpdate={(config) => {
          setDanmakuFilterConfig(config);
          danmakuFilterConfigRef.current = config;

          // 重新加载弹幕以应用新的过滤规则
          if (danmakuPluginRef.current) {
            try {
              danmakuPluginRef.current.load();
              console.log('弹幕过滤规则已更新，重新加载弹幕');
            } catch (error) {
              console.error('重新加载弹幕失败:', error);
            }
          }
        }}
        onShowToast={(message, type) => {
          setToast({
            message,
            type,
            onClose: () => setToast(null),
          });
        }}
      />

      {/* 快捷键说明弹窗 */}
      {showShortcutDialog && (
        <div
          className='fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 px-4 py-6 backdrop-blur-sm'
          onClick={() => setShowShortcutDialog(false)}
        >
          <div
            className='relative w-full max-w-lg overflow-hidden rounded-2xl border border-gray-200 bg-white text-gray-900 shadow-2xl shadow-black/20 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:shadow-black/40'
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            role='dialog'
            aria-modal='true'
            aria-labelledby='shortcut-dialog-title'
          >
            <div className='absolute inset-x-0 top-0 h-24 bg-gradient-to-br from-green-500/15 via-cyan-500/10 to-transparent pointer-events-none' />
            <div className='relative flex items-start justify-between gap-4 border-b border-gray-200 px-5 py-4 dark:border-gray-700'>
              <div className='flex items-center gap-3'>
                <div className='flex h-10 w-10 items-center justify-center rounded-xl border border-green-500/30 bg-green-500/10 text-green-600 dark:text-green-300'>
                  <Keyboard className='h-5 w-5' />
                </div>
                <div>
                  <h2 id='shortcut-dialog-title' className='text-base font-semibold text-gray-950 dark:text-white'>
                    播放快捷键
                  </h2>
                </div>
              </div>
              <button
                onClick={() => setShowShortcutDialog(false)}
                className='rounded-lg p-2 text-gray-500 transition-colors duration-200 hover:bg-gray-100 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 cursor-pointer dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white'
                aria-label='关闭快捷键说明'
              >
                <X className='h-5 w-5' />
              </button>
            </div>

            <div className='relative max-h-[70vh] overflow-y-auto px-5 py-4'>
              <div className='grid gap-3'>
                {PLAY_SHORTCUT_GROUPS.map((group) => (
                  <section
                    key={group.title}
                    className='rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-800/60'
                  >
                    <h3 className='mb-3 text-sm font-medium text-gray-800 dark:text-gray-200'>
                      {group.title}
                    </h3>
                    <div className='space-y-2'>
                      {group.items.map((item) => (
                        <div
                          key={`${group.title}-${item.description}`}
                          className='flex items-center justify-between gap-4 rounded-lg px-2 py-1.5 transition-colors duration-200 hover:bg-white dark:hover:bg-gray-700/70'
                        >
                          <div className='flex flex-wrap items-center gap-1.5'>
                            {item.keys.map((key, index) => (
                              <span key={`${item.description}-${key}`} className='flex items-center gap-1.5'>
                                {index > 0 && (
                                  <span className='text-xs text-gray-400 dark:text-gray-500'>+</span>
                                )}
                                <kbd className='min-w-7 rounded-md border border-gray-300 bg-white px-2 py-1 text-center text-xs font-semibold text-gray-800 shadow-sm dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100 dark:shadow-inner dark:shadow-white/5'>
                                  {key}
                                </kbd>
                              </span>
                            ))}
                          </div>
                          <span className='text-right text-xs text-gray-600 dark:text-gray-300'>
                            {item.description}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 网盘搜索弹窗 */}
      {showPansouDialog && (
        isLargeScreen ? (
          <Drawer
            isOpen={showPansouDialog}
            onClose={() => setShowPansouDialog(false)}
            title={`搜索网盘资源: ${detail?.title || ''}`}
            width='w-[400px]'
          >
            <div className='p-4'>
              <PansouSearch
                keyword={detail?.title || ''}
                triggerSearch={showPansouDialog}
              />
            </div>
          </Drawer>
        ) : (
          <div
            className='fixed inset-0 z-[10000] flex items-center justify-center bg-black/50'
            onClick={() => setShowPansouDialog(false)}
          >
            <div
              className='relative w-full max-w-4xl max-h-[80vh] overflow-y-auto bg-white dark:bg-gray-900 rounded-lg shadow-xl m-4'
              onClick={(e) => e.stopPropagation()}
            >
              {/* 弹窗头部 */}
              <div className='sticky top-0 z-10 flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900'>
                <h2 className='text-xl font-bold text-gray-900 dark:text-gray-100'>
                  搜索网盘资源: {detail?.title || ''}
                </h2>
                <button
                  onClick={() => setShowPansouDialog(false)}
                  className='p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors'
                >
                  <X className='h-5 w-5 text-gray-600 dark:text-gray-400' />
                </button>
              </div>

              {/* 弹窗内容 */}
              <div className='p-4'>
                <PansouSearch
                  keyword={detail?.title || ''}
                  triggerSearch={showPansouDialog}
                />
              </div>
            </div>
          </div>
        )
      )}

      {/* AI问片面板 */}
      {aiEnabled && detail && (
        <AIChatPanel
          isOpen={showAIChat}
          onClose={() => setShowAIChat(false)}
          context={{
            title: detail.title,
            year: detail.year,
            douban_id: videoDoubanId !== 0 ? videoDoubanId : undefined,
            currentEpisode: currentEpisodeIndex + 1,
          }}
          welcomeMessage={aiDefaultMessageWithVideo ? aiDefaultMessageWithVideo.replace('{title}', detail.title || '') : `想了解《${detail.title}》的更多信息吗？我可以帮你查询剧情、演员、评价等。`}
          useDrawer={isLargeScreen}
          drawerWidth='w-[400px]'
        />
      )}

      {/* 纠错弹窗 - 仅小雅源显示 */}
      {detail && detail.source === 'xiaoya' && (
        <CorrectDialog
          isOpen={showCorrectDialog}
          onClose={() => setShowCorrectDialog(false)}
          videoKey={`${detail.source}_${detail.id}`}
          currentTitle={detail.title}
          currentVideo={{
            tmdbId: detail.tmdb_id,
            doubanId: detail.douban_id ? String(detail.douban_id) : undefined,
            poster: detail.poster,
            releaseDate: detail.year,
            overview: detail.desc,
            voteAverage: detail.rating,
            mediaType: detail.type_name === '电影' ? 'movie' : 'tv',
          }}
          source="xiaoya"
          onCorrect={() => {
            // 纠错成功后的回调
            handleCorrectSuccess();
          }}
          useDrawer={isLargeScreen}
          drawerWidth='w-[400px]'
        />
      )}

      {/* 详情面板 */}
      {detail && (
        <DetailPanel
          isOpen={showDetailPanel}
          onClose={() => setShowDetailPanel(false)}
          title={detail.title}
          poster={detail.poster}
          doubanId={
            // 特殊源使用 tmdb，其他使用 cms（通过 doubanId）
            // 如果有豆瓣ID且不为0，传入doubanId
            detail.source === 'openlist' ||
              isNetdiskSource(detail.source) ||
              detail.source?.startsWith('emby') ||
              detail.source === 'xiaoya'
              ? undefined
              : detail.douban_id && detail.douban_id !== 0
                ? detail.douban_id
                : undefined
          }
          tmdbId={
            // 特殊源使用 tmdb
            detail.source === 'openlist' ||
              isNetdiskSource(detail.source) ||
              detail.source?.startsWith('emby') ||
              detail.source === 'xiaoya'
              ? detail.tmdb_id
              : undefined
          }
          type={detail.type_name === '电影' ? 'movie' : 'tv'}
          year={detail.year}
          currentEpisode={currentEpisodeIndex + 1}
          cmsData={
            // 非特殊源使用 cms 数据
            // 但如果有豆瓣ID且不为0，则不传入cmsData，优先使用豆瓣数据
            detail.source !== 'openlist' &&
              !isNetdiskSource(detail.source) &&
              !detail.source?.startsWith('emby') &&
              detail.source !== 'xiaoya' &&
              !(detail.douban_id && detail.douban_id !== 0)
              ? {
                desc: detail.desc,
                episodes: detail.episodes,
                episodes_titles: detail.episodes_titles,
              }
              : undefined
          }
          sourceId={detail.id}
          source={detail.source}
          useDrawer={isLargeScreen}
          drawerWidth='w-[400px]'
        />
      )}
    </PageLayout>
  );
}

// 从 localStorage 读取小雅源的纠错信息
const getXiaoyaCorrection = (source: string, id: string) => {
  try {
    const storageKey = `xiaoya_correction_${source}_${id}`;
    const correctionJson = localStorage.getItem(storageKey);
    if (correctionJson) {
      return JSON.parse(correctionJson);
    }
  } catch (error) {
    console.error('读取纠错信息失败:', error);
  }
  return null;
};

// 应用纠错信息到 detail 对象
const applyCorrection = (detail: SearchResult, correction: any): SearchResult => {
  return {
    ...detail,
    title: correction.title || detail.title,
    poster: correction.posterPath ? processImageUrl(getTMDBImageUrl(correction.posterPath)) : detail.poster,
    year: correction.releaseDate || detail.year,
    desc: correction.overview || detail.desc,
    rating: correction.voteAverage || detail.rating,
    tmdb_id: correction.tmdbId || detail.tmdb_id,
    douban_id: correction.doubanId ? (typeof correction.doubanId === 'string' ? parseInt(correction.doubanId, 10) : correction.doubanId) : detail.douban_id,
    type_name: correction.mediaType === 'movie' ? '电影' : (correction.mediaType === 'tv' ? '电视剧' : detail.type_name),
  };
};

// 批量应用纠错信息到源列表
const applyCorrectionsToSources = (sources: SearchResult[]): SearchResult[] => {
  return sources.map(source => {
    if (source.source === 'xiaoya') {
      const correction = getXiaoyaCorrection(source.source, source.id);
      if (correction) {
        return applyCorrection(source, correction);
      }
    }
    return source;
  });
};

// FavoriteIcon 组件
const FavoriteIcon = ({ filled }: { filled: boolean }) => {
  if (filled) {
    return (
      <svg
        className='h-7 w-7'
        viewBox='0 0 24 24'
        xmlns='http://www.w3.org/2000/svg'
      >
        <path
          d='M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z'
          fill='#ef4444' /* Tailwind red-500 */
          stroke='#ef4444'
          strokeWidth='2'
          strokeLinecap='round'
          strokeLinejoin='round'
        />
      </svg>
    );
  }
  return (
    <Heart className='h-7 w-7 stroke-[1] text-gray-600 dark:text-gray-300' />
  );
};

export default function PlayPage() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <PlayPageClient />
    </Suspense>
  );
}
