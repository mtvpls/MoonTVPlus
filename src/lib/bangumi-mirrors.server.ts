import { isCloudflareEnvironment } from './bangumi.server';
import {
  type BangumiMirror,
  type BangumiMirrorDirectory,
  normalizeBangumiMirrorUrl,
} from './bangumi-mirrors';
import { safeFetch } from './safe-http';

const MIRROR_DIRECTORY_URL = 'https://bangumi.wiki/api/v1/mirrors';
const MIRROR_CACHE_TTL = 6 * 60 * 60 * 1000;
const MIRROR_RETRY_TTL = 30 * 1000;

interface MirrorDirectoryEntry {
  status?: string;
  url?: string;
  recommended?: boolean;
  weight?: number;
  services?: ({ id?: string; urls?: unknown } | null)[];
}

interface MirrorLookup {
  proxy: string;
  expiresAt: number;
  result: Promise<BangumiMirrorDirectory>;
}

let lookup: MirrorLookup | undefined;

async function fetchMirrorDirectory(proxy: string): Promise<BangumiMirror[]> {
  const options: RequestInit = {
    headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  };
  const response = proxy
    ? await safeFetch(MIRROR_DIRECTORY_URL, options, proxy)
    : await fetch(MIRROR_DIRECTORY_URL, options);
  if (!response.ok) return [];

  const directory = (await response.json()) as {
    mirrors?: (MirrorDirectoryEntry | null)[];
  } | null;
  const entries = directory?.mirrors;
  if (!Array.isArray(entries)) return [];

  return entries
    .flatMap((entry) => {
      const services = entry?.services;
      if (entry?.status !== 'active' || !Array.isArray(services)) {
        return [];
      }

      const serviceUrl = (id: string) => {
        const urls = services.find((service) => service?.id === id)?.urls;
        return Array.isArray(urls)
          ? normalizeBangumiMirrorUrl(urls[0])
          : undefined;
      };
      const apiUrl = serviceUrl('api');
      const lainUrl = serviceUrl('lain');
      if (!apiUrl || !lainUrl) return [];

      return [
        {
          mirror: {
            apiUrl,
            lainUrl,
            siteUrl: serviceUrl('main') ?? normalizeBangumiMirrorUrl(entry.url),
          },
          recommended: Number(entry.recommended === true),
          weight:
            typeof entry.weight === 'number' && Number.isFinite(entry.weight)
              ? entry.weight
              : 0,
        },
      ];
    })
    .sort(
      (first, second) =>
        second.recommended - first.recommended || second.weight - first.weight
    )
    .map(({ mirror }) => mirror);
}

export function getBangumiMirrors(
  proxy?: string
): Promise<BangumiMirrorDirectory> {
  const proxyUrl =
    isCloudflareEnvironment() ||
    process.env.EDGEONE_PAGES === '1' ||
    process.env.BUILD_TARGET === 'edgeone'
      ? ''
      : proxy?.trim() || '';

  if (lookup?.proxy === proxyUrl && lookup.expiresAt > Date.now()) {
    return lookup.result;
  }

  const entry: MirrorLookup = {
    proxy: proxyUrl,
    expiresAt: Infinity,
    result: fetchMirrorDirectory(proxyUrl)
      .catch(() => [])
      .then((mirrors) => {
        entry.expiresAt =
          Date.now() + (mirrors.length ? MIRROR_CACHE_TTL : MIRROR_RETRY_TTL);
        return { mirrors, expiresAt: entry.expiresAt };
      }),
  };
  lookup = entry;
  return entry.result;
}
