type ProbeJob = { start: () => void; cancel: () => void; representative: boolean };

/** Round-robin by site, with priority for the first testable line of an expanded card. */
class PanelProbeQueue {
  private readonly pending = new Map<string, ProbeJob[]>();
  private readonly activeBySite = new Map<string, number>();
  private active = 0;
  private scheduled = false;

  constructor(private limit: number, private signal: AbortSignal) {
    signal.addEventListener('abort', () => {
      this.pending.forEach(jobs => jobs.forEach(job => job.cancel()));
      this.pending.clear();
    }, { once: true });
  }

  run<T>(site: string, work: () => Promise<T>, representative = false): Promise<T> {
    return new Promise((resolve, reject) => {
      const cancel = () => reject(new DOMException('测速已取消', 'AbortError'));
      if (this.signal.aborted) return cancel();
      const jobs = this.pending.get(site) ?? [];
      const start = () => {
        this.active++;
        this.activeBySite.set(site, (this.activeBySite.get(site) ?? 0) + 1);
        void Promise.resolve().then(() => {
          if (this.signal.aborted) throw new DOMException('测速已取消', 'AbortError');
          return work();
        }).then(resolve, reject).finally(() => {
          this.active--;
          const left = (this.activeBySite.get(site) ?? 1) - 1;
          if (left) this.activeBySite.set(site, left);
          else this.activeBySite.delete(site);
          this.pump();
        });
      };
      jobs.push({ start, cancel, representative });
      this.pending.set(site, jobs);
      if (!this.scheduled) {
        this.scheduled = true;
        void Promise.resolve().then(() => { this.scheduled = false; this.pump(); });
      }
    });
  }

  private pump() {
    while (!this.signal.aborted && this.active < this.limit) {
      const sites = Array.from(this.pending.keys()).filter(key => (this.activeBySite.get(key) ?? 0) < 2);
      const site = sites.find(key => !this.activeBySite.has(key) && this.pending.get(key)![0].representative)
        ?? sites.find(key => !this.activeBySite.has(key)) ?? sites[0];
      if (site === undefined) return;
      const jobs = this.pending.get(site)!;
      this.pending.delete(site);
      const job = jobs.shift()!;
      if (jobs.length) this.pending.set(site, jobs);
      job.start();
    }
  }
}

export function createPanelProbes(signal: AbortSignal) {
  return { signal, prepare: new PanelProbeQueue(6, signal), media: new PanelProbeQueue(2, signal) };
}
export type PanelProbes = ReturnType<typeof createPanelProbes>;
