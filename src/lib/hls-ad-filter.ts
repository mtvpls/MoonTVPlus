/* Shared conservative HLS VOD ad-segment filter. */
type MediaPart = { line: number; uri: string; seconds: number; directory: string };
type MediaGroup = { start: number; end: number; parts: MediaPart[]; ppvod?: boolean };
const PPVOD_MARKER = '# ppvod-ad-injected v1';

function mediaDirectory(uri: string): string {
  // The full VOD proxy rewrites every media URI to the same endpoint.
  // Recover the original directory before comparing movie and ad groups.
  // Only recognize our exact segment endpoint and a single HTTP(S) URL.
  if (/^(?:https?:\/\/[^/]+)?\/api\/proxy\/vod\/segment\?/i.test(uri)) {
    const matches = uri.match(/[?&]url=[^&#]*/g);
    if (!matches || matches.length !== 1) return '';
    try {
      const upstream = decodeURIComponent(matches[0].slice(5));
      if (!/^https?:\/\/[^/]+\/[^/]/i.test(upstream) ||
          /\/api\/proxy\/vod\/segment(?:[?#]|$)/i.test(upstream)) return '';
      uri = upstream;
    } catch {
      return '';
    }
  }
  // Compare path directories, not CDN hostnames (which may be mirrors).
  const path = uri.split(/[?#]/, 1)[0].replace(/^https?:\/\/[^/]+/i, '');
  return path.slice(0, path.lastIndexOf('/') + 1);
}

/** Infer only repeated, foreign-directory short groups surrounded by the
 * dominant movie directory. Never infer from duration/discontinuity alone. */
function markRepeatedForeignGroups(tags: string[], remove: Set<number>): void {
  const groups: MediaGroup[] = [{ start: 0, end: 0, parts: [] }];
  let ended = false;
  for (let i = 1; i < tags.length; i++) {
    const tag = tags[i];
    const current = groups[groups.length - 1];
    if (!tag) continue;
    if (ended) return;
    if (tag === '#EXT-X-ENDLIST') {
      current.end = i;
      ended = true;
      continue;
    }
    if (tag === PPVOD_MARKER) {
      // The observed PPVOD marker belongs to the immediately following splice.
      // Unknown comments/tags still fail closed.
      if (!current.parts.length || tags[i + 1] !== '#EXT-X-DISCONTINUITY') return;
      continue;
    }
    if (tag === '#EXT-X-DISCONTINUITY') {
      if (!current.parts.length) return;
      const ppvod = tags[i - 1] === PPVOD_MARKER;
      const start = ppvod ? i - 1 : i;
      current.end = start;
      groups.push({ start, end: 0, parts: [], ppvod });
      continue;
    }
    if (tag === '#EXT-X-KEY:METHOD=NONE') continue;
    if (groups.length === 1 && current.parts.length === 0 &&
        /^#EXT-X-(?:VERSION|TARGETDURATION|PLAYLIST-TYPE|MEDIA-SEQUENCE):/.test(tag)) continue;
    if (groups.length === 1 && current.parts.length === 0 &&
        tag === '#EXT-X-INDEPENDENT-SEGMENTS') continue;
    const match = /^#EXTINF:(\d+(?:\.\d+)?),/.exec(tag);
    const uri = tags[i + 1];
    if (!match || !uri || uri.startsWith('#')) return;
    const seconds = Number(match[1]);
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    current.parts.push({ line: i, uri, seconds, directory: mediaDirectory(uri) });
    i++;
  }
  if (!ended || groups.some(g => !g.parts.length)) return;
  const counts = new Map<string, number>();
  let total = 0;
  for (const g of groups) {
    for (const p of g.parts) {
      counts.set(p.directory, (counts.get(p.directory) || 0) + 1);
      total++;
    }
  }
  const main = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0];
  if (!main || main[1] < 20 || main[1] / total < 0.8) return;
  const mainDirectory = main[0];
  const isMain = (g: MediaGroup) => g.parts.every(p => p.directory === mainDirectory);
  const candidates = new Map<string, { group: MediaGroup; interior: boolean }[]>();
  for (let i = 1; i < groups.length; i++) {
    const g = groups[i];
    const directory = g.parts[0].directory;
    const duration = g.parts.reduce((sum, p) => sum + p.seconds, 0);
    const interior = i < groups.length - 1;
    if (g.parts.length < 2 || g.parts.length > 32 ||
        duration < 5 || duration > 90 || !directory ||
        // A bare-filename movie directory is only accepted for explicitly
        // marked PPVOD groups, never as new evidence for unmarked ads.
        (!mainDirectory && !g.ppvod) ||
        directory === mainDirectory ||
        directory.split('/').filter(Boolean).length < 2 ||
        !g.parts.every(p => p.directory === directory) ||
        !isMain(groups[i - 1]) ||
        (interior && !isMain(groups[i + 1]))) continue;
    // Keep marked and unmarked groups separate when matching repeats.
    // The full ordered URI and duration sequence must recur, not merely
    // similar file names or durations. Query strings remain part of identity.
    const fingerprint = JSON.stringify([!!g.ppvod, g.parts.map(p => [p.uri, p.seconds])]);
    const hits = candidates.get(fingerprint) || [];
    hits.push({ group: g, interior });
    candidates.set(fingerprint, hits);
  }
  for (const hits of Array.from(candidates.values())) {
    if (hits.length < 2 || !hits.some(h => h.interior)) continue;
    for (const { group } of hits) {
      // Remove the opening discontinuity and all ad-local tags/segments.
      // Keep the following original discontinuity, or ENDLIST for a tail ad.
      for (let i = group.start; i < group.end; i++) remove.add(i);
    }
  }
}

export function stripAdSegments(content: string): string {
  const lines = content.split(/\r?\n/);
  const tags = lines.map(line => line.trim());
  // Only rewrite complete, simple VOD playlists. Never alter live, master,
  // encrypted, byte-range, fMP4, or timed-metadata playlists automatically.
  if (tags[0] !== '#EXTM3U' ||
      !tags.includes('#EXT-X-ENDLIST') ||
      tags.some(line => /^#EXT-X-(?:STREAM-INF|I-FRAME-STREAM-INF|MEDIA:|MAP:|BYTERANGE:|PART[:\-]|PRELOAD-HINT:|SKIP:|DATERANGE:|PROGRAM-DATE-TIME:|GAP(?:$|:)|DISCONTINUITY-SEQUENCE:)/.test(line) ||
        (line.startsWith('#EXT-X-KEY:') && line !== '#EXT-X-KEY:METHOD=NONE'))) return content;
  const cueOut = /^#EXT-X-CUE-OUT(?::|$)/;
  const cueIn = /^#EXT-X-CUE-IN(?::|$)/;
  const cueCont = /^#EXT-X-CUE-OUT-CONT(?::|$)/;
  const ranges: [number, number][] = [];
  let start = -1;
  for (let i = 0; i < tags.length; i++) {
    if (cueOut.test(tags[i])) {
      if (start !== -1) return content;
      start = i;
    } else if (cueIn.test(tags[i])) {
      if (start === -1) return content;
      ranges.push([start, i]);
      start = -1;
    } else if (cueCont.test(tags[i]) && start === -1) return content;
  }
  if (start !== -1) return content;
  const isMediaUri = (line: string) => !!line && !line.startsWith('#');
  const isPair = (i: number) => i + 1 < tags.length && /^#EXTINF:\d+(?:\.\d+)?,/.test(tags[i]) && isMediaUri(tags[i + 1]);
  // Reject ambiguous ranges, including unknown tags or a split EXTINF/URI.
  const remove = new Set<number>();
  for (const [first, last] of ranges) {
    let count = 0;
    for (let i = first + 1; i < last; i++) {
      const line = tags[i];
      if (!line || cueCont.test(line) || line === '#EXT-X-DISCONTINUITY' || line === '#EXT-X-KEY:METHOD=NONE') continue;
      if (!isPair(i) || i + 1 >= last) return content;
      count++;
      i++;
    }
    if (!count) return content;
    for (let i = first; i <= last; i++) remove.add(i);
  }
  // Do not mix inferred and explicitly marked groups in the same pass.
  if (ranges.length === 0) markRepeatedForeignGroups(tags, remove);
  // Existing URL rules are retained for uncomplicated media pairs; no
  // guessing based on duration, filename numbering, or discontinuity alone.
  const keywords = ['sponsor', '/ad/', '/ads/', 'advert', 'advertisement', '/adjump', 'redtraffic'];
  for (let i = 0; i < tags.length - 1; i++) {
    if (!remove.has(i) && isPair(i) && keywords.some(word => tags[i + 1].toLowerCase().includes(word))) {
      remove.add(i);
      remove.add(i + 1);
    }
  }
  if (!remove.size) return content;
  if (!tags.some((line, i) => line.startsWith('#EXTINF:') && isPair(i) && !remove.has(i))) return content;
  const result: string[] = [];
  let gap = false;
  let previousMedia = false;
  let boundary = false;
  for (let i = 0; i < lines.length; i++) {
    if (remove.has(i)) {
      gap = true;
      if (tags[i] === '#EXT-X-DISCONTINUITY') boundary = true;
      continue;
    }
    if (tags[i] === '#EXT-X-DISCONTINUITY') {
      // Preserve source discontinuities outside removed ranges.
      result.push(lines[i]);
      boundary = true;
      continue;
    }
    if (tags[i].startsWith('#EXTINF:') && isPair(i)) {
      if (gap && previousMedia && !result.slice(-3).some(line => line.trim() === '#EXT-X-DISCONTINUITY')) {
        // Keep a single splice boundary when the ad contained one, or when
        // removal creates a jump between two original media segments.
        if (boundary || gap) result.push('#EXT-X-DISCONTINUITY');
      }
      result.push(lines[i], lines[i + 1]);
      i++;
      previousMedia = true;
      gap = false;
      boundary = false;
      continue;
    }
    result.push(lines[i]);
  }
  return result.join(content.includes('\r\n') ? '\r\n' : '\n');
}
