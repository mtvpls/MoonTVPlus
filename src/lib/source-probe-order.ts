import { playbackBandwidthRatio } from './playback-bandwidth';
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

/** A decoded frame confirms playback, not sustained capacity at the requested rate. */
export function probeTier(info: SourceVideoInfo | undefined, rate: number) {
  if (!info) return 3;
  if (info.frameCheck === 'decode-error') return 5;
  if (info.unsupported || info.hasError) return info.unsupported ? 4 : 5;
  if ((playbackBandwidthRatio(info, rate) ?? 0) >= 1) return 0;
  return probeSpeedKBps(info) > 0 ? 1 : 2;
}

export function probeSpeedKBps(info?: SourceVideoInfo) {
  const match = info?.loadSpeed.match(/^([\d.]+)\s*(KB|MB)\/s$/);
  return match ? Number(match[1]) * (match[2] === 'MB' ? 1024 : 1) : 0;
}

function resolution(quality: string) {
  if (quality === '4K') return 2160;
  if (quality === '2K') return 1440;
  return parseInt(quality, 10) || 0;
}

export function compareProbeResults(a?: SourceVideoInfo, b?: SourceVideoInfo, rate = 1) {
  // Prefer measured bandwidth over a decoded frame with unknown speed.
  const order = probeTier(a, rate) - probeTier(b, rate);
  if (order || !a || !b || a.hasError || a.unsupported || a.frameCheck === 'decode-error') return order;
  return (
    Number(!!a.unstable) - Number(!!b.unstable) ||
    probeSpeedKBps(b) - probeSpeedKBps(a) ||
    Number(!!a.sampledOnly) - Number(!!b.sampledOnly) ||
    resolution(b.quality) - resolution(a.quality) ||
    (a.firstFrameMs || a.pingTime || Number.MAX_VALUE) - (b.firstFrameMs || b.pingTime || Number.MAX_VALUE)
  );
}

/** 卡片展示、排序与点击使用同一线路；正在播放的卡保留实际选中的线路。 */
export function rankSourceCards(
  sources: SearchResult[],
  results: Map<string, SourceVideoInfo>,
  currentSource?: string,
  currentId?: string,
  playbackRate = 1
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
          compareProbeResults(result(a.name), result(b.name), playbackRate) ||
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
          results.get(sourceProbeKey(b)),
          playbackRate
        )
    );
}
