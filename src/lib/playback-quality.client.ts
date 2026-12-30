/** Watch for repeated stalls in the first minute of playback. */
export function observePlaybackQuality(
  container: HTMLElement,
  onRepeatedStall: () => void
) {
  let stalls = 0;
  let stalledMs = 0;
  let started = false;
  let waitingSince: number | undefined;
  let warned = false;
  let finished = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const events = ['playing', 'waiting', 'pause', 'seeking', 'ended'];

  function endWait() {
    if (waitingSince === undefined) return;
    const elapsed = performance.now() - waitingSince;
    waitingSince = undefined;
    stalledMs += Math.round(elapsed);
    if (elapsed >= 1000) stalls++;
  }

  function finish() {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    endWait();
    for (const event of events) container.removeEventListener(event, onEvent, true);
    document.removeEventListener('visibilitychange', onVisibility);
  }

  function onVisibility() {
    if (document.hidden) endWait();
  }

  function onEvent(event: Event) {
    const video = event.target;
    if (!(video instanceof HTMLVideoElement) || !video.classList.contains('art-video')) return;
    if (event.type === 'playing') {
      if (!started) timer = setTimeout(finish, 60000);
      started = true;
      endWait();
      if (!warned && stalls >= 2 && stalledMs >= 3000) {
        warned = true;
        onRepeatedStall();
      }
    } else if (event.type === 'waiting' && started && !document.hidden && !video.paused && !video.seeking) {
      waitingSince ??= performance.now();
    } else if (event.type === 'pause' || event.type === 'seeking') {
      endWait();
    } else if (event.type === 'ended') {
      finish();
    }
  }

  for (const event of events) container.addEventListener(event, onEvent, true);
  document.addEventListener('visibilitychange', onVisibility);
  return finish;
}
