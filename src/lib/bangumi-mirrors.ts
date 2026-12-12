export const BANGUMI_MIRRORS_PATH = '/api/bangumi/mirrors';
export const BANGUMI_OFFICIAL_IMAGE_BASE_URL = 'https://lain.bgm.tv';
export const BANGUMI_OFFICIAL_SITE_URL = 'https://bgm.tv';

export interface BangumiMirror {
  apiUrl: string;
  lainUrl: string;
  siteUrl?: string;
}

export const BANGUMI_FALLBACK_MIRROR = {
  apiUrl: 'https://api.gumiban.cfd',
  lainUrl: 'https://lain.gumiban.cfd',
  siteUrl: 'https://gumiban.cfd',
} satisfies BangumiMirror;

export interface BangumiMirrorDirectory {
  mirrors: BangumiMirror[];
  expiresAt: number;
}

export function normalizeBangumiMirrorUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  try {
    const url = new URL(value);
    if (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    ) {
      return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
    }
  } catch {
    return undefined;
  }
}

export function getBangumiImagePath(imageUrl: string): string | null {
  try {
    const { protocol, hostname, pathname, search } = new URL(imageUrl);
    if (
      (protocol === 'https:' || protocol === 'http:') &&
      (hostname === 'bgm.lat' ||
        hostname.endsWith('.bgm.tv') ||
        hostname.endsWith('.bangumi.tv') ||
        hostname.endsWith('.bgm.lat'))
    ) {
      return `${pathname}${search}`;
    }
  } catch {
    return null;
  }
  return null;
}
