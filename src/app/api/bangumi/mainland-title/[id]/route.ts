import { NextRequest, NextResponse } from 'next/server';

import { fetchBangumiFromServer } from '@/lib/bangumi.server';
import { getConfig } from '@/lib/config';

export const runtime = 'nodejs';

interface Release {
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

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const id = params.id;
  if (!/^[1-9]\d{0,9}$/.test(id)) return NextResponse.json({ title: null }, { status: 400 });
  const miss = () => NextResponse.json({ title: null }, { headers: { 'Cache-Control': 'no-store' } });
  try {
    const hint = request.nextUrl.searchParams.get('month') || '';
    let release = monthPattern.test(hint) ? await findRelease(hint, id) : undefined;
    if (!release) {
      const config = await getConfig();
      const res = await fetchBangumiFromServer(`/v0/subjects/${id}`, {
        baseUrl: config.SiteConfig.BangumiApiBaseUrl, proxy: config.SiteConfig.BangumiProxy,
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) return miss();
      const subject = await res.json();
      const month = String(subject.date || '').slice(0, 7);
      if (subject.type !== 2 || String(subject.id) !== id || month === hint || !monthPattern.test(month)) return miss();
      release = await findRelease(month, id);
    }
    if (!release) return miss();
    // Use exactly one domestic title. Prefer the name on the linked official media page.
    let title = release.titleTranslate?.['zh-Hans']?.[0]?.trim();
    const media = release.sites?.find(site => site.site === 'bilibili' && /^\d+$/.test(site.id));
    let maxAge = 86400;
    if (media) {
      try {
        const res = await fetch(`https://api.bilibili.com/pgc/review/user?media_id=${media.id}`, {
          signal: AbortSignal.timeout(1800), headers: { Referer: 'https://www.bilibili.com/' }, cache: 'no-store',
        });
        const data = res.ok && await res.json();
        const official = data?.result?.media;
        if (data?.code === 0 && String(official?.media_id) === media.id && typeof official.title === 'string' && official.title.trim()) {
          title = official.title.trim();
        } else maxAge = 60;
      } catch { maxAge = 60; }
    }
    if (!title) return miss();
    return NextResponse.json({ title, type: release.type }, {
      headers: { 'Cache-Control': `public, max-age=${maxAge}` },
    });
  } catch { return miss(); }
}
