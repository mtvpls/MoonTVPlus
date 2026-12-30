import { animeSeriesQuery } from './mainland-anime-title';
import type { SearchResult } from './types';

/** Use the same site query for Chinese season titles from every video entry.
 * Preserve word boundaries in titles such as "The Bear Season 2". */
export function videoSearchTerm(title: string) {
  return title.trim().replace(/([\u3400-\u9fff])\s*(第\s*[零〇一二两三四五六七八九十百\d０-９]+\s*[季部期])$/u,
    (_, last, suffix) => last + suffix.replace(/\s/g, ''));
}

export function searchTitleText(title: string) {
  return title.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
}

/** Query spellings are distinct even though they represent the same title. */
export function catalogSpellings(title: string) {
  const original = title.trim();
  const normalized = original.replace(/\s+/g, ' ');
  const compact = normalized.replace(/ /g, '');
  const terms = new Set([videoSearchTerm(original), original, normalized, compact]);
  // Insert one separator at a recognizable boundary. Keep spaces inside the base.
  const suffix = normalized.match(/^(.*?)(第\s*[零〇一二两三四五六七八九十百\d０-９]+\s*[季部期]|season\s*\d+|S\d{1,3}|[0-9０-９]+)$/i);
  if (suffix) {
    const base = suffix[1].trimEnd();
    if (base && (base.length >= 2 || /[\u3400-\u9fff]/.test(base)) &&
        !(/[a-z]$/i.test(base) && /^s\d$/i.test(suffix[2]))) {
      terms.add(base + ' ' + suffix[2]);
    }
  }
  terms.delete('');
  return Array.from(terms);
}

/** The callback filters every batch against the original full title, year and type.
 * A short query is only for discovery and never becomes a matching title. */
export async function searchCatalogTitle(
  title: string,
  signal: AbortSignal,
  search: (term: string) => Promise<SearchResult[]>,
  strategy: 'fast' | 'full' = 'fast'
): Promise<SearchResult[]> {
  const terms = catalogSpellings(title);
  if (signal.aborted || !terms.length) return [];
  const matches = new Map<string, SearchResult>();
  let failure: unknown;
  const lookup = async (term: string) => {
    try {
      return await search(term);
    } catch (error) {
      failure = error;
      return [];
    }
  };
  const merge = (batch: SearchResult[]) => {
    for (const item of batch) {
      const key = JSON.stringify([item.source, item.id]);
      if (!matches.has(key)) matches.set(key, item);
    }
  };
  const series = animeSeriesQuery(title);
  // A TVBox request already fans out to every site. Do not race two full
  // searches for the same season. Sparse results can still use the other spelling.
  if (series && terms.length > 1) {
    merge(await lookup(terms[0]));
    if (signal.aborted) return [];
    if (strategy === 'fast' && new Set(Array.from(matches.values(), item => item.source)).size >= 2) {
      return Array.from(matches.values());
    }
    terms.shift();
  }
  const batches = await Promise.all(terms.map(lookup));
  if (signal.aborted) return [];
  batches.forEach(merge);
  if (!matches.size) {
    const name = title.trim();
    // A compact title does not reveal arbitrary word breaks. Only on a miss,
    // use a short prefix on sites that support substring search.
    const fallback = series ??
      (terms.length === 1 && /^[\u3400-\u9fff]{4,}$/.test(name)
        ? name.slice(0, Math.min(4, Math.floor(name.length / 2))) : undefined);
    if (fallback && !terms.includes(fallback)) {
      const found = await lookup(fallback);
      if (signal.aborted) return [];
      if (found.length) return found;
    }
    if (failure) throw failure;
  }
  return Array.from(matches.values());
}
