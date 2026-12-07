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

test('short dramas accept complete, partial and untyped single-file editions and skip namesake films and trailers', async () => {
  const selected = { title:'初见玫瑰', type:'tv', year:'', shortDrama:true };
  const source = { ...summary, title:selected.title, year:'', source:'tvbox:drama' };
  const full = { ...source, title:selected.title+'（78集）', episodes:Array(78).fill('ep') };
  const partial = { ...source, id:'2', episodes:Array(3).fill('ep') };
  const collection = { ...source, id:'3', episodes:['ep'], episodes_titles:['全集完结'], type_name:'' };
  const movie = { ...collection, id:'4', type_name:'电影' };
  const trailer = { ...full, title:selected.title+' 预告片' };
  const lazy = { ...source, id:'5', source:'script:shows', type_name:'短剧' };
  const load=jest.fn().mockResolvedValue(full);
  const match=createPlaySourceMatcher(selected,load,()=>{});
  expect(await match([source,partial,collection,lazy,movie,trailer])).toEqual([full,partial,collection,lazy]);
  expect(load).toHaveBeenCalledTimes(1);
});

test('selects only compatible lines when one site mixes a trailer and the complete series', async () => {
  const episodes = Array(57).fill('ep');
  const detail = { ...summary, title:'姐就叫昭帝', year:'', activeLine:'preview', episodes:['clip'],
    lines:[{name:'preview',episodes:['clip'],episodes_titles:['预告']},
      {name:'series',episodes,episodes_titles:episodes.map((_,i)=>String(i+1))},
      {name:'collection',episodes:['all'],episodes_titles:['全集完结']}] };
  const match=createPlaySourceMatcher({title:detail.title,year:'',type:'tv',shortDrama:true},jest.fn(),()=>{});
  const [picked]=await match([detail]);
  expect(picked.activeLine).toBe('series');
  expect(picked.episodes).toHaveLength(57);
  expect(picked.lines.map(line=>line.name)).toEqual(['series', 'collection']);
});

test('matches season labels at either end while excluding other seasons, collections and clips', async () => {
  const title = '废土黑作坊：从造一级弹开始';
  const source = { ...summary, year: '', episodes: Array(119).fill('ep'), type_name: '短剧' };
  const prefixed = { ...source, title: '【第3季】' + title };
  const partial = { ...source, title: '【第三季】' + title, episodes: ['1', '2'] };
  const match = createPlaySourceMatcher(
    { title: title + '第三季', year: '', type: 'tv', shortDrama: true },
    jest.fn(), () => {}
  );
  expect(await match([
    prefixed, partial, { ...source, title: '【第二季】' + title },
    { ...source, title: '【第1-3季】' + title }, { ...source, title: prefixed.title + '解说' },
  ])).toEqual([prefixed, partial]);
});
