import type { AnimeScheduleDataSource } from './admin.types';

export function isAnimeScheduleDataSource(
  value: unknown
): value is AnimeScheduleDataSource {
  return value === 'anilist' || value === 'bangumi' || value === 'yuc';
}

export function resolveAnimeScheduleDataSource(
  value?: unknown
): AnimeScheduleDataSource {
  return isAnimeScheduleDataSource(value) ? value : 'anilist';
}
