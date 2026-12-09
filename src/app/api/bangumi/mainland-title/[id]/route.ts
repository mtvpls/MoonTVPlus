import { NextRequest, NextResponse } from 'next/server';

import { getLinkedDoubanAnime } from '@/lib/bangumi-douban.server';
import { fetchBangumiFromServer } from '@/lib/bangumi.server';
import { getConfig } from '@/lib/config';
import { fetchDoubanData } from '@/lib/douban';

export const runtime = 'nodejs';

interface Release {
  title: string;
  begin: string;
  type: string;
  titleTranslate?: { 'zh-Hans'?: string[] };
  sites?: { site: string; id: string }[];
}

// bangumi-data (CC BY 4.0) links individual releases and domestic platform IDs.
// https://github.com/bangumi-data/bangumi-data
const releaseData = 'https://raw.githubusercontent.com/bangumi-data/bangumi-data/master/data/items';
const monthPattern = /^\d{4}-(?:0[1-9]|1[0-2])$/;

async function findRelease(month: string, id: string) {
  const response = await fetch(`${releaseData}/${month.replace('-', '/')}.json`, {
    next: { revalidate: 86400 }, signal: AbortSignal.timeout(2500),
  });
  if (!response.ok) return;
  const releases: Release[] = await response.json();
  return releases.find(row => row.sites?.some(site => site.site === 'bangumi' && site.id === id));
}

// Douban suggestions include a localized title, the original title and the release year.
// Require a unique work: a similarly named season or film must not rename this release.
async function getDoubanReleaseTitle(release: Release, query: string) {
  const year = release.begin?.slice(0, 4);
  if (!release.title || !year || !/^\d{4}$/.test(year)) return;
  const originalKey = (name: string) => name.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  const expected = originalKey(release.title);
  const url = `https://movie.douban.com/j/subject_suggest?q=${encodeURIComponent(query)}`;
  const hits = await fetchDoubanData<{ title: string; sub_title: string; year: string }[]>(url, 4500);
  const matches = hits.filter(hit => hit.year === year && typeof hit.sub_title === 'string' &&
    originalKey(hit.sub_title) === expected && typeof hit.title === 'string' && hit.title.trim());
  if (matches.length === 1) return matches[0].title.trim();
}

async function getRelease(id: string, hint: string) {
  if (monthPattern.test(hint)) {
    const release = await findRelease(hint, id);
    if (release) return release;
  }
  const config = await getConfig();
  const res = await fetchBangumiFromServer(`/v0/subjects/${id}`, {
    baseUrl: config.SiteConfig.BangumiApiBaseUrl,
    proxy: config.SiteConfig.BangumiProxy,
    signal: AbortSignal.timeout(2500),
  });
  if (!res.ok) return;
  const subject = await res.json();
  const month = String(subject.date || '').slice(0, 7);
  if (subject.type !== 2 || String(subject.id) !== id || month === hint || !monthPattern.test(month)) return;
  return findRelease(month, id);
}

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const id = params.id;
  if (!/^[1-9]\d{0,9}$/.test(id)) return NextResponse.json({ title: null }, { status: 400 });
  const respond = (data: { title: string; type: string }, maxAge = 86400) =>
    NextResponse.json(data, { headers: { 'Cache-Control': `public, max-age=${maxAge}` } });

  // A cold index download should not delay verification against this month's releases.
  const linked = getLinkedDoubanAnime(id).catch(() => undefined);
  const direct = await Promise.race([linked, new Promise<undefined>(resolve => setTimeout(resolve, 400))]);
  if (direct) return respond(direct);

  const hint = request.nextUrl.searchParams.get('month') || '';
  const release = await getRelease(id, hint).catch(() => undefined);
  const title = release?.titleTranslate?.['zh-Hans']?.[0]?.trim();
  if (release && title) {
    const verified = await getDoubanReleaseTitle(release, title).catch(() => undefined);
    if (verified) return respond({ title: verified, type: release.type });
  }
  const late = await linked;
  if (late) return respond(late);
  if (release && title) return respond({ title, type: release.type }, 60);
  return NextResponse.json({ title: null }, { headers: { 'Cache-Control': 'no-store' } });
}
