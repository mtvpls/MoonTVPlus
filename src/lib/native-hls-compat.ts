/** Native HLS compatibility for the tested CMS/CDN pair.
 * Only proxy the manifest, not the JPEG-named media segments.
 * Other sources and explicit non-HLS URLs are left untouched. */
export function getCompatibleNativeHlsUrl(
  url: string,
  source: string,
  origin: string,
  adBlock: boolean,
  token = ''
): string | null {
  if (source.toLowerCase() !== 'iqiyizyapi.com') return null;
  try {
    let original = new URL(url, origin);
    if (original.origin === origin &&
        ['/api/proxy-m3u8', '/api/proxy/vod/m3u8', '/api/proxy/m3u8'].includes(original.pathname)) {
      token = token || original.searchParams.get('token') || '';
      const upstream = original.searchParams.get('url');
      if (!upstream) return null;
      original = new URL(upstream);
    }
    if (original.protocol !== 'https:' ||
        original.hostname !== 'play.ly166.com' ||
        !/\.m3u8?$/i.test(original.pathname)) return null;
    const params = new URLSearchParams({ url: original.href, source });
    if (token) params.set('token', token);
    if (!adBlock) params.set('adblock', 'false');
    return new URL('/api/proxy-m3u8?' + params.toString(), origin).href;
  } catch {
    return null;
  }
}

/** HLS.js can filter directly in its manifest/level loader. Do not send an
 * ordinary direct source back through the same failing native manifest proxy.
 * Explicit same-origin proxy URLs retain their configured routing and token. */
export function getTVHlsJsPlaybackUrl(
  url: string,
  origin: string,
  adBlock: boolean
): string {
  if (!adBlock) return url;
  try {
    const parsed = new URL(url, origin);
    if (parsed.origin === origin &&
        ['/api/proxy/vod/m3u8', '/api/proxy-m3u8'].includes(parsed.pathname)) {
      parsed.searchParams.set('adblock', 'true');
      return parsed.href;
    }
  } catch { /* Leave existing playback URLs unchanged. */ }
  return url;
}
