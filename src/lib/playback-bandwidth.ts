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
