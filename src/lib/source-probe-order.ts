import {
  buildSourceTestKey,
  getActiveTVBoxBridgeLine,
  getTVBoxBridgeLines,
} from './tvbox-bridge.shared';
import type { SearchResult, SourceVideoInfo } from './types';

export function sourceProbeKey(source: SearchResult) {
  return buildSourceTestKey(
    source.source,
    source.id,
    getActiveTVBoxBridgeLine(source)?.name
  );
}

function status(info?: SourceVideoInfo) {
  if (!info) return 1;
  if (info.unsupported) return 2;
  return info.hasError ? 3 : 0;
}

export function probeSpeedKBps(info?: SourceVideoInfo) {
  const match = info?.loadSpeed.match(/^([\d.]+)\s*(KB|MB)\/s$/);
  return match ? Number(match[1]) * (match[2] === 'MB' ? 1024 : 1) : 0;
}

export function compareProbeResults(a?: SourceVideoInfo, b?: SourceVideoInfo) {
  const order = status(a) - status(b);
  if (order || !a || !b || status(a) !== 0) return order;
  return (
    probeSpeedKBps(b) - probeSpeedKBps(a) ||
    (a.pingTime || Number.MAX_VALUE) - (b.pingTime || Number.MAX_VALUE)
  );
}

/** 卡片展示、排序与点击使用同一线路；正在播放的卡保留实际选中的线路。 */
export function rankSourceCards(
  sources: SearchResult[],
  results: Map<string, SourceVideoInfo>,
  currentSource?: string,
  currentId?: string
) {
  const current = (s: SearchResult) =>
    s.source === currentSource && s.id === currentId;
  return sources
    .map((source) => {
      const original = getTVBoxBridgeLines(source);
      if (!original.length) return source;
      const result = (name: string) =>
        results.get(buildSourceTestKey(source.source, source.id, name));
      const active = getActiveTVBoxBridgeLine(source) ?? original[0];
      const lines = [...original].sort(
        (a, b) =>
          compareProbeResults(result(a.name), result(b.name)) ||
          Number(b.name === active.name) - Number(a.name === active.name)
      );
      const line = current(source) ? active : lines[0];
      return {
        ...source,
        lines,
        activeLine: line.name,
        episodes: line.episodes,
        episodes_titles: line.episodes_titles,
      };
    })
    .sort(
      (a, b) =>
        Number(current(b)) - Number(current(a)) ||
        compareProbeResults(
          results.get(sourceProbeKey(a)),
          results.get(sourceProbeKey(b))
        )
    );
}
