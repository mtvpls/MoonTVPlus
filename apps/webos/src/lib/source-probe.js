import Hls, { XhrLoader } from 'hls.js';

import {
  DIRECT_VIDEO_EXTENSION_RE,
  applySourceLine,
  buildServerUrl,
  getServerUrl,
  getSourceLines,
  getToken,
  isConfiguredServerUrl,
  isHlsPlaybackUrl,
  isLazyDetailSource,
  isTVBoxBridgeSource,
  loadVideoDetail,
  normalizeHlsRequestUrl,
  parseTVBoxBridgePlayUrl,
  probeTVBoxBridgeLines,
  rankRemoteSources,
  resolvePlaybackInfo,
  sourceIdentity,
  subscribeAuthToken,
} from './api.js';

const SOURCE_PROBE_CACHE_TTL_MS = 2 * 60 * 1000;
const SOURCE_PROBE_CACHE_MAX = 300;
const MAX_TVBOX_PROBE_LINES = 5;
const HLS_SAMPLING_WINDOW_MS = 900;
const HLS_MIN_SAMPLED_BYTES = 128 * 1024;
const HLS_FAST_SAMPLED_BYTES = 512 * 1024;

const sourceProbeCache = new Map();
let probeCacheGeneration = 0;

export function clearSourceProbeCache() {
  probeCacheGeneration += 1;
  sourceProbeCache.clear();
}

subscribeAuthToken(() => {
  clearSourceProbeCache();
});

function buildProbeCacheKey(item, lineName = '', episodeIndex = 0) {
  const key = sourceIdentity(item);
  if (!key) return '';
  const line = String(lineName || '').trim();
  const idx = Math.max(0, Number(episodeIndex) || 0);
  return `${key}|${line}|${idx}`;
}

function pruneSourceProbeCache() {
  const now = Date.now();
  for (const [key, entry] of sourceProbeCache.entries()) {
    if (!entry || entry.expiresAt <= now) {
      sourceProbeCache.delete(key);
    }
  }
  while (sourceProbeCache.size > SOURCE_PROBE_CACHE_MAX) {
    const oldest = sourceProbeCache.keys().next().value;
    if (oldest === undefined) break;
    sourceProbeCache.delete(oldest);
  }
}

function extractEpisodeTargetUrl(episodes, episodeIndex = 0) {
  if (!Array.isArray(episodes) || episodes.length === 0) return '';
  const url = episodes[episodeIndex] || episodes[Math.min(1, episodes.length - 1)] || episodes[0] || '';
  return String(url || '').trim();
}

function extractTVBoxLineUrls(lines, episodeIndex = 0) {
  if (!Array.isArray(lines) || lines.length === 0) return null;
  const map = {};
  for (const line of lines) {
    if (!line?.name) continue;
    map[line.name] = extractEpisodeTargetUrl(line.episodes, episodeIndex);
  }
  return Object.keys(map).length > 0 ? map : null;
}

function hasCandidateMedia(item) {
  if (!item || typeof item !== 'object') return false;
  return (Array.isArray(item.episodes) && item.episodes.length > 0) || getSourceLines(item).length > 0;
}

function matchesCachedProbeEntry(entry, item, episodeIndex = 0) {
  if (!entry) return false;
  const lines = getSourceLines(item);
  const episodes = Array.isArray(item?.episodes) ? item.episodes : [];
  const candidateHasMedia = episodes.length > 0 || lines.length > 0;
  // Unloaded candidate (no episodes/lines yet): allow reusing cached loaded detail within TTL.
  if (!candidateHasMedia) return true;
  // Candidate now carries media, whereas cached entry had no probed URL (e.g. empty/detail-load failure).
  if (!entry.probedUrl) return false;

  const cachedHasTarget = Boolean(entry.info?.hasTargetEpisode);

  if (isTVBoxBridgeSource(item?.source) && lines.length > 0) {
    const candLineUrls = extractTVBoxLineUrls(lines, episodeIndex);
    if (entry.line) {
      const matchingLine = lines.find((line) => line.name === entry.line);
      if (!matchingLine) return false;
      const candHasTarget = Boolean(matchingLine.episodes[episodeIndex]);
      if (candHasTarget !== cachedHasTarget) return false;
      if (extractEpisodeTargetUrl(matchingLine.episodes, episodeIndex) !== entry.probedUrl) {
        return false;
      }
    } else {
      const candHasTarget = lines.some((line) => Boolean(line.episodes[episodeIndex]));
      if (candHasTarget !== cachedHasTarget) return false;
    }
    if (entry.lineUrls && candLineUrls) {
      const cachedKeys = Object.keys(entry.lineUrls);
      const candKeys = Object.keys(candLineUrls);
      if (cachedKeys.length !== candKeys.length) return false;
      for (const lineName of candKeys) {
        if (entry.lineUrls[lineName] !== candLineUrls[lineName]) return false;
      }
    }
    return true;
  }

  const candHasTarget = Boolean(episodes[episodeIndex]);
  const candUrl = extractEpisodeTargetUrl(episodes, episodeIndex);
  return Boolean(candUrl && candUrl === entry.probedUrl && candHasTarget === cachedHasTarget);
}

function resolveCachedCandidateItem(candidate, cached) {
  if (!cached) return candidate;
  if (!hasCandidateMedia(candidate)) {
    return cached.item || candidate;
  }
  if (
    cached.line
    && cached.line !== candidate.activeLine
    && getSourceLines(candidate).some((line) => line.name === cached.line)
  ) {
    return applySourceLine(candidate, cached.line);
  }
  return candidate;
}

function peekCachedProbeEntry(item, lineName = '', episodeIndex = 0, allowAnyEpisode = false) {
  const id = sourceIdentity(item);
  if (!id) return null;
  const now = Date.now();
  const normalizedLine = String(lineName ?? item?.activeLine ?? '').trim();
  const exactKey = buildProbeCacheKey(item, normalizedLine, episodeIndex);
  const direct = exactKey ? sourceProbeCache.get(exactKey) : null;
  if (direct) {
    if (direct.expiresAt <= now) {
      sourceProbeCache.delete(exactKey);
    } else if (matchesCachedProbeEntry(direct, item, episodeIndex)) {
      return direct;
    }
  }

  if (normalizedLine) {
    const defaultLineKey = buildProbeCacheKey(item, '', episodeIndex);
    const fallback = defaultLineKey ? sourceProbeCache.get(defaultLineKey) : null;
    if (fallback && fallback.expiresAt > now && fallback.line === normalizedLine) {
      if (matchesCachedProbeEntry(fallback, item, episodeIndex)) {
        return fallback;
      }
    }
  }

  if (allowAnyEpisode) {
    const prefix = `${id}|${normalizedLine}|`;
    for (const [cacheKey, entry] of sourceProbeCache.entries()) {
      if (cacheKey.startsWith(prefix)) {
        if (entry.expiresAt <= now) {
          sourceProbeCache.delete(cacheKey);
        } else if (matchesCachedProbeEntry(entry, item, entry.episodeIndex ?? 0)) {
          return entry;
        }
      }
    }
  }
  return null;
}

function writeCachedProbeEntry(item, lineName, episodeIndex, payload, generation) {
  if (generation !== probeCacheGeneration) return;
  const key = buildProbeCacheKey(item, lineName, episodeIndex);
  if (!key || !payload?.info) return;
  const entry = {
    item: payload.item,
    line: payload.line || '',
    info: { ...payload.info },
    probedUrl: String(payload.probedUrl || '').trim(),
    lineUrls: payload.lineUrls || null,
    episodeIndex: Math.max(0, Number(episodeIndex) || 0),
    expiresAt: Date.now() + SOURCE_PROBE_CACHE_TTL_MS,
  };
  sourceProbeCache.delete(key);
  sourceProbeCache.set(key, entry);
  if (lineName) {
    const genericKey = buildProbeCacheKey(item, '', episodeIndex);
    if (genericKey && genericKey !== key) {
      sourceProbeCache.delete(genericKey);
      sourceProbeCache.set(genericKey, entry);
    }
  }
  pruneSourceProbeCache();
}

export function peekCachedSourceProbe(item, lineName = '', targetEpisode) {
  const hasExplicitEpisode = targetEpisode !== undefined && targetEpisode !== null;
  const episodeIndex = hasExplicitEpisode ? Math.max(0, (Number(targetEpisode) || 1) - 1) : 0;
  const entry = peekCachedProbeEntry(item, lineName, episodeIndex, !hasExplicitEpisode);
  return entry ? { ...entry.info } : null;
}

export function parseSpeedKBps(speed) {
  if (typeof speed === 'number') {
    return Number.isFinite(speed) && speed > 0 ? speed : 0;
  }
  const text = String(speed || '').trim();
  if (!text) return 0;
  const match = text.match(/^([\d.]+)\s*(GB\/s|MB\/s|KB\/s|B\/s)$/i);
  if (!match) return 0;
  const value = Number.parseFloat(match[1]);
  if (!Number.isFinite(value) || value <= 0) return 0;
  const unit = match[2].toUpperCase();
  if (unit === 'GB/S') return value * 1024 * 1024;
  if (unit === 'MB/S') return value * 1024;
  if (unit === 'B/S') return value / 1024;
  return value;
}

function formatSpeed(speedKBps) {
  if (!Number.isFinite(speedKBps) || speedKBps <= 0) return '未知';
  if (speedKBps >= 1024) return `${(speedKBps / 1024).toFixed(1)} MB/s`;
  return `${speedKBps.toFixed(1)} KB/s`;
}

function formatBitrate(bps) {
  if (!Number.isFinite(bps) || bps <= 0) return '未知';
  if (bps >= 1000000) return `${(bps / 1000000).toFixed(1)} Mbps`;
  return `${Math.round(bps / 1000)} Kbps`;
}

function qualityFromDimensions(width = 0, height = 0) {
  const w = Math.max(0, Number(width) || 0);
  const h = Math.max(0, Number(height) || 0);
  if (w >= 3840 || h >= 2160) return '4K';
  if (w >= 2560 || h >= 1440) return '2K';
  if (w >= 1920 || h >= 1080) return '1080p';
  if (w >= 1280 || h >= 720) return '720p';
  if (w >= 854 || h >= 480) return '480p';
  return (w > 0 || h > 0) ? 'SD' : '未知';
}

function qualityScore(quality) {
  switch (String(quality || '').trim()) {
    case '4K':
      return 100;
    case '2K':
      return 85;
    case '1080p':
    case '原生画质':
      return 75;
    case '720p':
      return 60;
    case '480p':
      return 40;
    case 'SD':
      return 20;
    default:
      return 0;
  }
}

function getEffectiveEpisodeCount(item = {}) {
  const lines = getSourceLines(item);
  const maxLineEpisodes = lines.reduce((max, line) => Math.max(max, line.episodes.length), 0);
  return Math.max(
    Array.isArray(item?.episodes) ? item.episodes.length : 0,
    Number(item?.vod_total) || 0,
    maxLineEpisodes,
  );
}

function statusRank(info) {
  if (info?.status === 'ok') return 0;
  if (info?.status === 'unsupported') return 2;
  if (info?.status === 'fail') return 3;
  return 1;
}

export function scoreSourceTests(testMap = {}, sources = []) {
  const sourceEpisodes = new Map();
  const sourceWeights = new Map();
  let maxEpisodes = 0;

  if (Array.isArray(sources)) {
    for (const source of sources) {
      const key = sourceIdentity(source);
      if (!key) continue;
      const epCount = getEffectiveEpisodeCount(source);
      sourceEpisodes.set(key, epCount);
      sourceWeights.set(key, Number(source?.weight) || 0);
      if (epCount > maxEpisodes) maxEpisodes = epCount;
    }
  }

  const entries = Object.entries(testMap || {});
  const okInfos = [];
  for (const [, info] of entries) {
    if (!info) continue;
    const ep = Number(info.episodeCount) || 0;
    if (ep > maxEpisodes) maxEpisodes = ep;
    if (info.status === 'ok') okInfos.push(info);
  }

  const maxSpeed = Math.max(
    ...okInfos.map((info) => Math.max(Number(info.speedKBps) || 0, parseSpeedKBps(info.loadSpeed))),
    1,
  );
  const pings = okInfos
    .map((info) => Number(info.pingTime) || 0)
    .filter((ping) => ping > 0);
  const minPing = pings.length ? Math.min(...pings) : 0;
  const maxPing = pings.length ? Math.max(...pings) : 0;

  const scored = {};
  for (const [key, info] of entries) {
    if (!info) continue;
    const epCount = Math.max(Number(info.episodeCount) || 0, sourceEpisodes.get(key) || 0);
    const weight = sourceWeights.has(key) ? sourceWeights.get(key) : (Number(info.weight) || 0);
    if (info.status !== 'ok') {
      scored[key] = { ...info, episodeCount: epCount, weight, score: 0 };
      continue;
    }

    const qScore = qualityScore(info.quality);
    const speedKBps = Math.max(Number(info.speedKBps) || 0, parseSpeedKBps(info.loadSpeed));
    const speedScore = speedKBps > 0
      ? Math.min(100, Math.max(0, (speedKBps / maxSpeed) * 100))
      : info.loadSpeed === '直连'
        ? 60
        : 30;
    const ping = Number(info.pingTime) || 0;
    const pingScore = ping <= 0
      ? 0
      : maxPing === minPing
        ? 100
        : Math.min(100, Math.max(0, ((maxPing - ping) / (maxPing - minPing)) * 100));
    const episodeScore = maxEpisodes > 1
      ? Math.min(100, Math.max(0, (epCount / maxEpisodes) * 100))
      : 100;
    const totalScore = Math.round(
      (qScore * 0.40 + speedScore * 0.35 + pingScore * 0.15 + episodeScore * 0.10 + weight) * 100,
    ) / 100;

    scored[key] = {
      ...info,
      speedKBps,
      episodeCount: epCount,
      weight,
      score: totalScore,
    };
  }
  return scored;
}

export function sortSourcesByProbe(sources = [], testMap = {}, options = {}) {
  if (!Array.isArray(sources) || sources.length === 0) return [];
  const { preferredKey = '', pinPreferred = false } = options || {};
  const realSources = sources.filter((item) => Boolean(String(item?.source || '').trim()));
  const pool = realSources.length > 0 ? realSources : [...sources];
  const scored = scoreSourceTests(testMap, pool);

  return pool
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const keyA = sourceIdentity(a.item);
      const keyB = sourceIdentity(b.item);
      const infoA = scored[keyA];
      const infoB = scored[keyB];

      if (pinPreferred && preferredKey && keyA !== keyB) {
        if (keyA === preferredKey && infoA?.status !== 'fail') return -1;
        if (keyB === preferredKey && infoB?.status !== 'fail') return 1;
      }

      const rankA = statusRank(infoA);
      const rankB = statusRank(infoB);
      if (rankA !== rankB) return rankA - rankB;

      if (infoA?.status === 'ok' && infoB?.status === 'ok') {
        const hasTargetA = infoA.hasTargetEpisode !== false ? 1 : 0;
        const hasTargetB = infoB.hasTargetEpisode !== false ? 1 : 0;
        if (hasTargetA !== hasTargetB) return hasTargetB - hasTargetA;
        const scoreDiff = (Number(infoB.score) || 0) - (Number(infoA.score) || 0);
        if (scoreDiff !== 0) return scoreDiff;
      }

      const weightDiff = (Number(b.item?.weight) || 0) - (Number(a.item?.weight) || 0);
      if (weightDiff !== 0) return weightDiff;

      return a.index - b.index;
    })
    .map((entry) => entry.item);
}

export function formatProbeSummary(info) {
  if (!info || info.status === 'waiting') return '等待测速';
  if (info.status === 'testing') return '测速中…';
  if (info.status === 'unsupported') {
    const reason = String(info.reason || '').trim();
    return reason && reason.length <= 10 ? reason : '不支持测速';
  }
  if (info.status === 'fail') return '不可用';

  const quality = String(info.quality || '').trim();
  const hasQuality = Boolean(quality && quality !== '未知');
  const speedKBps = Math.max(Number(info.speedKBps) || 0, parseSpeedKBps(info.loadSpeed));
  const speedText = speedKBps > 0
    ? (info.loadSpeed && info.loadSpeed !== '未知' ? info.loadSpeed : formatSpeed(speedKBps))
    : (info.loadSpeed === '直连' ? '直连' : '');

  if (speedText) {
    return hasQuality ? `${quality} · ${speedText}` : speedText;
  }
  const ping = Math.round(Number(info.pingTime) || 0);
  if (hasQuality) {
    return ping > 0 ? `${quality} · ${ping}ms` : `${quality} · 可播放`;
  }
  return ping > 0 ? `可用 · ${ping}ms` : '可播放';
}

function makeBaseProbeInfo(overrides = {}) {
  return {
    status: 'fail',
    quality: '未知',
    loadSpeed: '未知',
    speedKBps: 0,
    pingTime: 0,
    bitrate: '未知',
    score: 0,
    weight: 0,
    episodeCount: 0,
    ...overrides,
  };
}

async function runWithTimeoutAndSignal(task, timeoutMs, parentSignal, timeoutMessage = '请求超时') {
  if (parentSignal?.aborted) {
    throw Object.assign(new Error('已取消'), { name: 'AbortError' });
  }
  const controller = new AbortController();
  let timedOut = false;
  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }
  const timer = timeoutMs > 0
    ? setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs)
    : null;

  try {
    return await task(controller.signal);
  } catch (error) {
    if (parentSignal?.aborted) {
      throw Object.assign(new Error('已取消'), { name: 'AbortError' });
    }
    if (timedOut) {
      throw new Error(timeoutMessage);
    }
    throw error;
  } finally {
    if (timer !== null) clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
  }
}

function probeNativeVideo(url, { timeoutMs = 5500, signal } = {}) {
  if (signal?.aborted) {
    return Promise.resolve(makeBaseProbeInfo({ status: 'fail', reason: '已取消', aborted: true }));
  }
  if (typeof document === 'undefined') {
    return Promise.resolve(makeBaseProbeInfo({ status: 'unsupported', reason: '无浏览器环境' }));
  }

  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'metadata';
    video.setAttribute('playsinline', 'true');
    const startedAt = performance.now();
    let settled = false;
    let pingTime = 0;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onAbort);
      video.onloadedmetadata = null;
      video.onloadeddata = null;
      video.onerror = null;
      try {
        video.removeAttribute('src');
        video.load();
        video.remove();
      } catch {
        // Ignore cleanup errors on detached media element.
      }
      resolve(result);
    };

    const onAbort = () => {
      finish(makeBaseProbeInfo({ status: 'fail', reason: '已取消', aborted: true }));
    };

    const timeoutId = setTimeout(() => {
      if (pingTime > 0) {
        finish(makeBaseProbeInfo({
          status: 'ok',
          quality: qualityFromDimensions(video.videoWidth, video.videoHeight),
          loadSpeed: '未知',
          speedKBps: 0,
          pingTime,
          bitrate: '未知',
        }));
      } else {
        finish(makeBaseProbeInfo({ status: 'fail', reason: '测速超时', isTimeout: true }));
      }
    }, timeoutMs);

    signal?.addEventListener('abort', onAbort, { once: true });

    const resolveLoaded = () => {
      if (!pingTime) pingTime = Math.max(1, Math.round(performance.now() - startedAt));
      finish(makeBaseProbeInfo({
        status: 'ok',
        quality: qualityFromDimensions(video.videoWidth, video.videoHeight),
        loadSpeed: '未知',
        speedKBps: 0,
        pingTime,
        bitrate: '未知',
      }));
    };

    video.onloadedmetadata = resolveLoaded;
    video.onloadeddata = resolveLoaded;
    video.onerror = () => {
      const code = Number(video.error?.code || 0);
      finish(makeBaseProbeInfo({
        status: 'fail',
        reason: code === 4 ? '格式或源不受支持' : '媒体加载失败',
        errorCode: code,
      }));
    };

    try {
      video.src = url;
      video.load();
    } catch (error) {
      finish(makeBaseProbeInfo({
        status: 'fail',
        reason: error instanceof Error ? error.message : '媒体检测失败',
      }));
    }
  });
}

function probeHlsStream(url, { timeoutMs = 5500, signal } = {}) {
  if (signal?.aborted) {
    return Promise.resolve(makeBaseProbeInfo({ status: 'fail', reason: '已取消', aborted: true }));
  }
  if (typeof document === 'undefined') {
    return Promise.resolve(makeBaseProbeInfo({ status: 'unsupported', reason: '无浏览器环境' }));
  }

  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'metadata';
    video.setAttribute('playsinline', 'true');

    class ClientUrlLoader extends XhrLoader {
      load(context, config, callbacks) {
        context.url = normalizeHlsRequestUrl(context.url);
        super.load(context, config, callbacks);
      }
    }

    const startedAt = performance.now();
    let settled = false;
    let hls = null;
    let pingTime = 0;
    let levelWidth = 0;
    let levelHeight = 0;
    let hasVideoMetadata = false;
    let sampledBytes = 0;
    let sampledLoadTime = 0;
    let samplingWindowElapsed = false;
    let hasSpeed = false;
    let speedKBps = 0;
    let loadSpeed = '未知';
    let estimatedBitrate = 0;
    let samplingTimer = null;
    let metaGraceTimer = null;

    const cleanup = () => {
      clearTimeout(timeoutId);
      if (samplingTimer !== null) clearTimeout(samplingTimer);
      if (metaGraceTimer !== null) clearTimeout(metaGraceTimer);
      signal?.removeEventListener('abort', onAbort);
      video.onloadedmetadata = null;
      video.onerror = null;
      if (hls) {
        try {
          hls.destroy();
        } catch {
          // Ignore hls.js cleanup errors.
        }
        hls = null;
      }
      try {
        video.removeAttribute('src');
        video.load();
        video.remove();
      } catch {
        // Ignore cleanup errors on detached media element.
      }
    };

    const finish = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const resolveOk = () => {
      if (!hasSpeed && sampledBytes > 0 && sampledLoadTime > 0) {
        speedKBps = sampledBytes / 1024 / (sampledLoadTime / 1000);
        loadSpeed = formatSpeed(speedKBps);
      }
      const width = video.videoWidth || levelWidth;
      const height = video.videoHeight || levelHeight;
      finish(makeBaseProbeInfo({
        status: 'ok',
        quality: qualityFromDimensions(width, height),
        loadSpeed,
        speedKBps: Math.round(speedKBps * 10) / 10,
        pingTime: pingTime || Math.max(1, Math.round(performance.now() - startedAt)),
        bitrate: formatBitrate(estimatedBitrate),
      }));
    };

    const captureLevels = (levels) => {
      if (!Array.isArray(levels) || levels.length === 0) return;
      for (const level of levels) {
        const w = Number(level?.width) || 0;
        const h = Number(level?.height) || 0;
        if (w > levelWidth || (w === levelWidth && h > levelHeight)) {
          levelWidth = w;
          levelHeight = h;
        }
      }
    };

    const checkAndResolve = () => {
      if (settled) return;
      if (hasVideoMetadata && hasSpeed) {
        resolveOk();
        return;
      }
      if (hasSpeed && (levelWidth > 0 || levelHeight > 0)) {
        if (metaGraceTimer === null) {
          metaGraceTimer = setTimeout(() => {
            if (!settled) resolveOk();
          }, 250);
        }
      }
    };

    const updateSampledSpeed = () => {
      if (settled || hasSpeed || sampledLoadTime <= 0) return;
      const enoughData = (samplingWindowElapsed && sampledBytes >= HLS_MIN_SAMPLED_BYTES)
        || (sampledLoadTime >= HLS_SAMPLING_WINDOW_MS && sampledBytes >= HLS_MIN_SAMPLED_BYTES)
        || sampledBytes >= HLS_FAST_SAMPLED_BYTES;
      if (!enoughData) return;

      speedKBps = sampledBytes / 1024 / (sampledLoadTime / 1000);
      loadSpeed = formatSpeed(speedKBps);
      hasSpeed = true;
      checkAndResolve();
    };

    const onAbort = () => {
      finish(makeBaseProbeInfo({ status: 'fail', reason: '已取消', aborted: true }));
    };

    const timeoutId = setTimeout(() => {
      if (hasVideoMetadata || hasSpeed || sampledBytes > 0) {
        resolveOk();
      } else {
        finish(makeBaseProbeInfo({ status: 'fail', reason: '测速超时', isTimeout: true }));
      }
    }, timeoutMs);

    signal?.addEventListener('abort', onAbort, { once: true });

    video.onloadedmetadata = () => {
      if (settled) return;
      if (!pingTime) pingTime = Math.max(1, Math.round(performance.now() - startedAt));
      hasVideoMetadata = true;
      checkAndResolve();
    };

    video.onerror = () => {
      if (settled) return;
      const code = Number(video.error?.code || 0);
      finish(makeBaseProbeInfo({
        status: 'fail',
        reason: code ? `视频解码失败（code ${code}）` : '视频元数据加载失败',
        errorCode: code,
      }));
    };

    try {
      hls = new Hls({
        enableWorker: false,
        maxBufferLength: 6,
        maxMaxBufferLength: 10,
        manifestLoadingTimeOut: Math.min(4000, Math.max(1500, timeoutMs - 500)),
        manifestLoadingMaxRetry: 0,
        levelLoadingMaxRetry: 0,
        fragLoadingMaxRetry: 0,
        loader: ClientUrlLoader,
        xhrSetup: (xhr, reqUrl) => {
          if (!xhr.readyState) xhr.open('GET', reqUrl, true);
          const token = getToken();
          if (token && isConfiguredServerUrl(reqUrl)) {
            xhr.setRequestHeader('Authorization', `Bearer ${token}`);
          }
        },
      });

      hls.on(Hls.Events.MANIFEST_LOADED, (_event, data) => {
        if (settled) return;
        if (!pingTime) pingTime = Math.max(1, Math.round(performance.now() - startedAt));
        captureLevels(data?.levels);
      });

      hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
        if (settled) return;
        if (!pingTime) pingTime = Math.max(1, Math.round(performance.now() - startedAt));
        captureLevels(data?.levels || hls?.levels);
      });

      hls.on(Hls.Events.LEVEL_LOADED, () => {
        if (settled) return;
        captureLevels(hls?.levels);
      });

      hls.on(Hls.Events.FRAG_LOADED, (_event, data) => {
        if (settled || hasSpeed) return;
        const frag = data?.frag;
        if (!frag || frag.type !== 'main' || frag.sn === 'initSegment') return;

        const size = Number(data?.payload?.byteLength) || 0;
        const loading = (data?.part?.stats || frag.stats)?.loading;
        const loadTime = loading ? (Number(loading.end) - Number(loading.start)) : 0;
        if (size <= 0 || loadTime <= 0) return;

        const duration = Number(data?.part?.duration || frag.duration) || 0;
        if (duration > 0) {
          estimatedBitrate = Math.round((size * 8) / duration);
        }

        sampledBytes += size;
        sampledLoadTime += loadTime;
        if (samplingTimer === null) {
          samplingTimer = setTimeout(() => {
            samplingWindowElapsed = true;
            updateSampledSpeed();
          }, HLS_SAMPLING_WINDOW_MS);
        }
        updateSampledSpeed();
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (settled || !data?.fatal) return;
        const statusCode = Number(data?.response?.code || data?.response?.status || 0);
        const details = String(data?.details || '');

        // HTTP 415 on server proxy endpoints indicates an underlying binary/direct media stream.
        if (statusCode === 415 && /\/api\/proxy(?:-m3u8|\/vod\/m3u8|\/m3u8)/i.test(url)) {
          finish(makeBaseProbeInfo({
            status: 'ok',
            quality: '原生画质',
            loadSpeed: '直连',
            speedKBps: 0,
            pingTime: 10,
            bitrate: '未知',
          }));
          return;
        }

        const isTimeout = details.toLowerCase().includes('timeout');
        const isNetworkCorsError = data.type === Hls.ErrorTypes.NETWORK_ERROR
          && statusCode === 0
          && !isTimeout;
        const shouldTryNative = details === Hls.ErrorDetails.MANIFEST_PARSING_ERROR;

        finish(makeBaseProbeInfo({
          status: 'fail',
          reason: isTimeout
            ? '测速超时'
            : statusCode
              ? `HTTP ${statusCode}`
              : details || '媒体加载失败',
          isTimeout,
          isNetworkCorsError,
          shouldTryNative,
          statusCode,
          errorDetails: details,
        }));
      });

      hls.loadSource(url);
      hls.attachMedia(video);
    } catch (error) {
      finish(makeBaseProbeInfo({
        status: 'fail',
        reason: error instanceof Error ? error.message : 'HLS 测速初始化失败',
      }));
    }
  });
}

function isHlsPlaybackInfo(url, mediaType = '') {
  const mt = String(mediaType || '').trim().toLowerCase();
  if (mt === 'hls' || mt === 'm3u8') return true;
  if (mt === 'mp4' || mt === 'file' || mt === 'flv') return false;
  if (DIRECT_VIDEO_EXTENSION_RE.test(url)) return false;
  return isHlsPlaybackUrl(url);
}

export async function probePlaybackMedia(playback, options = {}) {
  const { timeoutMs = 5500, signal } = options || {};
  const info = typeof playback === 'string'
    ? { url: playback, mediaType: '', isLive: false, isBridge: false }
    : (playback || {});

  if (info.isLive) {
    return makeBaseProbeInfo({ status: 'unsupported', reason: '直播线路' });
  }

  const url = normalizeHlsRequestUrl(info.url || '');
  if (!url) {
    return makeBaseProbeInfo({ status: 'fail', reason: '缺少播放地址' });
  }

  const startedAt = performance.now();
  const useHls = isHlsPlaybackInfo(url, info.mediaType);

  if (useHls && Hls.isSupported()) {
    const hlsResult = await probeHlsStream(url, { timeoutMs, signal });
    if (hlsResult.status === 'ok' || hlsResult.aborted) return hlsResult;
    if (hlsResult.shouldTryNative && !signal?.aborted) {
      const remaining = timeoutMs - (performance.now() - startedAt);
      if (remaining >= 1000) {
        const nativeResult = await probeNativeVideo(url, { timeoutMs: remaining, signal });
        if (nativeResult.status === 'ok') return nativeResult;
      }
    }
    return hlsResult;
  }

  return probeNativeVideo(url, { timeoutMs, signal });
}

function mergeLoadedDetail(baseItem, loaded) {
  const hasRealDesc = loaded.description && loaded.description !== '来自订阅源的内容';
  return {
    ...baseItem,
    ...loaded,
    kind: baseItem.kindKnown === false ? loaded.kind : (baseItem.kind || loaded.kind),
    kindKnown: Boolean(baseItem.kindKnown || loaded.kindKnown),
    weight: Number(baseItem.weight) || Number(loaded.weight) || 0,
    poster: loaded.poster || baseItem.poster,
    hero: loaded.hero || baseItem.hero || loaded.poster || baseItem.poster,
    description: hasRealDesc ? loaded.description : (baseItem.description || loaded.description),
  };
}

export async function probeSourceCandidate(item, options = {}) {
  const {
    targetEpisode = 1,
    signal,
    timeoutMs = 5500,
    force = false,
  } = options || {};
  const key = sourceIdentity(item);
  const episodeIndex = Math.max(0, (Number(targetEpisode) || 1) - 1);
  const generation = probeCacheGeneration;

  if (!key) {
    return {
      key: '',
      item,
      line: '',
      info: makeBaseProbeInfo({ status: 'fail', reason: '无效播放源' }),
    };
  }

  if (signal?.aborted) {
    return {
      key,
      item,
      line: item?.activeLine || '',
      info: makeBaseProbeInfo({
        status: 'fail',
        reason: '已取消',
        aborted: true,
        weight: Number(item?.weight) || 0,
        episodeCount: getEffectiveEpisodeCount(item),
      }),
    };
  }

  if (!force) {
    const cached = peekCachedProbeEntry(item, item?.activeLine || '', episodeIndex, false);
    if (cached) {
      const resolvedCachedItem = resolveCachedCandidateItem(item, cached);
      return {
        key,
        item: resolvedCachedItem,
        line: cached.line || resolvedCachedItem?.activeLine || '',
        info: { ...cached.info },
      };
    }
  }

  let resolvedItem = item;
  const initialLines = getSourceLines(item);
  const needsDetail = (!item.episodes?.length && initialLines.length === 0)
    || (isTVBoxBridgeSource(item.source) && initialLines.length === 0);

  if (needsDetail && item.source && (item.remoteId || item.id)) {
    try {
      const loaded = await runWithTimeoutAndSignal(
        (linkedSignal) => loadVideoDetail(item.source, item.remoteId || item.id, item.title || '', {
          line: item.activeLine || undefined,
          signal: linkedSignal,
        }),
        Math.min(8000, timeoutMs + 2500),
        signal,
        '获取线路详情超时',
      );
      resolvedItem = mergeLoadedDetail(item, loaded);
    } catch (error) {
      const aborted = Boolean(signal?.aborted || error?.name === 'AbortError');
      const failInfo = makeBaseProbeInfo({
        status: 'fail',
        reason: aborted ? '已取消' : (error instanceof Error ? error.message : '获取详情失败'),
        aborted,
        weight: Number(item.weight) || 0,
        episodeCount: getEffectiveEpisodeCount(item),
      });
      if (!aborted) {
        writeCachedProbeEntry(
          item,
          item.activeLine || '',
          episodeIndex,
          { item, line: item.activeLine || '', info: failInfo, probedUrl: '' },
          generation,
        );
      }
      return { key, item, line: item.activeLine || '', info: failInfo };
    }
  }

  if (signal?.aborted) {
    return {
      key,
      item: resolvedItem,
      line: resolvedItem.activeLine || '',
      info: makeBaseProbeInfo({
        status: 'fail',
        reason: '已取消',
        aborted: true,
        weight: Number(resolvedItem.weight) || 0,
        episodeCount: getEffectiveEpisodeCount(resolvedItem),
      }),
    };
  }

  const lines = getSourceLines(resolvedItem);
  if (isTVBoxBridgeSource(resolvedItem.source) && lines.length > 0) {
    const lineUrls = extractTVBoxLineUrls(lines, episodeIndex);
    const candidateLines = [...lines]
      .sort((a, b) => {
        const hasTargetDiff = Number(Boolean(b.episodes[episodeIndex])) - Number(Boolean(a.episodes[episodeIndex]));
        if (hasTargetDiff !== 0) return hasTargetDiff;
        const activeDiff = Number(b.name === resolvedItem.activeLine) - Number(a.name === resolvedItem.activeLine);
        if (activeDiff !== 0) return activeDiff;
        return b.episodes.length - a.episodes.length;
      })
      .slice(0, MAX_TVBOX_PROBE_LINES)
      .map((line) => ({
        line,
        hasTargetEpisode: Boolean(line.episodes[episodeIndex]),
        url: extractEpisodeTargetUrl(line.episodes, episodeIndex),
      }));

    const bridgeUrls = candidateLines
      .map((entry) => entry.url)
      .filter((url) => Boolean(parseTVBoxBridgePlayUrl(url)));
    const probeMap = bridgeUrls.length > 0
      ? await probeTVBoxBridgeLines(bridgeUrls, signal, Math.min(12000, timeoutMs + 5000))
      : new Map();

    let firstUnsupported = null;
    let lastFailure = '媒体加载失败';

    for (const candidate of candidateLines) {
      if (signal?.aborted) {
        return {
          key,
          item: resolvedItem,
          line: resolvedItem.activeLine || '',
          info: makeBaseProbeInfo({
            status: 'fail',
            reason: '已取消',
            aborted: true,
            weight: Number(resolvedItem.weight) || 0,
            episodeCount: getEffectiveEpisodeCount(resolvedItem),
          }),
        };
      }

      let playback;
      if (parseTVBoxBridgePlayUrl(candidate.url)) {
        const probe = probeMap.get(candidate.url);
        if (!probe?.ok) {
          if (probe?.unsupported) {
            firstUnsupported ||= {
              reason: probe.reason || '不支持测速',
              line: candidate.line.name,
              hasTargetEpisode: candidate.hasTargetEpisode,
              url: candidate.url,
            };
          } else {
            lastFailure = probe?.error || '获取播放地址失败';
          }
          continue;
        }
        playback = {
          url: probe.url,
          mediaType: probe.mediaType || '',
          isLive: false,
          isBridge: true,
        };
      } else {
        try {
          playback = await runWithTimeoutAndSignal(
            (linkedSignal) => resolvePlaybackInfo(candidate.url, { signal: linkedSignal }),
            timeoutMs,
            signal,
            '解析播放地址超时',
          );
        } catch (error) {
          if (signal?.aborted || error?.name === 'AbortError') {
            return {
              key,
              item: resolvedItem,
              line: resolvedItem.activeLine || '',
              info: makeBaseProbeInfo({ status: 'fail', reason: '已取消', aborted: true }),
            };
          }
          const msg = error instanceof Error ? error.message : '解析播放地址失败';
          if (/二次解析/.test(msg)) {
            firstUnsupported ||= {
              reason: '需二次解析',
              line: candidate.line.name,
              hasTargetEpisode: candidate.hasTargetEpisode,
              url: candidate.url,
            };
          } else {
            lastFailure = msg;
          }
          continue;
        }
      }

      const mediaResult = await probePlaybackMedia(playback, { timeoutMs, signal });
      if (mediaResult.aborted || signal?.aborted) {
        return {
          key,
          item: resolvedItem,
          line: resolvedItem.activeLine || '',
          info: makeBaseProbeInfo({ status: 'fail', reason: '已取消', aborted: true }),
        };
      }

      if (mediaResult.status === 'ok') {
        const winningItem = applySourceLine(resolvedItem, candidate.line.name);
        const info = {
          ...mediaResult,
          line: candidate.line.name,
          weight: Number(winningItem.weight) || 0,
          episodeCount: getEffectiveEpisodeCount(winningItem),
          hasTargetEpisode: candidate.hasTargetEpisode,
          score: 0,
        };
        writeCachedProbeEntry(
          winningItem,
          candidate.line.name,
          episodeIndex,
          { item: winningItem, line: candidate.line.name, info, probedUrl: candidate.url, lineUrls },
          generation,
        );
        return { key, item: winningItem, line: candidate.line.name, info };
      }

      if (mediaResult.status === 'unsupported') {
        firstUnsupported ||= {
          reason: mediaResult.reason || '不支持测速',
          line: candidate.line.name,
          hasTargetEpisode: candidate.hasTargetEpisode,
          url: candidate.url,
        };
      } else {
        lastFailure = mediaResult.reason || '媒体加载失败';
      }
    }

    const anyHasTargetEpisode = candidateLines.some((candidate) => candidate.hasTargetEpisode);
    const finalInfo = firstUnsupported
      ? makeBaseProbeInfo({
          status: 'unsupported',
          reason: firstUnsupported.reason,
          line: firstUnsupported.line,
          weight: Number(resolvedItem.weight) || 0,
          episodeCount: getEffectiveEpisodeCount(resolvedItem),
          hasTargetEpisode: Boolean(firstUnsupported.hasTargetEpisode),
        })
      : makeBaseProbeInfo({
          status: 'fail',
          reason: lastFailure,
          line: resolvedItem.activeLine || '',
          weight: Number(resolvedItem.weight) || 0,
          episodeCount: getEffectiveEpisodeCount(resolvedItem),
          hasTargetEpisode: anyHasTargetEpisode,
        });
    writeCachedProbeEntry(
      resolvedItem,
      resolvedItem.activeLine || '',
      episodeIndex,
      {
        item: resolvedItem,
        line: finalInfo.line || '',
        info: finalInfo,
        probedUrl: firstUnsupported?.url || candidateLines[0]?.url || '',
        lineUrls,
      },
      generation,
    );
    return { key, item: resolvedItem, line: finalInfo.line || '', info: finalInfo };
  }

  // Regular source (or TVBox source without separate lines)
  const episodes = Array.isArray(resolvedItem.episodes) ? resolvedItem.episodes : [];
  if (episodes.length === 0) {
    const emptyInfo = makeBaseProbeInfo({
      status: 'fail',
      reason: '暂无播放地址',
      weight: Number(resolvedItem.weight) || 0,
      episodeCount: 0,
      hasTargetEpisode: false,
    });
    writeCachedProbeEntry(
      resolvedItem,
      resolvedItem.activeLine || '',
      episodeIndex,
      { item: resolvedItem, line: resolvedItem.activeLine || '', info: emptyInfo, probedUrl: '' },
      generation,
    );
    return { key, item: resolvedItem, line: resolvedItem.activeLine || '', info: emptyInfo };
  }

  const hasTargetEpisode = Boolean(episodes[episodeIndex]);
  const rawUrl = extractEpisodeTargetUrl(episodes, episodeIndex);

  let playback;
  try {
    playback = await runWithTimeoutAndSignal(
      (linkedSignal) => resolvePlaybackInfo(rawUrl, { signal: linkedSignal }),
      timeoutMs,
      signal,
      '解析播放地址超时',
    );
  } catch (error) {
    const aborted = Boolean(signal?.aborted || error?.name === 'AbortError');
    const msg = error instanceof Error ? error.message : '解析播放地址失败';
    const isUnsupported = !aborted && /二次解析/.test(msg);
    const failInfo = makeBaseProbeInfo({
      status: isUnsupported ? 'unsupported' : 'fail',
      reason: aborted ? '已取消' : (isUnsupported ? '需二次解析' : msg),
      aborted,
      weight: Number(resolvedItem.weight) || 0,
      episodeCount: getEffectiveEpisodeCount(resolvedItem),
      hasTargetEpisode,
    });
    if (!aborted) {
      writeCachedProbeEntry(
        resolvedItem,
        resolvedItem.activeLine || '',
        episodeIndex,
        { item: resolvedItem, line: resolvedItem.activeLine || '', info: failInfo, probedUrl: rawUrl },
        generation,
      );
    }
    return { key, item: resolvedItem, line: resolvedItem.activeLine || '', info: failInfo };
  }

  const isHls = isHlsPlaybackInfo(playback.url, playback.mediaType);
  const alreadyProxied = /\/api\/proxy(?:-m3u8|\/vod|\/m3u8)/i.test(playback.url);
  let targetPlayback = playback;

  if (
    resolvedItem.proxyMode
    && resolvedItem.source
    && isHls
    && !playback.isBridge
    && !alreadyProxied
    && getServerUrl()
  ) {
    targetPlayback = {
      ...playback,
      url: buildServerUrl(`/api/proxy/vod/m3u8?url=${encodeURIComponent(playback.url)}&source=${encodeURIComponent(resolvedItem.source)}`),
    };
  }

  const probeStartedAt = performance.now();
  let mediaResult = await probePlaybackMedia(targetPlayback, { timeoutMs, signal });

  // For non-proxyMode direct HLS URLs blocked by CORS/network (status 0),
  // try a bounded fallback probe via /api/proxy-m3u8 if time remains.
  if (
    mediaResult.status === 'fail'
    && !mediaResult.aborted
    && mediaResult.isNetworkCorsError
    && !resolvedItem.proxyMode
    && !playback.isBridge
    && isHls
    && !alreadyProxied
    && getServerUrl()
    && !signal?.aborted
  ) {
    const remainingMs = timeoutMs - (performance.now() - probeStartedAt);
    if (remainingMs >= 1200) {
      const proxyUrl = buildServerUrl(
        `/api/proxy-m3u8?url=${encodeURIComponent(playback.url)}&source=directplay&proxySegments=true`,
      );
      const proxyResult = await probePlaybackMedia(
        { ...playback, url: proxyUrl },
        { timeoutMs: remainingMs, signal },
      );
      if (proxyResult.status === 'ok') {
        mediaResult = { ...proxyResult, viaProxy: true };
      }
    }
  }

  const finalInfo = {
    ...mediaResult,
    line: resolvedItem.activeLine || undefined,
    weight: Number(resolvedItem.weight) || 0,
    episodeCount: getEffectiveEpisodeCount(resolvedItem),
    hasTargetEpisode,
    score: 0,
  };

  if (!finalInfo.aborted && !signal?.aborted) {
    writeCachedProbeEntry(
      resolvedItem,
      resolvedItem.activeLine || '',
      episodeIndex,
      { item: resolvedItem, line: resolvedItem.activeLine || '', info: finalInfo, probedUrl: rawUrl },
      generation,
    );
  }

  return {
    key,
    item: resolvedItem,
    line: resolvedItem.activeLine || '',
    info: finalInfo,
  };
}

function selectProbeOrder(candidates, { maxProbeCount, preferredKey }) {
  const ranked = rankRemoteSources(candidates);
  const selected = [];
  const selectedKeys = new Set();

  const pushCandidate = (candidate) => {
    const key = sourceIdentity(candidate);
    if (!key || selectedKeys.has(key)) return;
    selectedKeys.add(key);
    selected.push(candidate);
  };

  if (preferredKey) {
    const preferred = ranked.find((candidate) => sourceIdentity(candidate) === preferredKey);
    if (preferred) pushCandidate(preferred);
  }

  // Ensure lazy/private sources (Emby/OpenList/TVBox/source-script) aren't
  // dropped past maxProbeCount behind a long tail of equal-weight CMS sources.
  const limit = Math.max(1, Number(maxProbeCount) || 10);
  if (ranked.length > limit) {
    const reservedLazySlots = Math.min(4, Math.max(0, limit - selected.length));
    let lazyAdded = 0;
    for (const candidate of ranked) {
      if (lazyAdded >= reservedLazySlots) break;
      if (isLazyDetailSource(candidate.source)) {
        const prevSize = selected.length;
        pushCandidate(candidate);
        if (selected.length > prevSize) lazyAdded += 1;
      }
    }
  }

  for (const candidate of ranked) {
    if (selected.length >= limit) break;
    pushCandidate(candidate);
  }

  return { ranked, probeQueue: selected };
}

export async function probeRemoteSources(candidates = [], options = {}) {
  const {
    concurrency = 3,
    maxProbeCount = 10,
    targetEpisode = 1,
    preferredKey = '',
    pinPreferred = false,
    signal,
    timeoutMs = 5500,
    fastStart = false,
    fastStartWaitMs = 1800,
    force = false,
    onUpdate,
  } = options || {};

  if (!Array.isArray(candidates) || candidates.length === 0) {
    return { testMap: {}, rankedSources: [], bestSource: null };
  }

  const realCandidates = [];
  const seenKeys = new Set();
  for (const candidate of candidates) {
    const key = sourceIdentity(candidate);
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    realCandidates.push(candidate);
  }

  if (realCandidates.length === 0) {
    return { testMap: {}, rankedSources: [], bestSource: null };
  }

  const episodeIndex = Math.max(0, (Number(targetEpisode) || 1) - 1);
  const { ranked, probeQueue } = selectProbeOrder(realCandidates, { maxProbeCount, preferredKey });
  const workingSources = [...ranked];
  const indexByKey = new Map(workingSources.map((item, idx) => [sourceIdentity(item), idx]));
  const totalCount = probeQueue.length;

  let testMap = {};
  let completedCount = 0;
  const uncachedQueue = [];

  for (const candidate of probeQueue) {
    const key = sourceIdentity(candidate);
    if (!force) {
      const cached = peekCachedProbeEntry(candidate, candidate.activeLine || '', episodeIndex, false);
      if (cached) {
        const idx = indexByKey.get(key);
        if (idx !== undefined) {
          workingSources[idx] = resolveCachedCandidateItem(candidate, cached);
        }
        testMap[key] = {
          ...cached.info,
          weight: Number(workingSources[idx]?.weight ?? candidate.weight) || 0,
          episodeCount: getEffectiveEpisodeCount(workingSources[idx] || candidate),
        };
        completedCount += 1;
        continue;
      }
    }
    testMap[key] = makeBaseProbeInfo({
      status: 'waiting',
      weight: Number(candidate.weight) || 0,
      episodeCount: getEffectiveEpisodeCount(candidate),
    });
    uncachedQueue.push(candidate);
  }

  const emitUpdate = () => {
    testMap = scoreSourceTests(testMap, workingSources);
    const rankedSources = sortSourcesByProbe(workingSources, testMap, { preferredKey, pinPreferred });
    if (!signal?.aborted && typeof onUpdate === 'function') {
      onUpdate({
        testMap: { ...testMap },
        rankedSources,
        completedCount,
        totalCount,
      });
    }
    return rankedSources;
  };

  let rankedSources = emitUpdate();

  if (uncachedQueue.length > 0 && !signal?.aborted) {
    const poolController = new AbortController();
    const onExternalAbort = () => poolController.abort();
    signal?.addEventListener('abort', onExternalAbort, { once: true });

    let fastStartTimer = null;
    let fastStartTriggered = false;

    const hasUsableOk = () => Object.values(testMap).some((info) => {
      if (info?.status !== 'ok') return false;
      if (episodeIndex > 0 && info.hasTargetEpisode === false) return false;
      return true;
    });

    const maybeStartFastTimer = () => {
      if (!fastStart || fastStartTriggered || fastStartTimer !== null) return;
      if (!hasUsableOk()) return;
      const waitMs = Math.max(0, Number(fastStartWaitMs) || 0);
      fastStartTimer = setTimeout(() => {
        fastStartTriggered = true;
        poolController.abort();
      }, waitMs);
    };

    maybeStartFastTimer();

    let cursor = 0;
    const workerCount = Math.max(1, Math.min(Number(concurrency) || 3, uncachedQueue.length));

    const worker = async () => {
      while (cursor < uncachedQueue.length) {
        if (poolController.signal.aborted) break;
        const candidate = uncachedQueue[cursor];
        cursor += 1;
        const key = sourceIdentity(candidate);
        if (!key) continue;

        testMap[key] = {
          ...(testMap[key] || makeBaseProbeInfo({ weight: Number(candidate.weight) || 0 })),
          status: 'testing',
        };
        emitUpdate();

        const result = await probeSourceCandidate(candidate, {
          targetEpisode,
          signal: poolController.signal,
          timeoutMs,
          force,
        });

        if (poolController.signal.aborted && result.info?.aborted) {
          testMap[key] = {
            ...makeBaseProbeInfo({
              status: 'waiting',
              weight: Number(candidate.weight) || 0,
              episodeCount: getEffectiveEpisodeCount(candidate),
            }),
          };
          break;
        }

        const idx = indexByKey.get(key);
        if (idx !== undefined && result.item) {
          workingSources[idx] = result.item;
        }
        testMap[key] = result.info;
        completedCount += 1;
        emitUpdate();
        maybeStartFastTimer();
      }
    };

    try {
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
    } finally {
      if (fastStartTimer !== null) clearTimeout(fastStartTimer);
      signal?.removeEventListener('abort', onExternalAbort);
    }

    // Ensure no probe aborted by fastStart remains stuck in 'testing'.
    for (const [key, info] of Object.entries(testMap)) {
      if (info?.status === 'testing') {
        testMap[key] = { ...info, status: 'waiting' };
      }
    }

    rankedSources = emitUpdate();
  }

  const bestSource = rankedSources.find((src) => {
    const info = testMap[sourceIdentity(src)];
    return info?.status === 'ok' && (episodeIndex === 0 || (info.hasTargetEpisode !== false && Boolean(src?.episodes?.[episodeIndex])));
  })
    || rankedSources.find((src) => testMap[sourceIdentity(src)]?.status === 'ok')
    || rankedSources.find((src) => Boolean(src?.episodes?.[episodeIndex]))
    || rankedSources[0]
    || null;

  return {
    testMap,
    rankedSources,
    bestSource,
  };
}
