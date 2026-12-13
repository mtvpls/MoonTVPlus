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
