import { getConfig } from './config';
import { getStorage } from './db';
import { hasFavoriteTitleChanged } from './favorite-title';
import {
  getTVBoxBridgeDetail,
  getTVBoxBridgeEndpoint,
  listTVBoxBridgeSites,
  resolveTVBoxBridgeSites,
  type TVBoxBridgeEndpoint,
  type TVBoxBridgeSite,
} from './tvbox-bridge.server';
import { buildTVBoxBridgeSourceValue } from './tvbox-bridge.shared';
import type { PlayRecord } from './types';

interface EpisodeCounts {
  title: string;
  year?: string;
  lines: Map<string, number>;
}

// Older keys use "+" in both the site key and the opaque video ID. Use the
// registered sites to locate the separator, skipping ambiguous matches.
function identify(key: string, sites: TVBoxBridgeSite[]) {
  const matches = sites.filter(
    (site) =>
      site.key && key.startsWith(buildTVBoxBridgeSourceValue(site.key) + '+')
  );
  if (matches.length !== 1) return;
  const siteKey = matches[0].key;
  const source = buildTVBoxBridgeSourceValue(siteKey);
  const id = key.slice(source.length + 1);
  if (id) return { siteKey, source, id };
}

async function retryOnce<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return read();
  }
}

// Keep only counts for this cron run. Query the directory and episode lists,
// never the stream resolver or a media probe.
export function createTVBoxHistoryRefresh() {
  const access = new Map<string, Promise<Set<string>>>();
  const details = new Map<string, Promise<EpisodeCounts>>();
  const jobs: Array<() => Promise<void>> = [];
  const stats = {
    checked: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
    directoryErrors: 0,
    detailErrors: 0,
  };
  let directory: Promise<TVBoxBridgeSite[]> | undefined;

  function list(endpoint: TVBoxBridgeEndpoint) {
    return (directory ??= retryOnce(async () => {
      try {
        return await listTVBoxBridgeSites(endpoint, undefined, 20000);
      } catch (err) {
        stats.directoryErrors++;
        throw err;
      }
    }));
  }

  async function load(
    endpoint: TVBoxBridgeEndpoint,
    siteKey: string,
    id: string
  ) {
    const result = await retryOnce(async () => {
      try {
        return await getTVBoxBridgeDetail(
          endpoint,
          siteKey,
          id,
          AbortSignal.timeout(15000)
        );
      } catch (err) {
        stats.detailErrors++;
        throw err;
      }
    });
    const lines = new Map<string, number>();
    for (const line of result.sources || []) {
      if (!line?.name || lines.has(line.name)) continue;
      // Match normalizeTVBoxBridgeDetailResult: omit entries with no episode ID.
      lines.set(
        line.name,
        (line.episodes || []).filter((ep) => !!ep?.url).length
      );
    }
    return { title: result.item?.name || '', year: result.item?.year, lines };
  }

  async function refresh(user: string, key: string, record: PlayRecord) {
    const endpoint = await getTVBoxBridgeEndpoint();
    if (!endpoint) return;
    const identity = identify(key, await list(endpoint));
    if (!identity) return;
    const { source, siteKey, id } = identity;
    const special =
      (await getConfig()).SpecialSourceApis?.includes(source) ?? false;
    const group = JSON.stringify([user, special]);
    let allowed = access.get(group);
    if (!allowed) {
      allowed = resolveTVBoxBridgeSites(
        user,
        special,
        undefined,
        'throw',
        list
      ).then((sites) => new Set(sites.map((site) => site.siteKey)));
      access.set(group, allowed);
    }
    if (!(await allowed).has(siteKey)) return;
    const detailKey = JSON.stringify([siteKey, id]);
    let lookup = details.get(detailKey);
    if (!lookup) {
      lookup = load(endpoint, siteKey, id);
      details.set(detailKey, lookup);
    }
    const detail = await lookup;
    if (
      !detail.title ||
      hasFavoriteTitleChanged(record.title, detail.title) ||
      (/^\d{4}$/.test(record.year) &&
        /^\d{4}$/.test(detail.year || '') &&
        String(detail.year) !== String(record.year))
    )
      return;

    // Use the first line only for legacy records that never named a line.
    const total = record.line
      ? detail.lines.get(record.line)
      : detail.lines.values().next().value;
    if (!total || total < record.index) return;
    if (total > record.total_episodes) {
      const added =
        record.total_episodes > 0 ? total - record.total_episodes : 0;
      if (
        await getStorage().updatePlayRecordEpisodes(
          user,
          key,
          record,
          total,
          added
        )
      )
        stats.updated++;
    }
    return true;
  }

  function enqueue(user: string, key: string, record: PlayRecord) {
    jobs.push(async () => {
      try {
        if (await refresh(user, key, record)) stats.checked++;
        else stats.skipped++;
      } catch {
        stats.failed++;
      }
    });
  }

  // Other users, favourites and manga have already been scheduled. Bound
  // bridge traffic independently from playback and panel concurrency.
  async function finish() {
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) await jobs[next++]();
    };
    await Promise.all(Array.from({ length: Math.min(3, jobs.length) }, worker));
  }

  return { enqueue, finish, stats };
}
