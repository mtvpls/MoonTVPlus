/** @jest-environment node */
import { getAvailableApiSites, getConfig } from './config';
import { db } from './db';
import { getDuanjuSources } from './duanju';
import {
  discoverBridgeDuanjuSources,
  getBridgeDuanjuCategories,
} from './duanju-bridge.server';
import {
  getTVBoxBridgeEndpoint,
  getTVBoxBridgeHome,
  resolveTVBoxBridgeSites,
} from './tvbox-bridge.server';

jest.mock('./config', () => ({
  API_CONFIG: { search: { headers: {} } },
  getAvailableApiSites: jest.fn(),
  getConfig: jest.fn(),
}));
jest.mock('./db', () => ({
  db: { getGlobalValue: jest.fn(), setGlobalValue: jest.fn() },
}));
jest.mock('./tvbox-bridge.server', () => ({
  getTVBoxBridgeEndpoint: jest.fn(),
  getTVBoxBridgeHome: jest.fn(),
  resolveTVBoxBridgeSites: jest.fn(),
}));

test('an old empty CMS cache does not hide a newly available category', async () => {
  const site = {
    key: 'cms',
    name: 'CMS',
    api: 'https://example.test/vod?format=json',
  };
  getAvailableApiSites.mockResolvedValue([site]);
  db.getGlobalValue.mockResolvedValue('[]');
  const originalFetch = global.fetch;
  const fetch = jest.fn().mockResolvedValue({
    ok: true,
    text: async () =>
      JSON.stringify({ class: [{ type_id: 45, type_name: '微短剧' }] }),
  });
  global.fetch = fetch;
  try {
    expect(await getDuanjuSources('viewer')).toEqual([
      { ...site, typeId: '45', typeName: '微短剧' },
    ]);
    expect(fetch.mock.calls[0][0].searchParams.get('format')).toBe('json');
    const stored = JSON.parse(db.setGlobalValue.mock.calls[0][1]);
    expect(stored.expires).toBeGreaterThan(Date.now());
    db.getGlobalValue.mockResolvedValue(JSON.stringify(stored));
    expect(await getDuanjuSources('viewer')).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    global.fetch = originalFetch;
  }
});

test('TVBox discovery is paged, does not infer categories from site names and rechecks access', async () => {
  const sites = Array.from({ length: 13 }, (_, i) => ({
    key: 'tvbox:' + i,
    siteKey: String(i),
    name: '站点' + i,
  }));
  resolveTVBoxBridgeSites.mockResolvedValue(sites);
  getTVBoxBridgeEndpoint.mockResolvedValue({
    baseUrl: 'https://example.test',
    token: '',
  });
  getConfig.mockResolvedValue({ SiteConfig: { DisableYellowFilter: true } });
  getTVBoxBridgeHome.mockImplementation(async (_, key) => {
    if (key === '0') throw Error('offline');
    return {
      categories: [
        { id: 'category', name: ['7', '12'].includes(key) ? '短剧' : '电影' },
      ],
    };
  });
  const first = await discoverBridgeDuanjuSources('viewer', 0);
  expect(first.sources.map((x) => x.key)).toEqual(['tvbox:7']);
  expect(first.nextOffset).toBe(12);
  expect(first.failed).toBe(1);
  expect(getTVBoxBridgeHome).toHaveBeenCalledTimes(12);
  expect((await discoverBridgeDuanjuSources('viewer', 12)).sources[0].key).toBe(
    'tvbox:12'
  );
  expect((await getBridgeDuanjuCategories('viewer', 'tvbox:7'))[0].name).toBe(
    '短剧'
  );
  expect(getTVBoxBridgeHome).toHaveBeenCalledTimes(13);
  resolveTVBoxBridgeSites.mockResolvedValue([]);
  expect(await getBridgeDuanjuCategories('restricted', 'tvbox:7')).toBeNull();
});
