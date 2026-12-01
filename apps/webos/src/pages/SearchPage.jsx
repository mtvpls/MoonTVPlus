import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Search } from 'lucide-react';

import { ensurePageFocus, getServerUrl, groupSearchResults, searchRemoteVideos } from '../lib';
import { Icon, Poster, buildItemFocusSelector, readSearchHistory, rememberSearch } from '../components/Common';

export function SearchPage({ onOpen, onNavigate, restoreItemId, sessionKey = '', cache, onCacheChange }) {
  const remote = Boolean(getServerUrl());
  const validCache = remote && cache && (!sessionKey || cache.sessionKey === sessionKey) ? cache : null;
  const [query, setQuery] = useState(validCache?.query || '');
  const [submitted, setSubmitted] = useState(validCache?.submitted || '');
  const [searchAttempt, setSearchAttempt] = useState(0);
  const [remoteResults, setRemoteResults] = useState(validCache?.submitted ? (validCache.results || []) : []);
  const [remoteState, setRemoteState] = useState({
    status: validCache?.submitted && validCache?.results?.length ? 'success' : 'idle',
    message: '',
  });
  const [suggestions, setSuggestions] = useState(readSearchHistory);
  const results = remote ? remoteResults : [];
  const restoreSelector = buildItemFocusSelector(restoreItemId);
  const skipCachedFetchRef = useRef(Boolean(validCache?.submitted && validCache?.results?.length));
  const cachedSubmittedRef = useRef(validCache?.submitted || '');
  const prevSessionKeyRef = useRef(sessionKey);

  useEffect(() => {
    if (prevSessionKeyRef.current === sessionKey) return;
    prevSessionKeyRef.current = sessionKey;
    skipCachedFetchRef.current = false;
    cachedSubmittedRef.current = '';
    setQuery('');
    setSubmitted('');
    setRemoteResults([]);
    setRemoteState({ status: 'idle', message: '' });
  }, [sessionKey]);

  useEffect(() => {
    if (!submitted || !remote) return undefined;
    if (searchAttempt === 0 && skipCachedFetchRef.current && submitted === cachedSubmittedRef.current) {
      return undefined;
    }
    skipCachedFetchRef.current = false;
    let cancelled = false;
    setRemoteResults([]);
    setRemoteState({ status: 'loading', message: '' });
    searchRemoteVideos(submitted, { force: searchAttempt > 0 })
      .then((items) => {
        if (cancelled) return;
        const grouped = groupSearchResults(items, submitted);
        setRemoteResults(grouped);
        setRemoteState({ status: 'success', message: '' });
        onCacheChange?.({ sessionKey, query: submitted, submitted, results: grouped });
      })
      .catch((error) => {
        if (cancelled) return;
        setRemoteState({ status: 'error', message: error instanceof Error ? error.message : '搜索失败' });
      });
    return () => { cancelled = true; };
  }, [submitted, remote, searchAttempt]);

  useEffect(() => {
    if (remoteState.status !== 'success' && remoteState.status !== 'error') return undefined;
    const frame = window.requestAnimationFrame(() => {
      ensurePageFocus('search', restoreSelector);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [remoteState.status, results.length, restoreSelector]);

  const resetSearch = () => {
    skipCachedFetchRef.current = false;
    cachedSubmittedRef.current = '';
    setQuery('');
    setSubmitted('');
    setRemoteResults([]);
    setRemoteState({ status: 'idle', message: '' });
    onCacheChange?.({ sessionKey, query: '', submitted: '', results: [] });
  };

  return (
    <div className="search-page page-shell">
      <div className="page-heading">
        <div>
          <span className="eyebrow">订阅源聚合搜索</span>
          <h1>搜索</h1>
        </div>
      </div>
      <form
        className="search-form"
        onSubmit={(event) => {
          event.preventDefault();
          const keyword = query.trim();
          if (!keyword) {
            resetSearch();
            return;
          }
          rememberSearch(keyword);
          setSuggestions(readSearchHistory());
          skipCachedFetchRef.current = false;
          setSubmitted(keyword);
          setSearchAttempt((n) => n + 1);
        }}
      >
        <Search size={26} aria-hidden="true" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索电影、剧集、动漫、综艺或演员"
          aria-label="搜索影片"
          autoComplete="off"
        />
        <button type="submit" className="search-submit tv-focusable">搜索</button>
      </form>
      {!submitted && remote && suggestions.length > 0 && (
        <div className="suggestions">
          <span>最近搜索</span>
          {suggestions.map((item) => (
            <button
              key={item}
              type="button"
              className="suggestion tv-focusable"
              onClick={() => {
                skipCachedFetchRef.current = false;
                setQuery(item);
                setSubmitted(item);
                setSearchAttempt((n) => n + 1);
              }}
            >
              {item}
            </button>
          ))}
        </div>
      )}
      {submitted && (
        <div className="search-results">
          <div className="section-heading">
            <h2>“{submitted}”的结果</h2>
            <span>{remoteState.status === 'loading' ? '正在搜索…' : `${results.length} 部影片`}</span>
          </div>
          {!remote ? (
            <div className="empty-state">
              <Icon name="Settings" size={40} />
              <p>请先在“我的”中配置 MoonTVPlus 服务器</p>
              <button type="button" className="text-action tv-focusable" onClick={() => onNavigate('my')}>
                打开连接设置
                <Icon name="ChevronRight" size={18} />
              </button>
            </div>
          ) : remoteState.status === 'error' ? (
            <div className="empty-state">
              <Icon name="Info" size={40} />
              <p>{remoteState.message || '搜索失败'}</p>
              <button
                type="button"
                className="text-action tv-focusable"
                onClick={() => {
                  skipCachedFetchRef.current = false;
                  setSearchAttempt((n) => n + 1);
                }}
              >
                重试
              </button>
            </div>
          ) : results.length ? (
            <div className="browse-grid">
              {results.map((item) => (
                <Poster key={item.id} item={item} focusId={item.id} onClick={() => onOpen(item)} />
              ))}
            </div>
          ) : remoteState.status === 'loading' ? (
            <div className="empty-state">
              <LoaderCircle className="spin" size={40} />
              <p>正在查询订阅源…</p>
            </div>
          ) : (
            <div className="empty-state">
              <Icon name="Search" size={40} />
              <p>没有找到匹配内容</p>
              <button type="button" className="text-action tv-focusable" onClick={resetSearch}>重新搜索</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
