import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, RefreshCw } from 'lucide-react';

import {
  applySourceLine,
  deleteFavorite,
  ensurePageFocus,
  focusWithoutScroll,
  formatProbeSummary,
  getSourceLines,
  getToken,
  isTVBoxBridgeSource,
  loadRemoteVideoSources,
  loadVideoDetail,
  mediaKey,
  probeRemoteSources,
  saveFavorite,
  sortSourcesByProbe,
  sourceIdentity,
} from '../lib';
import { posterFallback } from '../hooks/useResolvedImage';
import { CoverImage, Icon, PrimaryButton, browseKindMeta, findFirstByPriority } from '../components/Common';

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

const EPISODE_PAGE_SIZE = 20;

function clampEpisodePage(page, episodeCount, pageSize = EPISODE_PAGE_SIZE) {
  const pageCount = Math.max(1, Math.ceil(Math.max(0, Number(episodeCount) || 0) / pageSize));
  return Math.min(Math.max(0, Number(page) || 0), pageCount - 1);
}

function sourceHasTargetEpisode(source, info, targetEpisode = 1) {
  const target = Math.max(1, Number(targetEpisode) || 1);
  if (info?.hasTargetEpisode === false) return false;
  const episodes = Array.isArray(source?.episodes) ? source.episodes : [];
  return episodes.length >= target && Boolean(episodes[target - 1]);
}

function selectAutoSource(realRanked, testMap, targetEpisode = 1, preferredKey = '') {
  if (!Array.isArray(realRanked) || realRanked.length === 0) return null;
  const target = Math.max(1, Number(targetEpisode) || 1);

  if (preferredKey) {
    const preferred = realRanked.find((source) => sourceIdentity(source) === preferredKey);
    if (preferred) {
      const preferredInfo = testMap?.[preferredKey];
      if (preferredInfo?.status !== 'fail' && sourceHasTargetEpisode(preferred, preferredInfo, target)) {
        return preferred;
      }
    }
  }

  const okWithTarget = realRanked.find((source) => {
    const info = testMap?.[sourceIdentity(source)];
    return info?.status === 'ok' && sourceHasTargetEpisode(source, info, target);
  });
  if (okWithTarget) return okWithTarget;

  return realRanked[0];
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

function mergeDetailWithFallback(selected, baseItem, record) {
  if (!selected) return baseItem;
  const selectedDesc = String(selected.description || '').trim();
  const baseDesc = String(baseItem?.description || '').trim();
  const description = selectedDesc && selectedDesc !== '来自订阅源的内容'
    ? selectedDesc
    : (baseDesc || selectedDesc);
  const progress = record?.total_time
    ? Math.min(1, Number(record.play_time || 0) / Number(record.total_time))
    : (Number(baseItem?.progress) || 0);
  return {
    ...selected,
    title: selected.title || baseItem?.title || '未命名影片',
    poster: selected.poster || baseItem?.poster || '',
    hero: selected.hero || selected.poster || baseItem?.hero || baseItem?.poster || '',
    meta: selected.meta || baseItem?.meta || '',
    description,
    year: selected.year || baseItem?.year || '',
    kind: baseItem?.kindKnown === false ? (selected.kind || baseItem?.kind) : (baseItem?.kind || selected.kind),
    progress,
    play_time: record ? Number(record.play_time || 0) : Number(baseItem?.play_time || 0),
    total_time: record ? Number(record.total_time || 0) : Number(baseItem?.total_time || 0),
    total_episodes: selected.episodes?.length || record?.total_episodes || selected.total_episodes || baseItem?.total_episodes,
    record: record || baseItem?.record,
    weight: selected.weight ?? baseItem?.weight,
  };
}

function parseLibraryRecordIdentity(recordKey, record) {
  const keyText = String(recordKey || '').trim();
  const separator = keyText.indexOf('+');
  const keySource = separator > 0 ? keyText.slice(0, separator).trim() : '';
  const keyRemoteId = separator > 0 ? keyText.slice(separator + 1).trim() : '';
  const source = String(record?.source || keySource || '').trim();
  const remoteId = String(record?.remoteId || record?.vod_id || keyRemoteId || '').trim();
  return source ? sourceIdentity({ source, remoteId }) : '';
}

function isEditableElement(element) {
  if (!element || typeof element !== 'object') return false;
  if (element.isContentEditable) return true;
  const tag = String(element.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const type = String(element.type || 'text').toLowerCase();
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'file', 'image'].includes(type);
  }
  return false;
}

export function DetailPage({ item, library, onBack, onPlay, onLibraryChanged, registerBackHandler }) {
  const [detail, setDetail] = useState(item);
  const [sources, setSources] = useState(() => (item.remote ? realRemoteSources(item.sourceOptions?.length ? item.sourceOptions : [item]) : []));
  const [sourceTests, setSourceTests] = useState(() => (item.sourceTests && typeof item.sourceTests === 'object' ? item.sourceTests : {}));
  const [sourceStatus, setSourceStatus] = useState(() => (
    item.remote ? { phase: 'searching', message: '正在搜索可用播放源…' } : { phase: 'ready', message: '' }
  ));
  const [manualSourceKey, setManualSourceKey] = useState(null);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [switchingSource, setSwitchingSource] = useState(false);
  const [episode, setEpisode] = useState(item.remote ? 1 : 6);
  const [episodePage, setEpisodePage] = useState(0);
  const [episodeReversed, setEpisodeReversed] = useState(false);
  const [favoriteState, setFavoriteState] = useState({ status: 'idle', message: '' });

  const probeControllerRef = useRef(null);
  const manualSourceKeyRef = useRef(null);
  const sourceOpenRef = useRef(false);
  const prevSourceOpenRef = useRef(false);
  const libraryRef = useRef(library);
  const detailRef = useRef(detail);
  const episodeRef = useRef(episode);

  libraryRef.current = library;
  detailRef.current = detail;
  episodeRef.current = episode;
  sourceOpenRef.current = sourceOpen;

  const findLibraryFavorite = (candidate, lib = library) => {
    const exactKey = mediaKey(candidate);
    if (exactKey && lib?.favorites?.[exactKey] && lib.favorites[exactKey]?.origin !== 'live') {
      return { key: exactKey, value: lib.favorites[exactKey] };
    }
    const candidateTitle = String(candidate?.title || '').trim();
    if (!candidateTitle) return null;
    const match = Object.entries(lib?.favorites || {}).find(([, favorite]) => {
      if (!favorite || favorite.origin === 'live') return false;
      const sameTitle = String(favorite.title || '').trim() === candidateTitle;
      const sameYear = !favorite.year || !candidate.year || String(favorite.year) === String(candidate.year);
      return sameTitle && sameYear;
    });
    return match ? { key: match[0], value: match[1] } : null;
  };

  const findLibraryRecordEntry = (candidate, lib = library) => {
    if (!candidate || !lib?.records) return null;
    const exactKey = mediaKey(candidate);
    if (exactKey && lib.records[exactKey] && lib.records[exactKey]?.origin !== 'live') {
      return { libraryKey: exactKey, record: lib.records[exactKey] };
    }
    if (Array.isArray(candidate.sourceOptions)) {
      for (const option of candidate.sourceOptions) {
        const optionKey = mediaKey(option);
        if (optionKey && lib.records[optionKey] && lib.records[optionKey]?.origin !== 'live') {
          return { libraryKey: optionKey, record: lib.records[optionKey] };
        }
      }
    }
    const candidateTitle = String(candidate.title || '').trim();
    if (!candidateTitle) return null;
    const match = Object.entries(lib.records).find(([key, record]) => {
      if (!record || record.origin === 'live' || /^live_/i.test(String(key))) return false;
      const sameTitle = String(record.title || '').trim() === candidateTitle;
      const sameYear = !record.year || !candidate.year || String(record.year) === String(candidate.year);
      return sameTitle && sameYear;
    });
    return match ? { libraryKey: match[0], record: match[1] } : null;
  };

  const findLibraryRecord = (candidate, lib = library) => (
    findLibraryRecordEntry(candidate, lib)?.record || null
  );

  const resolveSavedRecordTarget = (targetItem, lib = library) => {
    if (targetItem?.record && targetItem?.source) {
      const key = sourceIdentity(targetItem);
      if (key) {
        return { key, record: findLibraryRecord(targetItem, lib) || targetItem.record };
      }
    }
    const entry = findLibraryRecordEntry(targetItem, lib);
    if (!entry) return { key: '', record: targetItem?.record || null };
    return {
      key: parseLibraryRecordIdentity(entry.libraryKey, entry.record),
      record: entry.record,
    };
  };

  const buildReadyMessage = (ranked, testMap, totalCount, selectedSource = null) => {
    const real = realRemoteSources(ranked);
    const okCount = real.filter((source) => testMap?.[sourceIdentity(source)]?.status === 'ok').length;
    const probedTotal = totalCount || Math.min(real.length, 10) || real.length;
    const best = selectedSource || real[0];
    if (okCount > 0 && best) {
      const bestInfo = testMap?.[sourceIdentity(best)];
      const lineSuffix = best.activeLine ? ` [${best.activeLine}]` : '';
      return `已自动优选：${best.source_name || best.source}${lineSuffix} · ${formatProbeSummary(bestInfo)}（共 ${okCount}/${probedTotal} 条可用）`;
    }
    return '暂未检测到高速可用线路，可尝试手动切换其他线路';
  };

  const applyProbeSnapshot = (
    rankedSources,
    testMap,
    baseItem,
    { isFinal = false, completedCount = 0, totalCount = 0, targetEpisode = 1, preferredKey = '' } = {},
  ) => {
    const realRanked = realRemoteSources(rankedSources);
    setSourceTests(testMap || {});
    setSources(realRanked);

    const activeManualKey = manualSourceKeyRef.current;
    let chosenAuto = null;
    if (!activeManualKey && realRanked.length > 0) {
      chosenAuto = selectAutoSource(realRanked, testMap, targetEpisode, preferredKey);
      if (chosenAuto) {
        const record = findLibraryRecord(chosenAuto, libraryRef.current)
          || resolveSavedRecordTarget(baseItem, libraryRef.current).record
          || null;
        setDetail(mergeDetailWithFallback(chosenAuto, baseItem, record));
      }
    } else if (activeManualKey && realRanked.length > 0) {
      const matched = realRanked.find((source) => sourceIdentity(source) === activeManualKey);
      if (matched) {
        const currentDetail = detailRef.current;
        const preserveLine = currentDetail?.activeLine ? applySourceLine(matched, currentDetail.activeLine) : matched;
        const record = findLibraryRecord(preserveLine, libraryRef.current)
          || resolveSavedRecordTarget(baseItem, libraryRef.current).record
          || null;
        setDetail(mergeDetailWithFallback(preserveLine, baseItem, record));
      }
    }

    if (!isFinal) {
      setSourceStatus({
        phase: 'probing',
        message: `正在测速优选线路（已完成 ${completedCount}/${totalCount}）…`,
      });
    } else if (!activeManualKey) {
      setSourceStatus({
        phase: 'ready',
        message: buildReadyMessage(realRanked, testMap, totalCount, chosenAuto),
      });
    } else {
      const okCount = realRanked.filter((source) => testMap?.[sourceIdentity(source)]?.status === 'ok').length;
      const probedTotal = totalCount || Math.min(realRanked.length, 10) || realRanked.length;
      const current = detailRef.current;
      const lineSuffix = current?.activeLine ? ` [${current.activeLine}]` : '';
      setSourceStatus({
        phase: 'ready',
        message: `当前线路：${current?.source_name || current?.source || '手动线路'}${lineSuffix}（共 ${okCount}/${probedTotal} 条可用）`,
      });
    }
  };

  const runProbeForCandidates = async (candidateList, baseItem, { targetEpisode = 1, preferredKey = '', pinPreferred = false, force = false, existingController = null } = {}) => {
    let controller = existingController;
    if (!controller) {
      probeControllerRef.current?.abort();
      controller = new AbortController();
      probeControllerRef.current = controller;
    }
    const { signal } = controller;

    const realCandidates = realRemoteSources(candidateList);
    if (realCandidates.length === 0) {
      setSources([]);
      setSourceTests({});
      setSourceStatus({ phase: 'empty', message: '当前订阅源暂未收录该影片' });
      return;
    }

    let probedTotal = Math.min(realCandidates.length, 10);
    const autoPreferredKey = pinPreferred ? preferredKey : '';
    setSources(realCandidates);
    setSourceStatus({ phase: 'probing', message: `正在测速优选线路（已完成 0/${probedTotal}）…` });

    try {
      const result = await probeRemoteSources(realCandidates, {
        concurrency: 3,
        maxProbeCount: 10,
        targetEpisode,
        preferredKey,
        pinPreferred,
        signal,
        force,
        onUpdate: ({ testMap, rankedSources, completedCount, totalCount }) => {
          if (signal.aborted) return;
          if (totalCount) probedTotal = totalCount;
          applyProbeSnapshot(rankedSources, testMap, baseItem, {
            isFinal: false,
            completedCount,
            totalCount: probedTotal,
            targetEpisode,
            preferredKey: autoPreferredKey,
          });
        },
      });
      if (signal.aborted) return;

      const finalTestMap = result?.testMap || {};
      const finalRanked = realRemoteSources(
        result?.rankedSources?.length
          ? result.rankedSources
          : sortSourcesByProbe(realCandidates, finalTestMap, { preferredKey, pinPreferred }),
      );

      const initialAutoBest = !manualSourceKeyRef.current
        ? selectAutoSource(finalRanked, finalTestMap, targetEpisode, autoPreferredKey)
        : null;
      if (initialAutoBest && !initialAutoBest.episodes?.length && initialAutoBest.source) {
        try {
          const loaded = await loadVideoDetail(
            initialAutoBest.source,
            initialAutoBest.remoteId || initialAutoBest.id,
            initialAutoBest.title || baseItem.title,
          );
          if (!signal.aborted) {
            const bestKey = sourceIdentity(initialAutoBest);
            const bestIndex = finalRanked.findIndex((source) => sourceIdentity(source) === bestKey);
            if (bestIndex >= 0) {
              finalRanked[bestIndex] = { ...initialAutoBest, ...loaded, weight: initialAutoBest.weight ?? loaded.weight };
            }
          }
        } catch {
          // 保留测速结果，用户仍可在弹窗中切换线路。
        }
      }
      if (signal.aborted) return;

      applyProbeSnapshot(finalRanked, finalTestMap, baseItem, {
        isFinal: true,
        completedCount: probedTotal,
        totalCount: probedTotal,
        targetEpisode,
        preferredKey: autoPreferredKey,
      });
    } catch (error) {
      if (signal.aborted) return;
      setSourceStatus({
        phase: 'error',
        message: error instanceof Error ? error.message : '线路测速失败，请稍后重试',
      });
    }
  };

  useEffect(() => {
    probeControllerRef.current?.abort();
    const controller = new AbortController();
    probeControllerRef.current = controller;
    const { signal } = controller;

    const savedTarget = resolveSavedRecordTarget(item, libraryRef.current);
    const initialRecord = savedTarget.record || null;
    const initialEpisode = Math.max(1, Number(initialRecord?.index || item.index || item.episodeNumber || (item.remote ? 1 : 6)) || 1);

    manualSourceKeyRef.current = null;
    setManualSourceKey(null);
    setSourceOpen(false);
    setSwitchingSource(false);
    setDetail(mergeDetailWithFallback(item, item, initialRecord));
    setEpisode(initialEpisode);
    setEpisodePage(0);
    setEpisodeReversed(false);
    setFavoriteState({ status: 'idle', message: '' });

    if (!item.remote) {
      setSources([]);
      setSourceTests({});
      setSourceStatus({ phase: 'ready', message: '' });
      return () => { controller.abort(); };
    }

    const initialReal = realRemoteSources(item.sourceOptions?.length ? item.sourceOptions : (item.source ? [item] : []));
    setSources(initialReal);
    setSourceTests(item.sourceTests && typeof item.sourceTests === 'object' ? item.sourceTests : {});
    setSourceStatus({ phase: 'searching', message: '正在搜索可用播放源…' });

    const preferredKey = savedTarget.key;
    const hasSavedRecordSource = Boolean(preferredKey);

    (async () => {
      try {
        let candidates = initialReal;
        if (candidates.length < 2) {
          try {
            const loadedCandidates = await loadRemoteVideoSources(item);
            if (signal.aborted) return;
            candidates = realRemoteSources([...initialReal, ...(Array.isArray(loadedCandidates) ? loadedCandidates : [])]);
          } catch (error) {
            if (signal.aborted) return;
            if (candidates.length === 0) {
              setSources([]);
              setSourceTests({});
              setSourceStatus({ phase: 'error', message: error instanceof Error ? error.message : '搜索播放源失败' });
              return;
            }
          }
        }
        if (signal.aborted) return;

        if (!candidates.some((candidate) => Boolean(candidate?.source))) {
          setSources([]);
          setSourceTests({});
          setSourceStatus({ phase: 'empty', message: '当前订阅源暂未收录该影片' });
          return;
        }

        await runProbeForCandidates(candidates, item, {
          targetEpisode: initialEpisode,
          preferredKey,
          pinPreferred: hasSavedRecordSource,
          force: false,
          existingController: controller,
        });
      } catch (error) {
        if (!signal.aborted) {
          setSourceStatus({ phase: 'error', message: error instanceof Error ? error.message : '播放源加载失败' });
        }
      }
    })();

    return () => {
      controller.abort();
      probeControllerRef.current?.abort();
      probeControllerRef.current = null;
    };
  }, [item.id]);

  useEffect(() => {
    if (registerBackHandler) {
      return registerBackHandler(() => {
        if (sourceOpenRef.current) {
          setSourceOpen(false);
          return true;
        }
        return false;
      });
    }
    if (typeof window === 'undefined' || typeof document === 'undefined') return undefined;
    const handleModalBack = (event) => {
      if (!sourceOpenRef.current || !event || event.defaultPrevented) return;
      const isKeyboardEvent = event.type === 'keydown' || event.type === 'keyup';
      const keyCode = Number(event.keyCode || event.which || 0);
      const key = String(event.key || '').toLowerCase();
      const code = String(event.code || '').toLowerCase();
      const isRemoteBackKey = [461, 10009, 27].includes(keyCode)
        || ['goback', 'browserback', 'back', 'escape'].includes(key)
        || ['goback', 'browserback', 'back', 'escape'].includes(code);
      const isKeyboardBackspace = key === 'backspace' || code === 'backspace' || keyCode === 8;
      if (isKeyboardEvent && isEditableElement(document.activeElement)) return;
      if (isKeyboardEvent && !isRemoteBackKey && !isKeyboardBackspace) return;
      event.preventDefault?.();
      event.stopPropagation?.();
      event.stopImmediatePropagation?.();
      setSourceOpen(false);
    };
    window.addEventListener('keydown', handleModalBack, true);
    window.addEventListener('backbutton', handleModalBack, true);
    document.addEventListener('backbutton', handleModalBack, true);
    return () => {
      window.removeEventListener('keydown', handleModalBack, true);
      window.removeEventListener('backbutton', handleModalBack, true);
      document.removeEventListener('backbutton', handleModalBack, true);
    };
  }, [registerBackHandler]);

  useEffect(() => {
    const wasOpen = prevSourceOpenRef.current;
    prevSourceOpenRef.current = sourceOpen;
    if (sourceOpen) {
      const frame = window.requestAnimationFrame(() => {
        const target = findFirstByPriority([
          '.modal-scrim .source-option.is-selected',
          '.modal-scrim .source-option',
          '.modal-scrim .source-retest-button',
          '.modal-scrim .modal-close',
        ]);
        if (target) {
          focusWithoutScroll(target);
          target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        }
      });
      return () => window.cancelAnimationFrame(frame);
    }
    if (wasOpen) {
      const frame = window.requestAnimationFrame(() => {
        const trigger = findFirstByPriority(['.source-trigger', '.detail-copy .primary-action']);
        if (trigger) {
          focusWithoutScroll(trigger);
        } else {
          ensurePageFocus('detail');
        }
      });
      return () => window.cancelAnimationFrame(frame);
    }
    return undefined;
  }, [sourceOpen]);

  const handleSelectSource = async (candidate, { lineName = '' } = {}) => {
    if (!candidate?.source || switchingSource) return;
    const key = sourceIdentity(candidate);
    manualSourceKeyRef.current = key;
    setManualSourceKey(key);
    setSwitchingSource(true);

    let next = lineName ? applySourceLine(candidate, lineName) : candidate;
    const needsExpand = (isTVBoxBridgeSource(next.source) && getSourceLines(next).length === 0)
      || !next.episodes?.length;

    if (needsExpand) {
      try {
        const loaded = await loadVideoDetail(
          next.source,
          next.remoteId || next.id,
          next.title || item.title,
          lineName ? { line: lineName } : {},
        );
        next = {
          ...next,
          ...loaded,
          weight: next.weight ?? loaded.weight,
        };
        if (lineName) {
          next = applySourceLine(next, lineName);
        }
      } catch (error) {
        setSourceStatus({
          phase: 'error',
          message: error instanceof Error ? error.message : '线路详情获取失败，请尝试其他线路',
        });
        setSwitchingSource(false);
        return;
      }
    }

    setSources((prev) => prev.map((source) => (sourceIdentity(source) === key ? next : source)));
    const record = findLibraryRecord(next, libraryRef.current)
      || resolveSavedRecordTarget(item, libraryRef.current).record
      || null;
    const nextDetail = mergeDetailWithFallback(next, item, record);
    setDetail(nextDetail);
    const nextEpisodeCount = nextDetail.remote
      ? (nextDetail.episodes?.length ? nextDetail.episodes.length : nextDetail.kind === 'movie' ? 1 : 0)
      : (nextDetail.kind === 'movie' ? 1 : 12);
    if (next.episodes?.length && episodeRef.current > next.episodes.length) {
      setEpisode(1);
      setEpisodePage(0);
    } else {
      setEpisodePage((current) => clampEpisodePage(current, nextEpisodeCount));
    }
    const info = sourceTests[key];
    const lineSuffix = next.activeLine ? ` [${next.activeLine}]` : '';
    const summarySuffix = info?.status === 'ok' ? ` · ${formatProbeSummary(info)}` : '';
    setSourceStatus({
      phase: 'ready',
      message: `已切换线路：${next.source_name || next.source}${lineSuffix}${summarySuffix}`,
    });
    setSwitchingSource(false);
    setSourceOpen(false);
  };

  const handleRetestSources = () => {
    if (sourceStatus.phase === 'probing' || sources.length === 0) return;
    const savedTarget = resolveSavedRecordTarget(item, libraryRef.current);
    const preferredKey = savedTarget.key;
    const hasSavedRecordSource = Boolean(preferredKey);
    void runProbeForCandidates(sources, item, {
      targetEpisode: episodeRef.current,
      preferredKey,
      pinPreferred: hasSavedRecordSource,
      force: true,
    });
  };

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

  const isEmptyRemote = Boolean(item.remote && sourceStatus.phase === 'empty');
  const hasRealEpisodes = Boolean(detail.episodes?.length);
  const episodeCount = detail.remote
    ? (hasRealEpisodes ? detail.episodes.length : detail.kind === 'movie' ? 1 : 0)
    : (detail.kind === 'movie' ? 1 : 12);
  const episodes = Array.from({ length: episodeCount }, (_, index) => index + 1);
  const orderedEpisodes = episodeReversed ? [...episodes].reverse() : episodes;
  const episodePageCount = Math.max(1, Math.ceil(orderedEpisodes.length / EPISODE_PAGE_SIZE));
  const clampedEpisodePage = clampEpisodePage(episodePage, orderedEpisodes.length);
  const visibleEpisodes = orderedEpisodes.slice(
    clampedEpisodePage * EPISODE_PAGE_SIZE,
    (clampedEpisodePage + 1) * EPISODE_PAGE_SIZE,
  );

  useEffect(() => {
    setEpisodePage((current) => clampEpisodePage(current, episodeCount));
  }, [episodeCount]);

  useEffect(() => {
    if (sourceOpen) return undefined;
    const frame = window.requestAnimationFrame(() => ensurePageFocus('detail'));
    return () => window.cancelAnimationFrame(frame);
  }, [detail, clampedEpisodePage, episodeReversed, sourceOpen]);
  const episodeTitles = Array.isArray(detail.episodes_titles) ? detail.episodes_titles : [];
  const contentLabel = browseKindMeta[detail.kind]?.label || '剧集';
  const episodeUnit = detail.kind === 'variety' ? '期' : '集';
  const displayMeta = detail.kind === 'variety' ? String(detail.meta || '').replace(/(\d+)集/g, '$1期') : detail.meta;

  const currentSourceKey = sourceIdentity(detail);
  const currentSourceInfo = currentSourceKey ? sourceTests[currentSourceKey] : null;
  const currentProbeTone = getProbeTone(currentSourceInfo);
  const currentProbeSummary = currentSourceInfo ? formatProbeSummary(currentSourceInfo) : '';
  const okSourceCount = sources.filter((source) => sourceTests[sourceIdentity(source)]?.status === 'ok').length;
  const routeNoteState = sourceStatus.phase === 'empty' || sourceStatus.phase === 'error'
    ? 'error'
    : sourceStatus.phase === 'searching' || sourceStatus.phase === 'probing'
      ? 'loading'
      : okSourceCount > 0 || manualSourceKey
        ? 'success'
        : 'muted';

  const primaryPlayLabel = item.remote && sourceStatus.phase === 'searching' && !detail.source
    ? '正在匹配线路…'
    : (findLibraryRecord(detail) || detail.record)
      ? `继续第 ${episode} ${episodeUnit}`
      : '立即播放';

  const buildPlayPayload = () => ({
    ...detail,
    sourceOptions: sources,
    sourceTests,
  });

  return (
    <div className="detail-page">
      <button type="button" className="back-link tv-focusable" onClick={onBack}>
        <Icon name="ArrowLeft" size={20} />
        返回
      </button>
      <CoverImage className="detail-backdrop" src={detail.hero || detail.poster} fallback={posterFallback} alt="" />
      <div className="detail-overlay" />
      <div className="detail-copy">
        <span className="eyebrow">详情</span>
        <h1>{detail.title}</h1>
        <p className="hero-meta">{displayMeta}</p>
        <p className="detail-description">{detail.description}</p>
        <div className="hero-actions" data-tv-focus-row="horizontal">
          <PrimaryButton onClick={() => onPlay(buildPlayPayload(), episode)}>
            {primaryPlayLabel}
          </PrimaryButton>
          <PrimaryButton icon="Heart" secondary onClick={toggleFavorite}>
            {isFavorited ? '已收藏' : '加入收藏'}
          </PrimaryButton>
        </div>
        {item.remote && (sources.length > 0 || sourceStatus.message) && (
          <div className="detail-source-bar">
            {sources.length > 0 && (
              <button
                type="button"
                className="source-trigger tv-focusable"
                onClick={() => setSourceOpen(true)}
              >
                <Icon name="SlidersHorizontal" size={18} />
                <span>
                  线路：{detail.source_name || detail.source || '待选线路'}
                  {detail.activeLine ? ` [${detail.activeLine}]` : ''}
                </span>
                {currentProbeSummary && (
                  <span className={`source-badge is-${currentProbeTone}`}>{currentProbeSummary}</span>
                )}
                <span className="source-trigger-action">切换线路</span>
                <Icon name="ChevronDown" size={18} />
              </button>
            )}
            {sourceStatus.message && (
              <p className={`route-note is-${routeNoteState}`} aria-live="polite">
                {routeNoteState === 'loading' ? <LoaderCircle className="spin" size={15} /> : <span className="status-dot" />}
                <span>{sourceStatus.message}</span>
              </p>
            )}
          </div>
        )}
        {favoriteState.message && <p className={`detail-action-note is-${favoriteState.status}`}>{favoriteState.message}</p>}
      </div>
      <div className="episode-panel">
        <div className="section-heading">
          <h2>{detail.kind === 'movie' ? '影片信息' : `${contentLabel}选集`}</h2>
          <span>
            {isEmptyRemote
              ? '暂无来源'
              : detail.kind === 'movie'
                ? '电影'
                : episodes.length > 0
                  ? `${episodes.length} ${episodeUnit}`
                  : sourceStatus.phase === 'searching' || sourceStatus.phase === 'probing'
                    ? '匹配中…'
                    : '待加载'}
          </span>
        </div>
        {isEmptyRemote ? (
          <p className="episode-note">当前订阅源暂未收录该影片，可尝试搜索其他片名。</p>
        ) : detail.kind === 'movie' ? (
          <p className="episode-note">可点击上方“切换线路”或进入播放页后选择播放线路。</p>
        ) : episodes.length === 0 ? (
          <p className="episode-note">
            {sourceStatus.phase === 'searching' || sourceStatus.phase === 'probing'
              ? '正在匹配可用线路与选集信息…'
              : '当前线路暂未加载选集，可点击“立即播放”或切换其他线路。'}
          </p>
        ) : (
          <>
            <div className="episode-tools">
              <button
                type="button"
                className="text-action tv-focusable"
                onClick={() => {
                  setEpisodeReversed((value) => !value);
                  setEpisodePage(0);
                }}
              >
                {episodeReversed ? '正序' : '倒序'}
              </button>
              {episodePageCount > 1 && (
                <div className="episode-pager">
                  <button
                    type="button"
                    className="text-action tv-focusable"
                    disabled={clampedEpisodePage === 0}
                    onClick={() => setEpisodePage((value) => Math.max(0, clampEpisodePage(value, orderedEpisodes.length) - 1))}
                  >
                    <Icon name="ChevronLeft" size={17} />
                  </button>
                  <span>{clampedEpisodePage + 1} / {episodePageCount}</span>
                  <button
                    type="button"
                    className="text-action tv-focusable"
                    disabled={clampedEpisodePage >= episodePageCount - 1}
                    onClick={() => setEpisodePage((value) => Math.min(episodePageCount - 1, clampEpisodePage(value, orderedEpisodes.length) + 1))}
                  >
                    <Icon name="ChevronRight" size={17} />
                  </button>
                </div>
              )}
            </div>
            <div className="episode-grid" data-tv-focus-row="horizontal">
              {visibleEpisodes.map((number) => (
                <button
                  key={number}
                  type="button"
                  className={`episode-button tv-focusable ${episode === number ? 'is-selected' : ''}`}
                  onClick={() => {
                    setEpisode(number);
                    onPlay(buildPlayPayload(), number);
                  }}
                >
                  第 {number} {episodeUnit}
                  {episodeTitles[number - 1] && <small>{episodeTitles[number - 1]}</small>}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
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
                disabled={sourceStatus.phase === 'probing' || sources.length === 0}
              >
                {sourceStatus.phase === 'probing' ? <LoaderCircle className="spin" size={16} /> : <RefreshCw size={16} />}
                <span>{sourceStatus.phase === 'probing' ? '测速中…' : '重新测速'}</span>
              </button>
            </div>
            <p className="source-modal-note">已按画质、测速与可用性自动优选线路，也可以手动切换。</p>
            {sources.map((source) => {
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
                    onClick={() => handleSelectSource(source)}
                    disabled={switchingSource}
                  >
                    <span>
                      <strong>
                        {source.source_name || source.source || '未知线路'}
                        {source.activeLine ? ` · ${source.activeLine}` : ''}
                      </strong>
                      <small>
                        {count ? `${count} ${episodeUnit}` : '进入后解析播放地址'}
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
                        const lineSelected = selected && (detail.activeLine || '') === line.name;
                        return (
                          <button
                            key={`${key}:${line.name}`}
                            type="button"
                            className={`source-line-chip tv-focusable ${lineSelected ? 'is-selected' : ''}`}
                            onClick={() => handleSelectSource(source, { lineName: line.name })}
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
