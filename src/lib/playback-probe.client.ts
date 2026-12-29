const PLAYBACK_PROBE_TIMEOUT_MS = 4000;

export async function withPlaybackProbeTimeout<T>(
  signal: AbortSignal,
  probe: (signal: AbortSignal) => Promise<T>,
  timeoutMs = PLAYBACK_PROBE_TIMEOUT_MS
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
  const timer = setTimeout(abort, timeoutMs);

  try {
    return await Promise.race([cancelled, probe(controller.signal)]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    abort();
  }
}
