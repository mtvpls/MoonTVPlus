import { useEffect, useState } from 'react';

import {
  deleteFavorite,
  ensurePageFocus,
  getToken,
  loadRemoteVideoSources,
  loadVideoDetail,
  mediaKey,
  rankRemoteSources,
  saveFavorite,
  selectBestRemoteSource,
} from '../lib';
import { posterFallback } from '../hooks/useResolvedImage';
import { CoverImage, Icon, PrimaryButton, browseKindMeta } from '../components/Common';

export function DetailPage({ item, library, onBack, onPlay, onLibraryChanged }) {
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
        setDetail({
          ...selected,
          kind: item.kindKnown === false ? selected.kind : item.kind || selected.kind,
          progress,
          play_time: Number(record?.play_time || 0),
          total_time: Number(record?.total_time || 0),
          total_episodes: record?.total_episodes || selected.total_episodes,
        });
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
          <PrimaryButton onClick={() => onPlay({ ...detail, sourceOptions: sources }, episode)}>
            {findLibraryRecord(detail) ? `继续第 ${episode} ${episodeUnit}` : '立即播放'}
          </PrimaryButton>
          <PrimaryButton icon="Heart" secondary onClick={toggleFavorite}>
            {isFavorited ? '已收藏' : '加入收藏'}
          </PrimaryButton>
        </div>
        {favoriteState.message && <p className={`detail-action-note is-${favoriteState.status}`}>{favoriteState.message}</p>}
      </div>
      <div className="episode-panel">
        <div className="section-heading">
          <h2>{detail.kind === 'movie' ? '影片信息' : `${contentLabel}选集`}</h2>
          <span>{detail.kind === 'movie' ? '电影' : `${episodes.length} ${episodeUnit}`}</span>
        </div>
        {detail.kind === 'movie' ? (
          <p className="episode-note">进入播放页后可选择播放线路。</p>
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
                    disabled={episodePage === 0}
                    onClick={() => setEpisodePage((value) => Math.max(0, value - 1))}
                  >
                    <Icon name="ChevronLeft" size={17} />
                  </button>
                  <span>{episodePage + 1} / {episodePageCount}</span>
                  <button
                    type="button"
                    className="text-action tv-focusable"
                    disabled={episodePage >= episodePageCount - 1}
                    onClick={() => setEpisodePage((value) => Math.min(episodePageCount - 1, value + 1))}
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
                    onPlay({ ...detail, sourceOptions: sources }, number);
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
    </div>
  );
}
