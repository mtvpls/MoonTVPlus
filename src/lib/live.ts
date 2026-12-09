/* eslint-disable no-constant-condition */

import { getConfig } from '@/lib/config';
import { db } from '@/lib/db';
import { fetchLive, toWebStream } from '@/lib/live-http';
import { parseLivePlaylist, parseTVBoxLiveGroups } from '@/lib/live-playlist';
import {
  fetchLiveSource,
  getLiveSource,
  LiveSource,
  syncTVBoxLiveSources,
} from '@/lib/tvbox-live.server';
import {
  buildLocalTVBoxLiveUrl,
  isTVBoxLiveProxyUrl,
} from '@/lib/tvbox-live.shared';

const defaultUA = 'AptvPlayer/1.4.10';

export const DEFAULT_LIVE_REFRESH_INTERVAL_HOURS = 12;

let lastGlobalLiveRefreshTime = 0;

export function getLiveRefreshIntervalHours(
  refreshIntervalHours?: number
): number {
  const normalizedInterval = Number(refreshIntervalHours);

  if (!Number.isFinite(normalizedInterval) || normalizedInterval <= 0) {
    return DEFAULT_LIVE_REFRESH_INTERVAL_HOURS;
  }

  return Math.floor(normalizedInterval);
}

export function getLastGlobalLiveRefreshTime(): number {
  return lastGlobalLiveRefreshTime;
}

export function setLastGlobalLiveRefreshTime(timestamp: number): void {
  lastGlobalLiveRefreshTime = timestamp;
}

export class LivePlaylistHttpError extends Error {
  constructor(readonly upstreamStatus: number) {
    super(`直播源的频道列表返回 HTTP ${upstreamStatus}`);
  }
}

export interface LiveChannels {
  channelNumber: number;
  channels: {
    id: string;
    tvgId: string;
    name: string;
    logo: string;
    group: string;
    url: string;
  }[];
  epgUrl: string;
  epgs: {
    [key: string]: {
      start: string;
      end: string;
      title: string;
    }[];
  };
}

const cachedLiveChannels: { [key: string]: LiveChannels } = {};
const cachedLiveRevisions: { [key: string]: string } = {};
const emptyUntil = new Map<string, number>();
interface LiveRefresh {
  revision: string;
  request: Promise<number | null>;
  isCurrent: () => boolean;
}
const liveRefreshes = new Map<string, LiveRefresh>();
// A completed refresh may still be waiting for other sources before saving its count.
const latestRefresh = new Map<string, symbol>();
const epgRetries = new WeakMap<LiveChannels, { after: number; request?: Promise<void> }>();

function liveRevision(source: LiveSource) {
  return JSON.stringify([source.url, source.ua, source.epg, source.tvbox]);
}

async function loadChannelEpg(data: LiveChannels, ua: string) {
  if (!data.channelNumber || !data.epgUrl) return;
  const tvgIds = data.channels.map(channel => channel.tvgId).filter(Boolean);
  try {
    data.epgs = await parseEpg(data.epgUrl, ua, tvgIds);
    epgRetries.delete(data);
  } catch {
    epgRetries.set(data, { after: Date.now() + 30000 });
  }
}

export function deleteCachedLiveChannels(key: string) {
  delete cachedLiveChannels[key];
  delete cachedLiveRevisions[key];
  emptyUntil.delete(key);
  liveRefreshes.delete(key);
  latestRefresh.delete(key);
}

export async function getCachedLiveChannels(
  key: string,
  waitForEpg = false
): Promise<LiveChannels | null> {
  if (key.startsWith('tvbox-live:')) await syncTVBoxLiveSources();
  const liveInfo = await getLiveSource(key);
  if (!liveInfo) return null;
  const revision = liveRevision(liveInfo);
  const cached = cachedLiveChannels[key];
  if (!cached || cachedLiveRevisions[key] !== revision ||
      (!cached.channelNumber && (emptyUntil.get(key) ?? 0) <= Date.now())) {
    const refresh = startLiveRefresh(liveInfo);
    const count = await refresh.request;
    if (count !== null && cachedLiveRevisions[key] === revision && liveInfo.channelNumber !== count) {
      const config = await getConfig();
      const configured = config.LiveConfig?.find(source => source.key === key);
      if (configured && refresh.isCurrent() && liveRevision(configured) === revision) {
        configured.channelNumber = count;
        await db.saveAdminConfig(config);
      }
    }
  } else {
    const retry = epgRetries.get(cached);
    if (retry && Date.now() >= retry.after) {
      retry.request ??= loadChannelEpg(cached, liveInfo.ua || defaultUA);
      if (waitForEpg) await retry.request;
    }
  }
  return cachedLiveChannels[key] || null;
}

export async function refreshLiveChannels(
  liveInfo: LiveSource
): Promise<number | null> {
  return startLiveRefresh(liveInfo).request;
}

function startLiveRefresh(liveInfo: LiveSource): LiveRefresh {
  const key = liveInfo.key;
  const revision = liveRevision(liveInfo);
  const pending = liveRefreshes.get(key);
  if (pending?.revision === revision) return pending;
  const snapshot = structuredClone(liveInfo);
  const generation = Symbol(key);
  latestRefresh.set(key, generation);
  const isCurrent = () => latestRefresh.get(key) === generation && liveRevision(liveInfo) === revision;
  const request: Promise<number | null> = loadLiveChannels(snapshot).then(data => {
    if (!isCurrent()) return null;
    cachedLiveChannels[key] = data;
    cachedLiveRevisions[key] = revision;
    if (data.channelNumber) emptyUntil.delete(key);
    else emptyUntil.set(key, Date.now() + 30000);
    return data.channelNumber;
  }, error => {
    if (!isCurrent()) return null;
    throw error;
  }).finally(() => {
    if (liveRefreshes.get(key)?.request === request) liveRefreshes.delete(key);
  });
  const refresh = { revision, request, isCurrent };
  liveRefreshes.set(key, refresh);
  return refresh;
}

/** Apply counts to the current configuration after all upstream requests finish. */
export async function refreshEnabledLiveChannelCounts() {
  const config = await getConfig();
  const sources = (config.LiveConfig || []).filter(source =>
    !source.disabled && (!source.tvbox || config.TVBoxBridgeConfig?.Enabled)
  );
  const results = await Promise.all(sources.map(async source => {
    const { revision, request, isCurrent } = startLiveRefresh(source);
    const count = await request.catch(() => 0);
    return { key: source.key, revision, count, isCurrent };
  }));
  const latest = await getConfig();
  let changed = false;
  for (const { key, revision, count, isCurrent } of results) {
    if (count === null || !isCurrent()) continue;
    const source = latest.LiveConfig?.find(item => item.key === key);
    if (source && !source.disabled && liveRevision(source) === revision && source.channelNumber !== count) {
      source.channelNumber = count;
      changed = true;
    }
  }
  if (changed) await db.saveAdminConfig(latest);
}

async function loadLiveChannels(liveInfo: LiveSource): Promise<LiveChannels> {
  let result;
  if (liveInfo.tvbox?.channels && !liveInfo.url) {
    result = parseTVBoxLiveGroups(
      liveInfo.key,
      liveInfo.tvbox.channels,
      liveInfo.tvbox.configUrl
    );
  } else {
    const response = await fetchLiveSource(liveInfo, liveInfo.url, {
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new LivePlaylistHttpError(response.status);
    const data = await response.text();
    result = parseLivePlaylist(
      liveInfo.key,
      data,
      response.url || liveInfo.tvbox?.configUrl || liveInfo.url
    );
  }
  if (liveInfo.tvbox) {
    for (const channel of result.channels) {
      if (isTVBoxLiveProxyUrl(channel.url))
        channel.url = buildLocalTVBoxLiveUrl(liveInfo.key, channel.url);
      if (channel.logo && isTVBoxLiveProxyUrl(channel.logo))
        channel.logo = buildLocalTVBoxLiveUrl(liveInfo.key, channel.logo);
    }
  }
  const epgUrl = liveInfo.epg || result.tvgUrl;
  const data: LiveChannels = { channelNumber: result.channels.length, channels: result.channels, epgUrl, epgs: {} };
  await loadChannelEpg(data, liveInfo.ua || defaultUA);
  return data;
}

async function parseEpg(
  epgUrl: string,
  ua: string,
  tvgIds: string[]
): Promise<{
  [key: string]: {
    start: string;
    end: string;
    title: string;
  }[];
}> {
  if (!epgUrl) {
    return {};
  }

  const tvgs = new Set(tvgIds);
  const result: {
    [key: string]: { start: string; end: string; title: string }[];
  } = {};

  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const response = await fetchLive(epgUrl, ua, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('读取节目单失败');
    const body = toWebStream(response.body);
    if (!body) throw new Error('节目单响应为空');
    // fetch and node-fetch already decode HTTP Content-Encoding.
    const isGzip = new URL(response.url || epgUrl).pathname.endsWith('.gz') &&
      !response.headers.get('content-encoding')?.includes('gzip');

    // 使用 ReadableStream 逐行处理，避免将整个文件加载到内存

    // 如果是 gzip 压缩，需要先解压
    if (isGzip && typeof DecompressionStream !== 'undefined') {
      // 浏览器环境或支持 DecompressionStream 的环境
      const decompressedStream = body.pipeThrough(
        new DecompressionStream('gzip')
      );
      reader = decompressedStream.getReader();
    } else if (isGzip) {
      // Node.js 环境，使用 zlib
      reader = body.getReader();
      // 需要将整个响应读取后再解压（因为 zlib 不支持流式 ReadableStream）
      const chunks: Uint8Array[] = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
      }

      // 合并所有 chunks
      const totalLength = chunks.reduce((acc, chunk) => acc + chunk.length, 0);
      const allChunks = new Uint8Array(totalLength);
      let offset = 0;
      for (const chunk of chunks) {
        allChunks.set(chunk, offset);
        offset += chunk.length;
      }

      // 使用 zlib 解压
      const zlib = await import('zlib');
      const decompressed = zlib.gunzipSync(Buffer.from(allChunks));

      // 创建一个新的 ReadableStream 从解压后的数据
      const decompressedText = decompressed.toString('utf-8');
      const lines = decompressedText.split('\n');

      // 直接处理解压后的文本
      return parseEpgLines(lines, tvgs);
    } else {
      // 非压缩文件
      reader = body.getReader();
    }

    const decoder = new TextDecoder();
    let buffer = '';
    // 频道ID映射：数字ID -> 频道名称
    const channelIdMap: { [key: string]: string } = {};
    let currentChannelId = '';
    let currentTvgId = '';
    let currentProgram: { start: string; end: string; title: string } | null =
      null;
    let shouldSkipCurrentProgram = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');

      // 保留最后一行（可能不完整）
      buffer = lines.pop() || '';

      // 处理完整的行
      for (const line of lines) {
        const trimmedLine = line.trim();
        if (!trimmedLine) continue;

        // 解析 <channel> 标签，建立ID映射
        if (trimmedLine.startsWith('<channel id=')) {
          const channelIdMatch = trimmedLine.match(/id="([^"]*)"/);
          currentChannelId = channelIdMatch ? channelIdMatch[1] : '';
        }
        // 解析 <display-name> 标签，获取频道名称
        if (trimmedLine.includes('<display-name') && currentChannelId) {
          const displayNameMatch = trimmedLine.match(
            /<display-name(?:\s+[^>]*)?>(.*?)<\/display-name>/
          );
          if (displayNameMatch) {
            const displayName = displayNameMatch[1];
            channelIdMap[currentChannelId] = displayName;
            currentChannelId = '';
          }
        }
        // 解析 <programme> 标签（注意：不使用 else if，因为可能和 </programme> 在同一行）
        if (trimmedLine.includes('<programme')) {
          // 提取频道ID
          const channelIdMatch = trimmedLine.match(/channel="([^"]*)"/);
          const channelId = channelIdMatch ? channelIdMatch[1] : '';

          // 通过映射获取频道名称，如果映射不存在则直接使用channelId
          // 这样可以同时支持两种格式：
          // 1. channel="1" 需要映射到 "CCTV1"
          // 2. channel="CCTV1" 直接使用
          currentTvgId = channelIdMap[channelId] || channelId;

          // 提取开始时间
          const startMatch = trimmedLine.match(/start="([^"]*)"/);
          const start = startMatch ? startMatch[1] : '';

          // 提取结束时间
          const endMatch = trimmedLine.match(/stop="([^"]*)"/);
          const end = endMatch ? endMatch[1] : '';

          if (currentTvgId && start && end) {
            currentProgram = { start, end, title: '' };
            // 优化：如果当前频道不在我们关注的列表中，标记为跳过
            shouldSkipCurrentProgram = !tvgs.has(currentTvgId);
          }
        }
        // 解析 <title> 标签 - 只有在需要解析当前节目时才处理
        if (
          trimmedLine.includes('<title') &&
          currentProgram &&
          !shouldSkipCurrentProgram
        ) {
          // 处理带有语言属性的title标签，如 <title lang="zh">远方的家2025-60</title>
          const titleMatch = trimmedLine.match(
            /<title(?:\s+[^>]*)?>(.*?)<\/title>/
          );
          if (titleMatch && currentProgram) {
            currentProgram.title = titleMatch[1];

            // 保存节目信息（这里不需要再检查tvgs.has，因为shouldSkipCurrentProgram已经确保了相关性）
            if (!result[currentTvgId]) {
              result[currentTvgId] = [];
            }
            result[currentTvgId].push({ ...currentProgram });

            currentProgram = null;
          }
        }
      }
    }
  } finally {
    reader?.releaseLock();
  }
  return result;
}

// 辅助函数：解析 EPG 行
function parseEpgLines(
  lines: string[],
  tvgs: Set<string>
): {
  [key: string]: {
    start: string;
    end: string;
    title: string;
  }[];
} {
  const result: {
    [key: string]: { start: string; end: string; title: string }[];
  } = {};
  // 频道ID映射：数字ID -> 频道名称
  const channelIdMap: { [key: string]: string } = {};
  let currentChannelId = '';
  let currentTvgId = '';
  let currentProgram: { start: string; end: string; title: string } | null =
    null;
  let shouldSkipCurrentProgram = false;

  for (const line of lines) {
    const trimmedLine = line.trim();
    if (!trimmedLine) continue;

    // 解析 <channel> 标签，建立ID映射
    if (trimmedLine.startsWith('<channel id=')) {
      const channelIdMatch = trimmedLine.match(/id="([^"]*)"/);
      currentChannelId = channelIdMatch ? channelIdMatch[1] : '';
    }
    // 解析 <display-name> 标签，获取频道名称
    if (trimmedLine.includes('<display-name') && currentChannelId) {
      const displayNameMatch = trimmedLine.match(
        /<display-name(?:\s+[^>]*)?>(.*?)<\/display-name>/
      );
      if (displayNameMatch) {
        const displayName = displayNameMatch[1];
        channelIdMap[currentChannelId] = displayName;
        currentChannelId = '';
      }
    }
    // 解析 <programme> 标签（注意：不使用 else if，因为可能和 </programme> 在同一行）
    if (trimmedLine.includes('<programme')) {
      // 提取频道ID
      const channelIdMatch = trimmedLine.match(/channel="([^"]*)"/);
      const channelId = channelIdMatch ? channelIdMatch[1] : '';

      // 通过映射获取频道名称，如果映射不存在则直接使用channelId
      // 这样可以同时支持两种格式：
      // 1. channel="1" 需要映射到 "CCTV1"
      // 2. channel="CCTV1" 直接使用
      currentTvgId = channelIdMap[channelId] || channelId;

      // 提取开始时间
      const startMatch = trimmedLine.match(/start="([^"]*)"/);
      const start = startMatch ? startMatch[1] : '';

      // 提取结束时间
      const endMatch = trimmedLine.match(/stop="([^"]*)"/);
      const end = endMatch ? endMatch[1] : '';

      if (currentTvgId && start && end) {
        currentProgram = { start, end, title: '' };
        // 优化：如果当前频道不在我们关注的列表中，标记为跳过
        shouldSkipCurrentProgram = !tvgs.has(currentTvgId);
      }
    }
    // 解析 <title> 标签 - 只有在需要解析当前节目时才处理
    if (
      trimmedLine.includes('<title') &&
      currentProgram &&
      !shouldSkipCurrentProgram
    ) {
      // 处理带有语言属性的title标签，如 <title lang="zh">远方的家2025-60</title>
      const titleMatch = trimmedLine.match(
        /<title(?:\s+[^>]*)?>(.*?)<\/title>/
      );
      if (titleMatch && currentProgram) {
        currentProgram.title = titleMatch[1];

        // 保存节目信息
        if (!result[currentTvgId]) {
          result[currentTvgId] = [];
        }
        result[currentTvgId].push({ ...currentProgram });

        currentProgram = null;
      }
    }
  }

  return result;
}

// utils/urlResolver.js
export function resolveUrl(baseUrl: string, relativePath: string) {
  try {
    // 如果已经是完整的 URL，直接返回
    if (
      relativePath.startsWith('http://') ||
      relativePath.startsWith('https://')
    ) {
      return relativePath;
    }

    // 如果是协议相对路径 (//example.com/path)
    if (relativePath.startsWith('//')) {
      const baseUrlObj = new URL(baseUrl);
      return `${baseUrlObj.protocol}${relativePath}`;
    }

    // 使用 URL 构造函数处理相对路径
    const baseUrlObj = new URL(baseUrl);
    const resolvedUrl = new URL(relativePath, baseUrlObj);
    return resolvedUrl.href;
  } catch (error) {
    // 降级处理
    return fallbackUrlResolve(baseUrl, relativePath);
  }
}

function fallbackUrlResolve(baseUrl: string, relativePath: string) {
  // 移除 baseUrl 末尾的文件名，保留目录路径
  let base = baseUrl;
  if (!base.endsWith('/')) {
    base = base.substring(0, base.lastIndexOf('/') + 1);
  }

  // 处理不同类型的相对路径
  if (relativePath.startsWith('/')) {
    // 绝对路径 (/path/to/file)
    const urlObj = new URL(base);
    return `${urlObj.protocol}//${urlObj.host}${relativePath}`;
  } else if (relativePath.startsWith('../')) {
    // 上级目录相对路径 (../path/to/file)
    const segments = base.split('/').filter((s) => s);
    const relativeSegments = relativePath.split('/').filter((s) => s);

    for (const segment of relativeSegments) {
      if (segment === '..') {
        segments.pop();
      } else if (segment !== '.') {
        segments.push(segment);
      }
    }

    const urlObj = new URL(base);
    return `${urlObj.protocol}//${urlObj.host}/${segments.join('/')}`;
  } else {
    // 当前目录相对路径 (file.ts 或 ./file.ts)
    const cleanRelative = relativePath.startsWith('./')
      ? relativePath.slice(2)
      : relativePath;
    return base + cleanRelative;
  }
}

// 获取 M3U8 的基础 URL
export function getBaseUrl(m3u8Url: string) {
  try {
    const url = new URL(m3u8Url);
    // 如果 URL 以 .m3u8 结尾，移除文件名
    if (url.pathname.endsWith('.m3u8')) {
      url.pathname = url.pathname.substring(
        0,
        url.pathname.lastIndexOf('/') + 1
      );
    } else if (!url.pathname.endsWith('/')) {
      url.pathname += '/';
    }
    return url.protocol + '//' + url.host + url.pathname;
  } catch (error) {
    return m3u8Url.endsWith('/') ? m3u8Url : m3u8Url + '/';
  }
}
