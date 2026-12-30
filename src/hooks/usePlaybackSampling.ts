import { type RefObject, useEffect, useState } from 'react';

import type { EpisodeProbes } from '@/lib/episode-probes';
import { qualityFromWidth } from '@/lib/media-probe.client';
import { playingBandwidth } from '@/lib/playback-bandwidth';

/** Only observe the attached player. Playback events never start a probe. */
export function usePlaybackSampling(
  container: RefObject<HTMLElement>, results: EpisodeProbes, key: string,
  loading: boolean, failed: boolean
) {
  const [rate, setRate] = useState(1);
  useEffect(() => {
    const root = container.current;
    if (!root || loading || failed) return;
    let lastRead = -Infinity;
    const sample = (event?: Event) => {
      const video = root.querySelector<HTMLVideoElement>('video.art-video');
      if (!video || (event && event.target !== video)) return;
      setRate(video.playbackRate || 1);
      if (video.error || video.readyState < 2 || !video.videoWidth) return;
      const now = performance.now();
      if (event?.type === 'timeupdate' && now - lastRead < 1500) return;
      lastRead = now;
      const hls = video.hls;
      const measured = hls && playingBandwidth(hls);
      const bps = hls?.levels?.[hls.currentLevel]?.bitrate;
      const bitrate = measured?.bitrate ?? (bps > 0 ? `${(bps / 1e6).toFixed(1)} Mbps` : undefined);
      results.recordPlayback(key, qualityFromWidth(Math.max(video.videoWidth, video.videoHeight)), bitrate, measured?.speed);
    };
    const events = ['loadeddata', 'playing', 'ratechange', 'timeupdate', 'progress'];
    events.forEach(name => root.addEventListener(name, sample, true));
    sample();
    return () => events.forEach(name => root.removeEventListener(name, sample, true));
  }, [container, results, key, loading, failed]);
  return rate;
}
