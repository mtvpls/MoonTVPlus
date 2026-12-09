import type { SourceVideoInfo } from './types';

type ProbeJob = {
  site: string;
  origin: string;
  priority: number;
  idle: boolean;
  start: () => void;
  cancel: () => void;
};
type ProbeWork<T> = (signal: AbortSignal, progress: () => void) => Promise<T>;

/** Only identical final URLs and compatible playback options may share one check. */
export class PanelSamples {
  private readonly samples = new Map<string, { shared: boolean; result: Promise<SourceVideoInfo> }>();

  run(key: string, check: (shared: () => boolean) => Promise<SourceVideoInfo>) {
    const existing = this.samples.get(key);
    if (existing) {
      existing.shared = true;
      return existing.result;
    }
    const entry: { shared: boolean; result: Promise<SourceVideoInfo> } = {
      shared: false, result: Promise.resolve().then(() => check(() => entry.shared)),
    };
    entry.result = entry.result.catch(error => {
      this.samples.delete(key);
      throw error;
    });
    this.samples.set(key, entry);
    return entry.result;
  }
}

const IDLE_MS = 800;
const HARD_LIMIT = 24;
const SITE_HARD_LIMIT = 12;

// HTTP/1.1 and opaque CDNs may have only six connections. Leave one for playback.
// The two queues share this guard, including when a playlist points at a different CDN.
function connectionPool() {
  const multiplexed = new Set<string>();
  const used = new Map<string, number>();
  const remember = (entry: PerformanceResourceTiming) => {
    if (/^h[23]/.test(entry.nextHopProtocol)) multiplexed.add(new URL(entry.name).origin);
  };
  if (typeof window !== 'undefined') {
    for (const type of ['navigation', 'resource']) {
      performance.getEntriesByType(type).forEach(entry => remember(entry as PerformanceResourceTiming));
    }
  }
  return {
    available: (origin: string) => !origin || multiplexed.has(origin) || (used.get(origin) ?? 0) < 5,
    take(origin: string) {
      used.set(origin, (used.get(origin) ?? 0) + 1);
    },
    release(origin: string, url: string) {
      const left = (used.get(origin) ?? 1) - 1;
      if (left) used.set(origin, left);
      else used.delete(origin);
      if (origin && !multiplexed.has(origin)) {
        performance.getEntriesByName(url, 'resource').forEach(entry => remember(entry as PerformanceResourceTiming));
      }
    },
  };
}

class PanelProbeQueue {
  private readonly pending: ProbeJob[] = [];
  private readonly active = new Set<ProbeJob>();
  private readonly signal: AbortSignal;
  private readonly limit: number;
  private readonly connections: ReturnType<typeof connectionPool>;
  private readonly wake: () => void;
  private readonly constrained: () => boolean;

  constructor(signal: AbortSignal, limit: number, connections: ReturnType<typeof connectionPool>,
    wake: () => void, constrained: () => boolean) {
    this.signal = signal;
    this.limit = limit;
    this.connections = connections;
    this.wake = wake;
    this.constrained = constrained;
    signal.addEventListener('abort', () => {
      this.pending.splice(0).forEach(job => job.cancel());
    }, { once: true });
  }

  verify<T>(site: string, work: () => Promise<T>, url?: string) {
    return this.run(site, work, -1, url, false);
  }

  probe<T>(site: string, work: ProbeWork<T>, representative: boolean, url?: string, elastic = true) {
    return this.run(site, work, representative ? 0 : 1, url, elastic);
  }

  private run<T>(site: string, work: ProbeWork<T>, priority: number, url: string | undefined, elastic: boolean): Promise<T> {
    return new Promise((resolve, reject) => {
      const cancel = () => reject(new DOMException('测速已取消', 'AbortError'));
      if (this.signal.aborted) return cancel();
      const target = url ? new URL(url, typeof location === 'undefined' ? undefined : location.href) : null;
      const origin = target?.origin ?? '';
      const start = () => {
        this.active.add(job);
        this.connections.take(origin);
        let timer: ReturnType<typeof setTimeout> | undefined;
        // Lend capacity without restarting or shortening the original request.
        const progress = () => {
          if (!elastic) return;
          job.idle = false;
          clearTimeout(timer);
          timer = setTimeout(() => {
            job.idle = true;
            this.wake();
          }, IDLE_MS);
        };
        progress();
        void Promise.resolve().then(() => {
          if (this.signal.aborted) throw new DOMException('测速已取消', 'AbortError');
          return work(this.signal, progress);
        }).then(resolve, reject).finally(() => {
          clearTimeout(timer);
          this.active.delete(job);
          this.connections.release(origin, target?.href ?? '');
          this.wake();
        });
      };
      const job = { site, priority, origin, start, cancel, idle: false };
      this.pending.push(job);
      this.wake();
    });
  }

  pump() {
    while (!this.signal.aborted && this.pending.length && this.active.size < HARD_LIMIT) {
      const constrained = this.constrained();
      const counts = new Map<string, { total: number; busy: number }>();
      let busy = 0;
      this.active.forEach(job => {
        const count = counts.get(job.site) ?? { total: 0, busy: 0 };
        count.total++;
        if (!job.idle || constrained) {
          count.busy++;
          busy++;
        }
        counts.set(job.site, count);
      });
      if (busy >= (constrained ? 2 : this.limit)) return;
      let index = -1;
      let best = Infinity;
      this.pending.forEach(({ site, priority, origin }, i) => {
        const count = counts.get(site);
        if (count && (count.total >= SITE_HARD_LIMIT || count.busy >= 6)) return;
        if (!this.connections.available(origin)) return;
        const rank = priority * (SITE_HARD_LIMIT + 1) + (count?.total ?? 0);
        if (rank < best) {
          index = i;
          best = rank;
        }
      });
      if (index < 0) return;
      this.pending.splice(index, 1)[0].start();
    }
  }
}

export function createPanelProbes(signal: AbortSignal, buffering = () => false) {
  const connections = connectionPool();
  let scheduled = false;
  const wake = () => {
    if (scheduled || signal.aborted) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      media.pump();
      prepare.pump();
    });
  };
  const prepare = new PanelProbeQueue(signal, 16, connections, wake, () => false);
  const media = new PanelProbeQueue(signal, 8, connections, wake, buffering);
  return {
    signal, prepare, media,
    samples: new PanelSamples(),
    candidates: new Map<string, { sample: SourceVideoInfo; verify: () => Promise<SourceVideoInfo> }>(),
    checked: new WeakSet<SourceVideoInfo>(),
    checksLeft: 2,
  };
}
export type PanelProbes = ReturnType<typeof createPanelProbes>;
