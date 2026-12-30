import type { SourceVideoInfo } from './types';

/** One store per episode within a single playback page. */
export class EpisodeProbes {
  private readonly previous?: EpisodeProbes;

  constructor(previous?: EpisodeProbes) {
    this.previous = previous;
  }

  // Previous speeds are hints only. They never satisfy this episode's probe.
  previousSpeed(key: string) {
    const info = this.previous?.snapshot().get(key);
    if (!info || info.frameCheck === 'decode-error' || info.unstable || info.hasError || info.unsupported || info.loadSpeed === '未知') return;
    return info.loadSpeed;
  }

  // Late site resolutions may return an already validated shared measurement.
  private readonly validated = new WeakMap<SourceVideoInfo, SourceVideoInfo>();
  private results = new Map<string, SourceVideoInfo>();
  private listeners = new Set<() => void>();

  snapshot = () => this.results;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(next: Map<string, SourceVideoInfo>) {
    this.results = next;
    this.listeners.forEach(listener => listener());
  }

  set(key: string, info: SourceVideoInfo) {
    this.publish(new Map(this.results).set(key, this.validated.get(info) ?? info));
  }

  // Concurrent aliases share the same sample object. Never overwrite a newer
  // manual check or a real playback measurement when validation finishes.
  replaceSample(sample: SourceVideoInfo, result: SourceVideoInfo) {
    this.validated.set(sample, result);
    const next = new Map(this.results);
    next.forEach((value, key) => {
      if (value === sample) next.set(key, result);
    });
    this.publish(next);
  }

  recordFrameFailure(sample: SourceVideoInfo, frameCheck: NonNullable<SourceVideoInfo['frameCheck']>) {
    this.replaceSample(sample, { ...sample, sampledOnly: true, frameCheck });
  }

  recordStartup(key: string, info: SourceVideoInfo) {
    // A failed startup attempt is not a panel measurement. Give it a single
    // independent check only when the panel opens; retain confirmed results.
    if (!info.hasError || info.unsupported) this.set(key, info);
  }

  clear(keys: string[]) {
    const next = new Map(this.results);
    keys.forEach(key => next.delete(key));
    this.publish(next);
  }

  // A manual refresh must not downgrade a decoded line or erase real throughput.
  recordCurrentSample(key: string, sample: SourceVideoInfo) {
    const current = this.results.get(key);
    if (!current || current.hasError || current.unsupported || current.sampledOnly) {
      this.set(key, sample);
      return;
    }
    if (sample.hasError || sample.unsupported) return;
    const useEstimate = (current.loadSpeed === '未知' || current.estimatedSpeed) && sample.loadSpeed !== '未知';
    this.set(key, {
      ...current,
      pingTime: sample.pingTime || current.pingTime,
      bitrate: current.bitrate === '未知' ? sample.bitrate : current.bitrate,
      ...(useEstimate ? { loadSpeed: sample.loadSpeed, estimatedSpeed: true } : {}),
    });
  }

  recordPlayback(key: string, quality: string, bitrate?: string, speed?: string) {
    const previous = this.results.get(key);
    const loadSpeed = speed ?? previous?.loadSpeed ?? '未知';
    const mediaRate = bitrate ?? previous?.bitrate ?? '未知';
    if (previous && !previous.sampledOnly && !previous.hasError && !previous.unsupported &&
        !(speed && previous.estimatedSpeed) && previous.quality === quality && previous.loadSpeed === loadSpeed && previous.bitrate === mediaRate) return;
    this.set(key, {
      quality, loadSpeed, bitrate: mediaRate, unstable: previous?.unstable,
      estimatedSpeed: !speed && !!(previous?.sampledOnly || previous?.estimatedSpeed),
      pingTime: previous?.pingTime ?? 0, firstFrameMs: previous?.firstFrameMs,
    });
  }
}

export function createEpisodeProbeStore() {
  const episodes = new Map<number, EpisodeProbes>();
  return (index: number) => {
    let results = episodes.get(index);
    if (!results) {
      results = new EpisodeProbes(episodes.get(index - 1));
      episodes.set(index, results);
    }
    return results;
  };
}
