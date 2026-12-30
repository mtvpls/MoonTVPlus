/* eslint-disable @typescript-eslint/no-explicit-any,no-console */

import { createHash } from 'node:crypto';

import { API_CONFIG, getAvailableApiSites } from '@/lib/config';
import { db } from '@/lib/db';
import { parseJsonLosslessIntegers } from '@/lib/json';
import { isDuanjuTypeName } from '@/lib/duanju.client';

export { isDuanjuTypeName };

interface CmsClassResponse {
  class?: Array<{
    type_id: string | number;
    type_name: string;
  }>;
}

export interface DuanjuSource {
  key: string;
  name: string;
  api: string;
  typeId?: string;
  typeName?: string;
}

export function buildDuanjuCmsUrl(api: string, params: Record<string, string>) {
  const url = new URL(api);
  for (const [key, value] of Object.entries(params))
    url.searchParams.set(key, value);
  return url;
}

/**
 * 获取包含短剧分类的视频源列表
 */
export async function getDuanjuSources(user?: string): Promise<DuanjuSource[]> {
  const allSources = await getAvailableApiSites();
  if (!allSources.length) return [];
  const allowed = new Set(
    (user ? await getAvailableApiSites(user) : allSources).map((s) => s.key)
  );
  const visible = (sources: DuanjuSource[]) =>
    sources.filter((s) => allowed.has(s.key));
  const signature = createHash('sha256')
    .update(JSON.stringify(allSources.map((s) => [s.key, s.name, s.api])))
    .digest('hex');
  try {
    const raw = await db.getGlobalValue('duanju');
    if (raw) {
      let cached;
      try {
        cached = JSON.parse(raw);
      } catch {
        /* 旧缓存损坏时重新发现。 */
      }
      if (
        cached?.signature === signature &&
        cached.expires > Date.now() &&
        Array.isArray(cached.sources)
      ) {
        return visible(cached.sources);
      }
    }
    const duanjuSources: DuanjuSource[] = [];

    // 检查已配置的常规 CMS 分类。
    const checkPromises = allSources.map(async (source) => {
      try {
        const classUrl = buildDuanjuCmsUrl(source.api, { ac: 'list' });

        const response = await fetch(classUrl, {
          headers: API_CONFIG.search.headers,
          signal: AbortSignal.timeout(5000),
        });

        if (!response.ok) {
          return null;
        }

        const data = parseJsonLosslessIntegers<CmsClassResponse>(
          await response.text()
        );

        // 检查是否有短剧分类
        if (data.class && Array.isArray(data.class)) {
          const duanjuType = data.class.find((item) =>
            isDuanjuTypeName(item.type_name || '')
          );

          if (duanjuType) {
            return {
              key: source.key,
              name: source.name,
              api: source.api,
              typeId: duanjuType.type_id.toString(),
              typeName: duanjuType.type_name,
            };
          }
        }

        return null;
      } catch (error) {
        // 请求失败或超时，忽略该源
        console.error(`检查视频源 ${source.name} 失败:`, error);
        return null;
      }
    });

    const results = await Promise.all(checkPromises);

    // 过滤掉null值
    results.forEach((result) => {
      if (result) {
        duanjuSources.push(result);
      }
    });

    console.log(`找到 ${duanjuSources.length} 个包含短剧分类的视频源`);

    await db.setGlobalValue(
      'duanju',
      JSON.stringify({
        signature,
        sources: duanjuSources,
        expires: Date.now() + (duanjuSources.length ? 3600_000 : 60_000),
      })
    );
    return visible(duanjuSources);
  } catch (error) {
    console.error('获取短剧视频源失败:', error);
    throw error;
  }
}
