// Search, detail requests and media samples share this queue. Once a sample
// succeeds, allow nearby contenders to finish without waiting for a slow site.
export function collectQuickSamples<T>(
  discover: (
    enqueue: (weight: number, work: Work<T>, needsDetail?: boolean) => void,
    noteFallback: (state: 'candidate' | 'resolved') => void
  ) => Promise<void>,
  isPlayable: (sample: T) => boolean,
  signal: AbortSignal,
  concurrency: number
): Promise<T[]> {
  const controller = new AbortController();
  const queue: Array<{ weight: number; needsDetail: boolean; work: Work<T> }> = [];
  const samples: T[] = [];

  return new Promise((resolve, reject) => {
    let discovering = true;
    let active = 0;
    let stopTimer: ReturnType<typeof setTimeout> | undefined;
    let stopAt = Infinity;
    function finishWithin(ms: number) {
      const deadline = Date.now() + ms;
      if (controller.signal.aborted || deadline >= stopAt) return;
      stopAt = deadline;
      clearTimeout(stopTimer);
      stopTimer = setTimeout(finish, ms);
    }

    function finish() {
      if (controller.signal.aborted) return;
      clearTimeout(stopTimer);
      signal.removeEventListener('abort', finish);
      controller.abort();
      queue.length = 0;
      resolve(samples);
    }

    function pump() {
      if (controller.signal.aborted) return;
      while (active < concurrency && queue.length) {
        const task = queue.shift()!;
        active++;
        void task.work(controller.signal)
          .then((sample) => {
            if (controller.signal.aborted || sample === undefined) return;
            samples.push(sample);
            if (isPlayable(sample)) finishWithin(350);
          })
          .catch((error) => {
            if (!controller.signal.aborted) console.warn('快速优选任务失败', error);
          })
          .finally(() => {
            active--;
            pump();
          });
      }
      if (!discovering && !active && !queue.length) finish();
    }

    if (signal.aborted) return finish();
    signal.addEventListener('abort', finish, { once: true });
    void discover((weight, work, needsDetail = false) => {
      if (controller.signal.aborted) return;
      queue.push({ weight, work, needsDetail });
      // At equal weight, sample a resolved line before fetching more details.
      queue.sort((a, b) => b.weight - a.weight || Number(a.needsDetail) - Number(b.needsDetail));
      pump();
    }, (state) => {
      // Measure from the first matching candidate, not from the start of search.
      // Once a bridge URL resolves, give media sampling one short comparison window.
      finishWithin(state === 'resolved' ? 1200 : 4000);
    }).catch((error) => {
      reject(error);
      finish();
    }).finally(() => {
      discovering = false;
      pump();
    });
  });
}

type Work<T> = (signal: AbortSignal) => Promise<T | undefined>;
