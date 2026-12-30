/* eslint-disable @typescript-eslint/no-explicit-any,no-console */

import { NextRequest, NextResponse } from 'next/server';

import { getAuthInfoFromCookie } from '@/lib/auth';
import { getBridgeDuanjuCategories } from '@/lib/duanju-bridge.server';
import { isTVBoxBridgeSource } from '@/lib/tvbox-bridge.shared';
import { API_CONFIG, getConfig } from '@/lib/config';
import {
  buildDuanjuCmsUrl,
  getDuanjuSources,
  isDuanjuTypeName,
} from '@/lib/duanju';
import { parseJsonLosslessIntegers } from '@/lib/json';
import { yellowWords } from '@/lib/yellow';

export const runtime = 'nodejs';

interface CmsClassResponse {
  class?: Array<{
    type_id: string | number;
    type_pid?: string | number;
    type_name: string;
  }>;
}

export async function GET(request: NextRequest) {
  const user = getAuthInfoFromCookie(request)?.username;
  if (!user)
    return NextResponse.json(
      { code: 401, message: '请先登录' },
      { status: 401 }
    );
  const { searchParams } = new URL(request.url);
  const sourceKey = searchParams.get('source');

  if (!sourceKey) {
    return NextResponse.json(
      { code: 400, message: '缺少参数: source', data: [] },
      { status: 400 }
    );
  }

  try {
    if (isTVBoxBridgeSource(sourceKey)) {
      const categories = await getBridgeDuanjuCategories(user, sourceKey);
      if (!categories)
        return NextResponse.json(
          { code: 404, message: '短剧源不可用' },
          { status: 404 }
        );
      return NextResponse.json(
        { code: 200, data: categories, defaultCategory: categories[0] || null },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }
    const sources = await getDuanjuSources(user);
    const targetSource = sources.find((source) => source.key === sourceKey);

    if (!targetSource) {
      return NextResponse.json(
        { code: 404, message: `未找到短剧采集源: ${sourceKey}`, data: [] },
        { status: 404 }
      );
    }

    const url = buildDuanjuCmsUrl(targetSource.api, { ac: 'list' });
    const response = await fetch(url, {
      headers: API_CONFIG.search.headers,
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      throw new Error('获取分类列表失败');
    }

    const data = parseJsonLosslessIntegers<CmsClassResponse>(
      await response.text()
    );
    const config = await getConfig();

    const allClasses = data.class || [];
    const duanjuIds = new Set(
      allClasses
        .filter((item) => isDuanjuTypeName(item.type_name || ''))
        .map((item) => item.type_id.toString())
    );

    const categories = allClasses
      .filter((item) => {
        const typeName = item.type_name || '';
        const id = item.type_id.toString();
        const pid = (item.type_pid ?? 0).toString();
        // 命中短剧关键词的分类本身，或其直接子分类（子分类名称可能不含关键词）
        if (!duanjuIds.has(id) && !duanjuIds.has(pid)) return false;
        if (!config.SiteConfig.DisableYellowFilter) {
          return !yellowWords.some((word: string) => typeName.includes(word));
        }
        return true;
      })
      .map((item) => ({
        id: item.type_id.toString(),
        name: item.type_name,
        // 一级分类 type_pid 为 0，二级分类指向父分类 id
        pid: (item.type_pid ?? 0).toString(),
      }));

    const defaultCategory = categories[0] || null;

    return NextResponse.json(
      { code: 200, message: '获取成功', data: categories, defaultCategory },
      {
        headers: {
          'Cache-Control': 'private, no-store',
        },
      }
    );
  } catch (error) {
    console.error('获取短剧分类失败:', error);
    return NextResponse.json(
      {
        code: 500,
        message: '获取短剧分类失败',
        data: [],
        error: (error as Error).message,
      },
      { status: 500 }
    );
  }
}
