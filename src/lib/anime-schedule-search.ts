const KANA = new RegExp('[\\p{Script=Hiragana}\\p{Script=Katakana}]', 'u');
const HAN = new RegExp('\\p{Script=Han}', 'u');
const TITLE_SEPARATORS = new RegExp('[^\\p{L}\\p{N}]', 'gu');

interface TmdbTitleResult {
  original_language?: string;
  original_name?: string;
  original_title?: string;
  name?: string;
  title?: string;
}

export function shouldResolveAnimeScheduleTitle(
  title: string,
  hasChineseTitle: boolean
): boolean {
  const normalized = title.normalize('NFKC');
  return KANA.test(normalized) || (!hasChineseTitle && HAN.test(normalized));
}

export function normalizeAnimeScheduleTitle(title: string): string {
  return title.normalize('NFKC').toLowerCase().replace(TITLE_SEPARATORS, '');
}

async function fetchChineseTitle(title: string): Promise<string | undefined> {
  try {
    const response = await fetch(
      `/api/tmdb/search?query=${encodeURIComponent(title)}`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!response.ok) return;

    const { results } = (await response.json()) as {
      results?: TmdbTitleResult[];
    };
    const original = normalizeAnimeScheduleTitle(title);

    for (const result of results ?? []) {
      const originalTitle = result.original_name || result.original_title || '';
      if (
        result.original_language !== 'ja' ||
        normalizeAnimeScheduleTitle(originalTitle) !== original
      ) {
        continue;
      }

      const localized = (result.name || result.title || '').trim();
      const normalized = normalizeAnimeScheduleTitle(localized);
      if (
        normalized !== original &&
        HAN.test(normalized) &&
        !KANA.test(normalized)
      ) {
        return localized;
      }
    }
  } catch {
    return;
  }
}

export async function searchAnimeScheduleSources<Result>(
  title: string,
  search: (keyword: string) => Promise<Result[]>
): Promise<Result[]> {
  const chineseTitle = await fetchChineseTitle(title);
  if (chineseTitle) {
    const results = await search(chineseTitle);
    if (results.length > 0) return results;
  }
  return search(title);
}
