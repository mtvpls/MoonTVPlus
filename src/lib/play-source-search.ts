import { animeTitleKey, canonicalSeasonTitle } from './mainland-anime-title';
import { inferTVSearchType } from './tv-search';
import { getTVBoxBridgeLines, isTVBoxBridgeSource } from './tvbox-bridge.shared';
import type { SearchResult } from './types';

/** The search page and player consume the same per-site SSE protocol. */
export function streamPlaySources(
  url: string,
  onBatch: (results: SearchResult[]) => void,
  signal: AbortSignal
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException('搜索已取消', 'AbortError'));
    const stream = new EventSource(url);
    const close = () => {
      stream.close();
      signal.removeEventListener('abort', abort);
    };
    const abort = () => {
      close();
      reject(new DOMException('搜索已取消', 'AbortError'));
    };
    signal.addEventListener('abort', abort, { once: true });
    stream.onerror = () => {
      close();
      reject(new Error('流式搜索连接中断'));
    };
    stream.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload.type === 'source_result' && Array.isArray(payload.results)) {
          onBatch(payload.results);
        } else if (payload.type === 'complete') {
          close();
          resolve();
        }
      } catch (error) {
        close();
        reject(error);
      }
    };
  });
}

export function normalizePlayTitle(title: string) {
  return title
    .replace(/[\s\u3000]/g, '') // 去除空格和全角空格
    .replace(/[()（）[\]【】{}「」『』<>《》]/g, '') // 去除各种括号
    .replace(/[^\w\u4e00-\u9fa5]/g, ''); // 去除特殊符号，保留字母、数字、下划线和中文
}

export function isLazyDetailSource(source?: string) {
  return source === 'openlist' || source === 'emby' || !!source?.startsWith('emby_') ||
    !!source?.startsWith('script:') || isTVBoxBridgeSource(source);
}

export function inferPlayType(item: SearchResult): 'movie' | 'tv' | undefined {
  if (isTVBoxBridgeSource(item.source)) return inferTVSearchType(item);
  // 1. Emby 和 OpenList 源：使用 type_name（基于 TMDB，最可靠）
  if (item.source === 'emby' || item.source?.startsWith('emby_') || item.source === 'openlist') {
    return item.type_name === '电影' ? 'movie' : 'tv';
  }

  // 2. API 采集源：综合判断
  const typeName = item.type_name?.toLowerCase() || '';

  // 2.1 明确包含"电影"或"movie"或"片"的，判断为电影
  if (typeName.includes('电影') || typeName.includes('movie') ||
    typeName.endsWith('片') && !typeName.includes('动漫')) {
    return 'movie';
  }

  // 2.2 包含"剧"、"动漫"、"综艺"等关键词的，判断为剧集
  if (typeName.includes('剧') || typeName.includes('动漫') ||
    typeName.includes('综艺') || typeName.includes('anime')) {
    return 'tv';
  }

  // 2.3 检查 episodes_titles：如果包含"第X集"，判断为剧集
  if (item.episodes_titles && item.episodes_titles.length > 0) {
    const firstTitle = item.episodes_titles[0] || '';
    if (/第\d+集|第\d+话|EP?\d+/i.test(firstTitle)) {
      return 'tv';
    }
  }

  // 2.4 兜底：使用集数（最不可靠；懒详情源 episodes 为空，退回 vod_total）
  const episodeCount = item.episodes?.length || item.vod_total || 0;
  return episodeCount === 1 ? 'movie' : 'tv';
}

/** Limit concurrent detail requests and reuse each lookup across cached and streamed batches. */
function createPlayDetailLookup(load: (item: SearchResult) => Promise<SearchResult | undefined>) {
  const requests = new Map<string, Promise<SearchResult | undefined>>();
  const queue: Array<() => void> = [];
  let active = 0;
  return (item: SearchResult) => {
    const key = JSON.stringify([item.source, item.id]);
    const existing = requests.get(key);
    if (existing) return existing;
    const request = new Promise<SearchResult | undefined>((resolve) => {
      const start = async () => {
        active++;
        try {
          resolve(await load(item));
        } catch {
          resolve(undefined);
        } finally {
          active--;
          queue.shift()?.();
        }
      };
      if (active < 4) void start();
      else queue.push(start);
    });
    requests.set(key, request);
    return request;
  };
}

function playTitleKey(title: string) {
  const name = title.normalize('NFKC').trim()
    .replace(/第\s*([零〇一二两三四五六七八九十\d]+)\s*季$/, '第$1季')
    .replace(/([a-z0-9])(season\s*\d+)$/i, '$1 $2')
    .replace(/([A-Za-z0-9])(S\d{2,3})$/, '$1 $2');
  // Retain kana, Hangul and accented letters when comparing compact spellings.
  return canonicalSeasonTitle(name).toLowerCase().replace(/[^\p{L}\p{N}_]/gu, '');
}

export function matchesPlayTitleAndYear(item: SearchResult, title: string, year: string) {
  const itemYear = item.year?.trim();
  const expected = playTitleKey(title);
  return !!expected && playTitleKey(item.title) === expected &&
    (!year || !itemYear || !/^\d{4}$/.test(itemYear) || itemYear === year);
}

/** A source may put a season label before the title and a total after it. */
function catalogTitle(title: string) {
  return title.normalize('NFKC').trim()
    .replace(/\s*[（(【\[]全?\d+集[）)】\]]\s*$/, '')
    .replace(/^[【[(](第[一二三四五六七八九十百零〇两\d]+季)[】\])](.+)$/, '$2$1')
    .replace(/第([一二三四五六七八九])季$/, (_, digit: string) =>
      `第${'一二三四五六七八九'.indexOf(digit) + 1}季`);
}

export interface AnimeSourceIdentity {
  titles: Set<string>;
  movie?: boolean;
  awaitingType?: boolean;
}

export function matchesAnimeSource(item: SearchResult, anime: AnimeSourceIdentity, year: string) {
  if (!anime.titles.has(animeTitleKey(item.title))) return false;
  const category = [item.type_name, item.class].filter(Boolean).join(' ');
  if (/真人/.test(category)) return false;
  if (!/动漫|動畫|动画|動漫|anime/i.test(category) && /日剧|美剧|韩国剧|国产剧|综艺|电视剧/.test(category)) return false;
  if ((anime.movie === false || anime.awaitingType) && /电影|劇場版|剧场版|movie|film/i.test(category)) return false;
  const sourceYear = item.year?.trim();
  return !year || !sourceYear || !/^\d{4}$/.test(sourceYear) || sourceYear === year;
}

/** 筛选同名候选。仅当搜索摘要缺少类型时补详情，先确认的源可以先起播。 */
export function createPlaySourceMatcher(
  selector: { title: string; year: string; type: string; shortDrama?: boolean; anime?: AnimeSourceIdentity },
  load: (item: SearchResult) => Promise<SearchResult | undefined>,
  publish: (items: SearchResult[]) => void
) {
  const detailFor = createPlayDetailLookup(load);
  const title = selector.shortDrama ? catalogTitle(selector.title) : selector.title;
  const matches = (item: SearchResult) => {
    if (selector.anime) return matchesAnimeSource(item, selector.anime, selector.year);
    return matchesPlayTitleAndYear(
      selector.shortDrama ? { ...item, title: catalogTitle(item.title) } : item,
      title,
      selector.year
    );
  };
  const matchingSource = (item: SearchResult) => {
    if (!selector.shortDrama) {
      return !selector.type || inferPlayType(item) === selector.type ? item : undefined;
    }

    // 单文件合集也可以是短剧。只使用来源声明的分类排除同名电影。
    if (inferTVSearchType({ type_name: item.type_name, class: item.class }) === 'movie') return;
    const isPreviewOnly = (labels: string[] | undefined) =>
      !!labels?.length && labels.every(label => /^(预告片?|花絮|先导片)$/u.test(label.trim()));
    const lines = getTVBoxBridgeLines(item);
    if (!lines.length) {
      if (isPreviewOnly(item.episodes_titles)) return;
      if (item.episodes?.length || isLazyDetailSource(item.source)) return item;
      return;
    }
    const matchingLines = lines.filter(line => line.episodes.length && !isPreviewOnly(line.episodes_titles));
    const line = matchingLines.find(entry => entry.name === item.activeLine) ?? matchingLines[0];
    if (line) return { ...item, lines: matchingLines, activeLine: line.name,
      episodes: line.episodes, episodes_titles: line.episodes_titles };
  };
  const resolveUnknown = async (item: SearchResult) => {
    const detail = await detailFor(item);
    const candidate = detail && matches(detail) ? matchingSource(detail) : undefined;
    if (candidate) publish([candidate]);
    return candidate;
  };

  return async (items: SearchResult[]) => {
    const known: SearchResult[] = [];
    const ordered: Array<SearchResult | Promise<SearchResult | undefined>> = [];
    for (const item of items) {
      if (!matches(item)) continue;
      if (selector.shortDrama && inferTVSearchType({ type_name: item.type_name, class: item.class }) === 'movie') continue;
      if (selector.shortDrama && isTVBoxBridgeSource(item.source) && !item.episodes?.length) {
        ordered.push(resolveUnknown(item));
        continue;
      }
      const candidate = matchingSource(item);
      if (candidate) {
        known.push(candidate);
        ordered.push(candidate);
      } else if (inferPlayType(item) === undefined) {
        ordered.push(resolveUnknown(item));
      }
    }
    if (known.length) publish(known);
    return (await Promise.all(ordered)).filter((item): item is SearchResult => !!item);
  };
}
