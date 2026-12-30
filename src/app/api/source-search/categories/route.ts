import { NextRequest, NextResponse } from 'next/server';

import { getAuthInfoFromCookie } from '@/lib/auth';
import { API_CONFIG, getAvailableApiSites, getConfig } from '@/lib/config';
import { parseJsonLosslessIntegers } from '@/lib/json';
import { fetchTVBoxSourceSearchPage } from '@/lib/source-search-tvbox.server';
import { TVBoxSiteListUnavailableError } from '@/lib/tvbox-bridge.server';
import { isTVBoxBridgeSource } from '@/lib/tvbox-bridge.shared';
import { yellowWords } from '@/lib/yellow';

export const runtime = 'nodejs';

interface CmsClassResponse {
  class?: Array<{
    type_id: string | number;
    type_pid?: string | number;
    type_name: string;
  }>;
}

/**
 * 获取指定视频源的分类列表
 */
export async function GET(request: NextRequest) {
  const authInfo = getAuthInfoFromCookie(request);
  if (!authInfo || !authInfo.username) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const sourceKey = searchParams.get('source');
  const specialOnly = searchParams.get('special') === '1';

  if (!sourceKey) {
    return NextResponse.json({ error: '缺少参数: source' }, { status: 400 });
  }

  try {
    if (isTVBoxBridgeSource(sourceKey)) {
      const data = await fetchTVBoxSourceSearchPage({
        user: authInfo.username,
        source: sourceKey,
        specialOnly,
        mode: 'home',
        signal: request.signal,
      });
      if (!data) {
        return NextResponse.json(
          { error: '该 TVBox 源不可用' },
          { status: 404 }
        );
      }
      return NextResponse.json({ categories: data.categories });
    }
    const config = await getConfig();
    const apiSites = await getAvailableApiSites(authInfo.username, specialOnly);
    const targetSite = apiSites.find((site) => site.key === sourceKey);

    if (!targetSite) {
      return NextResponse.json(
        { error: `未找到指定的视频源: ${sourceKey}` },
        { status: 404 }
      );
    }

    // 请求分类列表
    const classUrl = `${targetSite.api}?ac=list`;
    const classResponse = await fetch(classUrl, {
      headers: API_CONFIG.search.headers,
      signal: AbortSignal.timeout(10000),
    });

    if (!classResponse.ok) {
      throw new Error('获取分类列表失败');
    }

    const classData = parseJsonLosslessIntegers<CmsClassResponse>(
      await classResponse.text()
    );

    if (!classData.class || !Array.isArray(classData.class)) {
      return NextResponse.json({
        categories: [],
      });
    }

    // 应用黄色过滤器规则
    let filteredCategories = classData.class;
    if (!config.SiteConfig.DisableYellowFilter) {
      filteredCategories = classData.class.filter((item) => {
        const typeName = item.type_name || '';
        return !yellowWords.some((word: string) => typeName.includes(word));
      });
    }

    return NextResponse.json({
      categories: filteredCategories.map((item) => ({
        id: item.type_id.toString(),
        name: item.type_name,
        // 一级分类 type_pid 为 0，二级分类指向父分类 id
        pid: (item.type_pid ?? 0).toString(),
      })),
    });
  } catch (error) {
    if (error instanceof TVBoxSiteListUnavailableError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error('Failed to get categories:', error);
    return NextResponse.json({ error: '获取分类列表失败' }, { status: 500 });
  }
}
