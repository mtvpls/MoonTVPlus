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

export async function fetchChineseTitle(title: string, signal: AbortSignal): Promise<string | undefined> {
  if (signal.aborted) return;
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timeout = setTimeout(abort, 8000);
  signal.addEventListener('abort', abort, { once: true });
  try {
    const response = await fetch(
      `/api/tmdb/search?query=${encodeURIComponent(title)}`,
      { signal: controller.signal }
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
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
  }
}
