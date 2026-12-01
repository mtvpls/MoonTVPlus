import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  ensurePageFocus,
  focusPageEntry,
  focusWithoutScroll,
  getServerUrl,
  getToken,
  loadHomeRecommendations,
  loadUserLibrary,
  setupBackButton,
  setupSpatialNavigation,
} from './lib';
import { scrollWindowToTop } from './lib/platform';
import { TopNav, buildItemFocusSelector } from './components/Common';
import { BrowsePage } from './pages/BrowsePage';
import { DetailPage } from './pages/DetailPage';
import { HomePage } from './pages/HomePage';
import { LivePage } from './pages/LivePage';
import { MyPage } from './pages/MyPage';
import { PlayerPage } from './pages/PlayerPage';
import { SearchPage } from './pages/SearchPage';

export function App() {
  const [page, setPage] = useState('home');
  const [selected, setSelected] = useState(null);
  const [recommendations, setRecommendations] = useState({ movies: [], series: [], anime: [], variety: [], shortDrama: [], upcoming: [] });
  const [homeState, setHomeState] = useState({ loading: Boolean(getServerUrl()), error: '' });
  const [library, setLibrary] = useState({ records: {}, favorites: {}, recordItems: [], favoriteItems: [] });
  const [server, setServer] = useState(getServerUrl());
  const [authVersion, setAuthVersion] = useState(0);
  const [player, setPlayer] = useState(null);
  const [history, setHistory] = useState(['home']);
  const [searchCache, setSearchCache] = useState({ query: '', submitted: '', results: [] });
  const pageBackHandlerRef = useRef(null);
  const lastFocusedItemIdRef = useRef({});
  const homeLoadedRef = useRef({ server: '', hasItems: false });
  const remote = Boolean(server);

  const registerBackHandler = useCallback((handler) => {
    pageBackHandlerRef.current = handler;
    return () => {
      if (pageBackHandlerRef.current === handler) pageBackHandlerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!remote) {
      homeLoadedRef.current = { server: '', hasItems: false };
      setRecommendations({ movies: [], series: [], anime: [], variety: [], shortDrama: [], upcoming: [] });
      setSelected(null);
      setSearchCache({ query: '', submitted: '', results: [] });
      setHomeState({ loading: false, error: '' });
      return undefined;
    }
    if (homeLoadedRef.current.server === server && homeLoadedRef.current.hasItems) {
      return undefined;
    }
    let cancelled = false;
    setHomeState({ loading: true, error: '' });
    loadHomeRecommendations()
      .then((data) => {
        if (cancelled) return;
        const hasItems = [data.movies, data.series, data.variety, data.anime, data.shortDrama, data.upcoming].some((items) => items?.length > 0);
        homeLoadedRef.current = { server, hasItems };
        setRecommendations(data);
        setHomeState({ loading: false, error: '' });
      })
      .catch((error) => {
        if (cancelled) return;
        homeLoadedRef.current = { server, hasItems: false };
        setRecommendations({ movies: [], series: [], anime: [], variety: [], shortDrama: [], upcoming: [] });
        setHomeState({ loading: false, error: error instanceof Error ? error.message : '获取首页推荐失败' });
      });
    return () => { cancelled = true; };
  }, [remote, server, authVersion]);

  const refreshLibrary = async () => {
    if (!getServerUrl() || !getToken()) {
      setLibrary({ records: {}, favorites: {}, recordItems: [], favoriteItems: [] });
      return;
    }
    try {
      setLibrary(await loadUserLibrary());
    } catch {
      setLibrary({ records: {}, favorites: {}, recordItems: [], favoriteItems: [] });
    }
  };

  useEffect(() => {
    refreshLibrary();
  }, [remote, authVersion]);

  useEffect(() => {
    const items = [
      ...recommendations.movies,
      ...recommendations.series,
      ...recommendations.anime,
      ...recommendations.variety,
      ...recommendations.shortDrama,
      ...recommendations.upcoming,
    ];
    setSelected((current) => current && items.some((item) => item.id === current.id) ? current : items[0] || null);
  }, [recommendations]);

  const rememberPageItem = (targetPage, item) => {
    if (item?.id && ['home', 'movies', 'series', 'anime', 'variety', 'search', 'my'].includes(targetPage)) {
      lastFocusedItemIdRef.current[targetPage] = item.id;
    }
  };

  const navigate = (next) => {
    if (next === page && !player) {
      if (next === 'home') {
        scrollWindowToTop({ smooth: true });
        window.requestAnimationFrame(() => {
          const heroPrimary = document.querySelector('.hero-actions .primary-action');
          if (heroPrimary instanceof HTMLElement && !heroPrimary.disabled) {
            focusWithoutScroll(heroPrimary);
          } else {
            focusPageEntry('home');
          }
        });
      }
      return;
    }
    delete lastFocusedItemIdRef.current[next];
    setPlayer(null);
    setPage(next);
    setHistory((items) => items[items.length - 1] === next ? items : [...items.slice(-5), next]);
    scrollWindowToTop({ smooth: false });
  };

  const openDetail = (item) => {
    if (!item) return;
    rememberPageItem(page, item);
    setSelected(item);
    setPlayer(null);
    setPage('detail');
    setHistory((items) => [...items.slice(-5), 'detail']);
    scrollWindowToTop({ smooth: false });
  };

  const openPlayer = (item = selected, episode = 1) => {
    if (!item) return;
    rememberPageItem(page, item);
    setSelected(item);
    setPlayer({ item, episode });
    setPage('player');
    setHistory((items) => [...items.slice(-5), 'player']);
  };

  const changePlayerEpisode = (nextEpisode) => setPlayer((current) => current ? { ...current, episode: nextEpisode } : current);

  const exitPlayer = () => {
    setPlayer(null);
    setPage('detail');
    setHistory((items) => items[items.length - 1] === 'player' ? items.slice(0, -1) : items);
  };

  const goBack = () => {
    if (pageBackHandlerRef.current?.()) return true;
    if (player) {
      exitPlayer();
      return true;
    }
    if (page === 'home') return false;
    const previous = history.length > 1 ? history[history.length - 2] : 'home';
    setHistory((items) => items.slice(0, -1));
    setPage(previous === 'detail' ? 'home' : previous);
    return true;
  };

  useEffect(() => setupBackButton(goBack), [page, player, history]);
  useEffect(() => setupSpatialNavigation(), []);
  useEffect(() => {
    const restoreSelector = buildItemFocusSelector(lastFocusedItemIdRef.current[page]);
    const frame = window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.closest('.topbar')) {
        active.blur();
      }
      if (!ensurePageFocus(page, restoreSelector)) {
        focusPageEntry(page);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [page]);

  const body = useMemo(() => {
    if (page === 'search') return <SearchPage onOpen={openDetail} onNavigate={navigate} restoreItemId={lastFocusedItemIdRef.current.search} cache={searchCache} onCacheChange={setSearchCache} />;
    if (page === 'movies') return <BrowsePage page="movies" kind="movie" onOpen={openDetail} restoreItemId={lastFocusedItemIdRef.current.movies} />;
    if (page === 'series') return <BrowsePage page="series" kind="series" onOpen={openDetail} restoreItemId={lastFocusedItemIdRef.current.series} />;
    if (page === 'anime') return <BrowsePage page="anime" kind="anime" onOpen={openDetail} restoreItemId={lastFocusedItemIdRef.current.anime} />;
    if (page === 'variety') return <BrowsePage page="variety" kind="variety" onOpen={openDetail} restoreItemId={lastFocusedItemIdRef.current.variety} />;
    if (page === 'live') return <LivePage onBack={() => navigate('home')} library={library} onLibraryChanged={refreshLibrary} registerBackHandler={registerBackHandler} />;
    if (page === 'my') return <MyPage onNavigate={navigate} onOpen={openDetail} onPlay={(item, episode) => item && openPlayer(item, Number(episode || item.episodeNumber || item.index || 1))} onAuthChanged={() => { setServer(getServerUrl()); setAuthVersion((value) => value + 1); }} library={library} restoreItemId={lastFocusedItemIdRef.current.my} />;
    if (page === 'detail') return <DetailPage item={selected} library={library} onBack={goBack} onPlay={openPlayer} onLibraryChanged={refreshLibrary} />;
    if (page === 'player' && player) return <PlayerPage item={player.item} episode={player.episode} onBack={exitPlayer} onProgressSaved={refreshLibrary} onEpisodeChange={changePlayerEpisode} registerBackHandler={registerBackHandler} />;
    return (
      <HomePage
        recommendations={recommendations}
        library={library}
        selected={selected}
        onPreview={setSelected}
        onOpen={openDetail}
        onPlay={(item, episode) => {
          const target = item || selected;
          if (target) openPlayer(target, Number(episode || target.episodeNumber || target.index || 1));
        }}
        onNavigate={navigate}
        loading={homeState.loading}
        error={homeState.error}
        restoreItemId={lastFocusedItemIdRef.current.home}
      />
    );
  }, [page, player, selected, recommendations, homeState, library, history, searchCache, registerBackHandler]);

  return (
    <main className={`webos-app ${page === 'player' ? 'is-player' : ''}`}>
      <TopNav active={page} onNavigate={navigate} />
      {body}
      <div className="remote-hint">
        <span>方向键</span>
        <span>确认</span>
        <span>返回</span>
      </div>
    </main>
  );
}
