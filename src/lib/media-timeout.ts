/** A single idle request gets one timeout. Shared openings and real milestones can extend the
 * playlist → segment → first frame chain up to twice that, never indefinitely. */
export function mediaTimeout(ms: number, expire: () => void, sharedOpening?: () => boolean, budgetMs = 2 * ms) {
  const deadline = performance.now() + budgetMs;
  let stopped = false;
  const fire = () => {
    stopped = true;
    expire();
  };
  // Only the first wait is shareable. Keep the connection alive rather than
  // issuing one new manifest request for every alias when the CDN is slow.
  let timer = setTimeout(() => {
    const left = deadline - performance.now();
    if (left > 0 && sharedOpening?.()) timer = setTimeout(fire, left);
    else fire();
  }, Math.min(ms, budgetMs));
  return {
    progress() {
      if (stopped) return;
      clearTimeout(timer);
      timer = setTimeout(fire, Math.min(ms, Math.max(0, deadline - performance.now())));
    },
    cancel() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
