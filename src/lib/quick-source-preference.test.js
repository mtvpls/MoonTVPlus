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
