import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  ensurePageFocus,
  focusPageEntry,
  focusWithoutScroll,
  getAuthSessionId,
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

const EMPTY_LIBRARY = Object.freeze({ records: {}, favorites: {}, recordItems: [], favoriteItems: [] });

function createLibraryState(sessionKey, data = EMPTY_LIBRARY) {
  return {
    sessionKey,
    records: data?.records || {},
    favorites: data?.favorites || {},
    recordItems: Array.isArray(data?.recordItems) ? data.recordItems : [],
    favoriteItems: Array.isArray(data?.favoriteItems) ? data.favoriteItems : [],
  };
}

export function App() {
  const [page, setPage] = useState('home');
  const [homePreview, setHomePreview] = useState(null);
  const [selected, setSelected] = useState(null);
  const [recommendations, setRecommendations] = useState({ movies: [], series: [], anime: [], variety: [], shortDrama: [], upcoming: [] });
  const [homeState, setHomeState] = useState({ loading: Boolean(getServerUrl()), error: '' });
  const [library, setLibrary] = useState(() => createLibraryState(`${getServerUrl()}|${getAuthSessionId()}`));
  const [server, setServer] = useState(getServerUrl());
  const [authVersion, setAuthVersion] = useState(0);
  const [player, setPlayer] = useState(null);
  const [history, setHistory] = useState(['home']);
  const liveServer = getServerUrl();
  const liveAuthSessionId = getAuthSessionId();
  const librarySessionKey = `${liveServer}|${liveAuthSessionId}`;
  const sessionKey = `${server}|${authVersion}|${liveAuthSessionId}`;
  const [searchCache, setSearchCache] = useState(() => ({ sessionKey, query: '', submitted: '', results: [] }));
  const pageBackHandlerRef = useRef(null);
  const lastFocusedItemIdRef = useRef({});
  const homeLoadedRef = useRef({ server: '', hasItems: false });
  const libraryRequestIdRef = useRef(0);
  const remote = Boolean(server);

  const registerBackHandler = useCallback((handler) => {
    pageBackHandlerRef.current = handler;
    return () => {
      if (pageBackHandlerRef.current === handler) pageBackHandlerRef.current = null;
    };
  }, []);

  const handleAuthChanged = useCallback(() => {
    const nextServer = getServerUrl();
    const nextLibrarySessionKey = `${nextServer}|${getAuthSessionId()}`;
    setServer(nextServer);
    setAuthVersion((value) => value + 1);
    setLibrary((current) => (
      current.sessionKey === nextLibrarySessionKey
        ? current
        : createLibraryState(nextLibrarySessionKey)
    ));
    setSearchCache({ sessionKey: '', query: '', submitted: '', results: [] });
  }, []);

  const handleSearchCacheChange = useCallback((nextCache) => {
    if (!nextCache) return;
    const liveSessionKey = `${getServerUrl()}|${authVersion}|${getAuthSessionId()}`;
    if (nextCache.sessionKey && nextCache.sessionKey !== liveSessionKey) return;
    setSearchCache({
      sessionKey: liveSessionKey,
      query: nextCache.query || '',
      submitted: nextCache.submitted || '',
      results: Array.isArray(nextCache.results) ? nextCache.results : [],
    });
  }, [authVersion]);

  useEffect(() => {
    setSearchCache((current) => (
      current.sessionKey === sessionKey
        ? current
        : { sessionKey, query: '', submitted: '', results: [] }
    ));
  }, [sessionKey]);

  useEffect(() => {
    if (!remote) {
      homeLoadedRef.current = { server: '', hasItems: false };
      setRecommendations({ movies: [], series: [], anime: [], variety: [], shortDrama: [], upcoming: [] });
      setHomePreview(null);
      setSelected(null);
      setSearchCache({ sessionKey, query: '', submitted: '', results: [] });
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
  }, [remote, server, authVersion, sessionKey]);

  const refreshLibrary = useCallback(async () => {
    const requestId = ++libraryRequestIdRef.current;
    const startedServer = getServerUrl();
    const startedSessionId = getAuthSessionId();
    const startedLibrarySessionKey = `${startedServer}|${startedSessionId}`;
    if (!startedServer || !getToken()) {
      setLibrary(createLibraryState(startedLibrarySessionKey));
      return;
    }
    try {
      const nextLibrary = await loadUserLibrary();
      if (
        requestId !== libraryRequestIdRef.current
        || getServerUrl() !== startedServer
        || getAuthSessionId() !== startedSessionId
        || !getToken()
      ) {
        return;
      }
      setLibrary(createLibraryState(startedLibrarySessionKey, nextLibrary));
    } catch {
      if (
        requestId !== libraryRequestIdRef.current
        || getServerUrl() !== startedServer
        || getAuthSessionId() !== startedSessionId
      ) {
        return;
      }
      setLibrary(createLibraryState(startedLibrarySessionKey));
    }
  }, []);

  useEffect(() => {
    refreshLibrary();
  }, [remote, server, authVersion, librarySessionKey, refreshLibrary]);

  useEffect(() => {
    const items = [
      ...recommendations.movies,
      ...recommendations.series,
      ...recommendations.anime,
      ...recommendations.variety,
      ...recommendations.shortDrama,
      ...recommendations.upcoming,
    ];
    setHomePreview((current) => current && items.some((item) => item.id === current.id) ? current : items[0] || null);
  }, [recommendations]);

  useEffect(() => {
    if (page !== 'detail' || selected) return;
    const previous = history.length > 1 ? history[history.length - 2] : 'home';
    const fallbackPage = previous && previous !== 'detail' && previous !== 'player' ? previous : 'home';
    setHistory((items) => {
      const trimmed = items[items.length - 1] === 'detail' ? items.slice(0, -1) : items;
      return trimmed.length ? trimmed : ['home'];
    });
    setPage(fallbackPage);
  }, [page, selected, history]);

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

  const openPlayer = (item = selected || homePreview, episode = 1) => {
    if (!item) return;
    rememberPageItem(page, item);
    setSelected(item);
    setPlayer({ item, episode });
    setPage('player');
    setHistory((items) => [...items.slice(-5), 'player']);
  };

  const changePlayerEpisode = (nextEpisode) => setPlayer((current) => current ? { ...current, episode: nextEpisode } : current);

  const exitPlayer = () => {
    const currentItem = player?.item || selected;
    setPlayer(null);
    if (!currentItem) {
      setPage('home');
      setHistory(['home']);
      return;
    }
    if (!selected) setSelected(currentItem);
    setPage('detail');
    setHistory((items) => {
      if (items[items.length - 1] === 'player') {
        const beforePlayer = items[items.length - 2];
        return beforePlayer === 'detail'
          ? items.slice(0, -1)
          : [...items.slice(0, -1), 'detail'];
      }
      return items[items.length - 1] === 'detail' ? items : [...items.slice(-5), 'detail'];
    });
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

  const activeSearchCache = searchCache.sessionKey === sessionKey
    ? searchCache
    : { sessionKey, query: '', submitted: '', results: [] };
  const visibleLibrary = library.sessionKey === librarySessionKey && server === liveServer
    ? library
    : EMPTY_LIBRARY;

  const body = useMemo(() => {
    if (page === 'search') return <SearchPage onOpen={openDetail} onNavigate={navigate} restoreItemId={lastFocusedItemIdRef.current.search} sessionKey={sessionKey} cache={activeSearchCache} onCacheChange={handleSearchCacheChange} />;
    if (page === 'movies') return <BrowsePage page="movies" kind="movie" onOpen={openDetail} restoreItemId={lastFocusedItemIdRef.current.movies} />;
    if (page === 'series') return <BrowsePage page="series" kind="series" onOpen={openDetail} restoreItemId={lastFocusedItemIdRef.current.series} />;
    if (page === 'anime') return <BrowsePage page="anime" kind="anime" onOpen={openDetail} restoreItemId={lastFocusedItemIdRef.current.anime} />;
    if (page === 'variety') return <BrowsePage page="variety" kind="variety" onOpen={openDetail} restoreItemId={lastFocusedItemIdRef.current.variety} />;
    if (page === 'live') return <LivePage onBack={() => navigate('home')} library={visibleLibrary} onLibraryChanged={refreshLibrary} registerBackHandler={registerBackHandler} />;
    if (page === 'my') return <MyPage onNavigate={navigate} onOpen={openDetail} onPlay={(item, episode) => item && openPlayer(item, Number(episode || item.episodeNumber || item.index || 1))} onAuthChanged={handleAuthChanged} library={visibleLibrary} restoreItemId={lastFocusedItemIdRef.current.my} />;
    if (page === 'detail' && selected) return <DetailPage item={selected} library={visibleLibrary} onBack={goBack} onPlay={openPlayer} onLibraryChanged={refreshLibrary} />;
    if (page === 'player' && player) return <PlayerPage item={player.item} episode={player.episode} onBack={exitPlayer} onProgressSaved={refreshLibrary} onEpisodeChange={changePlayerEpisode} registerBackHandler={registerBackHandler} />;
    return (
      <HomePage
        recommendations={recommendations}
        library={visibleLibrary}
        selected={homePreview}
        onPreview={setHomePreview}
        onOpen={openDetail}
        onPlay={(item, episode) => {
          const target = item || homePreview;
          if (target) openPlayer(target, Number(episode || target.episodeNumber || target.index || 1));
        }}
        onNavigate={navigate}
        loading={homeState.loading}
        error={homeState.error}
        restoreItemId={lastFocusedItemIdRef.current.home}
      />
    );
  }, [page, player, selected, homePreview, recommendations, homeState, visibleLibrary, history, sessionKey, activeSearchCache, handleAuthChanged, handleSearchCacheChange, refreshLibrary, registerBackHandler]);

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
