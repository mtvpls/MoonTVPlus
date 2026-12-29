import { resolveProxyAddress } from './ssrf';
import { fetchResolvedMedia } from './resolved-media';

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 5;

/** Only forward media headers. Each destination must pass the same URL policy. */
export async function fetchProxyMedia(
  initialUrl: string,
  signal: AbortSignal,
  kind: 'playlist' | 'segment',
  range?: string | null
): Promise<Response | null> {
  let url = initialUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    signal?.throwIfAborted();
    const address = await resolveProxyAddress(url);
    if (!address) return null;
    const response = await fetchResolvedMedia(url, address, signal, {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      ...(kind === 'playlist'
        ? {
            Accept: '*/*',
            'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
            'Accept-Encoding': 'gzip, deflate, br',
            Referer: new URL(url).origin + '/',
          }
        : {
            Referer: url,
            ...(range && /^bytes=\d+-\d*$/.test(range) ? { Range: range } : {}),
          }),
    });
    if (!REDIRECTS.has(response.status)) return response;
    const location = response.headers.get('location');
    void response.body?.cancel().catch(() => undefined);
    if (!location || hop === MAX_REDIRECTS) break;
    try {
      url = new URL(location, url).href;
    } catch {
      break;
    }
  }
  // A missing, malformed or excessive redirect is an upstream failure.
  return new Response(null, { status: 502 });
}
