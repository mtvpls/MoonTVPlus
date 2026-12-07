import { load } from 'cheerio/slim';

import type {
  BangumiScheduleData,
  BangumiScheduleDay,
  BangumiScheduleItem,
} from './bangumi.client';

const WEEKDAYS = [
  { en: 'Mon', cn: '周一' },
  { en: 'Tue', cn: '周二' },
  { en: 'Wed', cn: '周三' },
  { en: 'Thu', cn: '周四' },
  { en: 'Fri', cn: '周五' },
  { en: 'Sat', cn: '周六' },
  { en: 'Sun', cn: '周日' },
];
const SEASONS = ['winter', 'spring', 'summer', 'fall'];

function formatNumber(value: number) {
  return String(value).padStart(2, '0');
}

function getYucSeason(now: Date) {
  const beijing = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const quarter = Math.floor(beijing.getUTCMonth() / 3);
  const month = quarter * 3 + 1;
  const year = beijing.getUTCFullYear();
  return {
    month,
    year,
    season: SEASONS[quarter],
    url: `https://yuc.wiki/${year}${formatNumber(month)}/`,
  };
}

function parseAirDate(label: string, year: number, seasonMonth: number) {
  const match = /^(\d{1,2})\/(\d{1,2})(?!\d)/.exec(label);
  if (!match) return;
  const month = Number(match[1]);
  const day = Number(match[2]);
  const offset = month - seasonMonth;
  const airYear = year + (offset > 6 ? -1 : offset < -6 ? 1 : 0);
  const date = new Date(Date.UTC(airYear, month - 1, day));
  if (date.getUTCMonth() === month - 1 && date.getUTCDate() === day) {
    return date.toISOString().slice(0, 10);
  }
}

function resolvePoster(value: string | undefined, baseUrl: string) {
  if (!value?.trim()) return;
  try {
    const url = new URL(value, baseUrl);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch {
    return;
  }
}

export function parseYucSchedule(
  html: string,
  now = new Date()
): BangumiScheduleData {
  const { year, month, season, url } = getYucSeason(now);
  const days: BangumiScheduleDay[] = WEEKDAYS.map((day) => ({
    ...day,
    slots: [],
    unknown: [],
  }));
  const online: BangumiScheduleItem[] = [];
  const [weeklyHtml, onlineHtml = ''] = html.split(
    /<!--\s*网络放送&其他\s*-->/,
    2
  );
  const sections = weeklyHtml.split(/<!--\s*(周[一二三四五六日])\s*-->/);

  function readEntries(section: string, weekday: number) {
    const isOnline = weekday === -1;
    const $ = load(section);
    $(isOnline ? '.div_date_' : '.div_date').each((index, element) => {
      const cover = $(element);
      const card = cover.parent();
      const title = card.find('td[class^="date_title_"]').first();
      title.find('br').replaceWith(' ');
      const name = title.text().replace(/\s+/g, ' ').trim();
      if (!name) return;

      const label = (isOnline ? card.find('.pmfs2') : cover.find('.imgep'))
        .first()
        .text()
        .trim();
      const image = cover.find('img').first();
      const poster = resolvePoster(
        image.attr('data-src') || image.attr('src'),
        url
      );
      const item: BangumiScheduleItem = {
        id: `yuc-${weekday}-${index}`,
        name,
        name_cn: '',
        weekday,
        air_date: parseAirDate(label, year, month),
        images: poster ? { large: poster } : undefined,
      };

      if (isOnline) {
        if (label) online.push({ ...item, scheduleLabel: label });
        return;
      }

      const rawTime = cover.find('.imgtext4, .imgtext5').first().text().trim();
      const match = /^(\d{1,2}):(\d{2})[~～]?$/.exec(rawTime);
      if (!match) return;
      const hours = Number(match[1]);
      const minutes = Number(match[2]);
      if (minutes >= 60) return;
      const dayIndex = (weekday + Math.floor(hours / 24)) % 7;
      const time = `${formatNumber(hours % 24)}:${formatNumber(minutes)}`;
      const day = days[dayIndex];
      let slot = day.slots.find((entry) => entry.time === time);
      if (!slot) {
        slot = { time, items: [] };
        day.slots.push(slot);
      }
      slot.items.push({ ...item, weekday: dayIndex, time });
    });
  }

  for (let index = 1; index < sections.length; index += 2) {
    const weekday = WEEKDAYS.findIndex((day) => day.cn === sections[index]);
    if (weekday !== -1) readEntries(sections[index + 1], weekday);
  }
  const [onlineSection] = onlineHtml.split(/<!--\s*新番介绍部分\s*-->/, 1);
  if (onlineSection) readEntries(onlineSection, -1);

  if (!online.length && !days.some((day) => day.slots.length)) {
    throw new Error('YUC 页面未解析到时刻表条目');
  }
  for (const day of days) {
    day.slots.sort((first, second) => first.time.localeCompare(second.time));
  }
  return {
    generatedAt: Math.floor(now.getTime() / 1000),
    season,
    year,
    days,
    unknown: [],
    online,
  };
}

export async function fetchYucSchedule(
  now = new Date()
): Promise<BangumiScheduleData> {
  const { url } = getYucSeason(now);
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`YUC 时刻表请求失败: ${response.status}`);

  return parseYucSchedule(await response.text(), now);
}
