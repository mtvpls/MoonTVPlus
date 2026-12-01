import { useCallback, useEffect, useRef } from 'react';
import { LoaderCircle } from 'lucide-react';

import { ensurePageFocus } from '../lib';
import { Hero, Icon, Shelf, buildItemFocusSelector } from '../components/Common';

export function HomePage({ recommendations, library, selected, onPreview, onOpen, onPlay, onNavigate, loading, error, restoreItemId }) {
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
    return (
      <div className="page-shell">
        <div className="browse-loading">
          <LoaderCircle className="spin" size={30} />
          <span>正在读取 MoonTVPlus 首页…</span>
        </div>
      </div>
    );
  }
  if (!current) {
    return (
      <div className="page-shell">
        <div className="empty-state">
          <Icon name="Home" size={40} />
          <p>{error || '首页暂无内容，请先在“我的”中配置服务器并登录'}</p>
          <button type="button" className="text-action tv-focusable" onClick={() => onNavigate('my')}>
            打开连接设置
            <Icon name="ChevronRight" size={18} />
          </button>
        </div>
      </div>
    );
  }

  const more = allItems.filter((item) => item.id !== current.id);
  return (
    <div className="home-page">
      <Hero
        item={current}
        onPlay={(item) => onPlay(item, Number(item.index || item.episodeNumber || 1))}
        onDetail={onOpen}
      />
      <div className="home-content">
        {continueItems.length > 0 && (
          <Shelf
            title="继续观看"
            items={continueItems}
            selectedId={current.id}
            onSelect={(item) => onPlay(item, Number(item.index || item.episodeNumber || 1))}
            onPreview={schedulePreview}
            showProgress
            action={{ label: '查看全部', onClick: () => onNavigate('my') }}
          />
        )}
        {favoriteItems.length > 0 && (
          <Shelf
            title="我的收藏"
            items={favoriteItems}
            selectedId={current.id}
            onSelect={onOpen}
            onPreview={schedulePreview}
            action={{ label: '查看全部', onClick: () => onNavigate('my') }}
          />
        )}
        <Shelf
          title="热门电影"
          items={recommendations.movies || []}
          selectedId={current.id}
          onSelect={onOpen}
          onPreview={schedulePreview}
          action={{ label: '查看全部', onClick: () => onNavigate('movies') }}
        />
        <Shelf
          title="热门剧集"
          items={recommendations.series || []}
          selectedId={current.id}
          onSelect={onOpen}
          onPreview={schedulePreview}
          action={{ label: '查看全部', onClick: () => onNavigate('series') }}
        />
        <Shelf
          title="新番放送"
          items={recommendations.anime || []}
          selectedId={current.id}
          onSelect={onOpen}
          onPreview={schedulePreview}
          action={{ label: '查看全部', onClick: () => onNavigate('anime') }}
        />
        <Shelf
          title="热门综艺"
          items={recommendations.variety || []}
          selectedId={current.id}
          onSelect={onOpen}
          onPreview={schedulePreview}
          action={{ label: '查看全部', onClick: () => onNavigate('variety') }}
        />
        {recommendations.shortDrama?.length > 0 && (
          <Shelf
            title="热播短剧"
            items={recommendations.shortDrama}
            selectedId={current.id}
            onSelect={onOpen}
            onPreview={schedulePreview}
          />
        )}
        {recommendations.upcoming?.length > 0 && (
          <Shelf
            title="即将上映"
            items={recommendations.upcoming}
            selectedId={current.id}
            onSelect={onOpen}
            onPreview={schedulePreview}
          />
        )}
        {more.length === 0 && <div className="empty-state"><p>暂无更多推荐内容</p></div>}
      </div>
    </div>
  );
}
