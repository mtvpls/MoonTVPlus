import { collectQuickSamples } from './quick-source-preference';

describe('fast source selection', () => {
  it('returns a playable sample while discovery and a slow probe are still running', async () => {
    let slowProbe;
    let finishSearch;
    const results = await collectQuickSamples(async (enqueue) => {
      enqueue(1, (signal) => {
        slowProbe = signal;
        return new Promise((resolve) => signal.addEventListener('abort', resolve));
      });
      enqueue(1, async () => 'playable');
      await new Promise((resolve) => { finishSearch = resolve; });
    }, (result) => result === 'playable', new AbortController().signal, 2);

    expect(results).toEqual(['playable']);
    expect(slowProbe.aborted).toBe(true);
    finishSearch();
  });

  it('continues through a failed sample and accepts lines from a late detail response', async () => {
    const results = await collectQuickSamples(async (enqueue) => {
      enqueue(2, async () => 'failed');
      enqueue(1, async () => {
        enqueue(1, async () => 'playable');
      });
    }, (result) => result === 'playable', new AbortController().signal, 1);
    expect(results).toEqual(['failed', 'playable']);
  });

  it('releases a pending selection when its page is disposed', async () => {
    const controller = new AbortController();
    const results = collectQuickSamples(async () => new Promise(() => {}), Boolean, controller.signal, 1);
    controller.abort();
    await expect(results).resolves.toEqual([]);
  });
});

describe('interactive selection deadline', () => {
  beforeEach(() => jest.useFakeTimers('modern'));
  afterEach(() => jest.useRealTimers());

  it('starts the four-second limit at the first candidate, even if discovery never completes', async () => {
    let candidate;
    let signal;
    const done = collectQuickSamples(async (enqueue, noteFallback) => {
      candidate = () => {
        noteFallback('candidate');
        enqueue(1, async s => { signal = s; return new Promise(() => {}); });
      };
      await new Promise(() => {});
    }, Boolean, new AbortController().signal, 2);
    jest.advanceTimersByTime(8000);
    candidate();
    jest.advanceTimersByTime(3900);
    candidate();
    expect(signal.aborted).toBe(false);
    jest.advanceTimersByTime(100);
    await expect(done).resolves.toEqual([]);
    expect(signal.aborted).toBe(true);
  });

  it('stops waiting for media samples shortly after a bridge address resolves', async () => {
    let resolved;
    let signal;
    const done = collectQuickSamples(async (enqueue, noteFallback) => {
      noteFallback('candidate');
      enqueue(1, async s => { signal = s; return new Promise(() => {}); });
      resolved = () => noteFallback('resolved');
    }, Boolean, new AbortController().signal, 1);
    jest.advanceTimersByTime(500);
    resolved();
    jest.advanceTimersByTime(1199);
    expect(signal.aborted).toBe(false);
    jest.advanceTimersByTime(1);
    await expect(done).resolves.toEqual([]);
    expect(signal.aborted).toBe(true);
  });
});
