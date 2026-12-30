import { getConfig } from './config';
import { db } from './db';
import { hasFavoriteTitleChanged } from './favorite-title';
import {
  getTVBoxBridgeDetail,
  getTVBoxBridgeEndpoint,
  resolveTVBoxBridgeSites,
} from './tvbox-bridge.server';
import { parseTVBoxBridgeSourceValue } from './tvbox-bridge.shared';
import type { PlayRecord } from './types';

interface EpisodeCounts {
  title: string;
  year?: string;
  lines: Map<string, number>;
}

// Keep only counts for the duration of one cron run. The bridge detail endpoint
// lists episodes without resolving streams, fetching media or starting probes.
export function createTVBoxHistoryRefresh() {
  const access = new Map<string, Promise<Set<string>>>();
  const details = new Map<string, Promise<EpisodeCounts | null>>();
  const stats = { checked: 0, updated: 0, skipped: 0, failed: 0 };

  async function load(
    siteKey: string,
    id: string
  ): Promise<EpisodeCounts | null> {
    const endpoint = await getTVBoxBridgeEndpoint();
    if (!endpoint) return null;
    const result = await getTVBoxBridgeDetail(
      endpoint,
      siteKey,
      id,
      AbortSignal.timeout(10000)
    );
    const lines = new Map<string, number>();
    for (const line of result.sources || []) {
      if (!line?.name || lines.has(line.name)) continue;
      // Match normalizeTVBoxBridgeDetailResult: an entry with no episode ID
      // does not contribute a playable episode.
      lines.set(
        line.name,
        (line.episodes || []).filter((ep) => !!ep?.url).length
      );
    }
    return { title: result.item?.name || '', year: result.item?.year, lines };
  }

  async function refresh(
    user: string,
    source: string,
    id: string,
    record: PlayRecord
  ) {
    try {
      const siteKey = parseTVBoxBridgeSourceValue(source);
      if (!siteKey) return;
      const special =
        (await getConfig()).SpecialSourceApis?.includes(source) ?? false;
      const group = JSON.stringify([user, special]);
      let allowed = access.get(group);
      if (!allowed) {
        allowed = resolveTVBoxBridgeSites(
          user,
          special,
          undefined,
          'throw'
        ).then((sites) => new Set(sites.map((site) => site.siteKey)));
        access.set(group, allowed);
      }
      // Check each account before sharing the result of a bridge request.
      if (!(await allowed).has(siteKey)) {
        stats.skipped++;
        return;
      }
      const key = JSON.stringify([siteKey, id]);
      let lookup = details.get(key);
      if (!lookup) {
        lookup = load(siteKey, id);
        details.set(key, lookup);
      }
      const detail = await lookup;
      if (
        !detail ||
        !detail.title ||
        hasFavoriteTitleChanged(record.title, detail.title) ||
        (/^\d{4}$/.test(record.year) &&
          /^\d{4}$/.test(detail.year || '') &&
          String(detail.year) !== String(record.year))
      ) {
        stats.skipped++;
        return;
      }
      // Old records without a line used the first line. Never substitute an
      // unrelated line when the recorded one temporarily disappears.
      const total = record.line
        ? detail.lines.get(record.line)
        : detail.lines.values().next().value;
      if (!total || total < record.index) {
        stats.skipped++;
        return;
      }
      stats.checked++;
      if (total <= record.total_episodes) return;

      // A lookup can be slow. Discard results for a deleted, migrated or
      // newly played entry rather than restoring an obsolete progress value.
      const current = await db.getPlayRecord(user, source, id);
      if (
        !current ||
        current.save_time !== record.save_time ||
        current.line !== record.line ||
        current.total_episodes !== record.total_episodes ||
        current.index !== record.index ||
        current.play_time !== record.play_time
      )
        return;
      const added =
        current.total_episodes > 0 ? total - current.total_episodes : 0;
      await db.savePlayRecord(user, source, id, {
        ...current,
        total_episodes: total,
        new_episodes: (current.new_episodes || 0) + added || undefined,
      });
      stats.updated++;
    } catch {
      // An unavailable site must not block unrelated histories or expose IDs.
      stats.failed++;
    }
  }

  return { refresh, stats };
}
