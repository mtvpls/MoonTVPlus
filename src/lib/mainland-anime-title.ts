// Preserve the season when matching, but a catalogue can be queried by the series
// name if it cannot find a title containing a textual season suffix.
const seasonSuffix = /(?:第([零〇一二两三四五六七八九十\d]+)季|\bseason\s*(\d+)|\bS(\d+)|\b(\d+)(?:st|nd|rd|th)\s+season)$/i;

function readSeasonNumber(value: string) {
  value = value.replace(/两/g, '二').replace(/〇/g, '零');
  if (/^\d+$/.test(value)) return Number(value);
  const digits = '零一二三四五六七八九';
  const [tens, ones] = value.split('十');
  return ones === undefined ? digits.indexOf(tens) : (tens ? digits.indexOf(tens) : 1) * 10 + (ones ? digits.indexOf(ones) : 0);
}

function numberedSeason(title: string) {
  const normalized = title.normalize('NFKC').trim();
  const match = normalized.match(seasonSuffix);
  if (!match || match.index === undefined) return;
  const base = normalized.slice(0, match.index).trim();
  const number = readSeasonNumber(match[1] || match[2] || match[3] || match[4]);
  if (base && number > 0) return { base, number };
}

export function animeSeriesQuery(title: string) {
  const base = numberedSeason(title)?.base;
  return base && base.length >= 2 ? base : undefined;
}

export function canonicalSeasonTitle(title: string) {
  const season = numberedSeason(title);
  return season ? `${season.base}第${season.number}季` : title;
}

export function animeTitleKey(title: string) {
  const canonical = canonicalSeasonTitle(title);
  return canonical.normalize('NFKC').toLowerCase().replace(/[\s\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e・·「」『』《》【】、。]/g, '');
}

function seasonNumber(title: string) {
  const match = title.normalize('NFKC').match(/第([零〇一二两三四五六七八九十\d]+)[季期部]|(?:\bseason\s*|\bS)(\d+)|\b(\d+)(?:st|nd|rd|th)\s+season/i);
  if (match) return readSeasonNumber(match[1] || match[2] || match[3]);
}

function editionMarkers(title: string) {
  return {
    season: /第.{1,5}[季期部]|(?:season|part)\s*\d+|\d+(?:st|nd|rd|th)\s+season|\bS\d+\b/i.test(title),
    arc: /篇(?:章)?(?:$|[ ！!])|\barc\b/i.test(title),
    film: /剧场版|劇場版|the movie/i.test(title),
    remake: /重制版|重製版|remake/i.test(title),
  };
}

export function sameAnimeEdition(displayTitle: string, title: string) {
  const edition = editionMarkers(displayTitle);
  const candidate = editionMarkers(title);
  return (seasonNumber(displayTitle) ?? 1) === (seasonNumber(title) ?? 1) &&
    (!edition.season || candidate.season) &&
    edition.arc === candidate.arc && edition.film === candidate.film &&
    edition.remake === candidate.remake;
}

// Only a known format can rule out a film with the same title and year.
export function animeMovieType(type?: string): boolean | undefined {
  switch (type?.trim().toLowerCase()) {
    case 'movie':
    case '剧场版':
    case '劇場版':
    case '电影':
      return true;
    case 'tv':
    case 'web':
    case 'ova':
    case 'ona':
      return false;
    default:
      return undefined;
  }
}

export async function getMainlandAnimeTitle(id: string, month: string, displayTitle: string, signal: AbortSignal) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal.aborted) return;
  signal.addEventListener('abort', cancel, { once: true });
  // Catalogue metadata is optional. A display-title search can start while this runs.
  const timeout = setTimeout(cancel, 12000);
  try {
    const params = new URLSearchParams({ month, v: '4' });
    const res = await fetch(`/api/bangumi/mainland-title/${id}?${params}`, { signal: controller.signal });
    if (!res.ok) return;
    const data = await res.json();
    if (typeof data.title !== 'string' || !data.title.trim() || data.title.length > 160) return;
    if (!sameAnimeEdition(displayTitle, data.title)) return;
    const releaseTitle = typeof data.releaseTitle === 'string' && data.releaseTitle.length <= 160 &&
      sameAnimeEdition(displayTitle, data.releaseTitle) ? data.releaseTitle.trim() : undefined;
    return { title: data.title.trim() as string, movie: animeMovieType(data.type), releaseTitle };
  } catch {
    return;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', cancel);
  }
}
