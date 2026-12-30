/** Admit a media probe after resolving a line, tracking its first video-fragment request. */
export type SampleMedia = <R>(sample: (markProgress: (ampleBandwidth?: boolean) => void) => Promise<R>) => Promise<R>;

type Work<T> = (signal: AbortSignal, sampleMedia: SampleMedia) => Promise<T | undefined>;
type TaskKind = 'detail' | 'line' | 'extra';
type Task<T> = { weight: number; kind: TaskKind; site?: string; work: Work<T> };

export function collectQuickSamples<T>(
  discover: (enqueue: (weight: number, work: Work<T>, kind?: TaskKind, site?: string) => void) => Promise<void>,
  isPlayable: (sample: T) => boolean,
  signal: AbortSignal,
  concurrency: number,
  comparisonWindow: ((sample: T) => number) | null = () => 350
): Promise<T[]> {
  const controller = new AbortController();
  const queue: Task<T>[] = [];
  const samples: T[] = [];
  const activeBySite = new Map<string, number>();
  const sampledSites = new Set<string>();
  const media = new Map<Task<T>, number>();
  const ample = new Set<Task<T>>();
  const mediaSites = new Set<string>();
  const nearReady = new Set<Task<T>>();
  const waiting: Array<{ task: Task<T>; start: () => void; cancel: () => void }> = [];

  return new Promise((resolve, reject) => {
    let discovering = true;
    let active = 0;
    let stopAt = Infinity;
    let hardStop = Infinity;
    let finishing = false;
    let hedgeTimer: ReturnType<typeof setTimeout> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function finish() {
      if (controller.signal.aborted) return;
      clearTimeout(timer);
      clearTimeout(hedgeTimer);
      signal.removeEventListener('abort', finish);
      controller.abort();
      queue.length = 0;
      waiting.splice(0).forEach(job => job.cancel());
      resolve(samples);
    }

    function compareNow() {
      const grace = Math.min(800, hardStop - Date.now());
      if (!nearReady.size || grace <= 0) return finish();
      // Give only probes already fetching video data a final chance to finish.
      finishing = true;
      timer = setTimeout(finish, grace);
    }

    function pumpMedia() {
      clearTimeout(hedgeTimer);
      while (!finishing && !controller.signal.aborted && waiting.length && media.size < 4) {
        const now = Date.now();
        const opening = Array.from(media).filter(([task]) => !nearReady.has(task));
        const delayed = opening.filter(([, start]) => now - start >= 500).length;
        // A healthy stream with measured spare capacity, or a stalled manifest,
        // can make room for another site. Never exceed four probes.
        const transferLimit = 2 + ample.size;
        if (media.size - delayed >= transferLimit) {
          const deadlines = opening.map(([, start]) => start + 500).filter(time => time > now);
          if (deadlines.length) hedgeTimer = setTimeout(pumpMedia, Math.min(...deadlines) - now);
          return;
        }
        if (media.size === 3 && transferLimit < 4) {
          // Stagger the fourth probe: let the third report progress before
          // admitting more work onto a potentially congested connection.
          if (opening.length < 3) return;
          const delay = Math.max(...Array.from(media.values())) + 500 - now;
          if (delay > 0) {
            hedgeTimer = setTimeout(pumpMedia, delay);
            return;
          }
        }
        const distinct = waiting.findIndex(job =>
          !Array.from(media.keys()).some(running => running.site === job.task.site)
        );
        if (distinct < 0 && (media.size >= 2 || Array.from(activeBySite).some(([site, count]) =>
          count > 0 && !mediaSites.has(site)))) return;
        waiting.splice(Math.max(0, distinct), 1)[0].start();
      }
    }

    function mediaSlot(task: Task<T>): SampleMedia {
      return sample => new Promise((accept, fail) => {
        const cancel = () => fail(new DOMException('测速已取消', 'AbortError'));
        if (controller.signal.aborted) return cancel();
        waiting.push({ task, cancel, start: () => {
          media.set(task, Date.now());
          if (task.site) mediaSites.add(task.site);
          const markProgress = (ampleBandwidth?: boolean) => {
            if (finishing || controller.signal.aborted) return;
            nearReady.add(task);
            if (ampleBandwidth !== undefined) {
              if (ampleBandwidth) ample.add(task);
              else ample.delete(task);
              pumpMedia();
            }
          };
          Promise.resolve().then(() => sample(markProgress)).then(accept, fail).finally(() => {
            ample.delete(task);
            media.delete(task);
            pumpMedia();
          });
        } });
        pumpMedia();
      });
    }

    function pump() {
      if (controller.signal.aborted) return;
      while (!finishing && active < concurrency && queue.length) {
        const siteLoad = (task: Task<T>) => activeBySite.get(task.site ?? '') ?? 0;
        queue.sort((a, b) => Number(a.kind === 'extra') - Number(b.kind === 'extra') ||
          Number(sampledSites.has(a.site ?? '')) - Number(sampledSites.has(b.site ?? '')) ||
          siteLoad(a) - siteLoad(b) || b.weight - a.weight || Number(a.kind === 'detail') - Number(b.kind === 'detail'));
        const index = queue.findIndex(task => !task.site || siteLoad(task) < 2);
        if (index < 0) break;
        const [task] = queue.splice(index, 1);
        if (task.site) activeBySite.set(task.site, siteLoad(task) + 1);
        if (task.site && task.kind !== 'detail') sampledSites.add(task.site);
        active++;
        void task.work(controller.signal, mediaSlot(task)).then(sample => {
          if (controller.signal.aborted || sample === undefined) return;
          samples.push(sample);
          if (!finishing && comparisonWindow && isPlayable(sample)) {
            const now = Date.now();
            hardStop = Math.min(hardStop, now + 3000);
            const deadline = Math.min(hardStop, now + comparisonWindow(sample));
            if (deadline < stopAt) {
              stopAt = deadline;
              clearTimeout(timer);
              timer = setTimeout(compareNow, deadline - now);
            }
          }
        }).catch(error => {
          if (!controller.signal.aborted) console.warn('快速优选任务失败', error);
        }).finally(() => {
          nearReady.delete(task);
          if (task.site) activeBySite.set(task.site, siteLoad(task) - 1);
          active--;
          pumpMedia();
          if (finishing && !nearReady.size) finish();
          else pump();
        });
      }
      if (!discovering && !active && !queue.length) finish();
    }

    if (signal.aborted) return finish();
    signal.addEventListener('abort', finish, { once: true });
    // Rank a whole synchronous discovery batch before its first site takes both slots.
    let pumpScheduled = false;
    void discover((weight, work, kind = 'line', site) => {
      if (controller.signal.aborted || finishing) return;
      queue.push({ weight, work, kind, site });
      if (!pumpScheduled) {
        pumpScheduled = true;
        void Promise.resolve().then(() => { pumpScheduled = false; pump(); });
      }
    }).catch(error => { reject(error); finish(); }).finally(() => { discovering = false; pump(); });
  });
}
