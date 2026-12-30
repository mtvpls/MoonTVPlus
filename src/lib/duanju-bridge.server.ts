import type { DuanjuSource } from './duanju';
import { getConfig } from './config';
import { isDuanjuTypeName } from './duanju.client';
import {
  getTVBoxBridgeEndpoint,
  getTVBoxBridgeHome,
  resolveTVBoxBridgeSites,
  type TVBoxBridgeEndpoint,
  type TVBoxBridgeResolvedSite,
} from './tvbox-bridge.server';
import { getActiveTVBoxBridgeConfigUrl } from './tvbox-bridge.shared';
import { yellowWords } from './yellow';

type Category = { id: string; name: string; pid: string };
const homes = new Map<
  string,
  { expires: number; result: Promise<Category[]> }
>();

async function context(user: string) {
  const [sites, endpoint, config] = await Promise.all([
    resolveTVBoxBridgeSites(user, false),
    getTVBoxBridgeEndpoint(),
    getConfig(),
  ]);
  return { sites, endpoint, config };
}

function categories(
  site: TVBoxBridgeResolvedSite,
  endpoint: TVBoxBridgeEndpoint,
  config: Awaited<ReturnType<typeof getConfig>>
) {
  const key = JSON.stringify([
    endpoint.baseUrl,
    getActiveTVBoxBridgeConfigUrl(config.TVBoxBridgeConfig),
    site.siteKey,
    site.api,
    config.SiteConfig.DisableYellowFilter,
  ]);
  const old = homes.get(key);
  if (old && old.expires > Date.now()) return old.result;
  const result = getTVBoxBridgeHome(
    endpoint,
    site.siteKey,
    AbortSignal.timeout(5000)
  ).then((page) =>
    (page.categories || [])
      .filter(
        (c) =>
          c.id &&
          isDuanjuTypeName(c.name || '') &&
          (config.SiteConfig.DisableYellowFilter ||
            !yellowWords.some((word) => c.name.includes(word)))
      )
      .map((c) => ({ id: String(c.id), name: c.name, pid: '0' }))
  );
  const entry = { expires: Date.now() + 600_000, result };
  homes.set(key, entry);
  if (homes.size > 1024) homes.delete(homes.keys().next().value);
  void result.then(
    (items) => {
      if (!items.length) entry.expires = Date.now() + 60_000;
    },
    () => {
      if (homes.get(key) === entry) homes.delete(key);
    }
  );
  return result;
}

export async function getBridgeDuanjuCategories(user: string, key: string) {
  const { sites, endpoint, config } = await context(user);
  const site = sites.find((s) => s.key === key);
  return site && endpoint ? categories(site, endpoint, config) : null;
}

/** Discover one batch per request. A large subscription must not block the first screen. */
export async function discoverBridgeDuanjuSources(
  user: string,
  offset: number
) {
  const { sites, endpoint, config } = await context(user);
  if (!endpoint) return { sources: [], nextOffset: null, failed: 0 };
  const batch = sites.slice(offset, offset + 12);
  const matches: Array<DuanjuSource | undefined> = new Array(batch.length);
  let cursor = 0;
  let failed = 0;
  const worker = async () => {
    while (cursor < batch.length) {
      const index = cursor++;
      const site = batch[index];
      try {
        const [first] = await categories(site, endpoint, config);
        if (first)
          matches[index] = {
            key: site.key,
            name: site.name,
            api: '',
            typeId: first.id,
            typeName: first.name,
          };
      } catch {
        failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(batch.length, 4) }, worker));
  return {
    sources: matches.filter((item): item is DuanjuSource => !!item),
    nextOffset:
      offset + batch.length < sites.length ? offset + batch.length : null,
    failed,
  };
}
