import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Search } from 'lucide-react';

import { ensurePageFocus, getServerUrl, groupSearchResults, searchRemoteVideos } from '../lib';
import { Icon, Poster, buildItemFocusSelector, readSearchHistory, rememberSearch } from '../components/Common';

export function SearchPage({ onOpen, onNavigate, restoreItemId, cache, onCacheChange }) {
  const remote = Boolean(getServerUrl());
  const [query, setQuery] = useState(cache?.query || '');
  const [submitted, setSubmitted] = useState(remote ? (cache?.submitted || '') : '');
  const [remoteResults, setRemoteResults] = useState(remote && cache?.submitted ? (cache.results || []) : []);
  const [remoteState, setRemoteState] = useState({
    status: remote && cache?.submitted && cache?.results?.length ? 'success' : 'idle',
    message: '',
  });
  const [suggestions, setSuggestions] = useState(readSearchHistory);
  const results = remote ? remoteResults : [];
  const restoreSelector = buildItemFocusSelector(restoreItemId);
  const skipCachedFetchRef = useRef(Boolean(remote && cache?.submitted && cache?.results?.length));

  useEffect(() => {
    if (!submitted || !remote) return undefined;
    if (skipCachedFetchRef.current && submitted === cache?.submitted) {
      skipCachedFetchRef.current = false;
      return undefined;
    }
    let cancelled = false;
    setRemoteResults([]);
    setRemoteState({ status: 'loading', message: '' });
    searchRemoteVideos(submitted)
      .then((items) => {
        if (cancelled) return;
        const grouped = groupSearchResults(items, submitted);
        setRemoteResults(grouped);
        setRemoteState({ status: 'success', message: '' });
        onCacheChange?.({ query: submitted, submitted, results: grouped });
      })
      .catch((error) => {
        if (cancelled) return;
        setRemoteState({ status: 'error', message: error instanceof Error ? error.message : '搜索失败' });
      });
    return () => { cancelled = true; };
  }, [submitted, remote]);

  useEffect(() => {
    if (remoteState.status !== 'success' && remoteState.status !== 'error') return undefined;
    const frame = window.requestAnimationFrame(() => {
      ensurePageFocus('search', restoreSelector);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [remoteState.status, results.length, restoreSelector]);

  const resetSearch = () => {
    setQuery('');
    setSubmitted('');
    setRemoteResults([]);
    setRemoteState({ status: 'idle', message: '' });
    onCacheChange?.({ query: '', submitted: '', results: [] });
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
          rememberSearch(keyword);
          setSuggestions(readSearchHistory());
          setSubmitted(keyword);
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
                setQuery(item);
                setSubmitted(item);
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
              <button type="button" className="text-action tv-focusable" onClick={() => setSubmitted(submitted)}>重试</button>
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
