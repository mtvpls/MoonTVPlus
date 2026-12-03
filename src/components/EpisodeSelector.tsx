/* eslint-disable @next/next/no-img-element */

import {
  ChevronDown,
  ChevronUp,
  LayoutGrid,
  List as ListIcon,
  Link as LinkIcon,
  MoreVertical,
  Settings,
  Wand2,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { createPortal } from 'react-dom';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { DanmakuOffsets } from '@/lib/danmaku/offsets';
import type { DanmakuComment,DanmakuEpisode,DanmakuSelection } from '@/lib/danmaku/types';
import { generateStorageKey, getCachedPlayRecordsSnapshot } from '@/lib/db.client';
import { isEpisodeHiddenByFilter } from '@/lib/episode-filter';
import { loadAllLocalEpisodeProgressRecords } from '@/lib/episode-progress';
import { isNetdiskSource } from '@/lib/netdisk/source';
import { appendSpecialSourceParam } from '@/lib/special-source.client';
import { probeTVBoxBridgePlaybackLines } from '@/lib/tvbox-bridge.client';
import {
  buildSourceTestKey,
  getActiveTVBoxBridgeLine,
  getTVBoxBridgeLines,
  isTVBoxBridgeSource,
  parseTVBoxBridgePlayUrl,
  buildTVBoxBridgeSourceValue,
} from '@/lib/tvbox-bridge.shared';
import { EpisodeFilterConfig,SearchResult, SourceVideoInfo } from '@/lib/types';
import { getVideoResolutionFromM3u8, SpeedTestError } from '@/lib/utils';
import type { SpeedTestErrorType } from '@/lib/utils';

/** 线路本身不支持测速（直播 / 需要二次解析），与「测速失败」区分开展示 */
class UnsupportedLineError extends Error {
  reason?: string;
  constructor(reason?: string) {
    super(reason || '不支持测速');
    this.name = 'UnsupportedLineError';
    this.reason = reason;
  }
}

import DanmakuPanel from '@/components/DanmakuPanel';
import EpisodeFilterSettings from '@/components/EpisodeFilterSettings';
import EpisodeTitleCorrectDialog from '@/components/EpisodeTitleCorrectDialog';
import ProxyImage from '@/components/ProxyImage';
import { useLongPress } from '@/hooks/useLongPress';

/** 选集按钮上显示的短标签（数字等）；全名仍保留在 originalTitle 供长按查看 */
function getEpisodeDisplayLabel(
  title: string | undefined,
  episodeNumber: number
): string {
  if (!title) {
    return String(episodeNumber);
  }
  // OVA 单独展示
  const ovaMatch = title.match(/OVA\s*(\d+(?:\.\d+)?)/i);
  if (ovaMatch) {
    return `OVA ${ovaMatch[1]}`;
  }
  // S01E05 / s01e05 → 5
  const sxxexxMatch = title.match(/[Ss]\d+[Ee](\d{1,4}(?:\.\d+)?)/);
  if (sxxexxMatch) {
    return sxxexxMatch[1];
  }
  // 第12集 / 12话 → 12
  const zhMatch = title.match(/(?:第)?(\d+(?:\.\d+)?)(?:集|话)/);
  if (zhMatch) {
    return zhMatch[1];
  }
  // [01] / (01) → 1（网盘常见）
  const bracketMatch = title.match(/[[(【](\d+(?:\.\d+)?)[\])】]/);
  if (bracketMatch) {
    return bracketMatch[1];
  }
  // E01 / EP01 / ep.01 → 1
  const epMatch = title.match(/(?:^|[^a-zA-Z])(?:EP|E|ep|e)[.\s_-]*(\d+(?:\.\d+)?)/);
  if (epMatch) {
    return epMatch[1];
  }
  // _01_ / -01- → 1
  const sepMatch = title.match(/[_-](\d+(?:\.\d+)?)[_-]/);
  if (sepMatch) {
    return sepMatch[1];
  }
  // 纯数字开头：01.xxx / 01 xxx
  const leadingNum = title.match(/^(\d+(?:\.\d+)?)[^\d.]/);
  if (leadingNum) {
    return leadingNum[1];
  }
  // 整串就是数字
  if (/^\d+(?:\.\d+)?$/.test(title.trim())) {
    return title.trim();
  }
  return title;
}

interface EpisodeNamePopupState {
  title: string;
  x: number;
  y: number;
  placement: 'top' | 'bottom';
}

interface EpisodeButtonProps {
  episodeNumber: number;
  isActive: boolean;
  isWatched: boolean;
  originalTitle?: string;
  inactiveEpisodeClass: string;
  /** 仅 netdisk 源启用长按/右键查看全名 */
  enableOriginalNamePopup?: boolean;
  onSelect: (zeroBasedIndex: number) => void;
  onShowOriginalName: (title: string, rect: DOMRect) => void;
}

/** 单集按钮：点击选集；netdisk 时移动端长按 / 桌面右键显示原集名 popup */
const EpisodeButton: React.FC<EpisodeButtonProps> = ({
  episodeNumber,
  isActive,
  isWatched,
  originalTitle,
  inactiveEpisodeClass,
  enableOriginalNamePopup = false,
  onSelect,
  onShowOriginalName,
}) => {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const displayLabel = getEpisodeDisplayLabel(originalTitle, episodeNumber);
  // 只要返回了原始集名就允许右键/长按。即使短标签与原名相同，
  // 也不能把按钮设为 disabled，否则 PC 端不会触发 contextmenu。
  const canShowOriginalName =
    enableOriginalNamePopup && !!originalTitle && originalTitle.trim() !== '';

  const showOriginalName = useCallback(() => {
    if (!canShowOriginalName || !buttonRef.current) return;
    onShowOriginalName(originalTitle!, buttonRef.current.getBoundingClientRect());
  }, [canShowOriginalName, onShowOriginalName, originalTitle]);

  const longPressProps = useLongPress({
    onLongPress: showOriginalName,
    onClick: () => {
      if (!isActive) {
        onSelect(episodeNumber - 1);
      }
    },
    longPressDelay: 500,
  });

  return (
    <button
      ref={buttonRef}
      type='button'
      // 仅在可显示原名时保持可交互，否则当前集恢复禁用状态。
      disabled={canShowOriginalName ? undefined : isActive || undefined}
      aria-disabled={isActive || undefined}
      aria-current={isActive ? 'true' : undefined}
      onClick={() => {
        if (!isActive) {
          onSelect(episodeNumber - 1);
        }
      }}
      onContextMenu={
        canShowOriginalName
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              showOriginalName();
            }
          : undefined
      }
      {...(canShowOriginalName ? longPressProps : {})}
      className={`relative h-10 min-w-10 px-3 py-2 flex items-center justify-center text-sm font-medium rounded-md transition-all duration-200 whitespace-nowrap font-mono border ${
        canShowOriginalName ? 'select-none' : ''
      }
        ${isActive
          ? 'bg-green-500 text-white border-green-400 shadow-lg shadow-green-500/25 dark:bg-green-600 cursor-default'
          : isWatched
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 hover:scale-105 dark:bg-emerald-900/20 dark:text-emerald-300 dark:border-emerald-700/60 dark:hover:bg-emerald-900/30'
            : inactiveEpisodeClass
        }`.trim()}
      style={
        canShowOriginalName
          ? ({
              WebkitUserSelect: 'none',
              userSelect: 'none',
              WebkitTouchCallout: 'none',
            } as React.CSSProperties)
          : undefined
      }
      title={isWatched && !isActive ? '已观看过' : undefined}
    >
      {isWatched && !isActive && (
        <span className='absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400' />
      )}
      {displayLabel}
    </button>
  );
};

interface EpisodeListItemProps {
  episodeNumber: number;
  isActive: boolean;
  isWatched: boolean;
  /** 弹幕/TMDB 提供的分集名称 */
  name: string;
  inactiveRowClass: string;
  onSelect: (zeroBasedIndex: number) => void;
}

/** 单集列表行：有分集名称（弹幕/TMDB）时用列表形式展示，序号 + 名称 */
const EpisodeListItem: React.FC<EpisodeListItemProps> = ({
  episodeNumber,
  isActive,
  isWatched,
  name,
  inactiveRowClass,
  onSelect,
}) => {
  return (
    <button
      type='button'
      disabled={isActive || undefined}
      aria-current={isActive ? 'true' : undefined}
      onClick={() => {
        if (!isActive) {
          onSelect(episodeNumber - 1);
        }
      }}
      title={name}
      className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-lg border text-left transition-all duration-200 ${
        isActive
          ? 'bg-green-500 text-white border-green-400 shadow-lg shadow-green-500/25 dark:bg-green-600 cursor-default'
          : isWatched
            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-900/20 dark:text-emerald-300 dark:border-emerald-700/60 dark:hover:bg-emerald-900/30'
            : inactiveRowClass
      }`.trim()}
    >
      <span
        className={`flex-shrink-0 h-7 min-w-[1.75rem] px-1.5 flex items-center justify-center rounded-md text-xs font-mono font-semibold ${
          isActive
            ? 'bg-white/20 text-white'
            : isWatched
              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
              : 'bg-black/5 dark:bg-white/10'
        }`}
      >
        {episodeNumber}
      </span>
      <span className='flex-1 truncate text-sm font-medium'>{name}</span>
      {isWatched && !isActive && (
        <span className='flex-shrink-0 h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400' />
      )}
    </button>
  );
};

// 定义视频信息类型
type VideoInfo = SourceVideoInfo;

export interface SmartSourceCandidate {
  source: SearchResult;
  lines?: string[];
}

interface EpisodeSelectorProps {
  /** 总集数 */
  totalEpisodes: number;
  /** 剧集标题 */
  episodes_titles: string[];
  /** 弹幕/TMDB 提供的分集名称（按 episodeNumber-1 索引）；存在时选集以列表形式展示 */
  richEpisodeNames?: (string | undefined)[];
  /** 每页显示多少集，默认 50 */
  episodesPerPage?: number;
  /** 当前选中的集数（1 开始） */
  value?: number;
  /** 用户点击选集后的回调 */
  onChange?: (episodeNumber: number) => void;
  /** 换源相关 */
  onSourceChange?: (
    source: string,
    id: string,
    title: string,
    line?: string
  ) => void;
  /** 切换线路（同一源内的线路，tvbox 源可用） */
  onLineChange?: (source: string, id: string, line: string) => void;
  currentSource?: string;
  currentId?: string;
  episodeProgressContentKey?: string;
  videoTitle?: string;
  videoYear?: string;
  availableSources?: SearchResult[];
  sourceSearchLoading?: boolean;
  sourceSearchError?: string | null;
  /** 重新搜索换源（搜索失败时面板上「重试」用） */
  onRetrySourceSearch?: () => void;
  /** 后台源加载状态 */
  backgroundSourcesLoading?: boolean;
  /** 补到 tvbox 详情（线路/剧集）后回传给播放页，用于补全当前详情 */
  onBridgeDetail?: (detail: SearchResult) => void;
  /** 预计算的测速结果，避免重复测速 */
  precomputedVideoInfo?: Map<string, VideoInfo>;
  onSmartSourceCandidatesChange?: (candidates: SmartSourceCandidate[]) => void;
  /** 弹幕相关 */
  onDanmakuSelect?: (selection: DanmakuSelection) => void;
  currentDanmakuSelection?: DanmakuSelection | null;
  danmakuOffsets?: DanmakuOffsets;
  onDanmakuOffsetChange?: (field: keyof DanmakuOffsets, value: number) => void;
  onUploadDanmaku?: (comments: DanmakuComment[]) => void;
  /** 手动选集弹幕时回传该源的完整分集列表，供刷新分集标题 */
  onDanmakuEpisodesLoaded?: (episodes: DanmakuEpisode[]) => void;
  /** 观影室房员状态 - 禁用选集和换源，但保留弹幕 */
  isRoomMember?: boolean;
  /** 外层使用 TMDB 背景图时，提升深色文字对比度 */
  useLightTextOnBackdrop?: boolean;
  /** 集数过滤配置 */
  episodeFilterConfig?: EpisodeFilterConfig | null;
  onFilterConfigUpdate?: (config: EpisodeFilterConfig) => void;
  onShowToast?: (message: string, type: 'success' | 'error' | 'info') => void;
}

/**
 * 选集组件，支持分页、自动滚动聚焦当前分页标签，以及换源功能。
 */
const EpisodeSelector: React.FC<EpisodeSelectorProps> = ({
  totalEpisodes,
  episodes_titles,
  richEpisodeNames,
  episodesPerPage = 50,
  value = 1,
  onChange,
  onSourceChange,
  onLineChange,
  currentSource,
  currentId,
  episodeProgressContentKey,
  videoTitle,
  availableSources = [],
  sourceSearchLoading = false,
  sourceSearchError = null,
  onRetrySourceSearch,
  backgroundSourcesLoading = false,
  onBridgeDetail,
  precomputedVideoInfo,
  onSmartSourceCandidatesChange,
  onDanmakuSelect,
  currentDanmakuSelection,
  danmakuOffsets,
  onDanmakuOffsetChange,
  onUploadDanmaku,
  onDanmakuEpisodesLoaded,
  isRoomMember = false,
  useLightTextOnBackdrop = false,
  episodeFilterConfig = null,
  onFilterConfigUpdate,
  onShowToast,
}) => {
  const router = useRouter();
  const mutedTextClass = useLightTextOnBackdrop
    ? 'text-white/80'
    : 'text-gray-600 dark:text-gray-300';
  const faintTextClass = useLightTextOnBackdrop
    ? 'text-white/65'
    : 'text-gray-500 dark:text-gray-400';
  const inactiveTabClass = useLightTextOnBackdrop
    ? 'text-white/85 hover:text-white bg-white/10 dark:bg-white/5 hover:bg-white/15 dark:hover:bg-white/10'
    : 'text-gray-700 hover:text-green-600 bg-black/5 dark:bg-white/5 dark:text-gray-300 dark:hover:text-green-400 hover:bg-black/3 dark:hover:bg-white/3';
  const inactiveActionTextClass = useLightTextOnBackdrop
    ? 'text-white/85 hover:text-white'
    : 'text-gray-700 hover:text-green-600 dark:text-gray-300 dark:hover:text-green-400';
  const iconButtonClass = useLightTextOnBackdrop
    ? 'text-white/85 hover:text-white hover:bg-white/15'
    : 'text-gray-700 hover:text-green-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:text-green-400 dark:hover:bg-white/20';
  const inactiveEpisodeClass = useLightTextOnBackdrop
    ? 'bg-white/15 text-white border-white/10 hover:bg-white/25 hover:scale-105'
    : 'bg-gray-200 text-gray-700 border-transparent hover:bg-gray-300 hover:scale-105 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600';
  const inactiveEpisodeRowClass = useLightTextOnBackdrop
    ? 'bg-white/10 text-white border-white/10 hover:bg-white/20'
    : 'bg-gray-100 text-gray-700 border-transparent hover:bg-gray-200 dark:bg-gray-800/60 dark:text-gray-200 dark:border-white/5 dark:hover:bg-gray-700/70';
  const sourceTitleClass = useLightTextOnBackdrop
    ? 'text-white'
    : 'text-gray-900 dark:text-gray-100';
  const sourcePillTextClass = useLightTextOnBackdrop
    ? 'text-white/85'
    : 'text-gray-700 dark:text-gray-300';
  const disabledTextClass = useLightTextOnBackdrop
    ? 'text-white/45 cursor-not-allowed'
    : 'text-gray-400 dark:text-gray-500 cursor-not-allowed';

  const parseSxxExxTitle = useCallback((title?: string) => {
    const match = title?.match(/[Ss](\d+)[Ee](\d{1,4}(?:\.\d+)?)/);
    if (!match) {
      return null;
    }

    const seasonNumber = Number.parseInt(match[1], 10);
    if (!Number.isFinite(seasonNumber)) {
      return null;
    }

    return { season: seasonNumber };
  }, []);

  const episodeGroupsAsc = useMemo(() => {
    const sxxexxMatchCount = episodes_titles.reduce((count, title) => {
      return count + (parseSxxExxTitle(title) ? 1 : 0);
    }, 0);

    if (sxxexxMatchCount >= 2) {
      const seasons = new Map<number, number[]>();
      const otherEpisodes: number[] = [];

      for (let episodeNumber = 1; episodeNumber <= totalEpisodes; episodeNumber += 1) {
        const parsed = parseSxxExxTitle(episodes_titles?.[episodeNumber - 1]);
        if (!parsed) {
          otherEpisodes.push(episodeNumber);
          continue;
        }

        const episodes = seasons.get(parsed.season) ?? [];
        episodes.push(episodeNumber);
        seasons.set(parsed.season, episodes);
      }

      const seasonGroups = Array.from(seasons.entries())
        .sort(([seasonA], [seasonB]) => seasonA - seasonB)
        .map(([season, episodes]) => ({
          label: `S${String(season).padStart(2, '0')}`,
          episodes,
        }));

      if (otherEpisodes.length > 0) {
        seasonGroups.push({ label: '其他', episodes: otherEpisodes });
      }

      return seasonGroups;
    }

    const pageCount = Math.ceil(totalEpisodes / episodesPerPage);
    return Array.from({ length: pageCount }, (_, i) => {
      const start = i * episodesPerPage + 1;
      const end = Math.min(start + episodesPerPage - 1, totalEpisodes);
      return {
        label: `${start}-${end}`,
        episodes: Array.from({ length: end - start + 1 }, (_, idx) => start + idx),
      };
    });
  }, [episodesPerPage, episodes_titles, parseSxxExxTitle, totalEpisodes]);

  const pageCount = episodeGroupsAsc.length;

  // 存储每个源的视频信息
  const [videoInfoMap, setVideoInfoMap] = useState<Map<string, VideoInfo>>(
    () => new Map(precomputedVideoInfo)
  );
  // 存储正在重新测试的源
  const [retestingSources, setRetestingSources] = useState<Set<string>>(
    new Set()
  );
  const [testingLines, setTestingLines] = useState<Set<string>>(new Set());
  // 标记初始测速是否已完成
  const [initialTestingCompleted, setInitialTestingCompleted] = useState(false);
  // 标记是否正在进行全部重测
  const [isRetestingAll, setIsRetestingAll] = useState(false);
  // tvbox 卡展开的线路测速面板（按「源-id」记，展开后可选线路 / 看全部测速结果）
  const [expandedLinePanels, setExpandedLinePanels] = useState<Set<string>>(
    new Set()
  );
  const isInitialTesting = retestingSources.size > 0 && !isRetestingAll;
  const [watchedEpisodes, setWatchedEpisodes] = useState<Set<number>>(new Set());
  // 选集按钮长按/右键：原集名 popup（样式参考标题上方 aka 提示）
  const [episodeNamePopup, setEpisodeNamePopup] =
    useState<EpisodeNamePopupState | null>(null);
  const episodeNamePopupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  const clearEpisodeNamePopupTimer = useCallback(() => {
    if (episodeNamePopupTimerRef.current) {
      clearTimeout(episodeNamePopupTimerRef.current);
      episodeNamePopupTimerRef.current = null;
    }
  }, []);

  const hideEpisodeNamePopup = useCallback(() => {
    clearEpisodeNamePopupTimer();
    setEpisodeNamePopup(null);
  }, [clearEpisodeNamePopupTimer]);

  const showEpisodeNamePopup = useCallback(
    (title: string, rect: DOMRect) => {
      const gap = 8;
      const estimatedHeight = 40;
      const spaceAbove = rect.top;
      const placement: 'top' | 'bottom' =
        spaceAbove < estimatedHeight + gap ? 'bottom' : 'top';
      const x = rect.left + rect.width / 2;
      const y =
        placement === 'top' ? rect.top - gap : rect.bottom + gap;

      clearEpisodeNamePopupTimer();
      setEpisodeNamePopup({ title, x, y, placement });
      // 自动消失，避免遮挡后续操作
      episodeNamePopupTimerRef.current = setTimeout(() => {
        setEpisodeNamePopup(null);
        episodeNamePopupTimerRef.current = null;
      }, 2500);
    },
    [clearEpisodeNamePopupTimer]
  );

  useEffect(() => {
    if (!episodeNamePopup) return;

    const handleDismiss = () => hideEpisodeNamePopup();
    // 下一帧再绑定，避免触发本次的右键/触摸立即关闭
    const bindId = window.setTimeout(() => {
      window.addEventListener('scroll', handleDismiss, true);
      window.addEventListener('touchstart', handleDismiss, { passive: true });
      window.addEventListener('mousedown', handleDismiss);
      window.addEventListener('keydown', handleDismiss);
    }, 0);

    return () => {
      window.clearTimeout(bindId);
      window.removeEventListener('scroll', handleDismiss, true);
      window.removeEventListener('touchstart', handleDismiss);
      window.removeEventListener('mousedown', handleDismiss);
      window.removeEventListener('keydown', handleDismiss);
    };
  }, [episodeNamePopup, hideEpisodeNamePopup]);

  useEffect(() => {
    return () => clearEpisodeNamePopupTimer();
  }, [clearEpisodeNamePopupTimer]);

  // 使用 ref 来避免闭包问题
  const videoInfoMapRef = useRef<Map<string, VideoInfo>>(videoInfoMap);
  const sourceTestTasksRef = useRef<Map<string, Promise<void>>>(new Map());

  useEffect(() => {
    videoInfoMapRef.current = videoInfoMap;
  }, [videoInfoMap]);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      !currentSource ||
      !currentId ||
      !episodeProgressContentKey
    ) {
      setWatchedEpisodes(new Set());
      return;
    }

    const watched = new Set<number>();

    try {
      const records = getCachedPlayRecordsSnapshot();
      const record = records[generateStorageKey(currentSource, currentId)];
      if (record && record.index > 0 && record.play_time > 1) {
        watched.add(record.index);
      }
    } catch (error) {
      console.warn('[EpisodeSelector] Failed to read cached play records:', error);
    }

    try {
      const episodeRecords = loadAllLocalEpisodeProgressRecords(
        episodeProgressContentKey
      );

      for (const [episodeIndex, record] of Object.entries(episodeRecords)) {
        if (Number(record?.playTime) > 1) {
          const episodeNumber = Number(episodeIndex) + 1;
          if (episodeNumber >= 1 && episodeNumber <= totalEpisodes) {
            watched.add(episodeNumber);
          }
        }
      }
    } catch (error) {
      console.warn('[EpisodeSelector] Failed to read local episode progress:', error);
    }

    setWatchedEpisodes(watched);
  }, [currentSource, currentId, episodeProgressContentKey, totalEpisodes, value]);

  // 主要的 tab 状态：'danmaku' | 'episodes' | 'sources'
  // 默认显示选集选项卡，但如果是房员则显示弹幕
  const [activeTab, setActiveTab] = useState<'danmaku' | 'episodes' | 'sources'>(
    isRoomMember ? 'danmaku' : 'episodes'
  );

  // 当房员状态变化时，自动切换到弹幕选项卡
  useEffect(() => {
    if (isRoomMember && (activeTab === 'episodes' || activeTab === 'sources')) {
      setActiveTab('danmaku');
    }
  }, [isRoomMember, activeTab]);

  // 当前分组索引（0 开始）
  const initialPage = Math.max(
    0,
    episodeGroupsAsc.findIndex((group) => group.episodes.includes(value))
  );
  const [currentPage, setCurrentPage] = useState<number>(initialPage);

  // 是否倒序显示
  const [descending, setDescending] = useState<boolean>(false);

  // 集数过滤设置弹窗状态
  const [showFilterSettings, setShowFilterSettings] = useState<boolean>(false);

  // 手动矫正标题弹窗状态（矫正配置按 videoTitle 存 localStorage，由播放页消费）
  const [showTitleCorrect, setShowTitleCorrect] = useState<boolean>(false);

  // 集数视图模式（列表/网格）与三点菜单
  const [episodeViewMode, setEpisodeViewMode] = useState<'grid' | 'list'>(
    'grid'
  );
  // 用户是否手动切过视图（切过后不再随分集名自动切换）
  const userSetViewModeRef = useRef<boolean>(false);
  const [showEpisodeMenu, setShowEpisodeMenu] = useState<boolean>(false);
  const episodeMenuRef = useRef<HTMLDivElement>(null);

  // 读取本地"优选和测速"开关，默认开启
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

  // 读取测速超时设置，默认6秒
  const [speedTestTimeout] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('speedTestTimeout');
      if (saved !== null) {
        return Number(saved);
      }
    }
    return 6000;
  });

  /** 桥接解析（含 Spider）的独立上限。 */
  const BRIDGE_PARSE_TIMEOUT = 15000;

  // 集数过滤逻辑
  const isEpisodeFiltered = useCallback(
    (episodeNumber: number): boolean => {
      if (!episodeFilterConfig || episodeFilterConfig.rules.length === 0) {
        return false;
      }

      // 获取集数标题
      const title = episodes_titles?.[episodeNumber - 1];
      if (!title) return false;
      return isEpisodeHiddenByFilter(title, episodeFilterConfig);
    },
    [episodeFilterConfig, episodes_titles]
  );

  // 根据 descending 状态计算实际显示的分页索引
  const displayPage = useMemo(() => {
    if (descending) {
      return pageCount - 1 - currentPage;
    }
    return currentPage;
  }, [currentPage, descending, pageCount]);

  useEffect(() => {
    const currentEpisode = Math.max(1, Math.min(value, totalEpisodes));
    const nextPage = episodeGroupsAsc.findIndex((group) =>
      group.episodes.includes(currentEpisode)
    );

    if (nextPage >= 0) {
      setCurrentPage(nextPage);
    }
  }, [episodeGroupsAsc, totalEpisodes, value]);

  /**
   * tvbox 搜索结果的线路只有 /api/detail 才知道（搜索阶段 episodes 一律为空）。
   * 换源列表里的卡片大多来自搜索结果，测速前要先补一次详情，否则既没有线路、
   * 也没有可测的播放地址。结果做进程内缓存，详情是懒加载且各卡片共用同一 id。
   */
  const bridgeDetailCacheRef = useRef<Map<string, Promise<SearchResult | null>>>(
    new Map()
  );
  /** 已拿到的详情（同步可读），getSourceTestEntries 同步展开线路用 */
  const bridgeDetailMapRef = useRef<Map<string, SearchResult>>(new Map());
  /** 正在展开线路的卡，避免同一轮测速里重复补详情 */
  const bridgeExpandRef = useRef<Map<string, Promise<void>>>(new Map());
  /** 已经补过详情的 tvbox 卡 key（成功失败都记，避免反复打桥接） */
  const expandedBridgeKeysRef = useRef<Set<string>>(new Set());
  const [bridgeExpandTick, setBridgeExpandTick] = useState(0);

  const getSourceWithBridgeDetail = useCallback((source: SearchResult) => {
    // 播放页已经选定线路时，以它的详情为准，测速缓存不能覆盖当前线路。
    if (getTVBoxBridgeLines(source).length > 0) return source;
    const cached = bridgeDetailMapRef.current.get(`${source.source}-${source.id}`);
    return cached ? { ...source, ...cached } : source;
  }, []);

  const displayedSources = useMemo(
    () => availableSources.map(getSourceWithBridgeDetail),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 详情缓存保存在 ref 中，通过 tick 刷新卡片。
    [availableSources, bridgeExpandTick, getSourceWithBridgeDetail]
  );

  const getBridgeDetail = useCallback(
    (source: SearchResult, line?: string): Promise<SearchResult | null> => {
      // 指定线路时不走「默认第一条」的缓存，单独请求
      const cacheKey = line
        ? `${source.source}-${source.id}@${line}`
        : `${source.source}-${source.id}`;
      const cached = bridgeDetailCacheRef.current.get(cacheKey);
      if (cached) return cached;

      const request = (async () => {
        const controller = new AbortController();
        const timeout = setTimeout(
          () => controller.abort(),
          BRIDGE_PARSE_TIMEOUT
        );
        try {
          // 搜索结果的 tvbox 源带的是裸 siteKey，统一换成 tvbox: 前缀，源名称/线路才认得出来
          const detailSource = isTVBoxBridgeSource(source.source)
            ? source.source
            : buildTVBoxBridgeSourceValue(source.source);
          const response = await fetch(
            appendSpecialSourceParam(
              `/api/source-detail?source=${encodeURIComponent(
                detailSource
              )}&id=${encodeURIComponent(source.id)}&title=${encodeURIComponent(
                source.title
              )}${line ? `&line=${encodeURIComponent(line)}` : ''}`
            ),
            { signal: controller.signal }
          );
          if (!response.ok) throw new Error('获取线路详情失败');
          const detail = (await response.json()) as SearchResult;
          if (!detail) throw new Error('线路详情为空');
          // 详情里带着站点 key；万一桥接回包缺了，按请求源补上，否则会被当成普通源
          if (!detail.source) detail.source = detailSource;
          if (getTVBoxBridgeLines(detail).length === 0) {
            throw new Error('线路详情为空');
          }
          // 详情本身进缓存：测速条目直接复用它，不必再等第二次详情请求
          // 同一张卡可能有「默认线路」和「选中线路」两份详情，合并保存，后到的线路不丢
          const cardKey = `${source.source}-${source.id}`;
          const previous = bridgeDetailMapRef.current.get(cardKey);
          bridgeDetailMapRef.current.set(cardKey, {
            ...(previous || detail),
            ...detail,
            // 已经有过活动线路就别被后到的默认详情（第一条）顶掉：
            // 播放中选中的线路以 URL / 播放记录为准
            activeLine: previous?.activeLine ?? detail.activeLine,
            episodes: previous?.activeLine
              ? previous.episodes
              : detail.episodes?.length
                ? detail.episodes
                : previous?.episodes || [],
            episodes_titles: previous?.activeLine
              ? previous.episodes_titles || []
              : detail.episodes?.length
                ? detail.episodes_titles || []
                : previous?.episodes_titles || [],
          });
          if (line) setBridgeExpandTick((tick) => tick + 1);
          return detail;
        } catch {
          // 失败不缓存，下次重测可以再试
          bridgeDetailCacheRef.current.delete(cacheKey);
          if (!line) {
            bridgeDetailMapRef.current.delete(`${source.source}-${source.id}`);
          }
          return null;
        } finally {
          clearTimeout(timeout);
        }
      })();

      bridgeDetailCacheRef.current.set(cacheKey, request);
      return request;
    },
    []
  );

  /**
   * 测速探测地址。
   *
   * tvbox 线路的播放地址是本地懒解析接口（/api/tvbox-bridge/play），直接测它测的是
   * 本地接口，而且它会 307 跳转到跨域的媒体地址，浏览器 fetch 必然失败。
   * 所以先走 /api/tvbox-bridge/probe（同源、JSON）拿到真实媒体地址；
   * 直播 / 需二次解析的线路 probe 会回 unsupported，界面显示「不支持测速」。
   */
  const resolveSpeedTestUrl = useCallback(
    async (
      episodeUrl: string,
      signal?: AbortSignal
    ): Promise<
      | { kind: 'url'; url: string }
      | { kind: 'unsupported'; reason?: string }
      | { kind: 'failed' }
    > => {
      const play = parseTVBoxBridgePlayUrl(episodeUrl);
      if (!play) return { kind: 'url', url: episodeUrl };
      try {
        const data = (
          await probeTVBoxBridgePlaybackLines([episodeUrl], signal)
        ).get(episodeUrl);
        if (data && !data.ok && data.unsupported) {
          return { kind: 'unsupported', reason: data.reason };
        }
        if (!data?.ok) return { kind: 'failed' };
        if (typeof data.url !== 'string' || !data.url) return { kind: 'failed' };
        return { kind: 'url', url: data.url };
      } catch {
        return { kind: 'failed' };
      }
    },
    []
  );

  /**
   * 测一次播放地址。
   *
   * TVBox 线路解析后与普通源共用浏览器测速。
   */
  const probeStream = useCallback(
    async (episodeUrl: string): Promise<
      Awaited<ReturnType<typeof getVideoResolutionFromM3u8>>
    > => {
      if (!parseTVBoxBridgePlayUrl(episodeUrl)) {
        return getVideoResolutionFromM3u8(episodeUrl, speedTestTimeout);
      }

      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), BRIDGE_PARSE_TIMEOUT);
      });
      let resolved: Awaited<ReturnType<typeof resolveSpeedTestUrl>> | null;
      try {
        resolved = await Promise.race([
          resolveSpeedTestUrl(episodeUrl, controller.signal),
          timeout,
        ]);
      } finally {
        clearTimeout(timer);
        controller.abort();
      }
      if (!resolved) {
        throw new SpeedTestError('timeout', '解析播放地址超时');
      }
      if (resolved.kind === 'unsupported') {
        throw new UnsupportedLineError(resolved.reason);
      }
      if (resolved.kind === 'failed') {
        throw new SpeedTestError('unreachable', '获取媒体流地址失败');
      }

      return getVideoResolutionFromM3u8(resolved.url, speedTestTimeout);
    },
    [resolveSpeedTestUrl, speedTestTimeout]
  );

  // 详情已由 testSource 展开，这里只探测对应线路的地址。
  const getVideoInfo = useCallback(async (source: SearchResult, line?: string) => {
    // tvbox 源按线路分别测速，key 里带线路名；其他源保持「源-id」
    const sourceKey = buildSourceTestKey(source.source, source.id, line);

    const testable = source;

    const lineInfo = line
      ? getTVBoxBridgeLines(testable).find((item) => item.name === line)
      : undefined;
    const episodes = lineInfo ? lineInfo.episodes : testable.episodes;

    // 没有剧集就没有可测的地址。这里必须落一个终态并把 key 标成已测，
    // 否则这张卡/这条线路永远停在「等待测速」，也永远不会触发「测完」判断。
    if (!episodes || episodes.length === 0) {
      const emptyInfo: VideoInfo = {
        quality: '错误',
        loadSpeed: '未知',
        pingTime: 0,
        bitrate: '未知',
        hasError: true,
        errorType: 'unreachable',
        reason: '无剧集',
      };
      videoInfoMapRef.current.set(sourceKey, emptyInfo);
      setVideoInfoMap((prev) => new Map(prev).set(sourceKey, emptyInfo));
      return;
    }
    const episodeUrl =
      episodes.length > 1 ? episodes[1] : episodes[0];

    const writeErrorInfo = (errorType: SpeedTestErrorType) => {
      const errorInfo: VideoInfo = {
        quality: '错误',
        loadSpeed: '未知',
        pingTime: 0,
        bitrate: '未知',
        hasError: true,
        errorType,
      };
      videoInfoMapRef.current.set(sourceKey, errorInfo);
      setVideoInfoMap((prev) => new Map(prev).set(sourceKey, errorInfo));
    };

    setTestingLines((prev) => new Set(prev).add(sourceKey));
    try {
      const info = await probeStream(episodeUrl);
      if (isTVBoxBridgeSource(source.source) && info.loadSpeed === '未知') {
        writeErrorInfo('timeout');
        return;
      }
      videoInfoMapRef.current.set(sourceKey, info);
      setVideoInfoMap((prev) => new Map(prev).set(sourceKey, info));
    } catch (error) {
      if (error instanceof UnsupportedLineError) {
        // 直播 / 需二次解析：占位成「不支持测速」，不当成故障
        const unsupportedInfo: VideoInfo = {
          quality: '错误',
          loadSpeed: '未知',
          pingTime: 0,
          bitrate: '未知',
          unsupported: true,
          reason: error.reason,
        };
        videoInfoMapRef.current.set(sourceKey, unsupportedInfo);
        setVideoInfoMap((prev) => new Map(prev).set(sourceKey, unsupportedInfo));
        return;
      }
      // 失败时保存错误状态，并区分超时与无法访问
      const errorType: SpeedTestErrorType =
        error instanceof SpeedTestError ? error.type : 'unreachable';
      writeErrorInfo(errorType);
    } finally {
      setTestingLines((prev) => {
        const next = new Set(prev);
        next.delete(sourceKey);
        return next;
      });
    }
  }, [probeStream]);

  /**
   * 一张卡的所有测速条目（同步）。
   *
   * tvbox 源是「一源一卡 + 卡内多线路」，进入播放后的线路测速是**全部线路**
   * （优选阶段的 5 条上限只作用于搜索阶段，不在这里）。
   * 来自搜索结果的 tvbox 卡没有 lines，此时只返回「源-id」这一条占位，
   * 由 ensureSourceExpanded 补完详情再把状态替换成按线路展开的版本。
   */
  const getSourceTestEntries = useCallback(
    (source: SearchResult): Array<{ key: string; line?: string; isActive?: boolean }> => {
      if (!isTVBoxBridgeSource(source.source)) {
        return [{ key: buildSourceTestKey(source.source, source.id) }];
      }
      const displaySource = getSourceWithBridgeDetail(source);
      const lines = getTVBoxBridgeLines(displaySource);
      if (lines.length === 0) {
        return [{ key: buildSourceTestKey(source.source, source.id) }];
      }
      // 播放中的卡用播放页给的活动线路，其余卡用详情里的默认线路（第一条）
      const isPlayingCard =
        source.source === currentSource && source.id === currentId;
      const activeLine = getActiveTVBoxBridgeLine({
        ...displaySource,
        activeLine: isPlayingCard ? displaySource.activeLine : undefined,
      })?.name;
      return lines.map((line) => ({
        key: buildSourceTestKey(source.source, source.id, line.name),
        line: line.name,
        isActive: line.name === activeLine,
      }));
    },
    [getSourceWithBridgeDetail, currentSource, currentId]
  );

  /**
   * 补到详情的当前 tvbox 卡回传给播放页。
   *
   * 从历史记录 / 搜索结果直接进入播放时，详情可能缺剧集，选集和换源都不可用；
   * 换源页补到的详情正好补上（带线路的那一刻回传一次）。
   */
  const mergeBridgeDetail = useCallback(
    (detail: SearchResult) => {
      if (
        currentSource === detail.source &&
        currentId === detail.id &&
        getTVBoxBridgeLines(detail).length > 0
      ) {
        onBridgeDetail?.(detail);
      }
    },
    [currentId, currentSource, onBridgeDetail]
  );

  /**
   * 搜索结果的 tvbox 卡先补详情，再按线路测速。
   *
   * 搜索阶段 episodes / lines 一律为空，不补详情既没有可测地址，
   * 也不知道有几条线路。补到后记进 bridgeDetailMapRef，测速条目按线路展开；
   * bridgeExpandTick 让测速批量任务在下一轮重新计算（不依赖父组件是否回填 availableSources）。
   * 同一张卡只补一次（expandedBridgeKeysRef），失败也不重试，避免反复打桥接。
   */
  const ensureSourceExpanded = useCallback(
    async (source: SearchResult) => {
      if (!isTVBoxBridgeSource(source.source) || !source.id) return;
      const cardKey = `${source.source}-${source.id}`;
      if (getTVBoxBridgeLines(getSourceWithBridgeDetail(source)).length > 0) return;
      // 已尝试的详情不自动重拉，失败的卡由单卡重测或全部重测触发重试。
      if (expandedBridgeKeysRef.current.has(cardKey)) return;
      const running = bridgeExpandRef.current.get(cardKey);
      if (running) return running;

      // 播放中的卡按它真正生效的线路取详情，别用默认第一条把选中线路顶掉
      const line =
        source.source === currentSource && source.id === currentId
          ? source.activeLine
          : undefined;

      const task = (async () => {
        try {
          const detail = await getBridgeDetail(source, line);
          if (detail) {
            // 缓存里带着 siteKey；搜索结果是裸 key 时补上 tvbox: 前缀，线路才认得出来
            mergeBridgeDetail({
              ...detail,
              source: isTVBoxBridgeSource(source.source)
                ? source.source
                : buildTVBoxBridgeSourceValue(detail.source || source.source),
            });
            setBridgeExpandTick((tick) => tick + 1);
          }
        } finally {
          // 成功失败都记；失败会写入卡片测速结果，手动重测时清除标记。
          expandedBridgeKeysRef.current.add(cardKey);
        }
      })();

      bridgeExpandRef.current.set(cardKey, task);
      try {
        await task;
      } finally {
        bridgeExpandRef.current.delete(cardKey);
      }
    },
    [getBridgeDetail, getSourceWithBridgeDetail, mergeBridgeDetail, currentSource, currentId]
  );

  /** 一张卡是否已经全部测过（tvbox 要求每条线路都有结果） */
  const isSourceFullyTested = useCallback(
    (source: SearchResult) => {
      const entries = getSourceTestEntries(source);
      if (entries.length === 0) return false;
      return entries.every((entry) => videoInfoMapRef.current.has(entry.key));
    },
    [getSourceTestEntries]
  );

  /** 测一张卡：tvbox 源逐条线路测（全部线路），同一站点内限 2 条并发，避免被源站限流 */
  const testSource = useCallback(
    async (source: SearchResult) => {
      const cardKey = `${source.source}-${source.id}`;
      const running = sourceTestTasksRef.current.get(cardKey);
      if (running) return running;

      setRetestingSources((prev) => new Set(prev).add(cardKey));
      const task = (async () => {
        await ensureSourceExpanded(source);
        const testable = getSourceWithBridgeDetail(source);
        const entries = getSourceTestEntries(testable).filter(
          (entry) => !videoInfoMapRef.current.has(entry.key)
        );
        // 每条线路的解析从 probeStream 的超时窗口内开始，不能在这里先等整批解析。
        // 一条完成后马上显示结果并继续下一条，慢线路不阻塞其他线路。
        let nextIndex = 0;
        const worker = async () => {
          while (nextIndex < entries.length) {
            const entry = entries[nextIndex++];
            await getVideoInfo(testable, entry.line);
          }
        };
        await Promise.all(
          Array.from({ length: Math.min(2, entries.length) }, worker)
        );
      })();
      sourceTestTasksRef.current.set(cardKey, task);
      try {
        await task;
      } finally {
        sourceTestTasksRef.current.delete(cardKey);
        setRetestingSources((prev) => {
          const next = new Set(prev);
          next.delete(cardKey);
          return next;
        });
      }
    },
    [ensureSourceExpanded, getSourceWithBridgeDetail, getSourceTestEntries, getVideoInfo]
  );

  // 重测所有源的函数
  const retestAllSources = useCallback(async () => {
    if (!availableSources.length || sourceTestTasksRef.current.size > 0) return;

    setIsRetestingAll(true);

    // 重测期间把卡上所有线路都标成「测速中」，已测出的旧结果先清掉，避免显示成没在动
    const replacedKeys = new Set<string>();
    availableSources.forEach((source) => {
      // 搜索结果里的 tvbox 卡此刻还没展开线路，补详情后 key 会变，干脆连占位 key 一起清
      replacedKeys.add(buildSourceTestKey(source.source, source.id));
      getSourceTestEntries(source).forEach((entry) => replacedKeys.add(entry.key));
    });
    setVideoInfoMap((prev) => {
      const next = new Map(prev);
      replacedKeys.forEach((key) => next.delete(key));
      return next;
    });
    replacedKeys.forEach((key) => videoInfoMapRef.current.delete(key));

    // 上次补详情失败的卡这一轮重新补，旧的失败提示一并清掉
    expandedBridgeKeysRef.current.clear();

    // 每张卡先补详情，再按线路实测；补详情失败也写入失败结果，允许手动重试。
    const sourcesToTest = availableSources.filter((source) => {
      if (source.source === 'openlist' || source.source === 'emby' || source.source.startsWith('emby_') || source.source === 'xiaoya') {
        return false;
      }
      return true;
    });
    // 分批测速，每批最多5个源，tvbox 卡内按线路展开测全部线路
    const batchSize = 5;
    try {
      for (let i = 0; i < sourcesToTest.length; i += batchSize) {
        const batch = sourcesToTest.slice(i, i + batchSize);
        await Promise.all(batch.map((source) => testSource(source)));
      }
    } finally {
      setIsRetestingAll(false);
    }
  }, [availableSources, getSourceTestEntries, testSource]);

  // 当有预计算结果时，先合并到videoInfoMap中
  useEffect(() => {
    if (precomputedVideoInfo && precomputedVideoInfo.size > 0) {
      // 原子性地更新两个状态，避免时序问题
      setVideoInfoMap((prev) => {
        const newMap = new Map(prev);
        precomputedVideoInfo.forEach((value, key) => {
          newMap.set(key, value);
        });
        return newMap;
      });

      // 已有的逐线路结果无需重复探测。
      precomputedVideoInfo.forEach((info, key) => {
        videoInfoMapRef.current.set(key, info);
      });
    }
  }, [precomputedVideoInfo]);

  /**
   * 一批卡里挑出「线路已展开、且还没测完」的卡。
   *
   * tvbox 卡来自搜索结果时先补详情；已带线路的卡直接参与测速。
   * 完成与否只看逐线路结果，不把开始请求当作测完。
   */
  const pickPendingSources = useCallback(
    async (sources: SearchResult[]) => {
      const candidates = sources.filter(
        (source) =>
          source.source !== 'openlist' &&
          source.source !== 'emby' &&
          !source.source.startsWith('emby_') &&
          source.source !== 'xiaoya'
      );
      const pendingSources: SearchResult[] = [];
      for (const source of candidates) {
        if (isSourceFullyTested(source)) continue;
        pendingSources.push(getSourceWithBridgeDetail(source));
      }
      return pendingSources;
    },
    [getSourceWithBridgeDetail, isSourceFullyTested]
  );

  // 初始列表与后台新增结果共用同一条测速流程，每张卡只有一个正在执行的任务。
  useEffect(() => {
    let cancelled = false;
    const fetchVideoInfosInBatches = async () => {
      if (
        !optimizationEnabled || // 若关闭测速则直接退出
        isRetestingAll ||
        activeTab !== 'sources' ||
        availableSources.length === 0
      )
        return;

      const pendingSources = await pickPendingSources(availableSources);

      if (cancelled) return;
      if (pendingSources.length === 0) {
        setInitialTestingCompleted(true);
        return;
      }

      const batchSize = 5;

      for (let start = 0; start < pendingSources.length; start += batchSize) {
        if (cancelled) return;
        const batch = pendingSources.slice(start, start + batchSize);
        await Promise.all(batch.map((source) => testSource(source)));
      }

      // 初始测速完成后，标记为已完成
      if (!cancelled) setInitialTestingCompleted(true);
    };

    fetchVideoInfosInBatches();
    return () => { cancelled = true; };
  }, [activeTab, availableSources, pickPendingSources, testSource, optimizationEnabled, backgroundSourcesLoading, bridgeExpandTick, isRetestingAll]);

  // 根据 descending 状态决定分组标签的排序和内容
  const categories = useMemo(() => {
    const groups = descending ? [...episodeGroupsAsc].reverse() : episodeGroupsAsc;
    return groups.map((group) => group.label);
  }, [episodeGroupsAsc, descending]);

  const categoryContainerRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // 添加鼠标悬停状态管理
  const [isCategoryHovered, setIsCategoryHovered] = useState(false);

  // 阻止页面竖向滚动
  const preventPageScroll = useCallback((e: WheelEvent) => {
    if (isCategoryHovered) {
      e.preventDefault();
    }
  }, [isCategoryHovered]);

  // 处理滚轮事件，实现横向滚动
  const handleWheel = useCallback((e: WheelEvent) => {
    if (isCategoryHovered && categoryContainerRef.current) {
      e.preventDefault(); // 阻止默认的竖向滚动

      const container = categoryContainerRef.current;
      const scrollAmount = e.deltaY * 2; // 调整滚动速度

      // 根据滚轮方向进行横向滚动
      container.scrollBy({
        left: scrollAmount,
        behavior: 'smooth'
      });
    }
  }, [isCategoryHovered]);

  // 添加全局wheel事件监听器
  useEffect(() => {
    if (isCategoryHovered) {
      // 鼠标悬停时阻止页面滚动
      document.addEventListener('wheel', preventPageScroll, { passive: false });
      document.addEventListener('wheel', handleWheel, { passive: false });
    } else {
      // 鼠标离开时恢复页面滚动
      document.removeEventListener('wheel', preventPageScroll);
      document.removeEventListener('wheel', handleWheel);
    }

    return () => {
      document.removeEventListener('wheel', preventPageScroll);
      document.removeEventListener('wheel', handleWheel);
    };
  }, [isCategoryHovered, preventPageScroll, handleWheel]);

  // 当分页切换时，将激活的分页标签滚动到视口中间
  useEffect(() => {
    const btn = buttonRefs.current[displayPage];
    const container = categoryContainerRef.current;
    if (btn && container) {
      // 手动计算滚动位置，只滚动分页标签容器
      const containerRect = container.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      const scrollLeft = container.scrollLeft;

      // 计算按钮相对于容器的位置
      const btnLeft = btnRect.left - containerRect.left + scrollLeft;
      const btnWidth = btnRect.width;
      const containerWidth = containerRect.width;

      // 计算目标滚动位置，使按钮居中
      const targetScrollLeft = btnLeft - (containerWidth - btnWidth) / 2;

      // 平滑滚动到目标位置
      container.scrollTo({
        left: targetScrollLeft,
        behavior: 'smooth',
      });
    }
  }, [displayPage, pageCount]);

  // 处理换源tab点击，只在点击时才搜索
  const handleSourceTabClick = () => {
    setActiveTab('sources');
  };

  const handleCategoryClick = useCallback(
    (index: number) => {
      if (descending) {
        // 在倒序时，需要将显示索引转换为实际索引
        setCurrentPage(pageCount - 1 - index);
      } else {
        setCurrentPage(index);
      }
    },
    [descending, pageCount]
  );

  const handleEpisodeClick = useCallback(
    (episodeNumber: number) => {
      if (episodeNumber + 1 === value) {
        return;
      }

      onChange?.(episodeNumber);
    },
    [onChange, value]
  );

  const handleSourceClick = useCallback(
    (source: SearchResult) => {
      // tvbox 一源一卡，卡内当前选中的线路随换源一起带过去
      onSourceChange?.(
        source.source,
        source.id,
        source.title,
        getActiveTVBoxBridgeLine(source)?.name
      );
    },
    [onSourceChange]
  );

  // 解析网速字符串，转换为 KB/s 数值用于排序
  const parseSpeedToKBps = useCallback((speedStr: string): number => {
    if (!speedStr || speedStr === '未知' || speedStr === '测量中...') {
      return -1; // 无效速度返回 -1，排在最后
    }

    const match = speedStr.match(/^([\d.]+)\s*(KB\/s|MB\/s)$/);
    if (!match) {
      return -1;
    }

    const value = parseFloat(match[1]);
    const unit = match[2];

    // 统一转换为 KB/s
    return unit === 'MB/s' ? value * 1024 : value;
  }, []);

  /**
   * 一张卡「当前展示」的测速结果 key。
   *
   * 非 tvbox 源 = `源-id`；tvbox 源取卡上选中线路的结果（播放中的卡 = 实际播放的线路，
   * 其余卡 = 默认第一条线路），保证卡片上显示的分辨率/速度与实际会播放的线路一致。
   * 卡上还没有 lines 时（搜索结果）回退到无线路 key，等详情补回后自动切到线路 key。
   */
  const getSourceInfoEntry = useCallback(
    (source: SearchResult) => {
      const entries = getSourceTestEntries(source);
      const usedKey = `${source.source}-${source.id}`;
      if (entries.length === 1 && entries[0].key === usedKey) return entries[0];
      // 播放中的卡默认展示实际播放线路；用户在看线路面板时跟着面板里的「当前」走
      const preferredKey =
        source.source === currentSource && source.id === currentId
          ? expandedLinePanels.has(usedKey)
            ? getActiveTVBoxBridgeLine(source)?.name
            : undefined
          : undefined;
      return (
        entries.find((entry) => preferredKey && entry.line === preferredKey) ||
        entries.find((entry) => entry.isActive) ||
        entries[0]
      );
    },
    [getSourceTestEntries, expandedLinePanels, currentSource, currentId]
  );

  const sourcesBySpeed = useMemo(() => {
    return displayedSources
      .map((source) => {
        const { key } = getSourceInfoEntry(source);
        const info = videoInfoMap.get(key);
        // 保持换源列表的排序：测速失败或不支持测速的源排在未测之前。
        const speed = !info
          ? -1
          : info.hasError || info.unsupported
            ? 0
            : parseSpeedToKBps(info.loadSpeed);
        return { source, speed, failed: info?.hasError };
      })
      .sort((a, b) => b.speed - a.speed);
  }, [displayedSources, getSourceInfoEntry, parseSpeedToKBps, videoInfoMap]);

  const isCurrentSourceCard = useCallback(
    (source: SearchResult) =>
      source.source?.toString() === currentSource?.toString() &&
      source.id?.toString() === currentId?.toString(),
    [currentSource, currentId]
  );

  const orderedSources = useMemo(() => {
    const sources = initialTestingCompleted
      ? sourcesBySpeed.map(({ source }) => source)
      : [...displayedSources];
    return sources.sort(
      (a, b) => Number(isCurrentSourceCard(b)) - Number(isCurrentSourceCard(a))
    );
  }, [displayedSources, initialTestingCompleted, isCurrentSourceCard, sourcesBySpeed]);

  useEffect(() => {
    if (!onSmartSourceCandidatesChange) return;
    const tested: SmartSourceCandidate[] = [];
    const untested: SmartSourceCandidate[] = [];
    const failedTests: SmartSourceCandidate[] = [];
    for (const { source, speed, failed } of sourcesBySpeed) {
      const lines = isTVBoxBridgeSource(source.source)
        ? getSourceTestEntries(source)
            .flatMap(({ key, line }) => {
              if (!line) return [];
              const info = videoInfoMap.get(key);
              const lineSpeed = info?.hasError
                ? -2
                : parseSpeedToKBps(info?.loadSpeed || '');
              return [{ line, speed: lineSpeed }];
            })
            .sort((a, b) => b.speed - a.speed)
            .map(({ line }) => line)
        : undefined;
      const candidate = { source, lines };
      if (failed) {
        // 测速采样的剧集可能与正在播放的不同，留到最后按当前集检查。
        failedTests.push(candidate);
      } else {
        (speed > 0 ? tested : untested).push(candidate);
      }
    }
    untested.sort((a, b) => (b.source.weight ?? 0) - (a.source.weight ?? 0));
    onSmartSourceCandidatesChange([...tested, ...untested, ...failedTests]);
  }, [
    getSourceTestEntries,
    onSmartSourceCandidatesChange,
    parseSpeedToKBps,
    sourcesBySpeed,
    videoInfoMap,
  ]);

  // 重新测试单个源
  const handleRetestSource = useCallback(
    async (source: SearchResult, e: React.MouseEvent) => {
      e.stopPropagation(); // 阻止事件冒泡，避免触发换源
      const sourceKey = `${source.source}-${source.id}`;
      if (sourceTestTasksRef.current.has(sourceKey)) return;

      // 标记为正在测试
      setRetestingSources((prev) => new Set(prev).add(sourceKey));

      // 上次补详情失败的卡允许再打一次桥接（「重试」按钮走的就是这里），
      // 缓存里失败的结果已在 getBridgeDetail 里清掉
      expandedBridgeKeysRef.current.delete(sourceKey);

      // 执行测试（tvbox 卡：先补详情，再把该卡所有线路一起重测）
      try {
        await ensureSourceExpanded(source);
        const testKeys = [sourceKey, ...getSourceTestEntries(source).map((entry) => entry.key)];
        setVideoInfoMap((prev) => {
          const next = new Map(prev);
          testKeys.forEach((key) => next.delete(key));
          return next;
        });

        // 同步更新 ref
        testKeys.forEach((key) => {
          videoInfoMapRef.current.delete(key);
        });

        await testSource(source);
      } finally {
        // 无论成功或失败，都移除测试标记
        setRetestingSources((prev) => {
          const newSet = new Set(prev);
          newSet.delete(sourceKey);
          return newSet;
        });
      }
    },
    [ensureSourceExpanded, getSourceTestEntries, testSource]
  );

  const currentEpisodeGroup = episodeGroupsAsc[currentPage] ?? {
    label: '',
    episodes: [],
  };

  // 弹幕/TMDB 提供了分集名称时，选集改为列表形式展示
  const hasRichEpisodeNames = useMemo(
    () =>
      Array.isArray(richEpisodeNames) &&
      richEpisodeNames.some((n) => !!n && n.trim() !== ''),
    [richEpisodeNames]
  );

  // 无有效分集名（弹幕+TMDB 两路都失败）→ 无条件强制网格，避免残留列表视图用「第x集」兜底填满；
  // 有分集名时才自动列表，且尊重用户手动切换
  useEffect(() => {
    if (!hasRichEpisodeNames) {
      setEpisodeViewMode('grid');
      return;
    }
    if (userSetViewModeRef.current) return;
    setEpisodeViewMode('list');
  }, [hasRichEpisodeNames]);

  // 点击菜单外部关闭三点菜单
  useEffect(() => {
    if (!showEpisodeMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        episodeMenuRef.current &&
        !episodeMenuRef.current.contains(e.target as Node)
      ) {
        setShowEpisodeMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () =>
      document.removeEventListener('mousedown', handleClickOutside);
  }, [showEpisodeMenu]);

  return (
    <div className='md:ml-2 px-4 py-0 h-full rounded-xl bg-black/10 dark:bg-white/5 flex flex-col border border-white/0 dark:border-white/30 overflow-hidden'>
      {/* 主要的 Tab 切换 - 无缝融入设计 */}
      <div className='flex mb-1 -mx-6 flex-shrink-0'>
        {/* 选集选项卡 */}
        <div
          onClick={() => !isRoomMember && setActiveTab('episodes')}
          className={`flex-1 py-3 px-6 text-center transition-all duration-200 font-medium relative
            ${isRoomMember ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}
            ${activeTab === 'episodes'
              ? 'text-green-600 dark:text-green-400'
              : inactiveTabClass
            }
          `.trim()}
        >
          选集
          {isRoomMember && <span className="ml-1 text-xs">🔒</span>}
        </div>

        {/* 换源选项卡 */}
        <div
          onClick={() => !isRoomMember && handleSourceTabClick()}
          className={`flex-1 py-3 px-6 text-center transition-all duration-200 font-medium relative
            ${isRoomMember ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}
            ${activeTab === 'sources'
              ? 'text-green-600 dark:text-green-400'
              : inactiveTabClass
            }
          `.trim()}
        >
          换源
          {isRoomMember && <span className="ml-1 text-xs">🔒</span>}
        </div>

        {/* 弹幕选项卡 */}
        <div
          onClick={() => setActiveTab('danmaku')}
          className={`flex-1 py-3 px-6 text-center cursor-pointer transition-all duration-200 font-medium
            ${activeTab === 'danmaku'
              ? 'text-green-600 dark:text-green-400'
              : inactiveTabClass
            }
          `.trim()}
        >
          弹幕
        </div>
      </div>

      {/* 弹幕 Tab 内容 */}
      {activeTab === 'danmaku' && onDanmakuSelect && (
        <div className='flex-1 min-h-0 overflow-hidden'>
          <DanmakuPanel
            videoTitle={videoTitle || ''}
            currentEpisodeIndex={value - 1}
            onDanmakuSelect={onDanmakuSelect}
            currentSelection={currentDanmakuSelection || null}
            offsets={danmakuOffsets}
            onOffsetChange={onDanmakuOffsetChange}
            onUploadDanmaku={onUploadDanmaku}
            onEpisodesLoaded={onDanmakuEpisodesLoaded}
          />
        </div>
      )}

      {/* 选集 Tab 内容 */}
      {activeTab === 'episodes' && (
        <>
          {/* 分类标签 */}
          <div className='relative z-30 flex items-center gap-4 mb-4 border-b border-gray-300 dark:border-gray-700 -mx-6 px-6 flex-shrink-0'>
            <div
              className='flex-1 overflow-x-auto'
              ref={categoryContainerRef}
              onMouseEnter={() => setIsCategoryHovered(true)}
              onMouseLeave={() => setIsCategoryHovered(false)}
            >
              <div className='flex gap-2 min-w-max'>
                {categories.map((label, idx) => {
                  const isActive = idx === displayPage;
                  return (
                    <button
                      key={label}
                      ref={(el) => {
                        buttonRefs.current[idx] = el;
                      }}
                      onClick={() => handleCategoryClick(idx)}
                      className={`w-20 relative py-2 text-sm font-medium transition-colors whitespace-nowrap flex-shrink-0 text-center 
                        ${isActive
                          ? 'text-green-500 dark:text-green-400'
                          : inactiveActionTextClass
                        }
                      `.trim()}
                    >
                      {label}
                      {isActive && (
                        <div className='absolute bottom-0 left-0 right-0 h-0.5 bg-green-500 dark:bg-green-400' />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
            {/* 向上/向下按钮 */}
            <button
              className={`flex-shrink-0 w-8 h-8 rounded-md flex items-center justify-center ${iconButtonClass} transition-colors transform translate-y-[-4px]`}
              onClick={() => {
                // 切换集数排序（正序/倒序）
                setDescending((prev) => !prev);
              }}
            >
              <svg
                className='w-4 h-4'
                fill='none'
                stroke='currentColor'
                viewBox='0 0 24 24'
              >
                <path
                  strokeLinecap='round'
                  strokeLinejoin='round'
                  strokeWidth='2'
                  d='M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4'
                />
              </svg>
            </button>
            {/* 更多菜单（集数视图切换 / 集数屏蔽 / 手动矫正标题） */}
            <div
              className='relative flex-shrink-0 transform translate-y-[-4px]'
              ref={episodeMenuRef}
            >
              <button
                className={`w-8 h-8 rounded-md flex items-center justify-center ${iconButtonClass} transition-colors`}
                onClick={() => setShowEpisodeMenu((v) => !v)}
                title='更多'
                aria-haspopup='menu'
                aria-expanded={showEpisodeMenu}
              >
                <MoreVertical className='w-4 h-4' />
              </button>
              {showEpisodeMenu && (
                <div
                  className='absolute right-0 top-9 z-50 min-w-[9rem] rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-lg py-1'
                  role='menu'
                >
                  <button
                    role='menuitem'
                    className='w-full flex items-center gap-2 px-3 py-2 text-sm text-left text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors'
                    onClick={() => {
                      userSetViewModeRef.current = true;
                      setEpisodeViewMode((m) =>
                        m === 'list' ? 'grid' : 'list'
                      );
                      setShowEpisodeMenu(false);
                    }}
                  >
                    {episodeViewMode === 'list' ? (
                      <LayoutGrid className='w-4 h-4' />
                    ) : (
                      <ListIcon className='w-4 h-4' />
                    )}
                    <span>
                      {episodeViewMode === 'list' ? '网格视图' : '列表视图'}
                    </span>
                  </button>
                  <button
                    role='menuitem'
                    className='w-full flex items-center gap-2 px-3 py-2 text-sm text-left text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors'
                    onClick={() => {
                      setShowFilterSettings(true);
                      setShowEpisodeMenu(false);
                    }}
                  >
                    <Settings className='w-4 h-4' />
                    <span>集数屏蔽</span>
                  </button>
                  <button
                    role='menuitem'
                    className='w-full flex items-center gap-2 px-3 py-2 text-sm text-left text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors'
                    onClick={() => {
                      setShowTitleCorrect(true);
                      setShowEpisodeMenu(false);
                    }}
                  >
                    <Wand2 className='w-4 h-4' />
                    <span>手动矫正标题</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* 集数列表（列表视图）/ 网格 */}
          {episodeViewMode === 'list' ? (
            <div className='flex flex-col gap-2 overflow-y-auto flex-1 content-start pb-4'>
              {(() => {
                const episodes = descending
                  ? [...currentEpisodeGroup.episodes].reverse()
                  : currentEpisodeGroup.episodes;
                // 过滤掉被屏蔽的集数，但保持原有索引
                return episodes
                  .filter(episodeNumber => !isEpisodeFiltered(episodeNumber))
                  .map((episodeNumber) => {
                    const rawName = richEpisodeNames?.[episodeNumber - 1];
                    const name =
                      rawName && rawName.trim() !== ''
                        ? rawName.trim()
                        : `第 ${episodeNumber} 集`;
                    return (
                      <EpisodeListItem
                        key={episodeNumber}
                        episodeNumber={episodeNumber}
                        isActive={episodeNumber === value}
                        isWatched={watchedEpisodes.has(episodeNumber)}
                        name={name}
                        inactiveRowClass={inactiveEpisodeRowClass}
                        onSelect={handleEpisodeClick}
                      />
                    );
                  });
              })()}
            </div>
          ) : (
            <div className='flex flex-wrap gap-3 overflow-y-auto flex-1 content-start pb-4'>
              {(() => {
                const episodes = descending
                  ? [...currentEpisodeGroup.episodes].reverse()
                  : currentEpisodeGroup.episodes;
                // 过滤掉被屏蔽的集数，但保持原有索引
                return episodes
                  .filter(episodeNumber => !isEpisodeFiltered(episodeNumber))
                  .map((episodeNumber) => (
                    <EpisodeButton
                      key={episodeNumber}
                      episodeNumber={episodeNumber}
                      isActive={episodeNumber === value}
                      isWatched={watchedEpisodes.has(episodeNumber)}
                      originalTitle={episodes_titles?.[episodeNumber - 1]}
                      inactiveEpisodeClass={inactiveEpisodeClass}
                      enableOriginalNamePopup={isNetdiskSource(currentSource)}
                      onSelect={handleEpisodeClick}
                      onShowOriginalName={showEpisodeNamePopup}
                    />
                  ));
              })()}
            </div>
          )}
        </>
      )}

      {/* 换源 Tab 内容 */}
      {activeTab === 'sources' && (
        <div className='flex min-h-0 min-w-0 flex-1 flex-col mt-2'>
          {/* 全部重测按钮 - 右上角 */}
          {!sourceSearchLoading && availableSources.length > 0 && (
            <div className='flex justify-end mb-2 px-2 pb-2 border-b border-gray-300 dark:border-gray-700'>
              <button
                onClick={retestAllSources}
                disabled={isRetestingAll || retestingSources.size > 0 || isInitialTesting}
                className={`text-xs font-medium transition-colors ${
                  isRetestingAll || retestingSources.size > 0 || isInitialTesting
                    ? disabledTextClass
                    : 'text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 cursor-pointer'
                }`}
              >
                {isRetestingAll ? '重测中...' : isInitialTesting ? '测速中...' : '全部重测'}
              </button>
            </div>
          )}

          {!sourceSearchLoading &&
            !backgroundSourcesLoading &&
            availableSources.length === 0 && (
              <div className='flex items-center justify-center py-8'>
                <div className='text-center'>
                  <div className='text-gray-400 text-2xl mb-2'>📺</div>
                  <p className={`text-sm ${mutedTextClass}`}>
                    暂无可用的换源
                  </p>
                </div>
              </div>
            )}

          {(displayedSources.length > 0 || sourceSearchLoading || backgroundSourcesLoading || sourceSearchError) && (
              <div className='min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto space-y-2 pb-20'>
                {orderedSources
                  .map((source, index) => {
                    const isCurrentSource = isCurrentSourceCard(source);
                    // tvbox 是「一源一卡 + 卡内线路选择器」
                    const bridgeLines = getTVBoxBridgeLines(source);
                    const activeLine = getActiveTVBoxBridgeLine(source);
                    const cardKey = `${source.source}-${source.id}`;
                    const linePanelOpen = expandedLinePanels.has(cardKey);
                    const activeEpisodeCount =
                      activeLine?.episodes.length ?? source.episodes.length;
                    return (
                      <div
                        key={`${source.source}-${source.id}`}
                        onClick={() =>
                          !isCurrentSource && handleSourceClick(source)
                        }
                        className={`flex min-w-0 w-full items-start gap-3 px-2 py-3 rounded-lg transition-all select-none duration-200 relative
                      ${isCurrentSource
                         ? 'bg-green-500/10 dark:bg-green-500/20 border-green-500/30 border'
                          : 'hover:bg-gray-200/50 dark:hover:bg-white/10 hover:scale-[1.02] cursor-pointer'
                          }`.trim()}
                      >
                        {/* 封面 */}
                        <div className='flex-shrink-0 w-12 h-20 bg-gray-300 dark:bg-gray-600 rounded overflow-hidden flex items-center justify-center'>
                          {source.source === 'directplay' ? (
                            <LinkIcon className='w-6 h-6 text-blue-500' />
                          ) : source.poster ? (
                            <ProxyImage
                              originalSrc={source.poster}
                              alt={source.title}
                              className='w-full h-full object-cover'
                              retryOnError={false}
                              onError={(e) => {
                                const target = e.target as HTMLImageElement;
                                target.style.display = 'none';
                              }}
                            />
                          ) : null}
                        </div>

                        {/* 信息区域 */}
                        <div className='flex-1 min-w-0 flex flex-col justify-between min-h-20 gap-1'>
                          {/* 标题和分辨率 - 顶部 */}
                          <div className='flex items-start justify-between gap-3 h-6'>
                            <div className='flex-1 min-w-0 relative group/title'>
                              <h3 className={`font-medium text-base truncate ${sourceTitleClass} leading-none`}>
                                {source.title}
                              </h3>
                              {/* 标题级别的 tooltip - 第一个元素不显示 */}
                              {index !== 0 && (
                                <div className='absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-3 py-1 bg-gray-800 text-white text-xs rounded-md shadow-lg opacity-0 invisible group-hover/title:opacity-100 group-hover/title:visible transition-all duration-200 ease-out delay-100 whitespace-nowrap z-[500] pointer-events-none'>
                                  {source.title}
                                  <div className='absolute top-full left-1/2 transform -translate-x-1/2 w-0 h-0 border-l-4 border-r-4 border-t-4 border-transparent border-t-gray-800'></div>
                                </div>
                              )}
                            </div>
                            {(() => {
                              const sourceKey = getSourceInfoEntry(source).key;
                              const videoInfo = videoInfoMap.get(sourceKey);

                              if (videoInfo && videoInfo.quality !== '未知') {
                                if (videoInfo.unsupported) {
                                  return (
                                    <div
                                      title={
                                        videoInfo.reason
                                          ? `${videoInfo.reason}，不支持测速`
                                          : '不支持测速'
                                      }
                                      className='bg-gray-500/10 dark:bg-gray-400/20 text-gray-500 dark:text-gray-400 px-1.5 py-0 rounded text-xs flex-shrink-0 min-w-[50px] text-center'
                                    >
                                      不支持测速
                                    </div>
                                  );
                                }
                                if (videoInfo.hasError) {
                                  return (
                                    <div className='bg-gray-500/10 dark:bg-gray-400/20 text-red-600 dark:text-red-400 px-1.5 py-0 rounded text-xs flex-shrink-0 min-w-[50px] text-center'>
                                      {videoInfo.errorType === 'timeout'
                                        ? '超时'
                                        : '无法访问'}
                                    </div>
                                  );
                                } else {
                                  // 根据分辨率设置不同颜色：2K、4K为紫色，1080p、720p为绿色，其他为黄色
                                  const isUltraHigh = ['4K', '2K'].includes(
                                    videoInfo.quality
                                  );
                                  const isHigh = ['1080p', '720p'].includes(
                                    videoInfo.quality
                                  );
                                  const textColorClasses = isUltraHigh
                                    ? 'text-purple-600 dark:text-purple-400'
                                    : isHigh
                                      ? 'text-green-600 dark:text-green-400'
                                      : 'text-yellow-600 dark:text-yellow-400';

                                  return (
                                    <div
                                      className={`bg-gray-500/10 dark:bg-gray-400/20 ${textColorClasses} px-1.5 py-0 rounded text-xs flex-shrink-0 min-w-[50px] text-center`}
                                    >
                                      {videoInfo.quality}
                                    </div>
                                  );
                                }
                              }

                              return null;
                            })()}
                          </div>

                          {/* 源名称和集数信息 - 垂直居中 */}
                          <div className='flex min-w-0 items-center justify-between gap-2'>
                            <span title={source.source_name} className={`min-w-0 truncate text-xs px-2 py-1 border rounded ${sourcePillTextClass} ${
                              source.source === 'xiaoya' ? 'border-blue-500' : isNetdiskSource(source.source) ? 'border-purple-500' : source.source === 'openlist' || source.source === 'emby' || source.source?.startsWith('emby_')
                           ? 'border-yellow-500'
                                : isTVBoxBridgeSource(source.source) ? 'border-cyan-500'
                                : 'border-gray-500/60'
                      }`}>
                              {source.source_name}
                            </span>
                            {activeEpisodeCount > 1 && (
                              <span className={`shrink-0 whitespace-nowrap text-xs ${faintTextClass} font-medium`}>
                                {activeEpisodeCount} 集
                              </span>
                            )}
                          </div>

                          {/* tvbox：卡内线路选择器（点击不触发换源卡片本身） */}
                          {bridgeLines.length > 1 && (
                            <div
                              className='flex min-w-0 w-full items-center gap-1 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
                              onClick={(e) => e.stopPropagation()}
                            >
                              {bridgeLines.map((line) => {
                                // 只有正在播放的卡才标出「选中线路」，避免每张卡都亮着默认线路
                                // 其余卡片还没被选择，不把默认第一条标成当前线路。
                                const isActive =
                                  isCurrentSource &&
                                  line.name === activeLine?.name;
                                // 每条线路各自有测速结果，状态直接标在线路上
                                const lineInfo = videoInfoMap.get(
                                  buildSourceTestKey(
                                    source.source,
                                    source.id,
                                    line.name
                                  )
                                );
                                const isLineTesting =
                                  !lineInfo &&
                                  testingLines.has(
                                    buildSourceTestKey(
                                      source.source,
                                      source.id,
                                      line.name
                                    )
                                  );
                                return (
                                  <button
                                    key={line.name}
                                    type='button'
                                    title={
                                      lineInfo
                                        ? lineInfo.unsupported
                                          ? `${lineInfo.reason || '该线路'}，不支持测速`
                                          : lineInfo.hasError
                                            ? lineInfo.errorType === 'timeout'
                                              ? '测速超时'
                                              : '源无法访问'
                                            : `${lineInfo.quality} · ${lineInfo.loadSpeed} · ${lineInfo.pingTime}ms`
                                        : isLineTesting
                                          ? '测速中...'
                                          : '等待测速'
                                    }
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      // 当前卡：原地换线路（保留进度）；
                                      // 其他卡：等同于换到该源的那条线路
                                      if (isCurrentSource) {
                                        onLineChange?.(
                                          source.source,
                                          source.id,
                                          line.name
                                        );
                                      } else {
                                        onSourceChange?.(
                                          source.source,
                                          source.id,
                                          source.title,
                                          line.name
                                        );
                                      }
                                    }}
                                    className={`flex-shrink-0 flex items-center gap-1 px-2 py-0.5 rounded border text-xs transition-colors ${
                                      lineInfo?.hasError
                                        ? 'border-red-500/40 text-red-600 dark:text-red-400'
                                        : isActive
                                        ? 'border-green-500/60 bg-green-500/15 text-green-700 dark:text-green-300'
                                        : `border-gray-500/30 ${sourcePillTextClass} ${
                                            useLightTextOnBackdrop
                                              ? 'hover:bg-white/15'
                                              : 'hover:bg-gray-200/60 dark:hover:bg-white/10'
                                          }`
                                    } ${lineInfo?.unsupported ? 'opacity-60' : ''}`}
                                  >
                                    {line.name}
                                    {lineInfo && lineInfo.unsupported && (
                                      <span className='text-[10px] opacity-70'>
                                        不支持测速
                                      </span>
                                    )}
                                    {isLineTesting && (
                                      <span className='text-[10px] opacity-70'>
                                        测速中
                                      </span>
                                    )}
                                    {lineInfo &&
                                      !lineInfo.hasError &&
                                      !lineInfo.unsupported &&
                                      lineInfo.loadSpeed !== '未知' && (
                                        <span className='text-[10px] opacity-70'>
                                          {lineInfo.loadSpeed}
                                        </span>
                                      )}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {/* tvbox：每条线路先显示名称，测速数据另起一行自动换行。
                              点行即切线路（当前卡原地换线路，其他卡换到该源）。 */}
                          {bridgeLines.length > 1 && (
                            <div
                              className='flex min-w-0 flex-col gap-1'
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type='button'
                                title={
                                  linePanelOpen
                                    ? '收起线路测速'
                                    : '展开线路测速'
                                }
                                onClick={() =>
                                  setExpandedLinePanels((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(cardKey)) next.delete(cardKey);
                                    else next.add(cardKey);
                                    return next;
                                  })
                                }
                                className={`flex items-center gap-1 self-start px-1.5 py-0.5 rounded text-[11px] transition-colors ${
                                  linePanelOpen
                                    ? 'text-green-600 dark:text-green-400 bg-green-500/10'
                                    : `${
                                        useLightTextOnBackdrop
                                          ? 'text-white/80'
                                          : 'text-gray-500 dark:text-gray-400'
                                      } ${
                                        useLightTextOnBackdrop
                                          ? 'hover:bg-white/15 hover:text-white'
                                          : 'hover:bg-gray-200/60 dark:hover:bg-white/10'
                                      }`
                                }`}
                              >
                                {linePanelOpen ? (
                                  <ChevronUp className='w-3 h-3' />
                                ) : (
                                  <ChevronDown className='w-3 h-3' />
                                )}
                                线路测速 · {bridgeLines.length} 条
                              </button>
                              {linePanelOpen && (
                                <div className='min-w-0 rounded-md border border-gray-500/20 dark:border-white/10 bg-white/40 dark:bg-black/20 py-0.5'>
                                  {bridgeLines.map((line) => {
                                    const lineKey = buildSourceTestKey(
                                      source.source,
                                      source.id,
                                      line.name
                                    );
                                    const lineInfo = videoInfoMap.get(lineKey);
                                    // 只有这条线路的任务在执行时才显示测速中。
                                    const lineTesting =
                                      !lineInfo && testingLines.has(lineKey);
                                    const lineActive =
                                      isCurrentSource &&
                                      line.name === activeLine?.name;
                                    const lineSpeed =
                                      lineInfo &&
                                      !lineInfo.hasError &&
                                      !lineInfo.unsupported &&
                                      lineInfo.loadSpeed !== '未知'
                                        ? lineInfo.loadSpeed
                                        : null;
                                    const lineState = lineInfo
                                      ? lineInfo.unsupported
                                        ? (lineInfo.reason || '不支持测速')
                                        : lineInfo.hasError
                                          ? lineInfo.errorType === 'timeout'
                                            ? '测速超时'
                                            : '无法访问'
                                          : null
                                      : lineTesting
                                        ? '测速中'
                                        : '未测速';
                                    return (
                                      <button
                                        key={line.name}
                                        type='button'
                                        onClick={() => {
                                          if (isCurrentSource) {
                                            onLineChange?.(
                                              source.source,
                                              source.id,
                                              line.name
                                            );
                                          } else {
                                            onSourceChange?.(
                                              source.source,
                                              source.id,
                                              source.title,
                                              line.name
                                            );
                                          }
                                        }}
                                        className={`w-full min-w-0 flex flex-col items-stretch gap-1.5 overflow-hidden px-2 py-2 text-left text-xs rounded transition-colors ${
                                          lineActive
                                            ? 'bg-green-500/15 text-green-700 dark:text-green-300'
                                            : `${sourcePillTextClass} ${
                                                useLightTextOnBackdrop
                                                  ? 'hover:bg-white/15'
                                                  : 'hover:bg-gray-200/60 dark:hover:bg-white/10'
                                              }`
                                        }`}
                                      >
                                        <span className='flex min-w-0 items-start gap-2'>
                                          <span title={line.name} className='min-w-0 flex-1 truncate leading-5'>
                                            {line.name}
                                          </span>
                                          {lineActive && (
                                            <span className='shrink-0 whitespace-nowrap text-[10px] leading-5 px-1 rounded bg-green-500/20 text-green-700 dark:text-green-300'>
                                              当前
                                            </span>
                                          )}
                                          {!lineSpeed && (
                                            <span
                                              className={`min-w-0 max-w-[55%] break-words text-right text-[11px] leading-5 ${
                                                lineInfo?.hasError
                                                  ? 'text-red-500/90 dark:text-red-400'
                                                  : useLightTextOnBackdrop
                                                    ? 'text-white/70'
                                                    : 'text-gray-500 dark:text-gray-400'
                                              }`}
                                            >
                                              {lineState}
                                            </span>
                                          )}
                                        </span>
                                        {lineSpeed ? (
                                          <span className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 tabular-nums'>
                                            <span className='whitespace-nowrap text-green-600 dark:text-green-400'>
                                              {lineSpeed}
                                            </span>
                                            <span className='whitespace-nowrap text-orange-600 dark:text-orange-400'>
                                              {lineInfo?.pingTime}ms
                                            </span>
                                            {lineInfo?.bitrate &&
                                              lineInfo.bitrate !== '未知' && (
                                                <span className='whitespace-nowrap text-purple-600 dark:text-purple-400'>
                                                  {lineInfo.bitrate}
                                                </span>
                                              )}
                                            {lineInfo?.quality &&
                                              lineInfo.quality !== '未知' && (
                                                <span
                                                  className={`whitespace-nowrap ${
                                                    useLightTextOnBackdrop
                                                      ? 'text-white/70'
                                                      : 'text-gray-500 dark:text-gray-400'
                                                  }`}
                                                >
                                                  {lineInfo.quality}
                                                </span>
                                              )}
                                          </span>
                                        ) : null}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}

                          {/* 网络信息 - 底部 */}
                          <div className='flex min-w-0 flex-wrap items-end justify-between gap-x-3 gap-y-1 min-h-6'>
                            <div className='flex min-w-0 flex-wrap items-end gap-x-3 gap-y-1'>
                              {(() => {
                                const sourceKey = getSourceInfoEntry(source).key;
                                const videoInfo = videoInfoMap.get(sourceKey);
                                if (videoInfo) {
                                  if (videoInfo.unsupported) {
                                    return (
                                      <div className='text-gray-500 dark:text-gray-400 font-medium text-xs'>
                                        不支持测速
                                      </div>
                                    );
                                  }
                                  if (!videoInfo.hasError) {
                                    return (
                                      <div className='flex min-w-0 flex-wrap items-end gap-x-3 gap-y-1 text-xs'>
                                        <div className='whitespace-nowrap text-green-600 dark:text-green-400 font-medium text-xs'>
                                          {videoInfo.loadSpeed}
                                        </div>
                                        <div className='whitespace-nowrap text-orange-600 dark:text-orange-400 font-medium text-xs'>
                                          {videoInfo.pingTime}ms
                                        </div>
                                        {videoInfo.bitrate && videoInfo.bitrate !== '未知' && (
                                          <div className='whitespace-nowrap text-purple-600 dark:text-purple-400 font-medium text-xs'>
                                            {videoInfo.bitrate}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  } else {
                                    return (
                                      <div className='text-red-500/90 dark:text-red-400 font-medium text-xs'>
                                        {videoInfo.errorType === 'timeout'
                                          ? '测速超时'
                                          : '源无法访问'}
                                      </div>
                                    );
                                  }
                                }
                                return null;
                              })()}
                            </div>
                            {/* 重新测试按钮 */}
                            {(() => {
                              // 私人影库、Emby 和小雅不显示重新测试按钮
                              if (source.source === 'openlist' || source.source === 'emby' || source.source.startsWith('emby_') || source.source === 'xiaoya') {
                                return null;
                              }

                              // 卡片整体一个「重测」态，测速结果按当前线路取
                              const retestKey = `${source.source}-${source.id}`;
                              const isTesting = retestingSources.has(retestKey);
                              const videoInfo = videoInfoMap.get(
                                getSourceInfoEntry(source).key
                              );

                              // 只有第一次测试完成后（有测速数据）才显示重新测试按钮
                              if (videoInfo) {
                                return (
                                  <button
                                    onClick={(e) => handleRetestSource(source, e)}
                                    disabled={isTesting}
                                    className={`text-xs font-medium transition-colors ${
                                      isTesting
                                        ? disabledTextClass
                                        : 'text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 cursor-pointer'
                                    }`}
                                  >
                                    {isTesting ? '测试中...' : '重新测试'}
                                  </button>
                                );
                              }
                              return null;
                            })()}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                {/* 搜索与后台加载共用底部提示 */}
                {(sourceSearchLoading || backgroundSourcesLoading) && (
                  <div className='flex items-center justify-center py-6 border-t border-gray-300 dark:border-gray-700'>
                    <div className='animate-spin rounded-full h-6 w-6 border-b-2 border-green-500'></div>
                    <span className={`ml-2 text-sm ${mutedTextClass}`}>
                      正在加载更多播放源...
                    </span>
                  </div>
                )}
                {/* 搜索失败与重试放在列表底部、搜索入口的分割线之前。 */}
                {sourceSearchError && !sourceSearchLoading && (
                  <div
                    className={`flex items-center gap-2 px-2 py-1.5 rounded text-xs ${
                      useLightTextOnBackdrop
                        ? 'bg-black/30 text-white/80'
                        : 'bg-red-500/10 text-red-600 dark:text-red-400'
                    }`}
                  >
                    <span className='flex-1 truncate' title={sourceSearchError}>
                      {availableSources.length > 0
                        ? '换源搜索失败，已有结果仍可用'
                        : `搜索失败：${sourceSearchError}`}
                    </span>
                    <button
                      onClick={() => onRetrySourceSearch?.()}
                      className={`shrink-0 font-medium transition-colors ${
                        useLightTextOnBackdrop
                          ? 'text-white hover:text-white/80'
                          : 'text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300'
                      }`}
                    >
                      重试
                    </button>
                  </div>
                )}
                {displayedSources.length > 0 && (
                  <div className='flex-shrink-0 mt-auto pt-2 border-t border-gray-400 dark:border-gray-700'>
                    <button
                      onClick={() => {
                        if (videoTitle) {
                          router.push(
                            `/search?q=${encodeURIComponent(videoTitle)}`
                          );
                        }
                      }}
                      className={`w-full text-center text-xs ${faintTextClass} hover:text-green-500 dark:hover:text-green-400 transition-colors py-2`}
                    >
                      影片匹配有误？点击去搜索
                    </button>
                  </div>
                )}
              </div>
            )}
        </div>
      )}

      {/* 集数过滤设置弹窗 */}
      <EpisodeFilterSettings
        isOpen={showFilterSettings}
        onClose={() => setShowFilterSettings(false)}
        onConfigUpdate={(config) => {
          onFilterConfigUpdate?.(config);
        }}
        onShowToast={onShowToast}
      />

      {/* 手动矫正标题弹窗 */}
      <EpisodeTitleCorrectDialog
        isOpen={showTitleCorrect}
        onClose={() => setShowTitleCorrect(false)}
        videoTitle={videoTitle || ''}
        totalEpisodes={totalEpisodes}
      />

      {/* 原集名 popup：移动端长按 / 桌面右键，样式对齐标题上方 aka 提示 */}
      {episodeNamePopup &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className='fixed z-[1000] px-3 py-2 bg-gray-800 dark:bg-gray-900 text-white text-sm rounded-lg shadow-xl pointer-events-none max-w-[min(80vw,20rem)]'
            style={{
              left: episodeNamePopup.x,
              top: episodeNamePopup.y,
              transform:
                episodeNamePopup.placement === 'top'
                  ? 'translate(-50%, -100%)'
                  : 'translate(-50%, 0)',
            }}
            role='tooltip'
          >
            <div className='text-sm break-words whitespace-normal'>
              {episodeNamePopup.title}
            </div>
            {episodeNamePopup.placement === 'top' ? (
              <div className='absolute top-full left-1/2 transform -translate-x-1/2 w-0 h-0 border-l-4 border-r-4 border-t-4 border-transparent border-t-gray-800 dark:border-t-gray-900' />
            ) : (
              <div className='absolute bottom-full left-1/2 transform -translate-x-1/2 w-0 h-0 border-l-4 border-r-4 border-b-4 border-transparent border-b-gray-800 dark:border-b-gray-900' />
            )}
          </div>,
          document.body
        )}
    </div>
  );
};

export default EpisodeSelector;
