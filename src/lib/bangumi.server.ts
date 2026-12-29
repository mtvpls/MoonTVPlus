/* eslint-disable @typescript-eslint/no-explicit-any */

import { HttpsProxyAgent } from 'https-proxy-agent';
import { BANGUMI_FALLBACK_MIRROR } from './bangumi-mirrors';
import { getBangumiMirrors } from './bangumi-mirrors.server';

export type AnimeDataSource =
  | 'direct'
  | 'server-proxy'
  | 'custom-baseurl'
  | 'sakura';

export const DEFAULT_BANGUMI_BASE_URL = 'https://api.bgm.tv';

export function isCloudflareEnvironment(): boolean {
  return (
    process.env.CF_PAGES === '1' || process.env.BUILD_TARGET === 'cloudflare'
  );
}

export function normalizeBangumiBaseUrl(baseUrl?: string): string {
  const normalized = (baseUrl || DEFAULT_BANGUMI_BASE_URL)
    .trim()
    .replace(/\/+$/, '');
  return normalized || DEFAULT_BANGUMI_BASE_URL;
}

// The directory lookup is shared. Cancel only this caller's wait.
async function waitForMirrors(proxy?: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const directory = getBangumiMirrors(proxy);
  if (!signal) return directory;

  let abort: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([directory, cancelled]);
  } finally {
    signal.removeEventListener('abort', abort!);
  }
}

export async function fetchBangumiFromServer(
  path: string,
  options?: {
    baseUrl?: string;
    proxy?: string;
    signal?: AbortSignal;
    mode?: 'direct' | 'custom-baseurl' | 'sakura';
  }
): Promise<Response> {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const proxy = options?.proxy?.trim();
  const mode = options?.mode || 'direct';
  const mirrors =
    mode === 'sakura'
      ? (await waitForMirrors(proxy, options?.signal)).mirrors.concat(BANGUMI_FALLBACK_MIRROR)
      : [];
  const baseUrls =
    mode === 'sakura'
      ? Array.from(new Set(mirrors.map((mirror) => mirror.apiUrl)))
      : [
          mode === 'custom-baseurl'
            ? normalizeBangumiBaseUrl(options?.baseUrl)
            : DEFAULT_BANGUMI_BASE_URL,
        ];

  let lastResponse: Response | undefined;
  for (const baseUrl of baseUrls) {
    try {
      options?.signal?.throwIfAborted();
      lastResponse = await fetchBangumiUrl(`${baseUrl}${normalizedPath}`, proxy, options?.signal);
      if (lastResponse.ok || mode !== 'sakura') return lastResponse;
    } catch (error) {
      if (options?.signal?.aborted || mode !== 'sakura') throw error;
    }
  }
  if (lastResponse) return lastResponse;
  throw new Error('没有可用的 Bangumi 镜像站');
}

async function fetchBangumiUrl(url: string, proxy?: string, signal?: AbortSignal): Promise<Response> {
  const proxyUrl = proxy?.trim();

  if (isCloudflareEnvironment()) {
    return fetch(url, {
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'identity',
        'User-Agent': 'MoonTVPlus/1.0 (https://github.com)',
      },
      signal: signal ?? AbortSignal.timeout(15000),
    }) as Promise<Response>;
  }

  const fetchOptions: any = {
    headers: {
      Accept: 'application/json',
      'Accept-Encoding': 'identity',
      'User-Agent': 'MoonTVPlus/1.0 (https://github.com)',
    },
    signal: signal ?? AbortSignal.timeout(proxyUrl ? 30000 : 15000),
  };

  if (proxyUrl) {
    fetchOptions.agent = new HttpsProxyAgent(proxyUrl, {
      timeout: 30000,
      keepAlive: false,
    });
  }

  return fetch(url, fetchOptions) as Promise<Response>;
}
