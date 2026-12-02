import type { AnimeScheduleDataSourceSetting } from './admin.types';

export function isAnimeScheduleDataSourceSetting(
  value: unknown
): value is AnimeScheduleDataSourceSetting {
  return (
    value === 'anilist' ||
    value === 'bangumi' ||
    value === 'yuc' ||
    value === 'auto'
  );
}

export function resolveAnimeScheduleDataSourceSetting(
  value?: unknown
): AnimeScheduleDataSourceSetting {
  return isAnimeScheduleDataSourceSetting(value) ? value : 'anilist';
}
