import {
  apiFetch,
  getAuthSessionId,
  getServerUrl,
  isConfiguredServerUrl,
  subscribeAuthToken,
} from './api.js';

export const MAX_CACHE_ENTRIES = 180;
export const MAX_CONCURRENT_REQUESTS = 6;

const FAILED_CACHE_TTL_MS = 30000;
const IMAGE_FETCH_TIMEOUT_MS = 15000;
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

function safeGetAuthSessionId() {
  try {
    return getAuthSessionId();
  } catch {
    return '';
  }
}

function createStaleContextError() {
  const error = new Error('Server or auth context changed');
  error.isStaleContext = true;
  return error;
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
  if (!entry || entry.retired) return;
  entry.retired = true;
  if (entry.refCount <= 0) {
    if (!entry.revoked) {
      entry.revoked = true;
      revokeBlobUrl(entry.blobUrl);
    }
    return;
  }
  const list = retiredEntries.get(entry.requestPath) || [];
  list.push(entry);
  retiredEntries.set(entry.requestPath, list);
}

function releaseEntry(entry) {
  if (!entry) return;
  entry.refCount = Math.max(0, entry.refCount - 1);
  if (entry.retired) {
    if (entry.refCount === 0) {
      if (!entry.revoked) {
        entry.revoked = true;
        revokeBlobUrl(entry.blobUrl);
      }
      const list = retiredEntries.get(entry.requestPath);
      if (list) {
        const index = list.indexOf(entry);
        if (index >= 0) list.splice(index, 1);
        if (list.length === 0) retiredEntries.delete(entry.requestPath);
      }
    }
    return;
  }
  if (entry.refCount === 0) {
    evictIfNeeded();
  }
}

function createImageHandle(entry) {
  let released = false;
  return {
    url: entry.blobUrl,
    release() {
      if (released) return;
      released = true;
      releaseEntry(entry);
    },
  };
}

function retireAllCacheEntries({ abortInFlight = true } = {}) {
  failedCache.clear();
  for (const record of inFlight.values()) {
    if (abortInFlight) {
      record.stale = true;
      record.abort?.();
    }
  }
  inFlight.clear();
  for (const [key, entry] of cache.entries()) {
    cache.delete(key);
    addRetiredEntry(entry);
  }
}

function retireStaleServerEntries(currentServer) {
  lastKnownServer = currentServer;
  authEpoch += 1;
  failedCache.clear();
  for (const [key, record] of inFlight.entries()) {
    if (record.server !== currentServer) {
      record.stale = true;
      record.abort?.();
      inFlight.delete(key);
    }
  }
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
    oldestEntry.retired = true;
    if (!oldestEntry.revoked) {
      oldestEntry.revoked = true;
      revokeBlobUrl(oldestEntry.blobUrl);
    }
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

export async function acquireAuthImage(url, options = {}) {
  const server = safeGetServerUrl();
  if (server !== lastKnownServer) {
    retireStaleServerEntries(server);
  }
  const requestPath = extractAuthImagePath(url, server);
  if (!requestPath) {
    throw new Error('Unsupported authenticated image URL');
  }

  const cached = cache.get(requestPath);
  if (cached && cached.server === server && !cached.retired && !cached.revoked) {
    cached.refCount += 1;
    cached.lastUsed = ++lruClock;
    return createImageHandle(cached);
  }

  const failed = failedCache.get(requestPath);
  if (failed) {
    if (Date.now() - failed.failedAt < FAILED_CACHE_TTL_MS) {
      throw new Error(failed.message || 'Image load failed');
    }
    failedCache.delete(requestPath);
  }

  const startedSessionId = safeGetAuthSessionId();
  const timeoutMs = Number(options?.timeoutMs) > 0 ? Number(options.timeoutMs) : IMAGE_FETCH_TIMEOUT_MS;
  let record = inFlight.get(requestPath);
  if (
    !record
    || record.server !== server
    || record.sessionId !== startedSessionId
    || record.epoch !== authEpoch
    || record.stale
    || record.settled
  ) {
    const startedEpoch = authEpoch;
    const startedServer = server;
    let activeController = null;
    record = {
      server: startedServer,
      sessionId: startedSessionId,
      epoch: startedEpoch,
      waiters: 0,
      settled: false,
      stale: false,
      promise: null,
      abort() {
        activeController?.abort();
      },
    };
    record.promise = enqueueFetch(async () => {
      // Re-verify server and auth session AFTER waiting in the queue and BEFORE
      // sending any request so queued tasks never hit or poison a new server/account.
      if (
        record.stale
        || safeGetServerUrl() !== startedServer
        || safeGetAuthSessionId() !== startedSessionId
      ) {
        throw createStaleContextError();
      }

      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      activeController = controller;
      let timedOut = false;
      let timeoutId = null;
      let rejectTimeout = null;
      const timeoutPromise = new Promise((_resolve, reject) => {
        rejectTimeout = reject;
      });
      timeoutPromise.catch(() => {});

      if (timeoutMs > 0) {
        timeoutId = setTimeout(() => {
          timedOut = true;
          controller?.abort();
          rejectTimeout?.(new Error('Image load timeout'));
        }, timeoutMs);
      }

      try {
        const fetchOptions = controller ? { signal: controller.signal } : {};
        const response = await Promise.race([
          apiFetch(requestPath, fetchOptions),
          timeoutPromise,
        ]);
        const blob = await Promise.race([
          response.blob(),
          timeoutPromise,
        ]);
        if (!blob || !blob.size || (blob.type && !blob.type.toLowerCase().startsWith('image/'))) {
          throw new Error('Invalid image response');
        }
        const blobUrl = URL.createObjectURL(blob);
        const entry = {
          requestPath,
          server: startedServer,
          epoch: startedEpoch,
          blobUrl,
          refCount: record.waiters,
          retired: false,
          revoked: false,
          lastUsed: ++lruClock,
        };
        record.settled = true;
        if (
          !record.stale
          && authEpoch === startedEpoch
          && safeGetServerUrl() === startedServer
          && safeGetAuthSessionId() === startedSessionId
        ) {
          const previous = cache.get(requestPath);
          if (previous && previous !== entry) {
            addRetiredEntry(previous);
          }
          cache.set(requestPath, entry);
          failedCache.delete(requestPath);
          evictIfNeeded(requestPath);
        } else {
          addRetiredEntry(entry);
        }
        return entry;
      } catch (error) {
        if (timedOut) {
          throw new Error('Image load timeout');
        }
        if (
          record.stale
          || safeGetServerUrl() !== startedServer
          || safeGetAuthSessionId() !== startedSessionId
        ) {
          throw createStaleContextError();
        }
        throw error;
      } finally {
        if (timeoutId !== null) clearTimeout(timeoutId);
        activeController = null;
      }
    }).catch((error) => {
      if (
        !error?.isStaleContext
        && !record.stale
        && authEpoch === startedEpoch
        && safeGetServerUrl() === startedServer
        && safeGetAuthSessionId() === startedSessionId
      ) {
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

  record.waiters += 1;
  const entry = await record.promise;
  return createImageHandle(entry);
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
        releaseEntry(retired[matchIndex]);
        return;
      }
    }
  }

  const entry = cache.get(requestPath);
  if (!entry) return;
  releaseEntry(entry);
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
    entry.retired = true;
    if (!entry.revoked) {
      entry.revoked = true;
      revokeBlobUrl(entry.blobUrl);
    }
  }
  cache.clear();
  for (const list of retiredEntries.values()) {
    list.forEach((entry) => {
      entry.retired = true;
      if (!entry.revoked) {
        entry.revoked = true;
        revokeBlobUrl(entry.blobUrl);
      }
    });
  }
  retiredEntries.clear();
  for (const record of inFlight.values()) {
    record.stale = true;
    record.abort?.();
  }
  inFlight.clear();
  failedCache.clear();
  lastKnownServer = safeGetServerUrl();
}

subscribeAuthToken((_nextToken, meta = {}) => {
  authEpoch += 1;
  lastKnownServer = safeGetServerUrl();
  retireAllCacheEntries({ abortInFlight: meta?.sessionChanged !== false });
});
