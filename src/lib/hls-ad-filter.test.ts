import { stripAdSegments } from './hls-ad-filter';

const sample = "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:5\n#EXT-X-MEDIA-SEQUENCE:0\n#EXTINF:5.006256,\nindexBfCcDc5g54C37fF4.png\n#EXT-X-DISCONTINUITY\n#EXT-X-KEY:METHOD=NONE\n#EXT-X-CUE-OUT:DURATION=17.578\n#EXTINF:7.933333,\n/stream/6afe98178988f1cd78505321/index0.ts\n#EXTINF:8.333333,\n/stream/6afe98178988f1cd78505321/index1.ts\n#EXTINF:1.300000,\n/stream/6afe98178988f1cd78505321/index2.ts\n#EXT-X-DISCONTINUITY\n#EXT-X-CUE-IN\n#EXTINF:5.006256,\nindex5eaDG78cc0ca6aFa.png\n#EXT-X-ENDLIST\n";
const expected = "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:5\n#EXT-X-MEDIA-SEQUENCE:0\n#EXTINF:5.006256,\nindexBfCcDc5g54C37fF4.png\n#EXT-X-DISCONTINUITY\n#EXT-X-KEY:METHOD=NONE\n#EXTINF:5.006256,\nindex5eaDG78cc0ca6aFa.png\n#EXT-X-ENDLIST\n";

test('removes three cue-marked ad segments and preserves the splice boundary', () => expect(stripAdSegments(sample)).toBe(expected));
test('is idempotent and preserves normal discontinuities', () => expect(stripAdSegments(expected)).toBe(expected));
test.each([
  sample.replace('#EXT-X-CUE-IN\n', ''),
  sample.replace('#EXT-X-ENDLIST\n', ''),
  sample.replace('METHOD=NONE', 'METHOD=AES-128,URI="key"'),
  sample.replace('#EXTINF:7.933333,', '#EXT-X-UNKNOWN:1\n#EXTINF:7.933333,'),
])('preserves unsupported or ambiguous playlists', (playlist) => expect(stripAdSegments(playlist)).toBe(playlist));


describe('AdGuard 1.1 repeated foreign-directory groups', () => {
  const header = '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:5\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXT-X-MEDIA-SEQUENCE:0\n';
  const movie = (group: string) => Array.from({ length: 40 }, (_, i) =>
    '#EXTINF:2,\nhttps://movie.example/20261203/D3dFrega/1189kb/hls/' + group + '-' + i + '.ts\n'
  ).join('');
  const ad = '#EXT-X-DISCONTINUITY\n#EXT-X-KEY:METHOD=NONE\n' +
    [3, 3, 5, 3, 3, 0.64].map((s, i) =>
      '#EXTINF:' + s + ',\n/20261119/VD50zTBF/10069kb/hls/ad' + i + '.ts\n'
    ).join('');
  const boundary = '#EXT-X-DISCONTINUITY\n';
  const end = '#EXT-X-ENDLIST\n';
  const sample = header + movie('a') + ad + boundary + movie('b') + ad + boundary + movie('c') + ad + end;
  const expected = header + movie('a') + boundary + movie('b') + boundary + movie('c') + end;
  const single = header + movie('a') + ad + boundary + movie('b') + end;
  const ordinary = header + movie('a') + boundary + movie('b') + end;
  const sameDirectory = sample.replaceAll('/20261119/VD50zTBF/10069kb/hls/', '/20261203/D3dFrega/1189kb/hls/');

  test('removes all three identical ad groups including the tail, retaining splice boundaries', () => {
    expect(stripAdSegments(sample)).toBe(expected);
    expect(stripAdSegments(expected)).toBe(expected);
  });

  test('preserves a single foreign-directory insert', () => expect(stripAdSegments(single)).toBe(single));
  test('preserves ordinary discontinuities', () => expect(stripAdSegments(ordinary)).toBe(ordinary));
  test('preserves repeated same-directory content', () => expect(stripAdSegments(sameDirectory)).toBe(sameDirectory));
  test('preserves groups when URI identities differ', () => {
    const other = ad.replaceAll('/ad', '/different');
    const distinct = header + movie('a') + ad + boundary + movie('b') + other + end;
    expect(stripAdSegments(distinct)).toBe(distinct);
  });
  test('preserves playlists with unsupported tags or encryption', () => {
    for (const playlist of [
      sample.replace(end, ''),
      sample.replace('METHOD=NONE', 'METHOD=AES-128,URI="key"'),
      sample.replace('#EXTINF:3,', '#EXT-X-UNKNOWN:1\n#EXTINF:3,'),
    ]) expect(stripAdSegments(playlist)).toBe(playlist);
  });
});


describe('AdGuard 1.2 PPVOD injected groups', () => {
  const head = '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:8\n#EXT-X-MEDIA-SEQUENCE:0\n';
  const end = '#EXT-X-ENDLIST\n';
  const disc = '#EXT-X-DISCONTINUITY\n';
  const marker = '# ppvod-ad-injected v1\n';
  const movie = (prefix: string) => Array.from({ length: 40 }, (_, i) =>
    '#EXTINF:4.000000,\n' + prefix + i + '.ts\n'
  ).join('');
  const ad = marker + disc + [4, 4, 4, 4, 4, 4, 1.76].map((s, i) =>
    '#EXTINF:' + s + ',\n/20261003/84_9109598f/2000k/hls/ad' + i + '.ts\n'
  ).join('');
  const sample = head + movie('a') + ad + disc + movie('b') + ad + disc + movie('c') + end;
  const expected = head + movie('a') + disc + movie('b') + disc + movie('c') + end;
  const absolute = (playlist: string) => playlist.replace(/^(?!#)(\S+\.ts)$/gm, (_, uri) =>
    'https://example.test' + (uri.startsWith('/') ? uri : '/20261203/main/2000k/hls/' + uri)
  );
  test('removes marked repeated groups for relative and absolute movie URLs', () => {
    expect(stripAdSegments(sample)).toBe(expected);
    expect(stripAdSegments(absolute(sample))).toBe(absolute(expected));
    expect(stripAdSegments(expected)).toBe(expected);
  });
  test('distinguishes upstream directories even after full VOD proxy rewriting', () => {
    const wrap = (playlist: string, origin: string) =>
      absolute(playlist).replace(/^(https:\/\/[^\n]+)$/gm, (_, uri) =>
        origin + '/api/proxy/vod/segment?url=' + encodeURIComponent(uri) + '&source=cj.lzcaiji.com'
      );
    for (const origin of ['https://tv.example', '']) {
      const filtered = wrap(expected, origin);
      expect(stripAdSegments(wrap(sample, origin))).toBe(filtered);
      expect(stripAdSegments(filtered)).toBe(filtered);
      const single = wrap(head + movie('a') + ad + disc + movie('b') + end, origin);
      expect(stripAdSegments(single)).toBe(single);
    }
  });
  test('preserves isolated, unmarked-relative, malformed, or live playlists', () => {
    for (const playlist of [
      head + movie('a') + ad + disc + movie('b') + end,
      sample.split(marker).join(''),
      sample.replace(marker, marker + '# unknown\n'),
      sample.replace(end, ''),
    ]) expect(stripAdSegments(playlist)).toBe(playlist);
  });
});
