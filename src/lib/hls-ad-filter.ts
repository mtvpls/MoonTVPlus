/* Shared conservative HLS VOD ad-segment filter. */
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
