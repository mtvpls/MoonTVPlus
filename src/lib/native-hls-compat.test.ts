import { getCompatibleNativeHlsUrl, getTVHlsJsPlaybackUrl } from './native-hls-compat';

const origin = 'https://tv.example';
const source = 'iqiyizyapi.com';
const url = 'https://play.ly166.com:65/videos/example/index.m3u8';
const make = (input: string, key = source, adBlock = true, token = '') =>
  getCompatibleNativeHlsUrl(input, key, origin, adBlock, token);

test('uses the manifest proxy without proxying media segments', () => {
  const result = new URL(make(url)!);
  expect(result.pathname).toBe('/api/proxy-m3u8');
  expect(result.searchParams.get('url')).toBe(url);
  expect(result.searchParams.get('source')).toBe(source);
  expect(result.searchParams.has('proxySegments')).toBe(false);
  expect(result.searchParams.has('adblock')).toBe(false);
});

test('preserves the ad-block toggle and proxy token', () => {
  const result = new URL(make(url, source, false, 'test-token')!);
  expect(result.searchParams.get('adblock')).toBe('false');
  expect(result.searchParams.get('token')).toBe('test-token');
});

test('unwraps the full proxy and does not nest existing manifest proxies', () => {
  const expected = make(url);
  expect(make('/api/proxy/vod/m3u8?url=' + encodeURIComponent(url))).toBe(expected);
  expect(make(expected!)).toBe(expected);
});

test('leaves other sources, domains, files and external proxy URLs alone', () => {
  expect(make(url, 'openlist')).toBeNull();
  expect(make('https://other.example/index.m3u8')).toBeNull();
  expect(make(url.replace('.m3u8', '.mp4'))).toBeNull();
  expect(make('https://other.example/api/proxy-m3u8?url=' + encodeURIComponent(url))).toBeNull();
});

describe('TV HLS.js fallback routing', () => {
  const direct = 'https://v.example/film/index.m3u8';
  test('ordinary direct sources do not reuse the native proxy', () => {
    expect(getTVHlsJsPlaybackUrl(direct, origin, true)).toBe(direct);
  });
  test('preserves explicit full proxy mode and enables server filtering', () => {
    const result = new URL(getTVHlsJsPlaybackUrl(
      '/api/proxy/vod/m3u8?url=' + encodeURIComponent(direct) + '&source=test&adblock=false',
      origin, true
    ));
    expect(result.pathname).toBe('/api/proxy/vod/m3u8');
    expect(result.searchParams.get('url')).toBe(direct);
    expect(result.searchParams.get('source')).toBe('test');
    expect(result.searchParams.getAll('adblock')).toEqual(['true']);
  });
  test('preserves tokens and does not wrap private or external paths', () => {
    const result = new URL(getTVHlsJsPlaybackUrl(
      '/api/proxy-m3u8?url=' + encodeURIComponent(direct) + '&token=test-token',
      origin, true
    ));
    expect(result.searchParams.get('token')).toBe('test-token');
    expect(getTVHlsJsPlaybackUrl('/api/openlist/play?id=1', origin, true)).toBe('/api/openlist/play?id=1');
    expect(getTVHlsJsPlaybackUrl('https://v.example/api/proxy-m3u8?x=1', origin, true)).toBe('https://v.example/api/proxy-m3u8?x=1');
    expect(getTVHlsJsPlaybackUrl('/api/proxy-m3u8?adblock=false', origin, false)).toBe('/api/proxy-m3u8?adblock=false');
  });
});
