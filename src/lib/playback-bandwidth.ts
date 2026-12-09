// Download speed is reported in binary KB/s or MB/s. Media bitrate is decimal bits/s.
export function playbackBandwidthRatio(
  sample: { loadSpeed: string; bitrate: string },
  playbackRate: number
): number | undefined {
  const speed = /^([\d.]+) (KB|MB)\/s$/.exec(sample.loadSpeed);
  const bitrate = /^([\d.]+) (Kbps|Mbps)$/.exec(sample.bitrate);
  if (!speed || !bitrate || !(playbackRate > 0)) return;
  const capacity = Number(speed[1]) * (speed[2] === 'MB' ? 1024 ** 2 : 1024) * 8;
  const demand = Number(bitrate[1]) * (bitrate[2] === 'Mbps' ? 1000000 : 1000) * playbackRate;
  if (capacity > 0 && demand > 0) return capacity / demand;
}

type Fragment = import('hls.js').FragLoadedData;

export function isCachedFragment(data: Fragment) {
  const { start, end } = (data.part?.stats ?? data.frag.stats).loading;
  return performance.getEntriesByName(data.part?.url || data.frag.url, 'resource')
    .some(entry => {
      const timing = entry as PerformanceResourceTiming;
      return timing.startTime >= start && timing.startTime <= end &&
        timing.transferSize === 0 && timing.decodedBodySize > 0;
    });
}

type Transfer = { bytes: number; ms: number; duration: number };
const playerTransfers = new WeakMap<object, Transfer[]>();

/** Observe the real player's last five main fragments without retaining payloads. */
export function recordPlayingFragment(hls: object, data: Fragment) {
  if (data.frag.type !== 'main' || data.frag.sn === 'initSegment') return;
  const { start, end } = (data.part?.stats ?? data.frag.stats).loading;
  const bytes = data.payload.byteLength;
  const duration = data.part?.duration || data.frag.duration;
  if (!(end > start && bytes > 0 && duration > 0) || isCachedFragment(data)) return;
  const samples = playerTransfers.get(hls) ?? [];
  samples.push({ bytes, ms: end - start, duration });
  if (samples.length > 5) samples.shift();
  playerTransfers.set(hls, samples);
}

export function playingBandwidth(hls: object) {
  const samples = playerTransfers.get(hls);
  if (!samples?.length) return;
  let bytes = 0, ms = 0, duration = 0;
  for (const sample of samples) {
    bytes += sample.bytes;
    ms += sample.ms;
    duration += sample.duration;
  }
  if (bytes < 256 * 1024) return;
  const speed = bytes / 1024 / (ms / 1000);
  const bitrate = bytes * 8 / duration;
  return {
    speed: speed >= 1024 ? `${(speed / 1024).toFixed(1)} MB/s` : `${speed.toFixed(1)} KB/s`,
    bitrate: bitrate >= 1e6 ? `${(bitrate / 1e6).toFixed(1)} Mbps` : `${Math.round(bitrate / 1000)} Kbps`,
  };
}
