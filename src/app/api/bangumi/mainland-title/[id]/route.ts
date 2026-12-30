import { NextRequest, NextResponse } from 'next/server';

import { findDoubanAnimeTitle } from '@/lib/bangumi-douban.server';
import { fetchBangumiFromServer } from '@/lib/bangumi.server';
import { getConfig } from '@/lib/config';
import { animeMovieType } from '@/lib/mainland-anime-title';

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

async function getRelease(id: string, hint: string) {
  if (monthPattern.test(hint)) {
    const release = await findRelease(hint, id).catch(() => undefined);
    if (release) return release;
  }
  const config = await getConfig();
  const res = await fetchBangumiFromServer(`/v0/subjects/${id}`, {
    baseUrl: config.SiteConfig.BangumiApiBaseUrl,
    proxy: config.SiteConfig.BangumiProxy,
    mode: config.SiteConfig.BangumiServerProxyMode,
    signal: AbortSignal.timeout(2500),
  });
  if (!res.ok) return;
  const subject = await res.json();
  const month = String(subject.date || '').slice(0, 7);
  if (subject.type !== 2 || String(subject.id) !== id || !monthPattern.test(month)) return;
  if (month !== hint) {
    const release = await findRelease(month, id).catch(() => undefined);
    if (release) return release;
  }
  // A release can be missing from the monthly feed or filed in an adjacent month.
  return {
    title: subject.name,
    begin: subject.date,
    type: subject.platform || '',
    titleTranslate: { 'zh-Hans': [subject.name_cn] },
  } as Release;
}

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const id = params.id;
  if (!/^[1-9]\d{0,9}$/.test(id)) return NextResponse.json({ title: null }, { status: 400 });
  const hint = request.nextUrl.searchParams.get('month') || '';
  const release = await getRelease(id, hint).catch(() => undefined);
  const title = release?.titleTranslate?.['zh-Hans']?.[0]?.trim() || release?.title;
  if (!release || !title) {
    return NextResponse.json({ title: null }, { headers: { 'Cache-Control': 'no-store' } });
  }

  const movie = animeMovieType(release.type);
  const verified = await findDoubanAnimeTitle(
    title, release.title, release.begin.slice(0, 4), movie
  ).catch(() => undefined);
  return NextResponse.json({
    title: verified || title,
    type: movie === undefined ? undefined : movie ? 'movie' : 'tv',
    releaseTitle: verified && verified !== title ? title : undefined,
  }, {
    headers: { 'Cache-Control': verified ? 'public, max-age=86400' : 'public, max-age=60' },
  });
}
