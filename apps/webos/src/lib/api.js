const SERVER_KEY = 'moontvplus.webos.server';
const TOKEN_KEY = 'moontvplus.webos.token';
const LOGOUT_TIMEOUT_MS = 4000;
const SEARCH_CACHE_TTL_MS = 60000;
const SEARCH_CACHE_MAX = 24;
const TVBOX_BRIDGE_CACHE_TTL_MS = 15000;
const TVBOX_BRIDGE_CACHE_MAX = 200;
const TVBOX_BRIDGE_PROBE_BATCH_SIZE = 50;

const refreshRequests = new Map();
const authTokenListeners = new Set();
let authSessionEpoch = 0;
let authSessionReason = 'init';
let loginGeneration = 0;
let activeLoginEndpoint = '';
const searchResultCache = new Map();
const searchInFlight = new Map();
const searchKeywordSeq = new Map();
let searchRequestCounter = 0;
let searchCacheGeneration = 0;
const tvboxBridgePlaybackCache = new Map();
const tvboxBridgeInFlight = new Map();
let tvboxBridgeCacheGeneration = 0;

export function clearSearchResultCache() {
  searchCacheGeneration += 1;
  searchResultCache.clear();
  searchInFlight.clear();
  searchKeywordSeq.clear();
}

function clearTVBoxBridgePlaybackCache() {
  tvboxBridgeCacheGeneration += 1;
  tvboxBridgePlaybackCache.clear();
  tvboxBridgeInFlight.clear();
}

function notifyAuthTokenListeners(token, meta = {}) {
  authTokenListeners.forEach((listener) => {
    try {
      listener(token, meta);
    } catch {
      // Listener errors should not break token persistence.
    }
  });
}

export function subscribeAuthToken(listener) {
  if (typeof listener !== 'function') return () => {};
  authTokenListeners.add(listener);
  return () => {
    authTokenListeners.delete(listener);
  };
}

function normalizeAuthSessionReason(reason = 'init') {
  if (reason === 'server-change') return 'server';
  return String(reason || 'init');
}

export function getAuthSessionId() {
  return String(authSessionEpoch);
}

export function getAuthSessionReason() {
  return authSessionReason;
}

export function getServerUrl() {
  return localStorage.getItem(SERVER_KEY) || '';
}

export function setServerUrl(value) {
  const normalized = String(value || '').trim().replace(/\/+$/, '');
  const previous = localStorage.getItem(SERVER_KEY) || '';
  const serverChanged = previous !== normalized;
  if (normalized) localStorage.setItem(SERVER_KEY, normalized);
  else localStorage.removeItem(SERVER_KEY);
  if (serverChanged || (activeLoginEndpoint && normalized !== activeLoginEndpoint)) {
    loginGeneration += 1;
    activeLoginEndpoint = '';
  }
  if (serverChanged) {
    authSessionEpoch += 1;
    authSessionReason = 'server';
    clearSearchResultCache();
    clearTVBoxBridgePlaybackCache();
  }
  if (previous && serverChanged) {
    const hadToken = Boolean(getToken());
    if (hadToken) {
      setToken('', { preserveSession: true, sessionChanged: true, reason: 'server-change' });
    } else {
      notifyAuthTokenListeners('', { reason: 'server-change', sessionChanged: true });
    }
  } else if (serverChanged) {
    notifyAuthTokenListeners(getToken(), { reason: 'server-change', sessionChanged: true });
  }
  return normalized;
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(value, options = {}) {
  const normalized = value ? String(value) : '';
  const previous = localStorage.getItem(TOKEN_KEY) || '';
  const changed = previous !== normalized;
  const forceNewSession = Boolean(options?.forceNewSession);
  const preserveSession = Boolean(options?.preserveSession);
  const reason = options?.reason || (normalized ? 'set-token' : 'clear-token');
  if (normalized) localStorage.setItem(TOKEN_KEY, normalized);
  else localStorage.removeItem(TOKEN_KEY);
  const shouldBumpEpoch = (changed || forceNewSession) && !preserveSession;
  if (shouldBumpEpoch) {
    authSessionEpoch += 1;
    authSessionReason = normalizeAuthSessionReason(reason);
  }
  const sessionChanged = typeof options?.sessionChanged === 'boolean'
    ? options.sessionChanged
    : shouldBumpEpoch;
  if (changed || sessionChanged) {
    clearSearchResultCache();
    clearTVBoxBridgePlaybackCache();
  }
  if (changed || forceNewSession) {
    notifyAuthTokenListeners(normalized, { reason, sessionChanged });
  }
}

function createAbortError(message = '请求已取消') {
  return Object.assign(new Error(message), { name: 'AbortError' });
}

function createLoginStaleError() {
  return Object.assign(new Error('登录已取消或服务器已切换'), { code: 'LOGIN_STALE' });
}

function awaitWithAbortSignal(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(createAbortError());
  return new Promise((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      reject(createAbortError());
    };
    const cleanup = () => {
      signal.removeEventListener('abort', onAbort);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(promise).then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      },
    );
  });
}

function normalizeNetworkError(error) {
  if (error?.name === 'AbortError') return new Error('连接超时');
  if (error instanceof TypeError || /failed to fetch|networkerror/i.test(error?.message || '')) {
    return new Error('网络请求被拦截：请检查网络或服务器是否允许 webOS 客户端跨域访问');
  }
  return error instanceof Error ? error : new Error('网络请求失败');
}

export function isLocalDevPreview() {
  return typeof window !== 'undefined'
    && Boolean(import.meta.env?.DEV)
    && /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
}

function normalizeServerOrigin(value = '') {
  const trimmed = String(value || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return trimmed;
  }
}

function getDevProxyTarget() {
  const raw = typeof __WEBOS_DEV_PROXY_TARGET__ !== 'undefined' ? __WEBOS_DEV_PROXY_TARGET__ : '';
  return normalizeServerOrigin(raw);
}

function shouldUseDevProxy(server) {
  if (!isLocalDevPreview()) return false;
  const proxyTarget = getDevProxyTarget();
  const normalizedServer = normalizeServerOrigin(server);
  return Boolean(proxyTarget && normalizedServer && normalizedServer === proxyTarget);
}

function requestUrl(server, path) {
  const base = String(server || '').trim().replace(/\/+$/, '');
  return shouldUseDevProxy(base) ? `/__moontvplus_proxy${path}` : `${base}${path}`;
}

function normalizeUserAgent(value) {
  return String(value || '').trim();
}

export function isConfiguredServerUrl(value, server = getServerUrl()) {
  if (!value || typeof value !== 'string' || !server) return false;
  const trimmed = value.trim();
  if (!trimmed || /^(?:data:|blob:|\.)/i.test(trimmed)) return false;
  try {
    const useServerBase = /^\/api\//i.test(trimmed)
      || typeof window === 'undefined'
      || !/^https?:/i.test(window.location?.protocol || '');
    const base = useServerBase ? server : window.location.href;
    const target = new URL(trimmed, base);
    if (isLocalDevPreview() && typeof window !== 'undefined' && target.origin === window.location.origin && target.pathname.startsWith('/__moontvplus_proxy/')) {
      return shouldUseDevProxy(server);
    }
    const configured = new URL(server);
    if (target.origin === configured.origin) {
      return /^(?:https?:|\/api\/)/i.test(trimmed);
    }
    return target.hostname === configured.hostname
      && target.port === configured.port
      && /^\/api\//i.test(target.pathname);
  } catch {
    return false;
  }
}

export function normalizeServerMediaUrl(value, server = getServerUrl()) {
  if (!value || typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (!server) return trimmed;
  try {
    const base = typeof window !== 'undefined' && /^https?:/i.test(window.location.protocol)
      ? window.location.href
      : server;
    const target = new URL(trimmed, base);
    const configured = new URL(server);
    const isProxyPath = /^\/api\/(?:proxy(?:-m3u8|\/)|emby\/|openlist\/|xiaoya\/|netdisk\/|source-script\/|tvbox-bridge\/|image-proxy)/i.test(target.pathname);
    const matchesConfiguredHost = target.hostname === configured.hostname && target.port === configured.port;
    const matchesProxyPort = /^\/api\/proxy(?:\/|-m3u8|$)/i.test(target.pathname)
      && Boolean(configured.port)
      && target.port === configured.port;

    if (shouldUseDevProxy(server)) {
      if (target.origin === configured.origin || (matchesConfiguredHost && isProxyPath) || matchesProxyPort) {
        return buildServerUrl(`${target.pathname}${target.search}`, server);
      }
      return target.href;
    }

    // Production webOS (file://): fix protocol mismatches generated by server-side
    // M3U8 rewriters (e.g. /api/proxy-m3u8 emitting https:// on a LAN http:// server,
    // or /api/proxy/m3u8 emitting http:// when file:// omits the Referer header).
    if ((matchesConfiguredHost || matchesProxyPort) && isProxyPath && target.origin !== configured.origin) {
      return `${configured.origin}${target.pathname}${target.search}`;
    }
    return target.href;
  } catch {
    return trimmed;
  }
}

/**
 * Build a server-relative URL for media endpoints that are consumed by the
 * video element instead of apiFetch. In the Vite preview this keeps the
 * request on the same origin and lets the dev proxy forward it to MoonTVPlus.
 */
export const DIRECT_VIDEO_EXTENSION_RE = /\.(?:mp4|m4v|mkv|webm|mov|avi|flv|ogv|ogg)(?:\?|$)/i;

export function normalizeHlsRequestUrl(value) {
  return normalizeServerMediaUrl(value);
}

export function isHlsPlaybackUrl(value) {
  if (!value) return false;
  try {
    const base = typeof window !== 'undefined' && /^https?:/i.test(window.location.protocol)
      ? window.location.href
      : (getServerUrl() || 'https://localhost/');
    const parsed = new URL(value, base);
    const path = parsed.pathname.toLowerCase().replace(/^\/__moontvplus_proxy(?=\/)/, '');
    if (/\.m3u8?$|^\/api\/(?:proxy-m3u8|proxy\/m3u8|proxy\/vod\/m3u8)$|\/m3u8$/.test(path)) {
      return true;
    }
    if (DIRECT_VIDEO_EXTENSION_RE.test(path)) return false;
    return /\.m3u8?(?:\?|$|&)/i.test(parsed.search);
  } catch {
    return /\.m3u8?(?:\?|$)|\/api\/(?:proxy-m3u8|proxy\/m3u8|proxy\/vod\/m3u8)(?:\?|$)|\/m3u8(?:\?|$)/i.test(value);
  }
}

export function buildServerUrl(path, server = getServerUrl()) {
  if (!server) return path;
  return requestUrl(server, path);
}

export async function login({ server = getServerUrl(), username = '', password = '' } = {}) {
  const endpoint = String(server || '').trim().replace(/\/+$/, '');
  if (!endpoint) throw new Error('请先填写服务器地址');
  const myGen = ++loginGeneration;
  activeLoginEndpoint = endpoint;
  try {
    let response;
    try {
      response = await fetch(requestUrl(endpoint, '/api/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ username: String(username || '').trim(), password: String(password ?? '') }),
      });
    } catch (error) {
      if (myGen !== loginGeneration) throw createLoginStaleError();
      throw normalizeNetworkError(error);
    }
    const data = await response.json().catch(() => ({}));
    if (myGen !== loginGeneration) throw createLoginStaleError();
    if (!response.ok || data.ok === false) throw new Error(data.error || `登录失败（${response.status}）`);
    const token = typeof data?.token === 'string' ? data.token.trim() : '';
    if (!token) {
      throw new Error('登录响应缺少访问令牌，请检查服务器地址');
    }
    if (myGen !== loginGeneration) throw createLoginStaleError();
    activeLoginEndpoint = '';
    setServerUrl(endpoint);
    setToken(token, { forceNewSession: true, reason: 'login' });
    return { ...data, token };
  } finally {
    if (myGen === loginGeneration) {
      activeLoginEndpoint = '';
    }
  }
}

export async function refreshAuthToken(expectedContext = {}) {
  return refreshToken(expectedContext);
}

async function refreshToken(expectedContext = {}) {
  const currentServer = getServerUrl();
  const currentSessionId = getAuthSessionId();
  const currentToken = getToken();
  const server = expectedContext?.server !== undefined ? expectedContext.server : currentServer;
  const sessionId = expectedContext?.sessionId !== undefined ? String(expectedContext.sessionId) : currentSessionId;
  if (!server || !currentServer || currentServer !== server || currentSessionId !== sessionId || !currentToken) {
    return false;
  }

  const refreshKey = `${server}|${sessionId}`;
  const existing = refreshRequests.get(refreshKey);
  if (existing) return existing;

  const requestToken = currentToken;
  const isSameSession = () => getServerUrl() === server && getAuthSessionId() === sessionId;

  const promise = (async () => {
    try {
      const headers = new Headers({ Authorization: `Bearer ${requestToken}` });
      const response = await fetch(requestUrl(server, '/api/auth/refresh'), {
        method: 'POST',
        headers,
        credentials: 'include',
      });
      const data = await response.json().catch(() => ({}));
      const nextToken = typeof data?.token === 'string' ? data.token.trim() : '';
      if (!response.ok || !nextToken) {
        if (isSameSession() && getToken() === requestToken) {
          setToken('', { reason: 'refresh-failed' });
        }
        return false;
      }
      if (!isSameSession() || !getToken()) {
        return false;
      }
      setToken(nextToken, { preserveSession: true, reason: 'refresh' });
      return true;
    } catch {
      if (isSameSession() && getToken() === requestToken) {
        setToken('', { reason: 'refresh-failed' });
      }
      return false;
    } finally {
      if (refreshRequests.get(refreshKey) === promise) {
        refreshRequests.delete(refreshKey);
      }
    }
  })();

  refreshRequests.set(refreshKey, promise);
  return promise;
}

export async function logout() {
  const server = getServerUrl();
  const token = getToken();
  loginGeneration += 1;
  activeLoginEndpoint = '';
  // Snapshot server/token and clear local credentials immediately before any
  // network await so a subsequent login to another server/account is never wiped.
  if (token) {
    setToken('', { reason: 'logout' });
  } else {
    authSessionEpoch += 1;
    authSessionReason = 'logout';
  }
  if (!server) return;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), LOGOUT_TIMEOUT_MS) : null;
  try {
    const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
    await fetch(requestUrl(server, '/api/logout'), {
      method: 'POST',
      headers,
      credentials: 'include',
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch {
    // 本地凭据已清除，服务器不可达或超时不应阻塞退出，且不再次改动新会话状态。
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

async function responseError(response) {
  const data = await response.json().catch(() => ({}));
  const message = data.error || data.message || `请求失败（${response.status}）`;
  return new Error(message);
}

export async function apiFetch(path, options = {}) {
  const startedServer = getServerUrl();
  if (!startedServer) throw new Error('尚未配置服务器');
  const startedSessionId = getAuthSessionId();
  const startedToken = getToken();
  const headers = new Headers(options.headers || {});
  if (startedToken) headers.set('Authorization', `Bearer ${startedToken}`);
  let response;
  try {
    response = await fetch(requestUrl(startedServer, path), { ...options, headers });
  } catch (error) {
    if (options?.signal?.aborted && error?.name === 'AbortError') {
      throw error;
    }
    throw normalizeNetworkError(error);
  }
  if (response.status === 401) {
    const canRefresh = !/\/api\/(?:login|auth\/refresh|logout)(?:\?|$)/i.test(path);
    const isSameSession = () => getServerUrl() === startedServer && getAuthSessionId() === startedSessionId;
    if (options?.signal?.aborted) {
      throw createAbortError();
    }
    if (!canRefresh || !isSameSession()) {
      throw await responseError(response);
    }

    const currentToken = getToken();
    const hasNewerToken = Boolean(currentToken && currentToken !== startedToken);
    let attemptedToken = startedToken;
    let shouldRetry = hasNewerToken;
    if (!shouldRetry && startedToken) {
      shouldRetry = await awaitWithAbortSignal(
        refreshToken({
          server: startedServer,
          sessionId: startedSessionId,
          token: startedToken,
        }),
        options?.signal,
      );
    }

    if (options?.signal?.aborted) {
      throw createAbortError();
    }

    if (shouldRetry && isSameSession()) {
      const refreshedToken = getToken();
      if (refreshedToken) {
        const retryHeaders = new Headers(options.headers || {});
        attemptedToken = refreshedToken;
        retryHeaders.set('Authorization', `Bearer ${refreshedToken}`);
        try {
          response = await fetch(requestUrl(startedServer, path), { ...options, headers: retryHeaders });
        } catch (error) {
          if (options?.signal?.aborted && error?.name === 'AbortError') {
            throw error;
          }
          throw normalizeNetworkError(error);
        }
      }
    }

    if (response.status === 401) {
      if (isSameSession() && attemptedToken && getToken() === attemptedToken) {
        setToken('', { reason: 'unauthorized' });
      }
      throw await responseError(response);
    }
  }
  if (!response.ok) throw await responseError(response);
  return response;
}

export async function probeServer(url = getServerUrl()) {
  const server = url.trim().replace(/\/$/, '');
  if (!server) throw new Error('请先填写服务器地址');
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  const startedAt = performance.now();
  try {
    const headers = new Headers();
    const token = server === getServerUrl() ? getToken() : '';
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const response = await fetch(requestUrl(server, '/api/server-config'), { headers, cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error(`服务器返回 ${response.status}`);
    const data = await response.json();
    return {
      siteName: data.SiteName || 'MoonTVPlus',
      version: data.Version || 'unknown',
      latency: Math.max(1, Math.round(performance.now() - startedAt)),
    };
  } catch (error) {
    throw normalizeNetworkError(error);
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function loadLiveSources() {
  if (!getServerUrl()) return [];
  const response = await apiFetch('/api/live/sources');
  const data = await response.json();
  const sources = data.data || data.sources || [];
  return (Array.isArray(sources) ? sources : []).map((source) => ({
    ...source,
    userAgent: normalizeUserAgent(source.userAgent || source.user_agent || source.ua || source['User-Agent'] || source['user-agent']),
  }));
}

export async function loadLiveChannels(source) {
  if (!source || !getServerUrl()) return [];
  const response = await apiFetch(`/api/live/channels?source=${encodeURIComponent(source)}`);
  const data = await response.json();
  const colors = ['#f13a3a', '#24a5e8', '#f4b22f', '#ff9f1c', '#9b7bff', '#29c47a'];
  return (Array.isArray(data.data) ? data.data : []).map((channel, index) => ({
    ...channel,
    source,
    logo: channel.logo ? toImageUrl(channel.logo) : '',
    userAgent: normalizeUserAgent(channel.userAgent || channel.user_agent || channel.ua || channel['User-Agent'] || channel['user-agent']),
    title: channel.name || channel.id || '未命名频道',
    subtitle: channel.group || '直播',
    accent: colors[index % colors.length],
  }));
}

function toAbsoluteMediaUrl(value, server = getServerUrl()) {
  if (!value || typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  // Under webOS file://, protocol-relative URLs (//cdn.example.com/...) resolve
  // to file://cdn.example.com/... and fail immediately.
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (/^(https?:|data:|blob:)/i.test(trimmed)) return trimmed;
  if (!server) return trimmed;
  return `${server}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

function isBangumiImageHost(hostname = '') {
  const host = String(hostname || '').toLowerCase();
  return host === 'lain.bgm.tv'
    || host === 'r.bgm.tv'
    || host === 'bgm.tv'
    || host === 'bangumi.tv'
    || host === 'bangumi.lol'
    || host.endsWith('.bgm.tv')
    || host.endsWith('.bangumi.tv')
    || host.endsWith('.bangumi.lol');
}

export function buildImageProxyUrl(value, server = getServerUrl()) {
  if (!value || typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || /^(?:data:|blob:|\.?\/logo\.png)/i.test(trimmed)) return trimmed;
  const absolute = toAbsoluteMediaUrl(trimmed, server);
  if (!absolute || !server || /^data:|^blob:/i.test(absolute)) return absolute;
  if (/\/api\/image-proxy(?:\?|$)/i.test(absolute)) return normalizeServerMediaUrl(absolute, server);
  try {
    const parsed = new URL(absolute, server);
    const cleanPath = parsed.pathname.replace(/^\/__moontvplus_proxy(?=\/)/, '');
    if (isConfiguredServerUrl(absolute, server) && /^\/api\//i.test(cleanPath)) {
      return normalizeServerMediaUrl(absolute, server);
    }
    const hostname = parsed.hostname.toLowerCase();
    const suffix = isBangumiImageHost(hostname) ? '&source=bangumi' : '';
    return buildServerUrl(`/api/image-proxy?url=${encodeURIComponent(absolute)}${suffix}`, server);
  } catch {
    return absolute;
  }
}

export function toImageUrl(value, server = getServerUrl()) {
  if (!value || typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || /^(?:data:|blob:|\.?\/logo\.png)/i.test(trimmed)) return trimmed;
  const absolute = toAbsoluteMediaUrl(trimmed, server);
  if (!absolute || !server || /^data:|^blob:/i.test(absolute)) return absolute;
  if (/\/api\/image-proxy(?:\?|$)/i.test(absolute)) return normalizeServerMediaUrl(absolute, server);
  let hostname = '';
  try {
    hostname = new URL(absolute).hostname.toLowerCase();
  } catch {
    return absolute;
  }
  const isDouban = hostname === 'doubanio.com' || hostname.endsWith('.doubanio.com');
  if (isDouban || isBangumiImageHost(hostname)) {
    return buildImageProxyUrl(absolute, server);
  }
  return normalizeServerMediaUrl(absolute, server);
}

export function isTVBoxBridgeSource(value) {
  const raw = typeof value === 'object' && value !== null ? value.source : value;
  return /^tvbox:/i.test(String(raw || '').trim());
}

export function isLazyDetailSource(value = '') {
  const raw = typeof value === 'object' && value !== null ? value.source : value;
  const normalized = String(raw || '').trim().toLowerCase();
  if (!normalized) return false;
  return normalized === 'emby'
    || normalized.startsWith('emby_')
    || normalized === 'openlist'
    || normalized.startsWith('openlist_')
    || normalized === 'xiaoya'
    || normalized.startsWith('tvbox:')
    || normalized.startsWith('script:')
    || normalized.startsWith('source-script')
    || normalized.startsWith('netdisk-')
    || normalized === 'quark-temp';
}

export function parseTVBoxBridgePlayUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed, getServerUrl() || 'http://localhost');
    const cleanPath = parsed.pathname.replace(/^\/__moontvplus_proxy(?=\/)/, '');
    if (!/^\/api\/tvbox-bridge\/play$/i.test(cleanPath)) return null;
    const siteKey = parsed.searchParams.get('key');
    const id = parsed.searchParams.get('id');
    if (!siteKey || !id) return null;
    return { siteKey, flag: parsed.searchParams.get('flag') || '', id };
  } catch {
    return null;
  }
}

function isTVBoxBridgeSpecialUrl(url) {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim(), getServerUrl() || 'http://localhost');
    return parsed.searchParams.get('special') === '1';
  } catch {
    return false;
  }
}

function tvboxBridgeCacheKey(parsed, special = false) {
  if (!parsed?.siteKey || !parsed?.id) return '';
  return JSON.stringify([parsed.siteKey, parsed.flag || '', parsed.id, Boolean(special)]);
}

function pruneTVBoxBridgePlaybackCache() {
  const now = Date.now();
  for (const [key, entry] of tvboxBridgePlaybackCache.entries()) {
    if (!entry || entry.expiresAt <= now || tvboxBridgePlaybackCache.size > TVBOX_BRIDGE_CACHE_MAX) {
      tvboxBridgePlaybackCache.delete(key);
    }
  }
}

function getCachedTVBoxBridgePlayback(key) {
  if (!key) return null;
  const entry = tvboxBridgePlaybackCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    tvboxBridgePlaybackCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCachedTVBoxBridgePlayback(key, value, generation = tvboxBridgeCacheGeneration) {
  if (!key || !value || generation !== tvboxBridgeCacheGeneration) return;
  tvboxBridgePlaybackCache.delete(key);
  tvboxBridgePlaybackCache.set(key, {
    value,
    expiresAt: Date.now() + TVBOX_BRIDGE_CACHE_TTL_MS,
  });
  pruneTVBoxBridgePlaybackCache();
}

export function getSourceLines(item) {
  if (!Array.isArray(item?.lines)) return [];
  const normalized = [];
  for (const line of item.lines) {
    if (!line || typeof line !== 'object') continue;
    const name = String(line.name || '').trim();
    if (!name || !Array.isArray(line.episodes)) continue;
    const rawTitles = Array.isArray(line.episodes_titles) ? line.episodes_titles : [];
    const episodes = [];
    const episodes_titles = [];
    for (let i = 0; i < line.episodes.length; i += 1) {
      const absUrl = toAbsoluteMediaUrl(line.episodes[i]);
      if (!absUrl) continue;
      episodes.push(absUrl);
      episodes_titles.push(rawTitles[i] != null ? String(rawTitles[i]) : '');
    }
    if (episodes.length === 0) continue;
    normalized.push({ name, episodes, episodes_titles });
  }
  return normalized;
}

export function applySourceLine(item, lineName) {
  if (!item) return item;
  const lines = getSourceLines(item);
  const target = String(lineName || '').trim();
  if (!lines.length || !target) return item;
  const matched = lines.find((line) => line.name === target || line.name === lineName);
  if (!matched) return item;
  return {
    ...item,
    lines,
    activeLine: matched.name,
    episodes: matched.episodes,
    episodes_titles: matched.episodes_titles,
  };
}

export function sourceIdentity(item = {}) {
  const source = String(item?.source || '').trim();
  if (!source) return '';
  return `${source}:${String(item?.remoteId ?? item?.id ?? '').trim()}`;
}

function parseEpisodeCountFromRemarks(remarks = '') {
  const text = String(remarks || '').trim();
  if (!text) return 0;
  let max = 0;
  const pattern = /(\d{1,4})\s*(?:集|话|期)/g;
  let matched;
  while ((matched = pattern.exec(text)) !== null) {
    const count = Number(matched[1]);
    if (count > max && count < 10000) max = count;
  }
  return max;
}

function extractYear4(item = {}) {
  const raw = String(item?.year || '').trim();
  if (!raw) return '';
  if (/^\d{4}$/.test(raw)) return raw;
  const match = raw.match(/\b((?:19|20)\d{2})\b/);
  return match ? match[1] : '';
}

function effectiveEpisodeCount(item = {}) {
  const lines = getSourceLines(item);
  const maxLineEpisodes = lines.reduce((max, line) => Math.max(max, line.episodes.length), 0);
  return Math.max(
    Array.isArray(item?.episodes) ? item.episodes.length : 0,
    Number(item?.total_episodes) || 0,
    Number(item?.vod_total) || 0,
    maxLineEpisodes,
    parseEpisodeCountFromRemarks(item?.vod_remarks),
  );
}

export function mapSearchResult(item = {}) {
  const source = String(item.source || '').trim();
  const sourceId = String(item.id ?? item.vod_id ?? '');
  const lines = getSourceLines(item);
  const rawEpisodes = Array.isArray(item.episodes)
    ? item.episodes.map((url) => toAbsoluteMediaUrl(url)).filter(Boolean)
    : [];
  const rawEpisodeTitles = Array.isArray(item.episodes_titles)
    ? item.episodes_titles.map((entry) => (entry != null ? String(entry) : ''))
    : [];
  const requestedLine = String(item.activeLine || '').trim();
  const activeLineObj = (requestedLine && lines.find((line) => line.name === requestedLine)) || lines[0] || null;
  const activeLine = activeLineObj?.name || requestedLine || '';
  const episodes = rawEpisodes.length > 0 ? rawEpisodes : (activeLineObj ? activeLineObj.episodes : []);
  const episodes_titles = rawEpisodes.length > 0
    ? rawEpisodeTitles
    : (activeLineObj ? activeLineObj.episodes_titles : rawEpisodeTitles);
  const maxLineEpisodes = lines.reduce((max, line) => Math.max(max, line.episodes.length), 0);
  const total = Math.max(
    Number(item.vod_total) || 0,
    episodes.length,
    maxLineEpisodes,
    parseEpisodeCountFromRemarks(item.vod_remarks),
  );
  const typeNameText = String(item.type_name || '').trim().toLowerCase();
  const classText = String(item.class || '').trim().toLowerCase();
  const kindText = `${typeNameText} ${classText}`.trim();
  const explicitKind = ['movie', 'series', 'anime', 'variety'].includes(item.kind) ? item.kind : '';
  const hasEpisodeTitleMarkers = episodes_titles.some((text) => /第\d+集|第\d+话|第\d+期|EP?\d+/i.test(text));
  const looksMovieLabel = /电影|movie|\bfilm\b/.test(kindText)
    || ([typeNameText, classText].some((label) => label.endsWith('片') && !label.includes('动漫')));
  const kind = explicitKind || (/动漫|动画|番剧|卡通|anime|animation/.test(kindText)
    ? 'anime'
    : /综艺|娱乐|真人秀|variety|show/.test(kindText)
      ? 'variety'
      : looksMovieLabel
        ? 'movie'
        : (/电视剧|剧集|连续剧|series|drama|剧|\btv\b/.test(kindText) || hasEpisodeTitleMarkers)
          ? 'series'
          : total <= 1 ? 'movie' : 'series');
  const kindKnown = Boolean(
    explicitKind
    || looksMovieLabel
    || /动漫|动画|番剧|卡通|anime|animation|综艺|娱乐|真人秀|variety|show|电视剧|剧集|连续剧|series|drama|剧|\btv\b/.test(kindText)
    || hasEpisodeTitleMarkers
    || total > 1
    || episodes.length === 1,
  );
  const episodeUnit = kind === 'variety' ? '期' : '集';
  const meta = [item.year, item.type_name || item.class, total > 1 ? `${total}${episodeUnit}` : kind === 'movie' && kindKnown ? '电影' : ''].filter(Boolean).join(' · ');
  const description = item.desc || item.vod_remarks || '来自订阅源的内容';
  const poster = toImageUrl(item.poster || item.vod_pic);
  return {
    ...item,
    id: `remote:${source || 'unknown'}:${sourceId}`,
    remoteId: sourceId,
    source,
    episodes,
    episodes_titles,
    lines,
    activeLine,
    proxyMode: Boolean(item.proxyMode),
    weight: Number(item.weight) || 0,
    title: String(item.title || item.vod_name || '未命名影片').trim(),
    meta: meta || item.source_name || source,
    description,
    poster,
    hero: toImageUrl(item.hero || poster),
    progress: 0,
    episode: kind === 'movie' && kindKnown ? '电影' : total ? `第 1 ${episodeUnit}` : '待播放',
    remaining: '',
    kind,
    kindKnown,
    remote: true,
  };
}

const BRACKET_IDENTITY_RE = new RegExp(
  [
    '第?\\s*[一二三四五六七八九十百零两0-9]+\\s*[季部期篇辑卷弹]',
    '(?:^|[^a-z0-9])(?:s\\d{1,2}|season\\s*(?:\\d{1,2}|[ivx]{1,4})|part\\s*(?:\\d{1,2}|[ivx]{1,4})|vol\\.?\\s*\\d{1,2}|cour\\s*\\d{1,2})(?=$|[^a-z0-9])',
    '(?:^|[^a-z0-9])(?:ova|oad|ona|sp)\\d*(?=$|[^a-z0-9])',
    '剧场版|特别篇|番外篇?|前篇|后篇|完结篇|总集篇|外传|电影版|真人版|动画版|前传|续集',
    '^[上中下](?:[篇部集卷])?$',
  ].join('|'),
  'i',
);

function extractBracketIdentity(inner = '') {
  const cleaned = String(inner || '')
    .trim()
    .replace(/更新至?第?\d+[集话期]?/g, ' ')
    .replace(/全\d+[集话期]/g, ' ')
    .replace(/已?完结(?!篇)|连载中?|正片|预告片?|抢先版?/g, ' ')
    .replace(/(?:国粤双语|中英双?字|中文字幕|英文字幕|双语字幕|导演剪辑版?|导剪版?|超清|高清版?|标清|蓝光版?|原画|臻彩|杜比|国语版?|粤语版?|英语版?|日语版?|韩语版?|台配版?|普通话|原声版?|双语版?|多语|国配|粤配|中字|双字|繁中|简中|字幕版?|无字|无删减|未删减|删减版?|完整版?|修复版?|重制版?|加长版?|高码版?|纯净版?|公映版?|院线版?|网播版?|珍藏版?)/g, ' ')
    .replace(/(^|[^a-z0-9])(?:19|20)\d{2}年?(?=$|[^a-z0-9])/g, '$1 ')
    .replace(/(^|[^a-z0-9])(?:4k|8k|2k|2160p|1080p|720p|480p|uhd|fhd|hd|sd|bd|blu-?ray|remux|web-?dl|webrip|dvdrip|hdrip|tc|ts|cam|hdr10?\+?|dv|dolby|atmos|aac|h\.?26[45]|hevc|x26[45]|60fps|120fps)(?=$|[^a-z0-9])/g, '$1 ')
    .replace(/^[\s/·\-_+,.|]+|[\s/·\-_+,.|]+$/g, '')
    .trim();
  if (!cleaned) return '';
  return BRACKET_IDENTITY_RE.test(cleaned) ? ` ${cleaned} ` : '';
}

export function normalizeSearchTitle(value = '') {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return '';
  const withoutNoiseBrackets = raw
    .replace(/\(([^)]*)\)|（([^）]*)）|\[([^\]]*)\]|【([^】]*)】/g, (_match, g1, g2, g3, g4) => (
      extractBracketIdentity(g1 ?? g2 ?? g3 ?? g4 ?? '')
    ))
    .trim();
  const base = withoutNoiseBrackets || raw;
  const cleaned = base
    .replace(/[第\s._\-:：·,，!！?？]+/g, '')
    .replace(/[^\w\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g, '');
  return cleaned || raw.replace(/\s+/g, '');
}

export function inferCoarseMediaType(item = {}) {
  if (!item || typeof item !== 'object') return undefined;
  const typeName = String(item.type_name || '').trim().toLowerCase();
  const category = String(item.class || '').trim().toLowerCase();
  const labels = [typeName, category];

  if (labels.some((text) => /电影|movie|\bfilm\b/.test(text) || (text.endsWith('片') && !text.includes('动漫')))) {
    return 'movie';
  }
  if (
    labels.some((text) => /剧|动漫|动画|番剧|综艺|真人秀|anime|\btv\b|\bseries\b|variety|show/.test(text))
    || (Array.isArray(item.episodes_titles) && item.episodes_titles.some((text) => /第\d+集|第\d+话|第\d+期|EP?\d+/i.test(String(text || ''))))
  ) {
    return 'tv';
  }

  if (item.kindKnown !== false) {
    if (item.kind === 'movie') return 'movie';
    if (item.kind === 'series' || item.kind === 'anime' || item.kind === 'variety') return 'tv';
  }

  const episodeCount = effectiveEpisodeCount(item);
  if (episodeCount > 1) return 'tv';
  if (episodeCount === 1) return 'movie';
  return undefined;
}

function mergeRemoteResults(...groups) {
  const seen = new Set();
  return groups.flat().filter((item) => {
    const key = sourceIdentity(item) || String(item?.id || '');
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function matchesYearAndType(candidate, reference) {
  const candYear = extractYear4(candidate);
  const refYear = extractYear4(reference);
  if (candYear && refYear && candYear !== refYear) return false;
  const candType = inferCoarseMediaType(candidate);
  const refType = inferCoarseMediaType(reference);
  if (candType && refType && candType !== refType) return false;
  return true;
}

export function isSameVideo(candidate, reference) {
  if (!candidate || !reference) return false;
  if (!String(candidate.source || '').trim()) return false;
  const candTitle = normalizeSearchTitle(candidate.title);
  const refTitle = normalizeSearchTitle(reference.title);
  if (!candTitle || !refTitle || candTitle !== refTitle) return false;
  return matchesYearAndType(candidate, reference);
}

function isTightFuzzySameVideo(candidate, reference) {
  if (!candidate || !reference) return false;
  if (!String(candidate.source || '').trim()) return false;
  const candTitle = normalizeSearchTitle(candidate.title);
  const refTitle = normalizeSearchTitle(reference.title);
  if (candTitle.length < 2 || refTitle.length < 2) return false;
  const minLen = Math.min(candTitle.length, refTitle.length);
  const maxLen = Math.max(candTitle.length, refTitle.length);
  if (minLen / maxLen < 0.5) return false;
  if (!candTitle.includes(refTitle) && !refTitle.includes(candTitle)) return false;
  return matchesYearAndType(candidate, reference);
}

function getCachedSearchResults(keyword) {
  const entry = searchResultCache.get(keyword);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    searchResultCache.delete(keyword);
    return null;
  }
  searchResultCache.delete(keyword);
  searchResultCache.set(keyword, entry);
  return [...entry.results];
}

function setCachedSearchResults(keyword, results, generation) {
  if (!keyword || generation !== searchCacheGeneration) return;
  const now = Date.now();
  for (const [key, entry] of searchResultCache.entries()) {
    if (entry.expiresAt <= now) searchResultCache.delete(key);
  }
  searchResultCache.delete(keyword);
  searchResultCache.set(keyword, {
    results: [...results],
    expiresAt: now + SEARCH_CACHE_TTL_MS,
  });
  while (searchResultCache.size > SEARCH_CACHE_MAX) {
    const oldestKey = searchResultCache.keys().next().value;
    if (oldestKey === undefined) break;
    searchResultCache.delete(oldestKey);
  }
}

export async function searchRemoteVideos(query, { force = false } = {}) {
  const keyword = String(query || '').trim();
  if (!keyword) return [];

  if (!force) {
    const cached = getCachedSearchResults(keyword);
    if (cached) return cached;

    const existingRequest = searchInFlight.get(keyword);
    if (existingRequest) {
      return existingRequest.then((list) => [...list]);
    }
  }

  const startedServer = getServerUrl();
  const startedSessionId = getAuthSessionId();
  const isSameSession = () => getServerUrl() === startedServer && getAuthSessionId() === startedSessionId;
  const generation = searchCacheGeneration;
  const reqSeq = ++searchRequestCounter;
  searchKeywordSeq.set(keyword, reqSeq);
  const request = (async () => {
    let primaryError = null;

    // 与 web 端保持一致：优先走聚合搜索接口。它会合并 Emby、私人影库、采集源，
    // 并按服务端配置的 source weight 排序，详情页可直接沿用这个顺序做默认线路。
    try {
      const response = await apiFetch(`/api/search?q=${encodeURIComponent(keyword)}`);
      const payload = await response.json();
      const results = Array.isArray(payload.results) ? payload.results : [];
      if (results.length > 0) {
        const mapped = mergeRemoteResults(results.map((item) => mapSearchResult(item)));
        if (isSameSession() && searchKeywordSeq.get(keyword) === reqSeq) {
          setCachedSearchResults(keyword, mapped, generation);
        }
        return mapped;
      }
    } catch (error) {
      primaryError = error;
    }

    if (!isSameSession()) {
      return [];
    }

    // 兼容旧版服务端或聚合搜索暂时为空时的逐源搜索。
    try {
      const fallbackResults = await searchSourceVideos(keyword, {
        expectedServer: startedServer,
        expectedSessionId: startedSessionId,
      });
      if (!isSameSession()) {
        return [];
      }
      if (searchKeywordSeq.get(keyword) === reqSeq) {
        setCachedSearchResults(keyword, fallbackResults, generation);
      }
      return fallbackResults;
    } catch (error) {
      if (!isSameSession()) {
        return [];
      }
      throw primaryError || error;
    }
  })();

  searchInFlight.set(keyword, request);
  try {
    const results = await request;
    return [...results];
  } finally {
    if (searchInFlight.get(keyword) === request) {
      searchInFlight.delete(keyword);
    }
    if (searchKeywordSeq.get(keyword) === reqSeq) {
      searchKeywordSeq.delete(keyword);
    }
  }
}

async function searchSourceVideos(keyword, options = {}) {
  const expectedServer = options?.expectedServer !== undefined ? options.expectedServer : getServerUrl();
  const expectedSessionId = options?.expectedSessionId !== undefined
    ? String(options.expectedSessionId)
    : getAuthSessionId();
  const isSameSession = () => (
    getServerUrl() === expectedServer && getAuthSessionId() === expectedSessionId
  );
  if (!isSameSession()) return [];

  const sourcesResponse = await apiFetch('/api/source-search/sources');
  if (!isSameSession()) return [];
  const sourcesPayload = await sourcesResponse.json();
  if (!isSameSession()) return [];
  const sources = Array.isArray(sourcesPayload.sources)
    ? sourcesPayload.sources
    : Array.isArray(sourcesPayload.data)
      ? sourcesPayload.data
      : [];
  const requests = sources.map(async (source) => {
    if (!isSameSession()) return [];
    const key = source.key || source.id;
    if (!key) return [];
    const response = await apiFetch(`/api/source-search/search?source=${encodeURIComponent(key)}&keyword=${encodeURIComponent(keyword)}&page=1`);
    if (!isSameSession()) return [];
    const payload = await response.json();
    if (!isSameSession()) return [];
    const results = Array.isArray(payload.results) ? payload.results : [];
    return results.map((item) => mapSearchResult({ ...item, source: item.source || key, source_name: item.source_name || source.name }));
  });
  const settled = await Promise.allSettled(requests);
  if (!isSameSession()) return [];
  const failures = settled.filter((result) => result.status === 'rejected');
  if (failures.length === settled.length && failures[0]?.reason) {
    throw failures[0].reason instanceof Error ? failures[0].reason : new Error('搜索失败');
  }
  return mergeRemoteResults(...settled.map((result) => result.status === 'fulfilled' ? result.value : []));
}

export async function loadVideoDetail(source, id, title = '', options = {}) {
  if (!source || !id) throw new Error('缺少视频详情参数');
  const params = new URLSearchParams({ source: String(source), id: String(id), title: title || '' });
  if (options?.line) params.set('line', String(options.line));
  if (options?.fileName) params.set('fileName', String(options.fileName));
  const fetchOptions = options?.signal ? { signal: options.signal } : undefined;
  const response = await apiFetch(`/api/source-detail?${params.toString()}`, fetchOptions);
  const payload = await response.json();
  if (payload?.error) throw new Error(payload.error);
  const mapped = mapSearchResult({
    ...payload,
    source: payload.source || source,
    id: payload.id ?? id,
    title: payload.title || title,
  });
  return options?.line ? applySourceLine(mapped, options.line) : mapped;
}

export async function precheckLiveStream(url, source, options = {}) {
  if (!url || !source || !getServerUrl()) return null;
  const fetchOptions = {
    cache: 'no-store',
    ...(options?.signal ? { signal: options.signal } : {}),
  };
  const response = await apiFetch(
    `/api/live/precheck?url=${encodeURIComponent(url)}&moontv-source=${encodeURIComponent(source)}`,
    fetchOptions,
  );
  return response.json();
}

function waitForBridgeRecord(record, signal) {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  const waiter = { signal: signal || null };
  record.waiters.add(waiter);
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      record.waiters.delete(waiter);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (record.waiters.size === 0) {
        record.controller?.abort();
      }
      reject(createAbortError());
    };
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
    record.promise.then(
      (info) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ ...info });
      },
      (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      },
    );
  });
}

export async function resolvePlaybackInfo(value, options = {}) {
  const signal = options?.signal;
  if (signal?.aborted) {
    throw createAbortError();
  }
  const fetchOptions = signal ? { signal } : undefined;
  const absolute = toAbsoluteMediaUrl(value);
  if (!absolute || !getServerUrl()) {
    return {
      url: normalizeServerMediaUrl(absolute),
      mediaType: '',
      isLive: false,
      isBridge: false,
    };
  }
  const server = new URL(getServerUrl());
  const target = new URL(absolute, server);
  if (!isConfiguredServerUrl(target.href)) {
    return {
      url: normalizeServerMediaUrl(absolute),
      mediaType: '',
      isLive: false,
      isBridge: false,
    };
  }
  const apiPath = target.pathname.replace(/^\/__moontvplus_proxy(?=\/)/, '');

  // A webOS <video> request cannot include the JSON login token. The Emby
  // proxy already accepts the user's TVBox media token in its URL path.
  if (/^\/api\/emby\/play\/proxy\//.test(apiPath)) {
    const response = await apiFetch('/api/user/tvbox-token', fetchOptions);
    const payload = await response.json();
    if (!payload.token) throw new Error('无法获取 Emby 播放凭据');
    const nextPath = apiPath.replace('/api/emby/play/proxy/', `/api/emby/play/${encodeURIComponent(payload.token)}/`);
    return {
      url: buildServerUrl(`${nextPath}${target.search}`),
      mediaType: '',
      isLive: false,
      isBridge: false,
    };
  }

  // TVBox bridge play endpoint: share short-lived 15s cache with batch probe.
  if (/^\/api\/tvbox-bridge\/play$/i.test(apiPath)) {
    const bridgeParams = parseTVBoxBridgePlayUrl(absolute);
    const special = target.searchParams.get('special') === '1';
    const cacheKey = tvboxBridgeCacheKey(bridgeParams, special);
    const cached = getCachedTVBoxBridgePlayback(cacheKey);
    if (cached) return { ...cached };

    const pending = cacheKey ? tvboxBridgeInFlight.get(cacheKey) : null;
    if (pending && !pending.controller?.signal?.aborted) {
      return waitForBridgeRecord(pending, signal);
    }

    const generation = tvboxBridgeCacheGeneration;
    target.searchParams.set('format', 'json');
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const record = {
      controller,
      waiters: new Set(),
      promise: null,
    };
    const bridgeFetchOptions = controller ? { signal: controller.signal } : undefined;
    record.promise = (async () => {
      const response = await apiFetch(`${apiPath}${target.search}`, bridgeFetchOptions);
      const payload = await response.json();
      if (payload?.needsParse) {
        throw new Error('该线路需要网页二次解析，请切换其他线路');
      }
      if (typeof payload?.url !== 'string' || !payload.url.trim()) {
        throw new Error(payload?.error || '无法获取播放地址');
      }
      const resolved = {
        url: normalizeServerMediaUrl(toAbsoluteMediaUrl(payload.url)),
        mediaType: String(payload.mediaType || ''),
        isLive: Boolean(payload.isLive),
        isBridge: true,
      };
      setCachedTVBoxBridgePlayback(cacheKey, resolved, generation);
      return resolved;
    })().finally(() => {
      if (cacheKey && tvboxBridgeInFlight.get(cacheKey) === record) {
        tvboxBridgeInFlight.delete(cacheKey);
      }
    });
    record.promise.catch(() => {});

    if (cacheKey) tvboxBridgeInFlight.set(cacheKey, record);
    return waitForBridgeRecord(record, signal);
  }

  // These endpoints can return a direct media URL as JSON after an
  // authenticated API request. Calling their redirect URL from <video>
  // would otherwise lose the login token before reaching the media file.
  if (/^\/api\/(?:openlist\/play|xiaoya\/play|source-script\/play|netdisk\/(?:mobile|115|123|tianyi|quark|uc|baidu)\/play)$/.test(apiPath)) {
    target.searchParams.set('format', 'json');
    const response = await apiFetch(`${apiPath}${target.search}`, fetchOptions);
    const payload = await response.json();
    if (!payload.url) throw new Error(payload.error || '无法获取播放地址');
    return {
      url: normalizeServerMediaUrl(toAbsoluteMediaUrl(payload.url)),
      mediaType: String(payload.mediaType || ''),
      isLive: false,
      isBridge: false,
    };
  }

  return {
    url: normalizeServerMediaUrl(absolute),
    mediaType: '',
    isLive: false,
    isBridge: false,
  };
}

export async function resolvePlaybackUrl(value, options = {}) {
  const info = await resolvePlaybackInfo(value, options);
  return info.url;
}

export async function probeTVBoxBridgeLines(episodeUrls = [], signal, timeoutMs = 15000) {
  const results = new Map();
  if (!Array.isArray(episodeUrls) || episodeUrls.length === 0 || !getServerUrl()) {
    return results;
  }

  const groups = new Map();
  for (const rawUrl of episodeUrls) {
    const parsed = parseTVBoxBridgePlayUrl(rawUrl);
    if (!parsed) continue;
    const special = isTVBoxBridgeSpecialUrl(rawUrl);
    const cacheKey = tvboxBridgeCacheKey(parsed, special);
    const cached = getCachedTVBoxBridgePlayback(cacheKey);
    if (cached && cached.url) {
      results.set(rawUrl, {
        ok: true,
        url: cached.url,
        mediaType: cached.mediaType || '',
      });
      continue;
    }
    let group = groups.get(special);
    if (!group) {
      group = new Map();
      groups.set(special, group);
    }
    let entry = group.get(cacheKey);
    if (!entry) {
      entry = {
        cacheKey,
        item: { key: parsed.siteKey, flag: parsed.flag, id: parsed.id },
        urls: [],
      };
      group.set(cacheKey, entry);
    }
    entry.urls.push(rawUrl);
  }

  const generation = tvboxBridgeCacheGeneration;

  for (const [special, group] of groups.entries()) {
    if (signal?.aborted) break;
    const entries = Array.from(group.values());
    for (let start = 0; start < entries.length; start += TVBOX_BRIDGE_PROBE_BATCH_SIZE) {
      if (signal?.aborted) break;
      const batch = entries.slice(start, start + TVBOX_BRIDGE_PROBE_BATCH_SIZE);
      const controller = new AbortController();
      let timedOut = false;
      const timer = timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeoutMs)
        : null;
      const onAbort = () => controller.abort();
      if (signal) {
        if (signal.aborted) controller.abort();
        else signal.addEventListener('abort', onAbort, { once: true });
      }

      let probes;
      try {
        const response = await apiFetch(
          `/api/tvbox-bridge/probe${special ? '?special=1' : ''}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: batch.map((entry) => entry.item) }),
            signal: controller.signal,
          },
        );
        const data = await response.json();
        if (!Array.isArray(data?.results) || data.results.length !== batch.length) {
          throw new Error(data?.error || '批量解析线路失败');
        }
        probes = data.results;
      } catch (error) {
        probes = batch.map(() => ({
          ok: false,
          error: timedOut
            ? `线路解析超时（${timeoutMs}ms）`
            : signal?.aborted
              ? '线路解析已取消'
              : (error instanceof Error ? error.message : String(error)),
          errorType: timedOut ? 'timeout' : 'unreachable',
        }));
      } finally {
        if (timer !== null) clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      }

      batch.forEach((entry, index) => {
        const rawProbe = probes[index] || { ok: false, error: '解析结果为空' };
        let normalizedProbe = rawProbe;
        if (rawProbe.ok && typeof rawProbe.url === 'string' && rawProbe.url.trim()) {
          const normalizedUrl = normalizeServerMediaUrl(toAbsoluteMediaUrl(rawProbe.url));
          const mediaType = String(rawProbe.mediaType || '');
          normalizedProbe = {
            ...rawProbe,
            ok: true,
            url: normalizedUrl,
            mediaType,
          };
          setCachedTVBoxBridgePlayback(
            entry.cacheKey,
            {
              url: normalizedUrl,
              mediaType,
              isLive: false,
              isBridge: true,
            },
            generation,
          );
        }
        entry.urls.forEach((rawUrl) => {
          results.set(rawUrl, normalizedProbe);
        });
      });
    }
  }

  return results;
}

function isPlaceholderDescription(text = '') {
  const value = String(text || '').trim();
  return !value
    || value === '来自订阅源的内容'
    || value === '来自 MoonTVPlus 的个人内容'
    || value === '来自 MoonTVPlus 首页推荐';
}

function sourceRichness(item = {}) {
  return (Array.isArray(item.episodes) ? item.episodes.length : 0) * 100
    + getSourceLines(item).length * 20
    + (Number(item.weight) || 0);
}

function mergePinnedSourceItem(existing, candidate) {
  const existingLines = getSourceLines(existing);
  const candLines = getSourceLines(candidate);
  const existingEpisodes = Array.isArray(existing.episodes) ? existing.episodes : [];
  const candEpisodes = Array.isArray(candidate.episodes) ? candidate.episodes : [];
  const useCandidateEpisodes = candEpisodes.length > existingEpisodes.length;
  const useCandidateLines = candLines.length > existingLines.length;
  const mergedLines = useCandidateLines ? candLines : existingLines;
  const mergedEpisodes = useCandidateEpisodes ? candEpisodes : existingEpisodes;
  const mergedTitles = useCandidateEpisodes
    ? (Array.isArray(candidate.episodes_titles) ? candidate.episodes_titles : [])
    : (existing.episodes_titles?.length ? existing.episodes_titles : (candidate.episodes_titles || []));
  const mergedPoster = existing.poster || candidate.poster || '';
  const mergedHero = existing.hero || candidate.hero || mergedPoster;
  const mergedDescription = !isPlaceholderDescription(existing.description)
    ? existing.description
    : !isPlaceholderDescription(candidate.description)
      ? candidate.description
      : (existing.description || candidate.description || '');
  const mergedSourceName = (existing.source_name && existing.source_name !== existing.source)
    ? existing.source_name
    : (candidate.source_name || existing.source_name || existing.source);
  const existingRemoteId = String(existing?.remoteId ?? '').trim();
  const candidateRemoteId = String(candidate?.remoteId ?? '').trim();
  const exactSameRemoteId = Boolean(existingRemoteId && candidateRemoteId && existingRemoteId === candidateRemoteId);

  return {
    ...candidate,
    ...existing,
    id: existing.id,
    remoteId: existing.remoteId,
    vod_id: existing.vod_id !== undefined ? existing.vod_id : (exactSameRemoteId ? candidate.vod_id : existing.vod_id),
    source_name: mergedSourceName,
    episodes: mergedEpisodes,
    episodes_titles: mergedTitles,
    lines: mergedLines,
    activeLine: existing.activeLine || candidate.activeLine || (mergedLines[0]?.name || ''),
    weight: Math.max(Number(existing.weight) || 0, Number(candidate.weight) || 0),
    proxyMode: Boolean(existing.proxyMode || candidate.proxyMode),
    poster: mergedPoster,
    hero: mergedHero,
    description: mergedDescription,
    year: existing.year || candidate.year || '',
    type_name: existing.type_name || candidate.type_name || '',
    class: existing.class || candidate.class || '',
    vod_total: Math.max(Number(existing.vod_total) || 0, Number(candidate.vod_total) || 0),
    vod_remarks: existing.vod_remarks || candidate.vod_remarks || '',
    kind: existing.kindKnown === false ? (candidate.kind || existing.kind) : (existing.kind || candidate.kind),
    kindKnown: Boolean(existing.kindKnown || candidate.kindKnown),
  };
}

function dedupeSourcesBySite(items = [], pinnedItem = null) {
  const pinnedSource = String(pinnedItem?.source || '').trim();
  const bySource = new Map();
  const order = [];

  for (const candidate of items) {
    const source = String(candidate?.source || '').trim();
    if (!source) continue;
    if (!bySource.has(source)) {
      bySource.set(source, candidate);
      order.push(source);
      continue;
    }
    const existing = bySource.get(source);
    if (pinnedSource && source === pinnedSource) {
      const existingId = String(existing?.remoteId ?? '').trim();
      const candidateId = String(candidate?.remoteId ?? '').trim();
      if (existingId && candidateId) {
        if (existingId === candidateId) {
          bySource.set(source, mergePinnedSourceItem(existing, candidate));
        }
      } else if (isSameVideo(candidate, existing)) {
        bySource.set(source, mergePinnedSourceItem(existing, candidate));
      }
      continue;
    }
    if (sourceRichness(candidate) > sourceRichness(existing)) {
      bySource.set(source, candidate);
    }
  }

  return order.map((source) => bySource.get(source));
}

export async function loadRemoteVideoSources(item) {
  if (!item) return [];
  if (!item.remote) return [item];
  if (!item.title) return String(item.source || '').trim() ? [item] : [];
  const startedServer = getServerUrl();
  const startedSessionId = getAuthSessionId();

  const existingReal = Array.isArray(item.sourceOptions)
    ? item.sourceOptions.filter((candidate) => Boolean(String(candidate?.source || '').trim()))
    : [];

  let searched = [];
  try {
    searched = await searchRemoteVideos(item.title);
  } catch (error) {
    if (existingReal.length === 0 && !String(item.source || '').trim()) {
      throw error;
    }
  }

  let candidates = mergeRemoteResults(existingReal, searched);
  let matching = candidates.filter((candidate) => isSameVideo(candidate, item));

  // Only fall back to per-source search if aggregate search yielded < 2 matches.
  if (
    matching.length < 2
    && getServerUrl() === startedServer
    && getAuthSessionId() === startedSessionId
  ) {
    try {
      const perSource = await searchSourceVideos(item.title, {
        expectedServer: startedServer,
        expectedSessionId: startedSessionId,
      });
      candidates = mergeRemoteResults(candidates, perSource);
      matching = candidates.filter((candidate) => isSameVideo(candidate, item));
    } catch {
      // Keep aggregate/existing results when legacy source endpoint is unavailable.
    }
  }

  let pool = matching;
  if (pool.length === 0) {
    pool = candidates.filter((candidate) => isTightFuzzySameVideo(candidate, item));
  }

  const hasPinnedSource = Boolean(String(item.source || '').trim());
  const merged = hasPinnedSource ? [item, ...pool] : [...pool];
  return dedupeSourcesBySite(merged, hasPinnedSource ? item : null);
}

export function selectBestRemoteSource(sources = []) {
  if (!sources.length) return null;
  return rankRemoteSources(sources)[0] || null;
}

function hasPlayableEpisodeUrl(item = {}) {
  if (Array.isArray(item?.episodes) && item.episodes.some((url) => typeof url === 'string' && Boolean(url.trim()))) {
    return true;
  }
  return getSourceLines(item).length > 0;
}

export function rankRemoteSources(sources = []) {
  if (!Array.isArray(sources) || sources.length === 0) return [];
  const realSources = sources.filter((item) => Boolean(String(item?.source || '').trim()));
  const pool = realSources.length > 0 ? realSources : [...sources];
  // Compute a fixed per-item sort tuple so the comparator is strictly transitive:
  // weight DESC -> playable/lazy availability DESC -> lazy source priority DESC
  // -> effective episode count DESC -> original index ASC.
  return pool
    .map((item, index) => {
      const lazy = isLazyDetailSource(item?.source);
      const episodes = effectiveEpisodeCount(item);
      const playable = hasPlayableEpisodeUrl(item);
      return {
        item,
        index,
        weight: Number(item?.weight) || 0,
        available: playable || lazy ? 1 : 0,
        lazyPriority: lazy ? 1 : 0,
        episodes,
      };
    })
    .sort((a, b) => (
      (b.weight - a.weight)
      || (b.available - a.available)
      || (b.lazyPriority - a.lazyPriority)
      || (b.episodes - a.episodes)
      || (a.index - b.index)
    ))
    .map((entry) => entry.item);
}

function itemMatchesSearchQuery(item, normQuery, rawQuery) {
  if (!normQuery && !rawQuery) return true;
  const rawTitle = String(item?.title || item?.vod_name || '').toLowerCase();
  const normTitle = normalizeSearchTitle(rawTitle);
  if (normQuery && normTitle.includes(normQuery)) return true;
  if (rawQuery && rawTitle.includes(rawQuery)) return true;
  const rawDesc = String(item?.desc || item?.description || item?.vod_remarks || '').toLowerCase();
  if (normQuery.length >= 2 && normalizeSearchTitle(rawDesc).includes(normQuery)) return true;
  if (rawQuery.length >= 2 && rawDesc.includes(rawQuery)) return true;
  return false;
}

export function groupSearchResults(items = [], query = '') {
  if (!Array.isArray(items) || items.length === 0) return [];
  const rawQuery = String(query || '').trim().toLowerCase();
  const normQuery = normalizeSearchTitle(rawQuery);

  // Filter out noisy spam dumps: a source returning >= 25 items where < 20%
  // match the normalized query in title/desc only keeps its matching items.
  let filteredItems = items;
  if (normQuery) {
    const bySource = new Map();
    for (const item of items) {
      const src = String(item?.source || '').trim();
      if (!bySource.has(src)) bySource.set(src, []);
      bySource.get(src).push(item);
    }
    const noisySources = new Set();
    for (const [src, list] of bySource.entries()) {
      if (!src || list.length < 25) continue;
      let matchCount = 0;
      for (const item of list) {
        if (itemMatchesSearchQuery(item, normQuery, rawQuery)) matchCount += 1;
      }
      if (matchCount / list.length < 0.2) {
        noisySources.add(src);
      }
    }
    if (noisySources.size > 0) {
      filteredItems = items.filter((item) => {
        const src = String(item?.source || '').trim();
        if (!noisySources.has(src)) return true;
        return itemMatchesSearchQuery(item, normQuery, rawQuery);
      });
    }
  }

  // Track known coarse types per normalized title so lazy items with unknown
  // metadata collapse into a movie group when that title is unambiguously movie.
  const knownTypesByTitle = new Map();
  for (const item of filteredItems) {
    const normTitle = normalizeSearchTitle(item?.title || item?.vod_name || '');
    const inferred = inferCoarseMediaType(item);
    if (!normTitle || !inferred) continue;
    if (!knownTypesByTitle.has(normTitle)) knownTypesByTitle.set(normTitle, new Set());
    knownTypesByTitle.get(normTitle).add(inferred);
  }

  const baseGroups = new Map();
  const baseOrder = [];
  for (const item of filteredItems) {
    const normTitle = normalizeSearchTitle(item?.title || item?.vod_name || '') || String(item?.id || '');
    const inferred = inferCoarseMediaType(item);
    const knownSet = knownTypesByTitle.get(normTitle);
    const coarseType = inferred || (knownSet && knownSet.size === 1 && knownSet.has('movie') ? 'movie' : 'tv');
    const yearBucket = extractYear4(item) || 'unknown';
    const baseKey = `${normTitle}|${coarseType}`;
    let yearMap = baseGroups.get(baseKey);
    if (!yearMap) {
      yearMap = new Map();
      baseGroups.set(baseKey, yearMap);
      baseOrder.push(baseKey);
    }
    if (!yearMap.has(yearBucket)) yearMap.set(yearBucket, []);
    yearMap.get(yearBucket).push(item);
  }

  const collapsedGroups = [];
  for (const baseKey of baseOrder) {
    const yearMap = baseGroups.get(baseKey);
    const concreteYears = Array.from(yearMap.keys()).filter((year) => year !== 'unknown');
    if (concreteYears.length === 1 && yearMap.has('unknown')) {
      yearMap.get(concreteYears[0]).push(...yearMap.get('unknown'));
      yearMap.delete('unknown');
    }
    for (const groupItems of yearMap.values()) {
      const groupedSources = rankRemoteSources(dedupeSourcesBySite(groupItems));
      if (groupedSources.length === 0) continue;
      const first = groupedSources[0];
      const bestPoster = groupedSources.find((s) => s.poster)?.poster || first.poster || '';
      const bestHero = groupedSources.find((s) => s.hero)?.hero || bestPoster;
      const bestYear = groupedSources.find((s) => extractYear4(s))?.year || first.year || '';
      const bestTypeName = groupedSources.find((s) => s.type_name || s.class)?.type_name
        || groupedSources.find((s) => s.class)?.class
        || first.type_name
        || first.class
        || '';
      const bestDescription = groupedSources.find((s) => s.description && s.description !== '来自订阅源的内容')?.description
        || first.description
        || '';
      const bestKindItem = groupedSources.find((s) => s.kindKnown) || first;
      const maxEpisodes = groupedSources.reduce((max, s) => Math.max(max, effectiveEpisodeCount(s)), 0);
      const episodeUnit = bestKindItem.kind === 'variety' ? '期' : '集';
      const metaParts = [
        bestYear,
        bestTypeName,
        maxEpisodes > 1 ? `${maxEpisodes}${episodeUnit}` : bestKindItem.kind === 'movie' && bestKindItem.kindKnown ? '电影' : '',
        groupedSources.length > 1 ? `${groupedSources.length} 个源` : '',
      ].filter(Boolean);

      collapsedGroups.push({
        item: {
          ...first,
          poster: bestPoster,
          hero: bestHero,
          year: bestYear,
          description: bestDescription,
          kind: bestKindItem.kind,
          kindKnown: Boolean(bestKindItem.kindKnown),
          meta: metaParts.join(' · ') || first.meta || first.source_name || first.source,
          sourceOptions: groupedSources,
          sourceCount: groupedSources.length,
        },
        index: collapsedGroups.length,
        maxWeight: groupedSources.reduce((max, s) => Math.max(max, Number(s.weight) || 0), 0),
      });
    }
  }

  return collapsedGroups
    .sort((a, b) => {
      if (normQuery) {
        const titleA = normalizeSearchTitle(a.item.title);
        const titleB = normalizeSearchTitle(b.item.title);
        const exactA = titleA === normQuery ? 1 : 0;
        const exactB = titleB === normQuery ? 1 : 0;
        if (exactA !== exactB) return exactB - exactA;

        const incA = titleA.includes(normQuery) || String(a.item.title || '').toLowerCase().includes(rawQuery) ? 1 : 0;
        const incB = titleB.includes(normQuery) || String(b.item.title || '').toLowerCase().includes(rawQuery) ? 1 : 0;
        if (incA !== incB) return incB - incA;
      }

      const countDiff = (b.item.sourceCount || 0) - (a.item.sourceCount || 0);
      if (countDiff !== 0) return countDiff;

      if (b.maxWeight !== a.maxWeight) return b.maxWeight - a.maxWeight;
      return a.index - b.index;
    })
    .map((entry) => entry.item);
}

export function mediaKey(item = {}) {
  if (item.libraryKey) return String(item.libraryKey);
  const source = String(item.source || '').trim();
  const id = String(item.remoteId || item.vod_id || '').trim();
  return source && id ? `${source}+${id}` : '';
}

function splitMediaKey(key = '') {
  const separator = String(key).indexOf('+');
  if (separator <= 0) return { source: '', id: '' };
  return {
    source: String(key).slice(0, separator),
    id: String(key).slice(separator + 1),
  };
}

function normalizeLibraryKind(data = {}, totalEpisodes = 1) {
  if (data.origin === 'live') return 'live';
  if (data.is_anime) return 'anime';
  if (Number(totalEpisodes) <= 1) return 'movie';
  return 'series';
}

export function mapLibraryItem(key, data = {}, type = 'record') {
  const { source, id } = splitMediaKey(key);
  const origin = data.origin || (/^live_/i.test(source) || source === 'live' ? 'live' : 'vod');
  const totalEpisodes = Math.max(1, Number(data.total_episodes) || 1);
  const kind = normalizeLibraryKind({ ...data, origin }, totalEpisodes);
  const index = Math.max(1, Number(data.index) || 1);
  const playTime = Math.max(0, Number(data.play_time) || 0);
  const totalTime = Math.max(0, Number(data.total_time) || 0);
  const episodeUnit = kind === 'variety' ? '期' : '集';
  const progress = totalTime > 0 ? Math.min(1, playTime / totalTime) : 0;
  const year = String(data.year || '').trim();
  return {
    ...data,
    origin,
    id: `library:${type}:${key}`,
    remoteId: id,
    source,
    source_name: data.source_name || source,
    title: String(data.title || '未命名内容').trim(),
    poster: toImageUrl(data.cover || data.poster || ''),
    hero: toImageUrl(data.cover || data.poster || ''),
    meta: [year, kind === 'movie' ? '电影' : kind === 'live' ? '直播' : `${totalEpisodes}${episodeUnit}`].filter(Boolean).join(' · '),
    description: data.vod_remarks || '来自 MoonTVPlus 的个人内容',
    episodes: [],
    progress,
    episode: kind === 'movie' ? '电影' : kind === 'live' ? '直播' : `第 ${index} ${episodeUnit}`,
    remaining: totalTime > 0 ? `${Math.max(0, Math.round((totalTime - playTime) / 60))} 分钟剩余` : '',
    kind,
    remote: true,
    libraryKey: key,
    record: type === 'record' ? data : undefined,
    favorite: type === 'favorite' ? data : undefined,
  };
}

export async function loadUserLibrary() {
  if (!getServerUrl() || !getToken()) return { records: {}, favorites: {}, recordItems: [], favoriteItems: [] };
  const [recordsResponse, favoritesResponse, liveSourcesResponse] = await Promise.all([
    apiFetch('/api/playrecords'),
    apiFetch('/api/favorites'),
    apiFetch('/api/live/sources').catch(() => null),
  ]);
  const recordsPayload = await recordsResponse.json();
  const favoritesPayload = await favoritesResponse.json();
  const recordsPayloadMap = recordsPayload && typeof recordsPayload === 'object' && !Array.isArray(recordsPayload) ? recordsPayload : {};
  const favoritesPayloadMap = favoritesPayload && typeof favoritesPayload === 'object' && !Array.isArray(favoritesPayload) ? favoritesPayload : {};
  const liveSourceKeys = new Set();
  const liveSourceNames = new Set();
  if (liveSourcesResponse) {
    const livePayload = await liveSourcesResponse.json().catch(() => ({}));
    const liveSources = Array.isArray(livePayload?.data) ? livePayload.data : Array.isArray(livePayload?.sources) ? livePayload.sources : [];
    liveSources.forEach((item) => {
      const key = String(item?.key || '').trim();
      const name = String(item?.name || '').trim();
      if (key) {
        liveSourceKeys.add(key);
        liveSourceKeys.add(`live_${key}`);
      }
      if (name) liveSourceNames.add(name);
    });
  }
  const markOrigin = (entries) => Object.fromEntries(Object.entries(entries).map(([key, value]) => {
    const source = splitMediaKey(key).source;
    const sourceName = String(value?.source_name || '').trim();
    const origin = value?.origin || (liveSourceKeys.has(source) || liveSourceNames.has(sourceName) || /^live_/i.test(source) ? 'live' : 'vod');
    return [key, { ...value, origin }];
  }));
  const records = markOrigin(recordsPayloadMap);
  const favorites = markOrigin(favoritesPayloadMap);
  return {
    records,
    favorites,
    recordItems: Object.entries(records)
      .sort(([, a], [, b]) => (Number(b?.save_time) || 0) - (Number(a?.save_time) || 0))
      .map(([key, value]) => mapLibraryItem(key, value, 'record')),
    favoriteItems: Object.entries(favorites)
      .sort(([, a], [, b]) => (Number(b?.save_time) || 0) - (Number(a?.save_time) || 0))
      .map(([key, value]) => mapLibraryItem(key, value, 'favorite')),
  };
}

function sanitizePersistedCoverUrl(value = '') {
  const trimmed = String(value || '').trim();
  if (!trimmed || /^blob:/i.test(trimmed)) return '';
  return trimmed.replace(/^\/__moontvplus_proxy(?=\/)/, '');
}

function favoritePayload(item = {}) {
  return {
    source_name: item.source_name || item.source || 'MoonTVPlus',
    total_episodes: Math.max(1, effectiveEpisodeCount(item)),
    title: item.title || '未命名内容',
    year: String(item.year || '').trim(),
    cover: sanitizePersistedCoverUrl(item.poster || item.cover || ''),
    save_time: Date.now(),
    search_title: item.title || '',
    origin: item.origin || 'vod',
    is_completed: Boolean(item.is_completed),
    vod_remarks: item.description || item.vod_remarks || '',
  };
}

export async function saveFavorite(item) {
  const key = mediaKey(item);
  if (!key) throw new Error('当前内容还没有可用的源标识，暂时无法收藏');
  await apiFetch('/api/favorites', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, favorite: favoritePayload(item) }),
  });
  return key;
}

export async function deleteFavorite(item) {
  const key = item?.libraryKey || mediaKey(item);
  if (!key) return;
  await apiFetch(`/api/favorites?key=${encodeURIComponent(key)}`, { method: 'DELETE' });
}

export async function savePlayRecord(item, index = 1, playTime = 0, totalTime = 0) {
  const key = mediaKey(item);
  if (!key) return false;
  const episodeIndex = Math.max(1, Number(index) || 1);
  const totalEpisodes = Math.max(1, effectiveEpisodeCount(item), episodeIndex);
  const record = {
    title: item.title || '未命名内容',
    source_name: item.source_name || item.source || 'MoonTVPlus',
    cover: sanitizePersistedCoverUrl(item.poster || item.cover || ''),
    year: String(item.year || '').trim(),
    index: episodeIndex,
    total_episodes: totalEpisodes,
    play_time: Math.max(0, Math.round(Number(playTime) || 0)),
    total_time: Math.max(0, Math.round(Number(totalTime) || 0)),
    save_time: Date.now(),
    search_title: item.title || '',
    origin: item.origin || 'vod',
    is_anime: item.kind === 'anime',
  };
  await apiFetch('/api/playrecords', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, record }),
  });
  return record;
}

export async function loadSourceCategories(source) {
  if (!source) return [];
  const response = await apiFetch(`/api/source-search/categories?source=${encodeURIComponent(source)}`);
  const data = await response.json();
  return Array.isArray(data.categories) ? data.categories : [];
}

export async function loadSourceSearchSources() {
  const response = await apiFetch('/api/source-search/sources');
  const data = await response.json();
  return Array.isArray(data.sources) ? data.sources : Array.isArray(data.data) ? data.data : [];
}

export async function loadSourceVideos(source, categoryId, page = 1) {
  if (!source || !categoryId) return { results: [], page: 1, pageCount: 0 };
  const response = await apiFetch(`/api/source-search/videos?source=${encodeURIComponent(source)}&categoryId=${encodeURIComponent(categoryId)}&page=${page}`);
  const data = await response.json();
  return {
    results: (Array.isArray(data.results) ? data.results : []).map((item) => mapSearchResult(item)),
    page: Number(data.page || page),
    pageCount: Number(data.pageCount || 0),
  };
}

function mapHomeRecommendation(item = {}, kind = 'movie') {
  const remoteId = String(item.remoteId || item.id || item.vod_id || `${kind}-${item.title || item.name || item.vod_name || 'item'}`);
  const posterPath = item.poster_path && !/^(https?:|data:|blob:|\/\/)/i.test(item.poster_path)
    ? `https://image.tmdb.org/t/p/w500${item.poster_path}`
    : '';
  const poster = toImageUrl(item.poster || item.vod_pic || posterPath || item.cover || item.images?.large || item.images?.common || item.images?.medium || '');
  const episodeUnit = kind === 'variety' ? '期' : '集';
  const title = String(item.title || item.name || item.vod_name || item.name_cn || '未命名内容').trim();
  const year = String(item.year || item.release_date?.slice?.(0, 4) || item.air_date?.slice?.(0, 4) || '').trim();
  return {
    ...item,
    id: `home:${kind}:${remoteId}`,
    remoteId,
    source: item.source || '',
    source_name: item.source_name || 'MoonTVPlus 推荐',
    title,
    meta: [year, item.rate ? `评分 ${item.rate}` : '', kind === 'movie' ? '电影' : kind === 'variety' ? '综艺' : kind === 'anime' ? '动漫' : '剧集'].filter(Boolean).join(' · '),
    description: item.desc || item.description || '来自 MoonTVPlus 首页推荐',
    poster,
    hero: item.hero ? toImageUrl(item.hero) : poster,
    episodes: Array.isArray(item.episodes) ? item.episodes.map((url) => toAbsoluteMediaUrl(url)) : [],
    progress: 0,
    episode: kind === 'movie' ? '电影' : `第 1 ${episodeUnit}`,
    remaining: '',
    kind,
    remote: true,
  };
}

async function loadHomeDouban(path, kind) {
  const response = await apiFetch(path);
  const payload = await response.json();
  const list = Array.isArray(payload.list) ? payload.list : Array.isArray(payload.data) ? payload.data : [];
  return list.map((item) => mapHomeRecommendation(item, kind));
}

async function loadHomeAnime() {
  const response = await apiFetch('/api/bangumi/calendar');
  const payload = await response.json();
  const calendar = Array.isArray(payload) ? payload : Array.isArray(payload.data) ? payload.data : [];
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const today = calendar.find((item) => item?.weekday?.en === weekdays[new Date().getDay()]);
  const items = today?.items?.length ? today.items : calendar.flatMap((item) => item?.items || []);
  return items.filter((item) => item?.images).slice(0, 20).map((item) => mapHomeRecommendation(item, 'anime'));
}

async function loadHomeDuanju() {
  const response = await apiFetch('/api/duanju/recommends');
  const payload = await response.json();
  const list = Array.isArray(payload.data) ? payload.data : Array.isArray(payload.list) ? payload.list : [];
  return list.map((item) => mapHomeRecommendation(item, 'series'));
}

async function loadHomeUpcoming() {
  const response = await apiFetch('/api/tmdb/upcoming');
  const payload = await response.json();
  const list = Array.isArray(payload.data) ? payload.data : [];
  return list.sort((a, b) => String(a.release_date || '9999').localeCompare(String(b.release_date || '9999'))).slice(0, 20).map((item) => mapHomeRecommendation(item, item.media_type === 'tv' ? 'series' : 'movie'));
}

const tvBrowseSections = {
  movie: [
    { title: '热门电影', apiKind: 'movie', tag: '热门', contentKind: 'movie' },
    { title: '高分电影', apiKind: 'movie', tag: '高分', contentKind: 'movie' },
    { title: '动作电影', apiKind: 'movie', tag: '动作', contentKind: 'movie' },
    { title: '科幻电影', apiKind: 'movie', tag: '科幻', contentKind: 'movie' },
  ],
  series: [
    { title: '热播剧集', apiKind: 'tv', tag: '热门', contentKind: 'series' },
    { title: '国产剧', apiKind: 'tv', tag: '国产剧', contentKind: 'series' },
    { title: '美剧', apiKind: 'tv', tag: '美剧', contentKind: 'series' },
    { title: '韩剧', apiKind: 'tv', tag: '韩剧', contentKind: 'series' },
  ],
  variety: [
    { title: '热门综艺', apiKind: 'tv', tag: '综艺', contentKind: 'variety' },
    { title: '大陆综艺', apiKind: 'tv', tag: '大陆综艺', contentKind: 'variety' },
    { title: '韩国综艺', apiKind: 'tv', tag: '韩国综艺', contentKind: 'variety' },
    { title: '脱口秀', apiKind: 'tv', tag: '脱口秀', contentKind: 'variety' },
  ],
};

async function loadTvBrowseSection(section) {
  const response = await apiFetch(`/api/douban?type=${section.apiKind}&tag=${encodeURIComponent(section.tag)}&pageSize=20`);
  const payload = await response.json();
  const list = Array.isArray(payload.list) ? payload.list : Array.isArray(payload.data) ? payload.data : [];
  return {
    title: section.title,
    items: list.map((item) => mapHomeRecommendation(item, section.contentKind)),
  };
}

export async function loadTvBrowseSections(kind) {
  if (!getServerUrl()) return [];
  if (kind === 'anime') {
    const results = await Promise.allSettled([
      loadHomeAnime().then((items) => ({ title: '新番放送', items })),
      loadTvBrowseSection({ title: '热门动漫', apiKind: 'tv', tag: '动画', contentKind: 'anime' }),
      loadTvBrowseSection({ title: '日本动画', apiKind: 'tv', tag: '日本动画', contentKind: 'anime' }),
      loadTvBrowseSection({ title: '国产动画', apiKind: 'tv', tag: '国产动画', contentKind: 'anime' }),
      loadTvBrowseSection({ title: '动画电影', apiKind: 'movie', tag: '动画', contentKind: 'movie' }),
    ]);
    const sections = results.filter((result) => result.status === 'fulfilled' && result.value.items.length > 0).map((result) => result.value);
    if (sections.length > 0) return sections;
    const failure = results.find((result) => result.status === 'rejected');
    if (failure?.reason) throw failure.reason;
    return [];
  }
  const specs = tvBrowseSections[kind] || [];
  const results = await Promise.allSettled(specs.map(loadTvBrowseSection));
  const sections = results.filter((result) => result.status === 'fulfilled' && result.value.items.length > 0).map((result) => result.value);
  if (sections.length > 0) return sections;
  const failure = results.find((result) => result.status === 'rejected');
  if (failure?.reason) throw failure.reason;
  return [];
}

export async function loadHomeRecommendations() {
  const results = await Promise.allSettled([
    loadHomeDouban('/api/douban/categories?kind=movie&category=%E7%83%AD%E9%97%A8&type=%E5%85%A8%E9%83%A8&limit=20&start=0', 'movie'),
    loadHomeDouban('/api/douban/categories?kind=tv&category=tv&type=tv&limit=20&start=0', 'series'),
    loadHomeDouban('/api/douban/categories?kind=tv&category=show&type=show&limit=20&start=0', 'variety'),
    loadHomeAnime(),
    loadHomeDuanju(),
    loadHomeUpcoming(),
  ]);
  const [movies, series, variety, anime, shortDrama, upcoming] = results.map((result) => result.status === 'fulfilled' ? result.value : []);
  if (![movies, series, variety, anime, shortDrama, upcoming].some((items) => items.length > 0)) {
    const failure = results.find((result) => result.status === 'rejected');
    if (failure?.reason) throw failure.reason;
  }
  return { movies, series, variety, anime, shortDrama, upcoming };
}
