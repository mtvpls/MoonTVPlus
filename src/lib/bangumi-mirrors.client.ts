import {
  type BangumiMirror,
  type BangumiMirrorDirectory,
  BANGUMI_FALLBACK_MIRROR,
  BANGUMI_MIRRORS_PATH,
  normalizeBangumiMirrorUrl,
} from './bangumi-mirrors';

const CACHE_KEY = 'bangumiMirrorDirectory';
const RETRY_DELAY = 30 * 1000;
let directory: BangumiMirrorDirectory | null | undefined;
let pending: Promise<BangumiMirror[]> | undefined;
let retryAt = 0;
const listeners = new Set<() => void>();

function parseDirectory(value: unknown): BangumiMirrorDirectory | null {
  const cached = value as Partial<BangumiMirrorDirectory> | null;
  const expiresAt = cached?.expiresAt;
  const entries = cached?.mirrors;
  if (
    typeof expiresAt !== 'number' ||
    !Number.isFinite(expiresAt) ||
    expiresAt <= Date.now() ||
    !Array.isArray(entries)
  ) {
    return null;
  }

  const mirrors = entries.flatMap((mirror) => {
    const apiUrl = normalizeBangumiMirrorUrl(mirror?.apiUrl);
    const lainUrl = normalizeBangumiMirrorUrl(mirror?.lainUrl);
    const siteUrl = normalizeBangumiMirrorUrl(mirror?.siteUrl);
    return apiUrl && lainUrl ? [{ apiUrl, lainUrl, siteUrl }] : [];
  });

  return mirrors.length ? { mirrors, expiresAt } : null;
}

function storeDirectory(data: BangumiMirrorDirectory): void {
  directory = data;
  listeners.forEach((listener) => listener());
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(data));
  } catch {
    return;
  }
}

function getCachedDirectory(): BangumiMirrorDirectory | null {
  if (typeof window === 'undefined') return null;
  if (directory === undefined) {
    try {
      directory = parseDirectory(
        JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')
      );
    } catch {
      directory = null;
    }
  }
  return directory && directory.expiresAt > Date.now() ? directory : null;
}

export function getCachedBangumiMirror(): BangumiMirror | undefined {
  return (
    getCachedDirectory()?.mirrors[0] ??
    (retryAt > Date.now() ? BANGUMI_FALLBACK_MIRROR : undefined)
  );
}

export function subscribeBangumiMirrors(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function loadBangumiMirrors(): Promise<BangumiMirror[]> {
  const cached = getCachedDirectory();
  if (cached) return Promise.resolve(cached.mirrors);
  if (typeof window === 'undefined') return Promise.resolve([]);
  if (retryAt > Date.now()) return Promise.resolve([BANGUMI_FALLBACK_MIRROR]);

  pending ??= fetch(BANGUMI_MIRRORS_PATH, {
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  })
    .then(async (response) => {
      const data = response.ok ? parseDirectory(await response.json()) : null;
      if (!data) throw new Error('没有可用的 Bangumi 镜像站');
      storeDirectory(data);
      return data.mirrors;
    })
    .catch(() => {
      retryAt = Date.now() + RETRY_DELAY;
      listeners.forEach((listener) => listener());
      return [BANGUMI_FALLBACK_MIRROR];
    })
    .finally(() => {
      pending = undefined;
    });

  return pending;
}
