import { streamPlaySources } from './play-source-search';
import { appendSpecialSourceParam, isSpecialSourceContext } from './special-source.client';
import type { SearchResult } from './types';

interface SearchCache {
  status: 'partial' | 'complete';
  results: SearchResult[];
}

// Scope follows the clicked result, so another search tab cannot change this playback.
function searchScope() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('tvboxOnly') === '1') return 'tvbox';
  if (!isSpecialSourceContext() && params.get('privateOnly') === '1') return 'private';
  return '';
}

function cacheKey(query: string) {
  const scope = searchScope();
  return `search_cache_${query.trim()}${isSpecialSourceContext() ? '_special' : ''}${scope ? '_' + scope : ''}`;
}

export function readPlaySearchCache(query: string): SearchCache | null {
  try {
    const raw = sessionStorage.getItem(cacheKey(query));
    const data = raw && JSON.parse(raw);
    if (Array.isArray(data?.results) && ['partial', 'complete'].includes(data.status)) return data;
  } catch { /* Storage can be unavailable in private browsing. */ }
  return null;
}

export function writePlaySearchCache(query: string, results: SearchResult[], status: SearchCache['status']) {
  try {
    if (status === 'partial') {
      const old = readPlaySearchCache(query);
      if (old?.status === 'complete') status = 'complete';
      const merged = new Map([...(old?.results ?? []), ...results].map(item => [JSON.stringify([item.source, item.id]), item]));
      results = Array.from(merged.values());
    }
    sessionStorage.setItem(cacheKey(query), JSON.stringify({ query, status, results, updatedAt: Date.now() }));
  } catch { /* Search and playback also work without session storage. */ }
}

export async function fetchPlaySearch(
  query: string,
  signal: AbortSignal,
  onBatch?: (items: SearchResult[]) => void,
  retry = false,
  privateQuery = query
) {
  const params = new URLSearchParams({ q: query.trim() });
  const scope = searchScope();
  if (scope) params.set(scope + 'Only', '1');
  if (scope !== 'tvbox' && privateQuery.trim() !== query.trim()) {
    params.set('privateQuery', privateQuery.trim());
  }
  if (retry) params.set('retry', String(Date.now()));
  const fluid = localStorage.getItem('fluidSearch');
  const found = new Map<string, SearchResult>();
  if (onBatch && (fluid === null ? (window as Window & { RUNTIME_CONFIG?: { FLUID_SEARCH?: boolean } }).RUNTIME_CONFIG?.FLUID_SEARCH !== false : fluid === 'true')) {
    try {
      await streamPlaySources(appendSpecialSourceParam(`/api/search/ws?${params}`), items => {
        for (const item of items) found.set(JSON.stringify([item.source, item.id]), item);
        onBatch(items);
      }, signal);
      return Array.from(found.values()).sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0));
    } catch (error) {
      if (signal.aborted) throw error;
    }
  }
  const response = await fetch(appendSpecialSourceParam(`/api/search?${params}`), { signal });
  if (!response.ok) throw new Error('搜索失败');
  const data = await response.json();
  if (!Array.isArray(data.results)) throw new Error('搜索结果格式错误');
  if (!found.size) return data.results as SearchResult[];
  for (const item of data.results as SearchResult[]) found.set(JSON.stringify([item.source, item.id]), item);
  return Array.from(found.values()).sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0));
}
