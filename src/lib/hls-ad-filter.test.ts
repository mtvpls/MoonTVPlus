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
