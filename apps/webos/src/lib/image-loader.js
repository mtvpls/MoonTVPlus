import { apiFetch, getServerUrl, isConfiguredServerUrl, subscribeAuthToken } from './api.js';

export const MAX_CACHE_ENTRIES = 180;
export const MAX_CONCURRENT_REQUESTS = 6;

const FAILED_CACHE_TTL_MS = 30000;
const AUTH_IMAGE_PATH_RE = /^\/api\/(?:image-proxy(?:\/|$)|emby\/image\/|proxy\/logo(?:\/|$)|.*(?:image|logo|cover|poster|thumb|pic|photo|avatar))/i;

const cache = new Map();
const retiredEntries = new Map();
const inFlight = new Map();
const failedCache = new Map();
const requestQueue = [];

let activeRequests = 0;
let lruClock = 0;
let authEpoch = 0;
let lastKnownServer = safeGetServerUrl();

function safeGetServerUrl() {
  try {
    return getServerUrl();
  } catch {
    return '';
  }
}

function revokeBlobUrl(blobUrl) {
  if (!blobUrl || typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') return;
  try {
    URL.revokeObjectURL(blobUrl);
  } catch {
    // Ignore revoke failures on already-released object URLs.
  }
}

function extractOrigin(url) {
  if (!url || typeof url !== 'string') return '';
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

function extractPathLoose(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed || /^(?:data:|blob:|\.)/i.test(trimmed)) return '';
  if (/^\/api\//i.test(trimmed)) return trimmed;
  if (/^\/__moontvplus_proxy\/api\//i.test(trimmed)) {
    return trimmed.replace(/^\/__moontvplus_proxy(?=\/)/, '');
  }
  try {
    const parsed = new URL(trimmed, 'http://localhost');
    const cleanPath = parsed.pathname.replace(/^\/__moontvplus_proxy(?=\/)/, '');
    if (!/^\/api\//i.test(cleanPath)) return '';
    return `${cleanPath}${parsed.search}`;
  } catch {
    return '';
  }
}

function extractAuthImagePath(url, server = safeGetServerUrl()) {
  if (!url || typeof url !== 'string' || !server) return '';
  const trimmed = url.trim();
  if (!trimmed || /^(?:data:|blob:|\.)/i.test(trimmed)) return '';
  if (!isConfiguredServerUrl(trimmed, server)) return '';
  try {
    const useServerBase = /^\/api\//i.test(trimmed)
      || typeof window === 'undefined'
      || !/^https?:/i.test(window.location?.protocol || '');
    const base = useServerBase ? server : window.location.href;
    const parsed = new URL(trimmed, base);
    const cleanPath = parsed.pathname.replace(/^\/__moontvplus_proxy(?=\/)/, '');
    if (!AUTH_IMAGE_PATH_RE.test(cleanPath)) return '';
    return `${cleanPath}${parsed.search}`;
  } catch {
    return '';
  }
}

function addRetiredEntry(entry) {
  if (entry.refCount <= 0) {
    revokeBlobUrl(entry.blobUrl);
    return;
  }
  const list = retiredEntries.get(entry.requestPath) || [];
  list.push(entry);
  retiredEntries.set(entry.requestPath, list);
}

function retireStaleServerEntries(currentServer) {
  lastKnownServer = currentServer;
  failedCache.clear();
  inFlight.clear();
  for (const [key, entry] of cache.entries()) {
    if (entry.server !== currentServer) {
      cache.delete(key);
      addRetiredEntry(entry);
    }
  }
}

function evictIfNeeded(protectedKey = '') {
  while (cache.size > MAX_CACHE_ENTRIES) {
    let oldestKey = '';
    let oldestEntry = null;
    for (const [key, entry] of cache.entries()) {
      if (key === protectedKey || entry.refCount > 0) continue;
      if (!oldestEntry || entry.lastUsed < oldestEntry.lastUsed) {
        oldestKey = key;
        oldestEntry = entry;
      }
    }
    if (!oldestEntry) break;
    cache.delete(oldestKey);
    revokeBlobUrl(oldestEntry.blobUrl);
  }
}

function enqueueFetch(task) {
  return new Promise((resolve, reject) => {
    const run = () => {
      activeRequests += 1;
      Promise.resolve()
        .then(task)
        .then(resolve, reject)
        .finally(() => {
          activeRequests -= 1;
          const next = requestQueue.shift();
          if (next) next();
        });
    };
    if (activeRequests < MAX_CONCURRENT_REQUESTS) {
      run();
    } else {
      requestQueue.push(run);
    }
  });
}

export function isAuthImageUrl(url, server = safeGetServerUrl()) {
  return Boolean(extractAuthImagePath(url, server));
}

export function clearFailedImageCache() {
  failedCache.clear();
}

export function peekCachedAuthImage(url, server = safeGetServerUrl()) {
  if (server !== lastKnownServer) {
    retireStaleServerEntries(server);
  }
  const requestPath = extractAuthImagePath(url, server);
  if (!requestPath) return '';
  const entry = cache.get(requestPath);
  if (entry && entry.server === server) {
    entry.lastUsed = ++lruClock;
    return entry.blobUrl;
  }
  return '';
}

export async function acquireAuthImage(url) {
  const server = safeGetServerUrl();
  if (server !== lastKnownServer) {
    retireStaleServerEntries(server);
  }
  const requestPath = extractAuthImagePath(url, server);
  if (!requestPath) {
    throw new Error('Unsupported authenticated image URL');
  }

  const cached = cache.get(requestPath);
  if (cached && cached.server === server) {
    cached.refCount += 1;
    cached.lastUsed = ++lruClock;
    return cached.blobUrl;
  }

  const failed = failedCache.get(requestPath);
  if (failed) {
    if (Date.now() - failed.failedAt < FAILED_CACHE_TTL_MS) {
      throw new Error(failed.message || 'Image load failed');
    }
    failedCache.delete(requestPath);
  }

  let record = inFlight.get(requestPath);
  if (!record || record.server !== server) {
    const startedEpoch = authEpoch;
    const startedServer = server;
    record = { server: startedServer, waiters: 0, settled: false, promise: null };
    record.promise = enqueueFetch(async () => {
      const response = await apiFetch(requestPath);
      const blob = await response.blob();
      if (!blob || !blob.size || (blob.type && !blob.type.toLowerCase().startsWith('image/'))) {
        throw new Error('Invalid image response');
      }
      const blobUrl = URL.createObjectURL(blob);
      const entry = {
        requestPath,
        server: startedServer,
        blobUrl,
        refCount: record.waiters,
        lastUsed: ++lruClock,
      };
      record.settled = true;
      if (safeGetServerUrl() === startedServer) {
        cache.set(requestPath, entry);
        failedCache.delete(requestPath);
        evictIfNeeded(requestPath);
      } else {
        addRetiredEntry(entry);
      }
      return entry;
    }).catch((error) => {
      if (authEpoch === startedEpoch && safeGetServerUrl() === startedServer) {
        failedCache.set(requestPath, {
          failedAt: Date.now(),
          message: error instanceof Error ? error.message : 'Image load failed',
        });
      }
      throw error;
    }).finally(() => {
      if (inFlight.get(requestPath) === record) {
        inFlight.delete(requestPath);
      }
    });
    inFlight.set(requestPath, record);
  }

  const joinedAfterSettled = record.settled;
  if (!joinedAfterSettled) {
    record.waiters += 1;
  }
  const entry = await record.promise;
  if (joinedAfterSettled) {
    entry.refCount += 1;
    entry.lastUsed = ++lruClock;
    evictIfNeeded(requestPath);
  }
  return entry.blobUrl;
}

export function releaseAuthImage(url) {
  if (!url || typeof url !== 'string') return;
  const requestPath = extractPathLoose(url);
  if (!requestPath) return;

  const retired = retiredEntries.get(requestPath);
  if (retired && retired.length > 0) {
    const urlOrigin = extractOrigin(url);
    const activeEntry = cache.get(requestPath);
    const matchesActive = activeEntry
      && activeEntry.refCount > 0
      && (!urlOrigin || extractOrigin(activeEntry.server) === urlOrigin);
    if (!matchesActive) {
      const matchIndex = retired.findIndex((item) => !urlOrigin || extractOrigin(item.server) === urlOrigin);
      if (matchIndex >= 0) {
        const item = retired[matchIndex];
        item.refCount = Math.max(0, item.refCount - 1);
        if (item.refCount === 0) {
          revokeBlobUrl(item.blobUrl);
          retired.splice(matchIndex, 1);
          if (retired.length === 0) retiredEntries.delete(requestPath);
        }
        return;
      }
    }
  }

  const entry = cache.get(requestPath);
  if (!entry) return;
  entry.refCount = Math.max(0, entry.refCount - 1);
  if (entry.refCount === 0) {
    evictIfNeeded();
  }
}

export function getImageCacheStats() {
  let activeCount = 0;
  for (const entry of cache.values()) {
    if (entry.refCount > 0) activeCount += 1;
  }
  return {
    size: cache.size,
    activeCount,
    inFlightCount: inFlight.size,
    failedCount: failedCache.size,
    queuedCount: requestQueue.length,
    activeRequests,
  };
}

export function resetImageLoaderCache() {
  for (const entry of cache.values()) {
    revokeBlobUrl(entry.blobUrl);
  }
  cache.clear();
  for (const list of retiredEntries.values()) {
    list.forEach((entry) => revokeBlobUrl(entry.blobUrl));
  }
  retiredEntries.clear();
  inFlight.clear();
  failedCache.clear();
  lastKnownServer = safeGetServerUrl();
}

subscribeAuthToken(() => {
  authEpoch += 1;
  clearFailedImageCache();
  const currentServer = safeGetServerUrl();
  if (currentServer !== lastKnownServer) {
    retireStaleServerEntries(currentServer);
  }
});
