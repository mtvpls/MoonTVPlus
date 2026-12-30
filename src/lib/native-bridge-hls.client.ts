import { filterAdsFromM3U8 } from './hls-ad-filter.client';
import { getTVBoxLiveApiPath } from './tvbox-live.shared';

export function isBridgeStream(url: string) {
  return getTVBoxLiveApiPath(url) === '/api/stream';
}

// Bridge segment URLs carry the original address in a base64url parameter.
// Only inspect the name. Keep the bridge URL, headers and token for playback.
function segmentName(uri: string) {
  if (!isBridgeStream(uri)) return uri;
  try {
    const encoded = new URL(uri, location.href).searchParams.get('u');
    return encoded ? atob(encoded.replace(/-/g, '+').replace(/_/g, '/')) : uri;
  } catch {
    return uri;
  }
}

// The bridge may be reachable only from the viewer's network. Never forward
// its URL or credentials to the public playlist proxy.
export async function filteredBridgeVod(
  url: string,
  source: string,
  customCode: string,
  signal: AbortSignal
): Promise<string> {
  const request = new AbortController();
  const abort = () => request.abort();
  if (signal.aborted) return url;
  signal.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, 2500);
  try {
    const response = await fetch(url, { signal: request.signal });
    if (!response.ok || !response.body) return url;
    // A bridge may return the media itself even if the source declared HLS.
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let text = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 1024 * 1024) return url;
      text += decoder.decode(value, { stream: true });
      if (bytes >= 16 && !text.trimStart().startsWith('#EXTM3U')) return url;
    }
    text += decoder.decode();
    // Live playlists need reloading and masters need native rendition selection.
    if (
      !text.trimStart().startsWith('#EXTM3U') ||
      !/^#EXT-X-ENDLIST\s*$/m.test(text)
    )
      return url;
    const filtered = filterAdsFromM3U8(source, text, customCode, segmentName);
    if (filtered === text || !/^#EXTINF:/m.test(filtered)) return url;

    const absolute = (uri: string) => new URL(uri, response.url || url).href;
    const playlist = filtered
      .split('\n')
      .map((line) => {
        const trimmed = line.trim();
        if (!trimmed) return line;
        if (!trimmed.startsWith('#')) return absolute(trimmed);
        return line.replace(
          /\bURI="([^"]+)"/g,
          (_, uri) => `URI="${absolute(uri)}"`
        );
      })
      .join('\n');
    return 'data:application/vnd.apple.mpegurl,' + encodeURIComponent(playlist);
  } catch {
    // Cross-origin reads can fail while native playback still works.
    return url;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
    request.abort();
  }
}
