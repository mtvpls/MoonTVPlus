// Search, detail requests and media samples share this queue. Once a sample
// succeeds, allow nearby contenders to finish without waiting for a slow site.
export function collectQuickSamples<T>(
  discover: (enqueue: (weight: number, work: Work<T>, needsDetail?: boolean) => void) => Promise<void>,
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
    let comparisonTimer: ReturnType<typeof setTimeout> | undefined;

    function finish() {
      if (controller.signal.aborted) return;
      clearTimeout(comparisonTimer);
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
            if (!comparisonTimer && isPlayable(sample)) {
              comparisonTimer = setTimeout(finish, 350);
            }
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
