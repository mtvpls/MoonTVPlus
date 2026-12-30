const PLAYBACK_PROBE_TIMEOUT_MS = 6000;

async function withPlaybackProbeTimeout<T>(
  signal: AbortSignal,
  probe: (signal: AbortSignal) => Promise<T>
): Promise<T | undefined> {
  if (signal.aborted) return;

  const controller = new AbortController();
  const abort = () => controller.abort();
  const cancelled = new Promise<undefined>((resolve) => {
    controller.signal.addEventListener('abort', () => resolve(undefined), {
      once: true,
    });
  });
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, PLAYBACK_PROBE_TIMEOUT_MS);

  try {
    return await Promise.race([cancelled, probe(controller.signal)]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    abort();
  }
}

/** Let the best candidate start first. After a stall, allow a second
 * check while retaining the first one's full deadline. Detail lookups
 * may add more lines to the same queue. */
export async function firstPlayableCandidate<Candidate, Result>(
  signal: AbortSignal,
  takeNext: () => Candidate | undefined,
  check: (candidate: Candidate, signal: AbortSignal) => Promise<Result | undefined>
): Promise<Result | undefined> {
  if (signal.aborted) return;
  const checks = new AbortController();
  const cancel = () => checks.abort();
  signal.addEventListener('abort', cancel, { once: true });
  let winner: Result | undefined;
  const worker = async () => {
    while (!checks.signal.aborted) {
      const candidate = takeNext();
      if (candidate === undefined) return;
      const result = await withPlaybackProbeTimeout(checks.signal,
        current => check(candidate, current)
      ).catch(() => undefined);
      if (result !== undefined && !checks.signal.aborted) {
        winner = result;
        cancel();
      }
    }
  };

  let second: Promise<void> | undefined;
  const timer = setTimeout(() => { second = worker(); }, 800);
  try {
    await worker();
    clearTimeout(timer);
    await second;
    return signal.aborted ? undefined : winner;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
    cancel();
  }
}
