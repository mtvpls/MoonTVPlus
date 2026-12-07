import { createPlaySourceMatcher, inferPlayType } from './play-source-search';

const selector = { title: '人人都爱比尔·埃文斯', year: '2026', type: 'movie' };
const summary = { source: 'tvbox:site', id: '1', title: '人人都爱比尔埃文斯', year: '2026', type_name: '', episodes: [], vod_total: 0 };
const movie = { ...summary, episodes: ['episode'], episodes_titles: ['HD中字'] };

test('confirms an untyped TVBox film from detail and shares the lookup across batches', async () => {
  expect(inferPlayType(summary)).toBeUndefined();
  const load = jest.fn().mockResolvedValue(movie);
  const match = createPlaySourceMatcher(selector, load, () => {});
  const [cached, streamed] = await Promise.all([match([summary]), match([summary])]);
  expect(cached).toEqual([movie]);
  expect(streamed).toEqual([movie]);
  expect(load).toHaveBeenCalledTimes(1);
});

test('keeps exact title, known year and type constraints before and after detail', async () => {
  const load = jest.fn()
    .mockResolvedValueOnce({ ...movie, type_name: '电视剧' })
    .mockResolvedValueOnce({ ...movie, year: '2025' });
  const match = createPlaySourceMatcher(selector, load, () => {});
  expect(await match([
    { ...summary, title: selector.title + ' 正式预告' },
    { ...summary, year: '2025' }, { ...summary, type_name: '电视剧' },
    summary, { ...summary, id: '2', year: '' },
  ])).toEqual([]);
  expect(load).toHaveBeenCalledTimes(2);
});

test('publishes a known film before an unresolved candidate and preserves input order', async () => {
  let finish;
  const publish = jest.fn();
  const match = createPlaySourceMatcher(selector, () => new Promise(resolve => { finish = resolve; }), publish);
  const known = { ...movie, id: '2', type_name: '电影' };
  const done = match([summary, known]);
  expect(publish).toHaveBeenCalledWith([known]);
  finish(movie);
  expect(await done).toEqual([movie, known]);
});
