/** @jest-environment node */
import { parseHongguoCatalog } from './hongguo.server';

const render = (key, content) =>
  '<script async>_ROUTER_DATA = ' +
  JSON.stringify({ loaderData: { [key]: content } }) +
  ';\nfunction runWindowFn(){throw new Error("should never run")}</script>';

test('reads the requested category and preserves ids, quoted text, genres and page counts', () => {
  const path = '/category/real-drama/romance';
  const html = render('category_$', {
    isSuccess: true,
    categoryRoute: { canonicalPath: path },
    selectorList: [
      { items: [{ selector_item_id: 'romance', show_name: '爱情' }] },
    ],
    recommendList: [
      {
        series_id: '7710503618658454553',
        series_name: '初见玫瑰',
        series_cover: 'https://example.test/p',
        episode_cnt: 78,
        series_intro: 'a; "b" }',
        rating: 9.4,
      },
    ],
    pagination: { pageNum: 2, totalPages: 34 },
  });
  const result = parseHongguoCatalog(html, 'real-drama', path);
  expect(result).toMatchObject({
    page: 2,
    totalPages: 34,
    genres: [{ value: 'romance', label: '爱情' }],
    items: [
      {
        id: '7710503618658454553',
        episodes: 78,
        description: 'a; "b" }',
        rating: '9.4',
      },
    ],
  });
  expect(() =>
    parseHongguoCatalog(html, 'real-drama', '/category/real-drama')
  ).toThrow();
});

test('reads the separate ranking format, distinguishes empty results from a broken response', () => {
  const rank = {
    isSuccess: true,
    rankList: [
      { seriesId: '123', title: '短剧', episodeCount: 22, scoreText: '8.9分' },
    ],
    pagination: { pageNum: 1, totalPages: 5 },
  };
  expect(
    parseHongguoCatalog(
      render('rank_hot-drama/page', { content: rank }),
      'hot',
      '/rank/hot-drama'
    ).items[0]
  ).toMatchObject({ id: '123', episodes: 22, rating: '8.9' });
  expect(
    parseHongguoCatalog(
      render('rank_hot-drama/page', { content: { ...rank, rankList: [] } }),
      'hot',
      '/rank/hot-drama'
    ).items
  ).toEqual([]);
  expect(() =>
    parseHongguoCatalog('<html>Bad Gateway</html>', 'hot', '/rank/hot-drama')
  ).toThrow();
});
