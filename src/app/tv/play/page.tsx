'use client';

import { loadTVQuarkAutoNext, saveTVQuarkAutoNext } from '@/lib/tv-preferences';

import { fetchTVDetailMetadata } from '@/lib/tv-detail-metadata';
import { isTVBackKey, navigateTVBack } from '@/lib/tv-navigation';

import {
  AlertTriangle,
  Check,
  Heart,
  ListVideo,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  X,
} from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  type FocusEvent,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { isAnimeCategoryText } from '@/lib/anime-keyword-expr';
import {
  type PlayRecord,
  generateStorageKey,
  getAllPlayRecords,
  getSkipConfig,
  savePlayRecord,
} from '@/lib/db.client';
import {
  mergeTVBoxBridgePlaybackSources,
  restoreTVBoxBridgePlaybackLine,
} from '@/lib/tvbox-bridge.playback';
import {
  getActiveTVBoxBridgeLine,
  getTVBoxBridgeLines,
  isTVBoxBridgeSource,
  resolveEpisodeIndexForLine,
} from '@/lib/tvbox-bridge.shared';
import type { SearchResult } from '@/lib/types';
import { useTVFavorite } from '@/hooks/useTVFavorite';

import { scrollTVPlayerControlIntoView } from '@/components/tv/player/focus';
import TVNativeVideo from '@/components/tv/player/TVNativeVideo';
import { quarkFolderMedia,matchingQuarkSubtitles,subtitleToVtt,type QuarkEntry } from '@/lib/quark-tv-library.client';
import {
  type TVEpisodePlayback,
  fetchTVDetail,
  fetchTVSourceDetail,
  formatTVTime,
  getTVErrorMessage,
  resolveTVEpisodePlayback,
} from '@/components/tv/player/utils';
import TVVirtualRemote from '@/components/tv/TVVirtualRemote';

const REMOTE_KEY_DEDUPE_MS = 350;
const TV_EPISODE_GRID_COLUMNS = 4;

const TV_EPISODE_FOCUS_GROUPS = [
  'close',
  'sources',
  'lines',
  'pages',
  'episodes',
] as const;
type TVEpisodeFocusGroup = (typeof TV_EPISODE_FOCUS_GROUPS)[number];
type TVEpisodeFocusDirection = 'up' | 'down' | 'left' | 'right';
type TVPlayerDialog = 'episodes' | 'quality' | 'subtitles' | 'audio';
type TVAudioTrack = {index:number;label:string;selected:boolean};
type TVAudioElement = HTMLVideoElement & {audioTracks?:ArrayLike<{label?:string;language?:string;enabled:boolean}>};
const qualityName=(label:string)=>({'TV 原画':'原画','TV low':'流畅','TV normal':'标清','TV high':'高清','TV super':'超清','TV 2k':'2K','TV 4k':'4K'} as Record<string,string>)[label]||label.replace(/^TV /,'');

function blurTVPlayerControl() {
  const active = document.activeElement;
  if (
    active instanceof HTMLElement &&
    active.closest('[data-tv-player-control]')
  ) {
    active.blur();
  }
}

function scrollFocusedControlIntoView(event: FocusEvent<HTMLElement>) {
  const target = event.target;
  if (target instanceof HTMLElement) {
    scrollTVPlayerControlIntoView(target);
  }
}

function getEpisodePanelGroupElements(
  panel: HTMLElement,
  group: TVEpisodeFocusGroup
) {
  return Array.from(
    panel.querySelectorAll<HTMLElement>(
      `[data-tv-episode-focus-group="${group}"]:not([disabled])`
    )
  );
}

function getEpisodePanelFirstElement(panel: HTMLElement) {
  for (const group of TV_EPISODE_FOCUS_GROUPS) {
    const first = getEpisodePanelGroupElements(panel, group)[0];
    if (first) return first;
  }
  return null;
}

function focusEpisodePanelElement(element: HTMLElement | null | undefined) {
  if (!element) return false;
  element.focus({ preventScroll: true });
  scrollTVPlayerControlIntoView(element);
  return true;
}

function getClosestByHorizontalCenter(
  elements: HTMLElement[],
  anchor: HTMLElement
) {
  if (elements.length === 0) return null;
  const anchorRect = anchor.getBoundingClientRect();
  const anchorCenter = anchorRect.left + anchorRect.width / 2;
  return elements.reduce((closest, item) => {
    const itemRect = item.getBoundingClientRect();
    const itemCenter = itemRect.left + itemRect.width / 2;
    const closestRect = closest.getBoundingClientRect();
    const closestCenter = closestRect.left + closestRect.width / 2;
    return Math.abs(itemCenter - anchorCenter) <
      Math.abs(closestCenter - anchorCenter)
      ? item
      : closest;
  }, elements[0]);
}

function getSelectedEpisodePanelButton(
  panel: HTMLElement,
  episodeIndex: number
) {
  return panel.querySelector<HTMLElement>(
    `[data-tv-episode-index="${episodeIndex}"]`
  );
}

function focusEpisodePanelInitial(
  panel: HTMLElement | null,
  episodeIndex: number
) {
  if (!panel) return false;
  const active = document.activeElement;
  if (active instanceof HTMLElement && panel.contains(active)) {
    focusEpisodePanelElement(active);
    return true;
  }

  return focusEpisodePanelElement(
    panel.querySelector<HTMLElement>('[aria-pressed="true"]:not([disabled])') ||
      getSelectedEpisodePanelButton(panel, episodeIndex) ||
      getEpisodePanelFirstElement(panel)
  );
}

function moveFocusWithinEpisodePanel(
  panel: HTMLElement | null,
  direction: TVEpisodeFocusDirection,
  episodeIndex: number
) {
  if (!panel) return;

  const active = document.activeElement;
  const activeElement =
    active instanceof HTMLElement && panel.contains(active)
      ? active.closest<HTMLElement>('[data-tv-episode-focus-group]')
      : null;

  if (!activeElement) {
    focusEpisodePanelInitial(panel, episodeIndex);
    return;
  }

  const group = activeElement.dataset.tvEpisodeFocusGroup as
    | TVEpisodeFocusGroup
    | undefined;
  if (!group || !TV_EPISODE_FOCUS_GROUPS.includes(group)) {
    focusEpisodePanelInitial(panel, episodeIndex);
    return;
  }

  const elements = getEpisodePanelGroupElements(panel, group);
  const index = elements.indexOf(activeElement);
  if (index < 0) {
    focusEpisodePanelInitial(panel, episodeIndex);
    return;
  }

  const gridColumns =
    group === 'episodes' && activeElement.parentElement
      ? window
          .getComputedStyle(activeElement.parentElement)
          .gridTemplateColumns.trim()
          .split(/\s+/).length
      : TV_EPISODE_GRID_COLUMNS;
  let target: HTMLElement | null = activeElement;

  if (direction === 'left' || direction === 'right') {
    const delta = direction === 'right' ? 1 : -1;

    if (group === 'episodes') {
      const rowStart = Math.floor(index / gridColumns) * gridColumns;
      const rowEnd = Math.min(rowStart + gridColumns - 1, elements.length - 1);
      const nextIndex = Math.max(rowStart, Math.min(rowEnd, index + delta));
      target = elements[nextIndex] || activeElement;
    } else {
      const nextIndex = Math.max(
        0,
        Math.min(elements.length - 1, index + delta)
      );
      target = elements[nextIndex] || activeElement;
    }

    focusEpisodePanelElement(target);
    return;
  }

  if (group === 'episodes') {
    const nextIndex =
      direction === 'up' ? index - gridColumns : index + gridColumns;

    if (nextIndex >= 0 && nextIndex < elements.length) {
      focusEpisodePanelElement(elements[nextIndex]);
      return;
    }
  }

  const delta = direction === 'down' ? 1 : -1;
  for (
    let groupIndex = TV_EPISODE_FOCUS_GROUPS.indexOf(group) + delta;
    groupIndex >= 0 && groupIndex < TV_EPISODE_FOCUS_GROUPS.length;
    groupIndex += delta
  ) {
    const nextGroup = TV_EPISODE_FOCUS_GROUPS[groupIndex];
    const nextElements = getEpisodePanelGroupElements(panel, nextGroup);
    const nextTarget =
      (nextGroup === 'episodes'
        ? getSelectedEpisodePanelButton(panel, episodeIndex)
        : null) || getClosestByHorizontalCenter(nextElements, activeElement);
    if (nextTarget) {
      target = nextTarget;
      break;
    }
  }

  focusEpisodePanelElement(target);
}

function TVPlayClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [detail, setDetail] = useState<SearchResult | null>(null);
  const [sources, setSources] = useState<SearchResult[]>([]);
  const [episodeIndex, setEpisodeIndex] = useState(0);
  const [playback, setPlayback] = useState<TVEpisodePlayback | null>(null);
  const videoUrl = playback?.url || '';
  const [loading, setLoading] = useState(true);
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState('');
  const [showPanel, setShowPanel] = useState(true);
  const [showEpisodes, setShowEpisodes] = useState(false);
  const [activeDialog,setActiveDialog]=useState<TVPlayerDialog>('episodes');
  const [audioTracks,setAudioTracks]=useState<TVAudioTrack[]>([]);
  const [selectedSubtitle,setSelectedSubtitle]=useState<number|null>(null);
  const [toggleCommand, setToggleCommand] = useState(0);
  const [retryNonce, setRetryNonce] = useState(0);
  const [startTime, setStartTime] = useState(0);
  const [digitBuffer, setDigitBuffer] = useState('');
  const [episodePage, setEpisodePage] = useState(0);
  const [playbackError, setPlaybackError] = useState(false);
  const [directDiagnostic,setDirectDiagnostic]=useState('');
  const [diagnosing,setDiagnosing]=useState(false);
  const [nativeTest,setNativeTest]=useState(false);
  const [preferredQuality,setPreferredQuality]=useState('');
  const [qualityLines,setQualityLines]=useState<string[]>([]);
  const [folderMedia,setFolderMedia]=useState<{files:QuarkEntry[];subtitles:QuarkEntry[];limited:boolean}|null>(null);
  const [autoNext,setAutoNext]=useState(true);
  useEffect(() => { setAutoNext(loadTVQuarkAutoNext()); }, []);
  const [subtitleUrl,setSubtitleUrl]=useState<string>();
  const [subtitleMessage,setSubtitleMessage]=useState('');
  const [nativeTracks,setNativeTracks]=useState<Array<{index:number;label:string}>>([]);
  const subtitleRequest=useRef(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [, setIsBuffering] = useState(false);
  const { favorited, toggleFavorite: updateFavorite } = useTVFavorite(
    detail?.source,
    detail?.id
  );
  const [seekHint, setSeekHint] = useState<{
    current: number;
    duration: number;
    delta: number;
  } | null>(null);
  const adFilterEnabled = true;
  const playbackRate=1;
  const [skipConfig, setSkipConfig] = useState<{
    enable?: boolean;
    intro_time?: number;
    outro_time?: number;
  } | null>(null);
  const [time, setTime] = useState({ current: 0, duration: 0 });
  const timeRef = useRef({ current: 0, duration: 0 });
  const playPauseButtonRef = useRef<HTMLButtonElement | null>(null);
  const episodesPanelRef = useRef<HTMLElement | null>(null);
  const episodeButtonRefs = useRef<Record<number, HTMLButtonElement | null>>(
    {}
  );
  const dialogReturnFocusRef = useRef<{
    trigger: HTMLElement;
    dialog: TVPlayerDialog;
  } | null>(null);
  const digitTimerRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const seekHintTimerRef = useRef<number | null>(null);
  const menuKeyTimeRef = useRef(0);
  const skippedIntroRef = useRef('');
  const skippedOutroRef = useRef('');
  const manualPlaybackParamsRef = useRef<string | null>(null);
  const progressSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const lastSavedRef = useRef<{
    source: string;
    id: string;
    index: number;
    playTime: number;
    totalTime: number;
    line?: string;
  } | null>(null);

  const source = searchParams.get('source');
  const id = searchParams.get('id');
  const folder=searchParams.get('folder');
  useEffect(()=>{let active=true;setFolderMedia(null);if(source==='quark-personal'&&folder)void quarkFolderMedia(folder).then(data=>{if(active)setFolderMedia(data);}).catch(()=>{});return()=>{active=false;};},[source,folder]);
  useEffect(()=>{subtitleRequest.current++;setSubtitleUrl(undefined);setSubtitleMessage('');setNativeTracks([]);setSelectedSubtitle(null);return()=>{subtitleRequest.current++;};},[id,episodeIndex]);
  useEffect(()=>()=>{if(subtitleUrl)URL.revokeObjectURL(subtitleUrl);},[subtitleUrl]);
  useEffect(()=>{setNativeTracks([]);if(!videoUrl)return;const video=document.querySelector<HTMLVideoElement>('[data-tv-player-root] video');if(!video)return;const update=()=>{const tracks=Array.from(video.textTracks).map((t,index)=>({t,index})).filter(x=>['subtitles','captions'].includes(x.t.kind)&&x.t.label!=='外置字幕').map(x=>({index:x.index,label:x.t.label||x.t.language||'字幕 '+(x.index+1)}));setNativeTracks(tracks);};update();video.addEventListener('loadedmetadata',update);video.textTracks.addEventListener?.('addtrack',update);video.textTracks.addEventListener?.('removetrack',update);return()=>{video.removeEventListener('loadedmetadata',update);video.textTracks.removeEventListener?.('addtrack',update);video.textTracks.removeEventListener?.('removetrack',update);};},[videoUrl,subtitleUrl]);
  useEffect(()=>{
    setAudioTracks([]);
    if(!showEpisodes||activeDialog!=='audio'||!videoUrl)return;
    const video=document.querySelector<TVAudioElement>('[data-tv-player-root] video');
    if(!video)return;
    const update=()=>{
      const hls=video.hls;
      const native=video.audioTracks;
      const list:TVAudioTrack[]=hls&&Array.isArray(hls.audioTracks)&&hls.audioTracks.length
        ?hls.audioTracks.map((track:{name?:string;lang?:string},index:number)=>({index,label:track.name||track.lang||'声轨 '+(index+1),selected:hls.audioTrack===index}))
        :native?Array.from(native).map((track,index)=>({index,label:track.label||track.language||'声轨 '+(index+1),selected:track.enabled})):[];
      setAudioTracks(old=>JSON.stringify(old)===JSON.stringify(list)?old:list);
    };
    update();video.addEventListener('loadedmetadata',update);
    const timer=window.setInterval(update,1000);
    return()=>{window.clearInterval(timer);video.removeEventListener('loadedmetadata',update);};
  },[showEpisodes,activeDialog,videoUrl]);
  const chooseAudioTrack=(index:number)=>{
    const video=document.querySelector<TVAudioElement>('[data-tv-player-root] video');
    if(!video)return;
    if(video.hls&&Array.isArray(video.hls.audioTracks)&&video.hls.audioTracks.length){
      if(index<0||index>=video.hls.audioTracks.length)return;
      video.hls.audioTrack=index;
    }else if(video.audioTracks&&index>=0&&index<video.audioTracks.length){
      for(let i=0;i<video.audioTracks.length;i++)video.audioTracks[i].enabled=i===index;
    }else return;
    setAudioTracks(old=>old.map(track=>({...track,selected:track.index===index})));
  };
  const title = searchParams.get('title');
  const fileName = searchParams.get('fileName');
  const initialIndex = Number(searchParams.get('index') || '0');
  const explicitIndex = searchParams.has('index');
  const requestedLine = searchParams.get('line');
  const year = searchParams.get('year');
  const stype = searchParams.get('stype');
  const searchQuery = searchParams.get('q');
  const playbackParams = searchParams.toString();
  const [backdrop, setBackdrop] = useState<string>();
  useEffect(() => {
    let alive = true;
    setBackdrop(undefined);
    if (title) void fetchTVDetailMetadata(title).then(value => {
      if (alive) setBackdrop(value?.backdrop || undefined);
    });
    return () => { alive = false; };
  }, [title]);
  const bridgeLines = getTVBoxBridgeLines(detail || {});
  const activeBridgeLine = getActiveTVBoxBridgeLine(detail || {});

  useEffect(() => {
    // 手动切源/线路已经更新详情，URL 同步后无需再加载默认线路。
    if (manualPlaybackParamsRef.current === playbackParams) {
      manualPlaybackParamsRef.current = null;
      return;
    }
    manualPlaybackParamsRef.current = null;
    let alive = true;
    setLoading(true);
    setError('');
    setDetail(null);
    setPlayback(null);
    fetchTVDetail({
      source,
      id,
      title,
      fileName,
      line: requestedLine,
      year,
      stype,
      searchQuery,
    })
      .then(async (data) => {
        if (!alive) return;
        let record: PlayRecord | undefined;
        try {
          const records = await getAllPlayRecords();
          record =
            records[generateStorageKey(data.detail.source, data.detail.id)];
        } catch {
          // 播放记录不可用时使用请求指定的线路与集数。
        }
        const selectedDetail = await restoreTVBoxBridgePlaybackLine(
          data.detail,
          requestedLine,
          async () => record?.line
        );
        if (!alive) return;
        const desiredIndex = explicitIndex
          ? initialIndex
          : record?.index
          ? record.index - 1
          : selectedDetail.initialEpisodeIndex || 0;
        const safeIndex = resolveEpisodeIndexForLine(
          selectedDetail.episodes.length,
          Number.isFinite(desiredIndex) ? desiredIndex : 0
        );
        setDetail(selectedDetail);
        setSources(
          mergeTVBoxBridgePlaybackSources(data.sources, selectedDetail)
        );
        setEpisodeIndex(safeIndex);
        setEpisodePage(Math.floor(safeIndex / 30));
        setStartTime(
          !explicitIndex &&
            record?.index === safeIndex + 1 &&
            record.play_time > 1
            ? record.play_time
            : 0
        );
      })
      .catch(
        (err) =>
          alive &&
          setError(getTVErrorMessage(err, '加载播放信息失败，请稍后重试'))
      )
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [
    source,
    id,
    title,
    fileName,
    initialIndex,
    explicitIndex,
    requestedLine,
    year,
    stype,
    searchQuery,
    playbackParams,
  ]);

  useEffect(() => {
    let alive = true;
    async function resolve() {
      setPlayback(null);
      if (loading || !detail) return;
      setError('');
      setPlaybackError(false);
      setDirectDiagnostic('');
      setNativeTest(false);
      timeRef.current = { current: startTime, duration: 0 };
      setTime(timeRef.current);
      if (!detail.episodes?.[episodeIndex]) {
        setResolving(false);
        setError('该线路没有可播放的剧集');
        return;
      }
      setResolving(true);
      try {
        const result = await resolveTVEpisodePlayback(
          detail.episodes[episodeIndex],
          detail.source,
          detail.proxyMode,
          preferredQuality
        );
        if (alive) {setPlayback(result);setQualityLines([result.label,...(result.alternatives||[]).map(x=>x.label)].filter((x):x is string=>Boolean(x)));}
      } catch (err) {
        if (alive)
          setError(getTVErrorMessage(err, '获取播放地址失败，请尝试其他线路'));
      } finally {
        if (alive) setResolving(false);
      }
    }
    resolve();
    return () => {
      alive = false;
    };
  }, [detail, episodeIndex, retryNonce, loading, startTime, preferredQuality]);

  const episodeTitle = useMemo(
    () =>
      detail?.episodes_titles?.[episodeIndex] || `第 ${episodeIndex + 1} 集`,
    [detail, episodeIndex]
  );

  useEffect(() => {
    if (typeof window !== 'undefined')
      localStorage.setItem('enable_blockad', String(adFilterEnabled));
  }, [adFilterEnabled]);


  useEffect(() => {
    if (!detail?.source || !detail?.id) return;
    getSkipConfig(detail.source, detail.id)
      .then(setSkipConfig)
      .catch(() => setSkipConfig(null));
  }, [detail?.source, detail?.id]);

  const folderIndex=folderMedia?.files.findIndex(x=>x.id===id)??-1;
  const goQuarkFile=(index:number)=>{const file=folderMedia?.files[index];if(!file||file.id===id||!folder)return;setShowEpisodes(false);router.replace('/tv/play?source=quark-personal&id='+encodeURIComponent(file.id)+'&folder='+encodeURIComponent(folder)+'&title='+encodeURIComponent(file.name.replace(/\.[^.]+$/,'')));};
  const switchQuality=(label:string)=>{if(playback?.label===label)return;setStartTime(timeRef.current.current);setPreferredQuality(label);setRetryNonce(x=>x+1);setShowEpisodes(false);};
  const chooseNativeSubtitle=(index:number)=>{subtitleRequest.current++;setSelectedSubtitle(index);setSubtitleUrl(undefined);const video=document.querySelector<HTMLVideoElement>('[data-tv-player-root] video');if(video)for(let i=0;i<video.textTracks.length;i++)video.textTracks[i].mode=i===index?'showing':'disabled';setSubtitleMessage(index<0?'字幕已关闭':'已选择内嵌字幕');};
  const loadSubtitle=async(read:()=>Promise<{name:string;text:string}>)=>{const seq=++subtitleRequest.current;setSubtitleMessage('正在读取字幕…');try{const data=await read();const vtt=subtitleToVtt(data.text,data.name);if(seq!==subtitleRequest.current)return;setSelectedSubtitle(null);setSubtitleUrl(URL.createObjectURL(new Blob([vtt],{type:'text/vtt'})));setSubtitleMessage(data.name);setShowEpisodes(false);}catch(e){if(seq===subtitleRequest.current)setSubtitleMessage(e instanceof Error?e.message:'字幕读取失败');}};
  const switchEpisode = (next: number) => {
    if (!detail) return;
    if(detail.source==='quark-personal'&&folderIndex>=0){goQuarkFile(folderIndex+next-episodeIndex);return;}
    const max = detail.episodes.length - 1;
    const target = Math.max(0, Math.min(max, next));
    setStartTime(0);
    setEpisodeIndex(target);
    setEpisodePage(Math.floor(target / 30));
    setShowPanel(true);
  };

  const onTime = useCallback(
    (current: number, duration: number) => {
      const next = { current, duration };
      timeRef.current = next;
      setTime(next);

      if (!skipConfig?.enable || !duration) return;
      const video = document.querySelector<HTMLVideoElement>(
        '[data-tv-player-root] video'
      );
      if (!video) return;
      const episodeKey = `${detail?.source || ''}-${detail?.id || ''}-${
        detail?.activeLine || ''
      }-${episodeIndex}`;
      const intro = Math.max(0, skipConfig.intro_time || 0);
      if (
        intro > 1 &&
        current > 0.5 &&
        current < intro &&
        skippedIntroRef.current !== episodeKey
      ) {
        skippedIntroRef.current = episodeKey;
        video.currentTime = intro;
        return;
      }
      const outroRaw = skipConfig.outro_time || 0;
      const outroStart =
        outroRaw < 0 ? duration - Math.abs(outroRaw) : duration - outroRaw;
      if (
        outroRaw !== 0 &&
        outroStart > 0 &&
        current >= outroStart &&
        skippedOutroRef.current !== episodeKey
      ) {
        skippedOutroRef.current = episodeKey;
        switchEpisode(episodeIndex + 1);
      }
    },
    [detail, episodeIndex, skipConfig, folderMedia, folderIndex, folder, id]
  );

  useEffect(() => {
    if (loading || !detail) return;
    const line = getActiveTVBoxBridgeLine(detail)?.name;
    const saveProgress = (saveLine = false) => {
      const playTime = Number.isFinite(timeRef.current.current)
        ? Math.floor(timeRef.current.current || 0)
        : 0;
      const totalTime = Number.isFinite(timeRef.current.duration)
        ? Math.floor(timeRef.current.duration || 0)
        : 0;

      // 参考 /play：无有效进度时不保存；同一秒/同一集重复触发不保存，避免网络里刷 /api/playrecords。
      if (!saveLine && playTime <= 0 && totalTime <= 0) return;

      const last = lastSavedRef.current;
      if (
        last &&
        last.source === detail.source &&
        last.id === detail.id &&
        last.index === episodeIndex + 1 &&
        last.line === line &&
        last.playTime === playTime &&
        last.totalTime === totalTime
      ) {
        return;
      }

      lastSavedRef.current = {
        source: detail.source,
        id: detail.id,
        index: episodeIndex + 1,
        playTime,
        totalTime,
        line,
      };

      const record: PlayRecord = {
        title: detail.title,
        source_name: detail.source_name,
        year: detail.year || '',
        cover: detail.poster || '',
        index: episodeIndex + 1,
        total_episodes: detail.episodes?.length || 1,
        play_time: playTime,
        total_time: totalTime,
        save_time: Date.now(),
        search_title: title || detail.title,
        is_anime: isAnimeCategoryText(detail.type_name, detail.class),
        line,
      };
      // 旧线路的清理保存先完成，避免覆盖刚选中的线路记录。
      progressSaveQueueRef.current = progressSaveQueueRef.current
        .then(() => savePlayRecord(detail.source, detail.id, record))
        .catch(() => undefined);
    };

    if (line) saveProgress(true);
    const timer = window.setInterval(() => {
      saveProgress();
    }, 20000);
    const onHidden = () => {
      if (document.hidden) saveProgress();
    };
    const onPageHide = () => saveProgress();
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', onPageHide);
      saveProgress();
    };
  }, [detail, episodeIndex, title, startTime, loading]);

  const showSeekOverlay = (
    current: number,
    duration: number,
    delta: number
  ) => {
    setSeekHint({ current, duration, delta });
    if (seekHintTimerRef.current) window.clearTimeout(seekHintTimerRef.current);
    seekHintTimerRef.current = window.setTimeout(() => setSeekHint(null), 1200);
  };

  const seekBy = (delta: number, showOverlay = false) => {
    const video = document.querySelector<HTMLVideoElement>(
      '[data-tv-player-root] video'
    );
    if (!video || !Number.isFinite(video.duration)) return;
    const duration = video.duration || 0;
    const next = Math.max(
      0,
      Math.min(duration, (video.currentTime || 0) + delta)
    );
    video.currentTime = next;
    if (showOverlay) showSeekOverlay(next, duration, delta);
  };

  const seekTo = (value: number) => {
    const video = document.querySelector<HTMLVideoElement>(
      '[data-tv-player-root] video'
    );
    if (!video || !Number.isFinite(video.duration)) return;
    const duration = video.duration || 0;
    const next = Math.max(0, Math.min(duration, value));
    video.currentTime = next;
    showSeekOverlay(next, duration, 0);
  };

  const revealPanel = useCallback(() => {
    setShowPanel(true);
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    if (showEpisodes) return;
    idleTimerRef.current = window.setTimeout(() => {
      setShowPanel(false);
      blurTVPlayerControl();
    }, 10000);
  }, [showEpisodes]);

  const openPlayerDialog = (dialog: TVPlayerDialog, trigger: HTMLElement) => {
    dialogReturnFocusRef.current = { trigger, dialog };
    setActiveDialog(dialog);
    setShowEpisodes(true);
    revealPanel();
  };

  const closePlayerDialog = useCallback(() => {
    setShowEpisodes(false);
    revealPanel();
  }, [revealPanel]);

  useEffect(() => {
    if (showEpisodes) return;
    const returnFocus = dialogReturnFocusRef.current;
    if (!showPanel) {
      dialogReturnFocusRef.current = null;
      return;
    }
    // 等按钮重新出现再聚焦；错误提示继续使用自己的操作焦点。
    if (loading || playbackError || error) return;

    const raf = window.requestAnimationFrame(() => {
      dialogReturnFocusRef.current = null;
      const trigger = returnFocus
        ? returnFocus.trigger.isConnected
          ? returnFocus.trigger
          : document.querySelector<HTMLElement>(
              `[data-tv-player-dialog-trigger="${returnFocus.dialog}"]`
            )
        : playPauseButtonRef.current;
      trigger?.focus({ preventScroll: true });
      if (trigger) scrollTVPlayerControlIntoView(trigger);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [
    error,
    loading,
    playbackError,
    showEpisodes,
    showPanel,
  ]);

  const toggleFavorite = () => {
    if (!detail) return;
    updateFavorite({
      title: detail.title,
      source_name: detail.source_name || detail.source,
      year: detail.year || '',
      cover: detail.poster || '',
      total_episodes: detail.episodes?.length || 1,
      save_time: Date.now(),
      search_title: title || detail.title,
      vod_remarks: detail.vod_remarks,
    });
  };


  useEffect(() => {
    if (showPanel || showEpisodes)
      revealPanel();
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [revealPanel, showEpisodes, showPanel]);

  const updatePlaybackUrl = (target: SearchResult, index: number) => {
    const nextUrl = new URL(window.location.href);
    const previousParams = nextUrl.searchParams.toString();
    if (
      nextUrl.searchParams.get('source') !== target.source ||
      nextUrl.searchParams.get('id') !== target.id
    ) {
      nextUrl.searchParams.delete('fileName');
    }
    nextUrl.searchParams.set('source', target.source);
    nextUrl.searchParams.set('id', target.id);
    nextUrl.searchParams.set('title', title || target.title);
    const line = getActiveTVBoxBridgeLine(target)?.name;
    if (line) nextUrl.searchParams.set('line', line);
    else nextUrl.searchParams.delete('line');
    if (nextUrl.searchParams.has('index'))
      nextUrl.searchParams.set('index', String(index));
    const nextParams = nextUrl.searchParams.toString();
    if (nextParams === previousParams) return;
    manualPlaybackParamsRef.current = nextParams;
    // Next.js 会保留内部 history 状态，并把外部 URL 更新同步到 useSearchParams。
    window.history.replaceState(null, '', nextUrl.toString());
  };

  const switchLine = (name: string) => {
    if (!detail || activeBridgeLine?.name === name) return;
    const line = bridgeLines.find((item) => item.name === name);
    if (!line?.episodes.length) return;
    const nextDetail: SearchResult = {
      ...detail,
      activeLine: line.name,
      episodes: line.episodes,
      episodes_titles: line.episodes_titles,
      vod_total: line.episodes.length,
    };
    const targetIndex = resolveEpisodeIndexForLine(
      line.episodes.length,
      episodeIndex
    );
    const video = document.querySelector<HTMLVideoElement>(
      '[data-tv-player-root] video'
    );
    const currentTime = video?.currentTime || timeRef.current.current || 0;
    setStartTime(targetIndex === episodeIndex ? currentTime : 0);
    setEpisodeIndex(targetIndex);
    setEpisodePage(Math.floor(targetIndex / 30));
    setDetail(nextDetail);
    setSources((current) =>
      mergeTVBoxBridgePlaybackSources(current, nextDetail)
    );
    setPlayback(null);
    setError('');
    setPlaybackError(false);
    revealPanel();
    updatePlaybackUrl(nextDetail, targetIndex);
  };

  const switchSource = async (item: SearchResult) => {
    if (!detail) return;
    if (detail.source === item.source && detail.id === item.id) return;
    revealPanel();
    setShowEpisodes(false);
    setLoading(true);
    setIsBuffering(false);
    setError('');
    try {
      let next = item;
      if (
        !item.episodes?.length ||
        (isTVBoxBridgeSource(item.source) &&
          getTVBoxBridgeLines(item).length === 0)
      ) {
        next = await fetchTVSourceDetail({
          source: item.source,
          id: item.id,
          title: item.title,
        });
      }
      let record: PlayRecord | undefined;
      try {
        const records = await getAllPlayRecords();
        record = records[generateStorageKey(next.source, next.id)];
      } catch {
        // 读取播放记录失败时保留当前集数，避免切源失败。
      }
      next = await restoreTVBoxBridgePlaybackLine(
        next,
        null,
        async () => record?.line
      );
      const targetIndex = resolveEpisodeIndexForLine(
        next.episodes.length,
        record?.index ? record.index - 1 : episodeIndex
      );
      const targetStartTime =
        record?.index === targetIndex + 1 && record.play_time > 1
          ? record.play_time
          : 0;
      setDetail(next);
      setSources((current) => mergeTVBoxBridgePlaybackSources(current, next));
      setEpisodeIndex(targetIndex);
      setStartTime(targetStartTime);
      setEpisodePage(Math.floor(targetIndex / 30));
      updatePlaybackUrl(next, targetIndex);
    } catch (err) {
      setError(getTVErrorMessage(err, '切换播放源失败，请尝试其他源'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // 虚拟遥控器会在多个目标派发同一个事件，每个按键只能处理一次。
      if (event.defaultPrevented) return;

      // 错误提示中的按钮继续接收方向键和确认键。
      if (
        event.target instanceof HTMLElement &&
        event.target.closest('[data-tv-player-alert]') &&
        (event.key.startsWith('Arrow') ||
          event.key === 'Enter' ||
          event.key === 'Tab')
      )
        return;

      if (
        showEpisodes &&
        (isTVBackKey(event)||event.key==='Escape')
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!event.repeat) closePlayerDialog();
        return;
      }

      const isMenuKey =
        event.key === 'ContextMenu' ||
        event.key === 'Menu' ||
        event.key === 'BrowserContextMenu' ||
        event.code === 'ContextMenu' ||
        event.code === 'Menu' ||
        event.keyCode === 93 ||
        event.keyCode === 82 ||
        event.which === 93 ||
        event.which === 82;
      if (isMenuKey) {
        event.preventDefault();
        event.stopImmediatePropagation();
        const now = Date.now();
        if (now - menuKeyTimeRef.current < REMOTE_KEY_DEDUPE_MS) return;
        menuKeyTimeRef.current = now;
        if (showPanel || showEpisodes) {
          setShowPanel(false);
          setShowEpisodes(false);
          blurTVPlayerControl();
        } else {
          revealPanel();
        }
        return;
      }

      if (/^[0-9]$/.test(event.key) && detail?.episodes?.length) {
        event.preventDefault();
        const nextBuffer = `${digitBuffer}${event.key}`.slice(-3);
        setDigitBuffer(nextBuffer);
        if (digitTimerRef.current) window.clearTimeout(digitTimerRef.current);
        digitTimerRef.current = window.setTimeout(() => {
          const target = Number(nextBuffer);
          if (target > 0) {if(detail?.source==='quark-personal'&&folderIndex>=0)goQuarkFile(target-1);else switchEpisode(target - 1);}
          setDigitBuffer('');
        }, 850);
      }
      if (event.key === 'Enter') {
        const active = document.activeElement;
        const isControlFocused =
          active instanceof HTMLElement &&
          Boolean(active.closest('[data-tv-player-control]'));
        if (!showPanel && !showEpisodes) {
          event.preventDefault();
          event.stopImmediatePropagation();
          blurTVPlayerControl();
          setToggleCommand((value) => value + 1);
          return;
        }
        if (!isControlFocused) {
          event.preventDefault();
          event.stopImmediatePropagation();
          setToggleCommand((value) => value + 1);
          return;
        }
        return;
      }

      if (
        showEpisodes &&
        (event.key === 'ArrowLeft' ||
          event.key === 'ArrowRight' ||
          event.key === 'ArrowUp' ||
          event.key === 'ArrowDown')
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        revealPanel();
        moveFocusWithinEpisodePanel(
          episodesPanelRef.current,
          event.key
            .replace('Arrow', '')
            .toLowerCase() as TVEpisodeFocusDirection,
          folderIndex>=0?folderIndex:episodeIndex
        );
        return;
      }

      if (showEpisodes && event.key === 'Tab') {
        event.preventDefault();
        event.stopImmediatePropagation();
        revealPanel();
        moveFocusWithinEpisodePanel(
          episodesPanelRef.current,
          event.shiftKey ? 'up' : 'down',
          folderIndex>=0?folderIndex:episodeIndex
        );
        return;
      }

      if (
        !showPanel &&
        !showEpisodes &&
        (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
      ) {
        event.preventDefault();
        const base = event.repeat ? 30 : 10;
        seekBy(event.key === 'ArrowLeft' ? -base : base, true);
        return;
      }

      if (
        !showPanel &&
        !showEpisodes &&
        (event.key === 'ArrowUp' || event.key === 'ArrowDown')
      ) {
        event.preventDefault();
        revealPanel();
        return;
      }

      if (showPanel || showEpisodes) {
        revealPanel();
      }
      if (isTVBackKey(event)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.repeat) return;
        if (showPanel) {
          setShowPanel(false);
          blurTVPlayerControl();
        } else navigateTVBack(router);
      }
      if (event.key === 'PageUp') switchEpisode(episodeIndex - 1);
      if (event.key === 'PageDown') switchEpisode(episodeIndex + 1);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [
    closePlayerDialog,
    detail?.episodes?.length,
    detail?.source,
    folderMedia,
    folderIndex,
    folder,
    id,
    digitBuffer,
    episodeIndex,
    revealPanel,
    router,
    showEpisodes,
    showPanel,
  ]);

  useEffect(() => {
    if (!showEpisodes) return;
    const targetPage = Math.floor(episodeIndex / 30);
    setEpisodePage(targetPage);
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    const raf = window.requestAnimationFrame(() => {
      focusEpisodePanelElement(episodeButtonRefs.current[episodeIndex]);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [episodeIndex, showEpisodes]);

  useEffect(() => {
    if (!showEpisodes) return;

    let raf = window.requestAnimationFrame(() => {
      focusEpisodePanelInitial(episodesPanelRef.current, folderIndex>=0?folderIndex:episodeIndex);
    });

    const keepFocusInsideEpisodesPanel = (event: Event) => {
      const panel = episodesPanelRef.current;
      const target = event.target;
      if (!panel || (target instanceof Node && panel.contains(target))) return;

      if (raf) window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(() => {
        focusEpisodePanelInitial(episodesPanelRef.current, folderIndex>=0?folderIndex:episodeIndex);
      });
    };

    document.addEventListener('focusin', keepFocusInsideEpisodesPanel, true);

    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      document.removeEventListener(
        'focusin',
        keepFocusInsideEpisodesPanel,
        true
      );
    };
  }, [episodeIndex, folderIndex, showEpisodes]);

  useEffect(() => {
    if (!showEpisodes) {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
  }, [showEpisodes]);

  const episodePages = useMemo(() => {
    const total = detail?.episodes?.length || 0;
    return Math.max(1, Math.ceil(total / 30));
  }, [detail?.episodes?.length]);

  const visibleEpisodeIndexes = useMemo(() => {
    const total = detail?.episodes?.length || 0;
    const start = Math.max(0, Math.min(episodePage, episodePages - 1)) * 30;
    return Array.from(
      { length: Math.max(0, Math.min(30, total - start)) },
      (_, idx) => start + idx
    );
  }, [detail?.episodes?.length, episodePage, episodePages]);

  if (loading) {
    return (
      <main className='fixed inset-0 flex items-center justify-center bg-black text-xl text-[#ededed]'>
        <Loader2
          strokeWidth={1.5}
          aria-hidden='true'
          className='mr-4 h-[18px] w-[18px] animate-spin motion-reduce:animate-none text-[#a1a1a6]'
        />
        正在进入电视播放
      </main>
    );
  }

  if (!detail) {
    return (
      <main
        data-tv-player-root
        data-tv-controls-open='true'
        className='fixed inset-0 flex items-center justify-center bg-black p-6 text-center text-[#ededed]'
      >
        <section
          role='alert'
          data-tv-player-alert
          data-tv-focus-scope='active'
          className='max-w-3xl rounded-2xl border border-rose-300/20 bg-[#19191b] p-6'
        >
          <AlertTriangle
            strokeWidth={1.5}
            aria-hidden='true'
            className='mx-auto mb-5 h-16 w-16 text-[#ededed]'
          />
          <h1 className='text-3xl font-medium text-[#ededed]'>
            {error || '播放信息不存在'}
          </h1>
          <div className='mt-8 flex justify-center gap-4'>
            <button
              autoFocus
              onClick={() => window.location.reload()}
              className='tv-focusable flex cursor-pointer items-center gap-3 rounded-lg bg-[#ededed] px-5 py-3 text-xl font-medium text-[#141415] outline-none hover:bg-white'
            >
              <RotateCcw
                strokeWidth={1.5}
                aria-hidden='true'
                className='h-[18px] w-[18px]'
              />
              重试
            </button>
          </div>
        </section>
        <TVVirtualRemote />
      </main>
    );
  }

  return (
    <main
      data-tv-player-root
      data-tv-controls-open={
        showPanel || showEpisodes
          ? 'true'
          : 'false'
      }
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        const now = Date.now();
        if (now - menuKeyTimeRef.current < REMOTE_KEY_DEDUPE_MS) return;
        menuKeyTimeRef.current = now;
        if (showPanel || showEpisodes) {
          setShowPanel(false);
          setShowEpisodes(false);
          blurTVPlayerControl();
        } else {
          revealPanel();
        }
      }}
      className='fixed inset-0 overflow-hidden bg-black text-[#ededed]'
    >
      {videoUrl ? (
        <TVNativeVideo
          key={`${videoUrl}-${retryNonce}`}
          url={videoUrl}
          sourceType={playback?.sourceType}
          live={playback?.live}
          poster={backdrop}
          title={detail.title}
          onTime={onTime}
          onEnded={()=>{if(detail.source==='quark-personal'&&autoNext&&folderIndex>=0)goQuarkFile(folderIndex+1);}}
          subtitleUrl={subtitleUrl}
          command={toggleCommand}
          startTime={startTime}
          onError={(message) => {
            if (detail.source === 'quark-personal' && playback?.alternatives?.length) {
              const [next, ...remaining] = playback.alternatives;
              setPlayback(current => current?.url === playback.url ? { ...next, alternatives: remaining } : current);
              setError('');
              setPlaybackError(false);
              return;
            }
            setError(detail.source === 'quark-personal' ? '夸克直链及可用转码线路均无法播放。'+(playback?.label?playback.label+' · ':'')+(message||'')+'。未启用 Cloudflare 视频中转。' : message || '');
            setPlaybackError(true);
            setShowEpisodes(false);
          }}
          onPlayingChange={setIsPlaying}
          onBufferingChange={setIsBuffering}
          adFilterEnabled={adFilterEnabled && !['quark-personal','local-alist'].includes(detail.source)}
          adFilterSource={detail.source}
          playbackRate={playbackRate}
        />
      ) : (
        <div className='relative flex h-full w-full items-center justify-center text-xl text-[#ededed]' style={backdrop ? { backgroundImage: 'linear-gradient(#0008,#0008),url(' + JSON.stringify(backdrop) + ')', backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}>
          <Loader2
            strokeWidth={1.5}
            aria-hidden='true'
            className='mr-4 h-[18px] w-[18px] animate-spin motion-reduce:animate-none text-[#a1a1a6]'
          />
          {resolving ? '正在解析播放地址' : '准备播放'}
        </div>
      )}
      {(playbackError || error) && !resolving && (
        <div
          role='alert'
          data-tv-player-alert
          data-tv-focus-scope='active'
          className='absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-8 text-[#ededed]'
        >
          <section className='max-w-3xl rounded-2xl border border-white/[0.08] bg-[#19191b] p-8 text-center'>
            <AlertTriangle
              strokeWidth={1.5}
              aria-hidden='true'
              className='mx-auto mb-5 h-14 w-14 text-[#ededed]'
            />
            <h2 className='text-3xl font-medium'>当前视频加载失败</h2>
            <p className='mt-3 text-xl leading-8 text-[#a1a1a6]'>
              {error ||
                '可以重试当前地址，或打开选集与线路面板切换播放源或线路。'}
            </p>
            {nativeTest&&detail.source==='quark-personal'&&<QuarkNativeTest key={detail.id} id={detail.id}/>}
            {directDiagnostic&&<pre className='mt-4 whitespace-pre-wrap break-all text-left text-base text-neutral-300'>{directDiagnostic}</pre>}
            <div className='mt-8 flex flex-wrap justify-center gap-4'>
              {process.env.NODE_ENV==='development'&&detail.source==='quark-personal'&&<button type='button' className='tv-focusable rounded-lg bg-[#303033] px-5 py-3 text-xl' onClick={()=>setNativeTest(v=>!v)}>{nativeTest?'关闭原生测试':'原生播放器测试'}</button>}
              {process.env.NODE_ENV==='development'&&detail.source==='quark-personal'&&<button type='button' disabled={diagnosing} className='tv-focusable rounded-lg bg-[#303033] px-5 py-3 text-xl' onClick={async()=>{setDiagnosing(true);setDirectDiagnostic('正在检测直链…');try{const res=await fetch('/api/netdisk/quark/personal?action=diagnose&id='+encodeURIComponent(detail.id),{cache:'no-store'});const data=await res.json();if(!res.ok)throw Error(data.error||'检测失败');setDirectDiagnostic(data.lines.map((line:{label:string;host:string;result:string})=>line.label+' · '+line.host+' · '+line.result).join('\n')||'没有可检测线路');}catch(e){setDirectDiagnostic(e instanceof Error?e.message:'检测失败');}finally{setDiagnosing(false);}}}>{diagnosing?'检测中…':'检测直链'}</button>}
              <button
                autoFocus
                onClick={() => {
                  setPlaybackError(false);
                  setError('');
                  setStartTime(timeRef.current.current);
                  setRetryNonce((v) => v + 1);
                }}
                className='tv-focusable flex cursor-pointer items-center gap-3 rounded-lg bg-[#303033] px-5 py-3 text-xl font-medium outline-none'
              >
                <RotateCcw
                  strokeWidth={1.5}
                  aria-hidden='true'
                  className='h-[18px] w-[18px]'
                />
                重试
              </button>
              <button
                onClick={(event) => {
                  setPlaybackError(false);
                  setError('');
                  openPlayerDialog(detail.source==='quark-personal'?'quality':'episodes', event.currentTarget);
                }}
                className='tv-focusable flex cursor-pointer items-center gap-3 rounded-lg bg-[#232325] px-5 py-3 text-xl font-medium outline-none hover:bg-[#303033]'
              >
                <ListVideo
                  strokeWidth={1.5}
                  aria-hidden='true'
                  className='h-[18px] w-[18px]'
                />
                {detail.source==='quark-personal'?'切换画质':'换源/线路/选集'}
              </button>
            </div>
          </section>
        </div>
      )}

      <div
        className={`absolute inset-0 pointer-events-none transition-opacity duration-[160ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          showPanel ? 'opacity-100' : 'invisible pointer-events-none opacity-0'
        }`}
      >
        <div className='absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-black/90 to-transparent' />
        <div className='absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black/95 to-transparent' />
      </div>

      <div
        className={`absolute left-6 right-6 top-6 flex justify-end lg:left-8 lg:right-8 lg:top-8 transition-opacity duration-[160ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          showPanel ? 'opacity-100' : 'invisible pointer-events-none opacity-0'
        }`}
      >
        <div className='min-w-0 rounded-2xl bg-[#19191b]/95 px-4 py-3 text-right'>
          <div className='max-w-[60vw] truncate text-2xl font-medium'>
            {detail.title}
          </div>
          <div className='mt-1 max-w-[60vw] truncate text-lg text-[#a1a1a6]'>
            {episodeTitle} · {detail.source_name}{playback?.label?' · '+playback.label:''}
          </div>
        </div>
      </div>

      <div
        data-tv-player-control
        className={`absolute bottom-6 left-6 right-6 lg:left-8 lg:right-8 transition-opacity duration-[160ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          showPanel ? 'opacity-100' : 'invisible pointer-events-none opacity-0'
        }`}
      >
        <div className='rounded-2xl border border-white/[0.08] bg-[#19191b]/95 p-2'>
          <div
            onFocusCapture={scrollFocusedControlIntoView}
            className='flex items-center gap-2 overflow-x-auto overscroll-x-contain p-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&_button]:shrink-0 [&_button]:whitespace-nowrap'
          >
            <button
              ref={playPauseButtonRef}
              onClick={() => setToggleCommand((value) => value + 1)}
              data-tv-player-control
              className='tv-focusable tv-focusable-light flex min-h-14 cursor-pointer items-center gap-2 rounded-lg bg-[#ededed] px-5 py-3 text-xl font-medium text-[#141415] outline-none hover:bg-white'
            >
              {isPlaying ? (
                <Pause
                  strokeWidth={1.5}
                  aria-hidden='true'
                  className='h-[18px] w-[18px]'
                />
              ) : (
                <Play
                  strokeWidth={1.5}
                  aria-hidden='true'
                  className='h-[18px] w-[18px] fill-current'
                />
              )}
              {isPlaying ? '暂停' : '播放'}
            </button>
            {detail.source!=='quark-personal'&&<button
              onClick={(event) =>
                openPlayerDialog('episodes', event.currentTarget)
              }
              data-tv-player-dialog-trigger='episodes'
              data-tv-player-control
              className='tv-focusable flex cursor-pointer items-center gap-2 rounded-lg bg-[#232325] px-4 py-3 text-xl font-medium outline-none hover:bg-[#303033]'
            >
              <ListVideo
                strokeWidth={1.5}
                aria-hidden='true'
                className='h-[18px] w-[18px]'
              />
              选集
            </button>}
            {detail.source==='quark-personal'&&<button type='button' data-tv-player-control data-tv-player-dialog-trigger='quality' onClick={event=>openPlayerDialog('quality',event.currentTarget)} className='tv-focusable shrink-0 rounded-lg bg-[#232325] px-4 py-3 text-xl font-medium'>画质{playback?.label?' · '+qualityName(playback.label):''}</button>}
            <button type='button' data-tv-player-control data-tv-player-dialog-trigger='subtitles' onClick={event=>openPlayerDialog('subtitles',event.currentTarget)} className='tv-focusable shrink-0 rounded-lg bg-[#232325] px-4 py-3 text-xl font-medium'>字幕</button>
            <button type='button' data-tv-player-control data-tv-player-dialog-trigger='audio' onClick={event=>openPlayerDialog('audio',event.currentTarget)} className='tv-focusable shrink-0 rounded-lg bg-[#232325] px-4 py-3 text-xl font-medium'>声轨</button>
            {detail.source==='quark-personal'&&<button type='button' data-tv-player-control aria-pressed={autoNext} onClick={()=>{const next=!autoNext;setAutoNext(next);saveTVQuarkAutoNext(next);}} className='tv-focusable shrink-0 rounded-lg bg-[#232325] px-4 py-3 text-xl font-medium'>连播 · {autoNext?'开':'关'}</button>}
            <button
              aria-pressed={favorited}
              onClick={toggleFavorite}
              data-tv-player-control
              className={`tv-focusable flex cursor-pointer items-center gap-2 rounded-lg px-4 py-3 text-xl font-medium outline-none ${
                favorited ? 'bg-[#303033]' : 'bg-[#232325]'
              }`}
            >
              <Heart
                strokeWidth={1.5}
                aria-hidden='true'
                className={`h-[18px] w-[18px] ${
                  favorited ? 'fill-current' : ''
                }`}
              />
              收藏
            </button>
            <button
              onClick={() => switchEpisode(episodeIndex + 1)}
              disabled={detail.source==='quark-personal'?(folderIndex<0||folderIndex>=(folderMedia?.files.length||0)-1):episodeIndex>=detail.episodes.length-1}
              data-tv-player-control
              className='tv-focusable flex cursor-pointer items-center gap-2 rounded-lg bg-[#232325] px-4 py-3 text-xl font-medium outline-none hover:bg-[#303033]'
            >
              下一集
              <SkipForward
                strokeWidth={1.5}
                aria-hidden='true'
                className='h-[18px] w-[18px]'
              />
            </button>
            <span className='shrink-0 whitespace-nowrap px-2 text-lg tabular-nums text-[#a1a1a6]'>
              {formatTVTime(time.current)} / {formatTVTime(time.duration)}
            </span>
          </div>
        </div>
        <div className='mt-3 rounded-2xl bg-[#19191b]/95 p-4'>
          <input
            aria-label='播放进度'
            data-tv-no-focus='true'
            tabIndex={-1}
            type='range'
            min='0'
            max={Math.max(1, time.duration || 1)}
            step='1'
            value={Math.min(time.current, time.duration || time.current)}
            onChange={(e) => seekTo(Number(e.target.value))}
            className='h-6 w-full cursor-pointer accent-[#ededed]'
          />
          <div className='mt-1 flex items-center justify-between text-lg tabular-nums text-[#a1a1a6]'>
            <span>{formatTVTime(time.current)}</span>
            <span>
              {time.duration
                ? `${Math.max(
                    0,
                    Math.round((time.current / time.duration) * 100)
                  )}%`
                : '0%'}
            </span>
            <span>{formatTVTime(time.duration)}</span>
          </div>
        </div>
      </div>

      {showEpisodes && (
        <>
        <div aria-hidden='true' className='absolute inset-0 z-[35]' onClick={closePlayerDialog}/>
        <aside
          ref={episodesPanelRef}
          data-tv-episode-panel
          data-tv-compact-menu={activeDialog==='episodes'?undefined:'true'}
          data-tv-focus-scope='active'
          role='dialog'
          aria-modal='true'
          aria-label={activeDialog==='quality'?'画质':activeDialog==='subtitles'?'字幕':activeDialog==='audio'?'声轨':'选集与线路'}
          className={`absolute left-1/2 top-1/2 z-40 -translate-x-1/2 -translate-y-1/2 max-h-[68vh] overflow-y-auto overscroll-contain rounded-2xl border border-white/15 p-2 text-white shadow-lg [scrollbar-width:thin] ${activeDialog==='episodes'?'w-[min(560px,calc(100vw-48px))]':'w-[min(210px,calc(100vw-32px))]'}`}
          style={{backgroundColor:activeDialog==='episodes'?'rgba(15,15,17,0.3)':'rgba(15,15,17,0.15)',WebkitBackdropFilter:activeDialog==='episodes'?'blur(18px)':'blur(6px)',backdropFilter:activeDialog==='episodes'?'blur(18px)':'blur(6px)',textShadow:'0 1px 4px rgba(0,0,0,0.85)'}}
        >
          {activeDialog==='episodes'&&<div className='mb-3 flex items-center justify-between gap-3'>
            <h2 className='text-2xl font-medium'>选集与线路</h2>
            <button
              type='button'
              aria-label='关闭窗口'
              data-tv-player-control
              data-tv-episode-focus-group='close'
              onClick={closePlayerDialog}
              className='tv-focusable flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-black/20 outline-none hover:bg-white/20'
            >
              <X
                strokeWidth={1.5}
                aria-hidden='true'
                className='h-[18px] w-[18px]'
              />
            </button>
          </div>}
          {activeDialog==='quality'&&<div className='grid grid-cols-1 gap-1'>
            {qualityLines.length?qualityLines.map(label=><button key={label} type='button' data-tv-player-control data-tv-episode-focus-group='episodes' aria-pressed={playback?.label===label} className='tv-focusable flex min-h-11 items-center justify-between gap-2 rounded-lg bg-transparent px-3 py-2 text-left text-xl [&>span]:min-w-0 [&>span]:break-words' onClick={()=>{switchQuality(label);closePlayerDialog();}}><span>{qualityName(label)}</span>{playback?.label===label&&<Check className='h-5 w-5 shrink-0' aria-hidden='true'/>}</button>):<p className='text-lg text-neutral-200'>暂无可用画质线路</p>}
          </div>}
          {activeDialog==='subtitles'&&<div className='grid grid-cols-1 gap-1'>
            <div className='grid grid-cols-1 gap-2'><button type='button' data-tv-player-control data-tv-episode-focus-group='episodes' className='tv-focusable flex min-h-11 items-center justify-between gap-2 rounded-lg bg-transparent px-3 py-2 text-left text-xl [&>span]:min-w-0 [&>span]:break-words' aria-pressed={selectedSubtitle===-1&&!subtitleUrl} onClick={()=>{chooseNativeSubtitle(-1);closePlayerDialog();}}><span>关闭字幕</span>{selectedSubtitle===-1&&!subtitleUrl&&<Check className='h-5 w-5 shrink-0' aria-hidden='true'/>}</button>{nativeTracks.map(track=><button key={track.index} type='button' data-tv-player-control data-tv-episode-focus-group='episodes' className='tv-focusable flex min-h-11 items-center justify-between gap-2 rounded-lg bg-transparent px-3 py-2 text-left text-xl [&>span]:min-w-0 [&>span]:break-words' aria-pressed={selectedSubtitle===track.index&&!subtitleUrl} onClick={()=>{chooseNativeSubtitle(track.index);closePlayerDialog();}}><span>{track.label}</span>{selectedSubtitle===track.index&&!subtitleUrl&&<Check className='h-5 w-5 shrink-0' aria-hidden='true'/>}</button>)}</div>
            {!nativeTracks.length&&<p className='text-sm text-neutral-200'>设备暂未提供可选内嵌字幕，可选择外置 SRT / VTT。</p>}
            {folderMedia&&matchingQuarkSubtitles(folderMedia.files[folderIndex]?.name||'',folderMedia.subtitles).map(sub=><button key={sub.id} type='button' data-tv-player-control data-tv-episode-focus-group='episodes' className='tv-focusable block max-w-full break-all rounded-lg bg-transparent px-3 py-2 text-left' onClick={()=>void loadSubtitle(async()=>{const res=await fetch('/api/netdisk/quark/personal?action=subtitle&id='+encodeURIComponent(sub.id)+'&folder='+encodeURIComponent(folder||''),{cache:'no-store'});const data=await res.json();if(!res.ok)throw Error(data.error||'字幕读取失败');return data;})}>{sub.name}</button>)}
            <input aria-label='导入本地字幕' data-tv-player-control data-tv-episode-focus-group='episodes' type='file' accept='.srt,.vtt' className='tv-focusable block max-w-full text-base' onChange={e=>{const file=e.target.files?.[0];if(file)void loadSubtitle(async()=>{if(file.size>1048576)throw Error('字幕文件不能超过 1 MB');return {name:file.name,text:await file.text()};});e.target.value='';}}/>
            {subtitleMessage&&<p role='status' className='text-sm break-all'>{subtitleMessage}</p>}
          </div>}
          {activeDialog==='audio'&&<div className='grid grid-cols-1 gap-1'>
            {audioTracks.length?audioTracks.map(track=><button key={track.index} type='button' data-tv-player-control data-tv-episode-focus-group='episodes' aria-pressed={track.selected} className='tv-focusable flex min-h-11 items-center justify-between gap-2 rounded-lg bg-transparent px-3 py-2 text-left text-xl [&>span]:min-w-0 [&>span]:break-words' onClick={()=>{chooseAudioTrack(track.index);closePlayerDialog();}}><span>{track.label}</span>{track.selected&&<Check className='h-5 w-5 shrink-0' aria-hidden='true'/>}</button>):<p className='text-lg text-neutral-200'>当前媒体或设备未提供可切换声轨。</p>}
          </div>}
          {activeDialog==='episodes'&&detail.source!=='quark-personal'&&<>
          <div className='mb-6'>
            <div className='mb-2 text-xl font-medium text-[#a1a1a6]'>
              播放源
            </div>
            <div className='-mx-2 flex gap-3 overflow-x-auto overscroll-x-contain p-2 [scrollbar-width:none]'>
              {sources.length > 0 ? (
                sources.map((item) => (
                  <button
                    key={`${item.source}-${item.id}`}
                    onClick={() => switchSource(item)}
                    data-tv-player-control
                    aria-pressed={
                      detail.source === item.source && detail.id === item.id
                    }
                    title={item.source_name || item.source}
                    data-tv-episode-focus-group='sources'
                    className={`tv-focusable min-h-14 max-w-[calc(100vw-112px)] shrink-0 cursor-pointer truncate rounded-lg px-4 py-3 lg:max-w-80 text-xl font-medium outline-none hover:bg-[#303033] ${
                      detail.source === item.source && detail.id === item.id
                        ? 'bg-[#303033]'
                        : 'bg-[#232325]'
                    }`}
                  >
                    {item.source_name || item.source}
                  </button>
                ))
              ) : (
                <span className='text-xl text-[#8d8d93]'>暂无其他播放源</span>
              )}
            </div>
          </div>
          {bridgeLines.length > 0 && (
            <div className='mb-6'>
              <div className='mb-2 text-xl font-medium text-[#a1a1a6]'>
                播放线路
              </div>
              <div className='-mx-2 flex gap-3 overflow-x-auto overscroll-x-contain p-2 [scrollbar-width:none]'>
                {bridgeLines.map((line, index) => (
                  <button
                    key={`${line.name}-${index}`}
                    onClick={() => switchLine(line.name)}
                    disabled={line.episodes.length === 0}
                    aria-pressed={activeBridgeLine?.name === line.name}
                    data-tv-player-control
                    title={line.name}
                    data-tv-episode-focus-group='lines'
                    className={`tv-focusable min-h-14 max-w-[calc(100vw-112px)] shrink-0 cursor-pointer truncate rounded-lg px-4 py-3 lg:max-w-80 text-xl font-medium outline-none hover:bg-[#303033] disabled:cursor-default disabled:opacity-40 ${
                      activeBridgeLine?.name === line.name
                        ? 'bg-[#303033]'
                        : 'bg-[#232325]'
                    }`}
                  >
                    {line.name} · {line.episodes.length} 集
                  </button>
                ))}
              </div>
            </div>
          )}
          {episodePages > 1 && (
            <div className='-mx-2 mb-5 flex gap-3 overflow-x-auto overscroll-x-contain p-2 [scrollbar-width:none]'>
              {Array.from({ length: episodePages }, (_, page) => (
                <button
                  key={page}
                  onClick={() => setEpisodePage(page)}
                  data-tv-player-control
                  aria-pressed={page === episodePage}
                  data-tv-episode-focus-group='pages'
                  className={`tv-focusable min-h-14 max-w-[calc(100vw-112px)] shrink-0 cursor-pointer truncate rounded-lg px-4 py-3 lg:max-w-80 text-xl font-medium outline-none hover:bg-[#303033] ${
                    page === episodePage ? 'bg-[#303033]' : 'bg-[#232325]'
                  }`}
                >
                  {page * 30 + 1}-
                  {Math.min((page + 1) * 30, detail.episodes.length)}
                </button>
              ))}
            </div>
          )}
          <div className='grid grid-cols-2 gap-4 sm:grid-cols-4'>
            {visibleEpisodeIndexes.map((index) => (
              <button
                key={index}
                ref={(el) => {
                  episodeButtonRefs.current[index] = el;
                }}
                onClick={() => switchEpisode(index)}
                data-tv-player-control
                data-tv-episode-focus-group='episodes'
                aria-pressed={index === episodeIndex}
                data-tv-episode-index={index}
                className={`tv-focusable min-h-14 min-w-0 cursor-pointer break-words rounded-lg px-3 py-3 text-lg font-medium outline-none hover:bg-[#303033] ${
                  index === episodeIndex ? 'bg-[#303033]' : 'bg-[#232325]'
                }`}
              >
                {detail.episodes_titles?.[index] || `第 ${index + 1} 集`}
              </button>
            ))}
          </div>
          </>}
        </aside>
        </>
      )}
      {digitBuffer && (
        <div className='absolute right-6 top-24 rounded-2xl bg-[#19191b]/95 px-6 py-4 text-4xl font-medium text-[#ededed]'>
          第 {digitBuffer} 集
        </div>
      )}
      {seekHint && !showPanel && !showEpisodes && (
        <div className='absolute bottom-16 left-1/2 w-[720px] max-w-[86vw] -translate-x-1/2 rounded-2xl bg-[#19191b]/95 px-8 py-6 text-[#ededed]'>
          <div className='mb-4 flex flex-wrap items-center justify-between gap-3 text-xl tabular-nums'>
            <span>
              {seekHint.delta > 0
                ? `快进 ${seekHint.delta}s`
                : seekHint.delta < 0
                ? `快退 ${Math.abs(seekHint.delta)}s`
                : '定位进度'}
            </span>
            <span>
              {formatTVTime(seekHint.current)} /{' '}
              {formatTVTime(seekHint.duration)}
            </span>
          </div>
          <div className='h-3 overflow-hidden rounded-full bg-white/20'>
            <div
              className='h-full rounded-full bg-[#ededed]'
              style={{
                width: seekHint.duration
                  ? `${Math.min(
                      100,
                      (seekHint.current / seekHint.duration) * 100
                    )}%`
                  : '0%',
              }}
            />
          </div>
        </div>
      )}
      <TVVirtualRemote />
    </main>
  );
}

export default function TVPlayPage() {
  return (
    <Suspense fallback={null}>
      <TVPlayClient />
    </Suspense>
  );
}


// Development-only diagnostic. The browser requests the authorized media URL
// itself, without SamTV's player effects, autoplay, proxies or ad filters.
function QuarkNativeTest({id}:{id:string}){
  type Line={url:string;label:string;mediaType?:string};
  const [lines,setLines]=useState<Line[]>([]);
  const [index,setIndex]=useState(0);
  const [message,setMessage]=useState('正在获取新直链…');
  const [busy,setBusy]=useState(true);
  useEffect(()=>{
    let active=true;
    const controller=new AbortController();
    fetch('/api/netdisk/quark/personal?action=play&id='+encodeURIComponent(id),{cache:'no-store',signal:controller.signal})
      .then(async res=>{const data=await res.json();if(!res.ok)throw Error(data.error||'获取地址失败');
        const items:unknown[]=[data,...(Array.isArray(data.alternatives)?data.alternatives:[])];
        const safe=items.filter((x):x is Line=>!!x&&typeof x==='object'&&'url' in x&&typeof x.url==='string'&&/^https:\/\//i.test(x.url)&&'label' in x&&typeof x.label==='string');
        if(!safe.length)throw Error('未返回 HTTPS 播放线路');
        if(active){setLines(safe);const preferred=safe.findIndex(x=>x.label!=='TV 原画');setIndex(preferred<0?0:preferred);setMessage('请点击视频控件播放，或切换线路。');}
      }).catch(e=>{if(active)setMessage(e instanceof Error?e.message:'获取地址失败');}).finally(()=>{if(active)setBusy(false);});
    return()=>{active=false;controller.abort();};
  },[id]);
  const line=lines[index];
  return <section className='mt-4 rounded-lg border border-white/20 p-3 text-left space-y-3'>
    <p className='text-lg font-medium'>浏览器原生直连测试 · 不经过 SamTV 播放器</p>
    {lines.length>0&&<div className='flex flex-wrap gap-2'>{lines.map((item,i)=><button type='button' key={i} className={'tv-focusable rounded px-3 py-2 '+(index===i?'bg-blue-700':'bg-white/10')} onClick={()=>{setIndex(i);setMessage('请点击视频控件播放');}}>{item.label}</button>)}</div>}
    {line&&<video key={index} src={line.url} controls playsInline preload='none' className='w-full max-h-52 bg-black'
      onLoadedMetadata={e=>{const el=e.currentTarget;setMessage('已读取媒体元数据 · '+el.videoWidth+'×'+el.videoHeight+' · '+(Number.isFinite(el.duration)?Math.round(el.duration)+' 秒':'时长未知'));}}
      onCanPlay={()=>setMessage('原生播放器已可播放，请点击播放键')}
      onPlaying={()=>setMessage('原生播放器播放成功')}
      onError={e=>setMessage('原生视频失败 · MEDIA_ERR '+(e.currentTarget.error?.code||'未知'))}/>}
    <p role='status' className='text-base text-neutral-300'>{busy?'正在获取地址…':message}</p>
  </section>;
}
