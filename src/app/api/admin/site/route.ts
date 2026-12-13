/* eslint-disable @typescript-eslint/no-explicit-any,no-console */

import { NextRequest, NextResponse } from 'next/server';

import type { AdminConfig } from '@/lib/admin.types';
import { getAuthInfoFromCookie } from '@/lib/auth';
import { getConfig } from '@/lib/config';
import { db } from '@/lib/db';
import { normalizeApiBaseUrl } from '@/lib/url';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  const storageType = process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage';
  if (storageType === 'localstorage') {
    return NextResponse.json(
      {
        error: '不支持本地存储进行管理员配置',
      },
      { status: 400 }
    );
  }

  try {
    const body = await request.json();

    const authInfo = getAuthInfoFromCookie(request);
    if (!authInfo || !authInfo.username) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const username = authInfo.username;

    const {
      SiteName,
      Announcement,
      AnnouncementDisplayMode,
      SearchDownstreamMaxPage,
      SiteInterfaceCacheTime,
      DoubanProxyType,
      DoubanProxy,
      DoubanImageProxyType,
      DoubanImageProxy,
      DisableYellowFilter,
      FluidSearch,
      DanmakuSourceType,
      DanmakuApiBase,
      DanmakuApiToken,
      DanmakuAutoLoadDefault,
      TMDBApiKey,
      TMDBProxy,
      TMDBReverseProxy,
      TMDBImageBaseUrl,
      LiveChartProxy,
      BannerDataSource,
      RecommendationDataSource,
      LocalSettingsSyncMode,
      CustomAdFilterCode,
      CustomAdFilterVersion,
    } = body as {
      SiteName: string;
      Announcement: string;
      AnnouncementDisplayMode?: 'once' | 'every';
      SearchDownstreamMaxPage: number;
      SiteInterfaceCacheTime: number;
      DoubanProxyType: string;
      DoubanProxy: string;
      DoubanImageProxyType: string;
      DoubanImageProxy: string;
      DisableYellowFilter: boolean;
      FluidSearch: boolean;
      DanmakuSourceType?: 'builtin' | 'custom';
      DanmakuApiBase: string;
      DanmakuApiToken: string;
      DanmakuAutoLoadDefault?: boolean;
      TMDBApiKey?: string;
      TMDBProxy?: string;
      TMDBReverseProxy?: string;
      TMDBImageBaseUrl?: string;
      LiveChartProxy?: string;
      BannerDataSource?: string;
      RecommendationDataSource?: string;
      LocalSettingsSyncMode?: 'off' | 'manual' | 'auto';
      CustomAdFilterCode?: string;
      CustomAdFilterVersion?: number;
    };

    // 参数校验
    if (
      typeof SiteName !== 'string' ||
      typeof Announcement !== 'string' ||
      (AnnouncementDisplayMode !== undefined &&
        AnnouncementDisplayMode !== 'once' &&
        AnnouncementDisplayMode !== 'every') ||
      typeof SearchDownstreamMaxPage !== 'number' ||
      typeof SiteInterfaceCacheTime !== 'number' ||
      typeof DoubanProxyType !== 'string' ||
      typeof DoubanProxy !== 'string' ||
      typeof DoubanImageProxyType !== 'string' ||
      typeof DoubanImageProxy !== 'string' ||
      typeof DisableYellowFilter !== 'boolean' ||
      typeof FluidSearch !== 'boolean' ||
      (DanmakuSourceType !== undefined &&
        DanmakuSourceType !== 'builtin' &&
        DanmakuSourceType !== 'custom') ||
      typeof DanmakuApiBase !== 'string' ||
      typeof DanmakuApiToken !== 'string' ||
      (DanmakuAutoLoadDefault !== undefined &&
        typeof DanmakuAutoLoadDefault !== 'boolean') ||
      (TMDBApiKey !== undefined && typeof TMDBApiKey !== 'string') ||
      (TMDBProxy !== undefined && typeof TMDBProxy !== 'string') ||
      (TMDBReverseProxy !== undefined &&
        typeof TMDBReverseProxy !== 'string') ||
      (TMDBImageBaseUrl !== undefined &&
        typeof TMDBImageBaseUrl !== 'string') ||
      (LiveChartProxy !== undefined && typeof LiveChartProxy !== 'string') ||
      (BannerDataSource !== undefined &&
        typeof BannerDataSource !== 'string') ||
      (RecommendationDataSource !== undefined &&
        typeof RecommendationDataSource !== 'string') ||
      (LocalSettingsSyncMode !== undefined &&
        LocalSettingsSyncMode !== 'off' &&
        LocalSettingsSyncMode !== 'manual' &&
        LocalSettingsSyncMode !== 'auto') ||
      (CustomAdFilterCode !== undefined &&
        typeof CustomAdFilterCode !== 'string') ||
      (CustomAdFilterVersion !== undefined &&
        typeof CustomAdFilterVersion !== 'number')
      (EnableRegistration !== undefined &&
        typeof EnableRegistration !== 'boolean') ||
    ) {
      return NextResponse.json({ error: '参数格式错误' }, { status: 400 });
    }

    const adminConfig = await getConfig();

    // 权限校验 - 使用v2用户系统
    if (username !== process.env.USERNAME) {
      const userInfo = await db.getUserInfoV2(username);
      if (!userInfo || userInfo.role !== 'admin' || userInfo.banned) {
        return NextResponse.json({ error: '权限不足' }, { status: 401 });
      }
    }

    // 更新缓存中的站点设置
    // API Base URL 统一去尾斜杠，避免运行时拼接路径出现 //
    adminConfig.SiteConfig = {
      ...adminConfig.SiteConfig,
      EnableComments:false,
      EnableRegistration:false,
      EnableOIDCLogin:false,
      EnableOIDCRegistration:false,
      AnalyticsEnabled:false,
      AnalyticsCustomScript:'',
      SiteName,
      Announcement,
      AnnouncementDisplayMode,
      SearchDownstreamMaxPage,
      SiteInterfaceCacheTime,
      DoubanProxyType,
      DoubanProxy: normalizeApiBaseUrl(DoubanProxy),
      DoubanImageProxyType,
      DoubanImageProxy: normalizeApiBaseUrl(DoubanImageProxy),
      DisableYellowFilter,
      FluidSearch,
      DanmakuSourceType,
      DanmakuApiBase: normalizeApiBaseUrl(DanmakuApiBase),
      DanmakuApiToken,
      DanmakuAutoLoadDefault,
      TMDBApiKey,
      TMDBProxy: normalizeApiBaseUrl(TMDBProxy),
      TMDBReverseProxy: normalizeApiBaseUrl(TMDBReverseProxy),
      TMDBImageBaseUrl: normalizeApiBaseUrl(TMDBImageBaseUrl),
      LiveChartProxy: normalizeApiBaseUrl(LiveChartProxy),
      BannerDataSource,
      RecommendationDataSource,
      LocalSettingsSyncMode,
      CustomAdFilterCode,
      CustomAdFilterVersion,
    };

    // 写入数据库
    await db.saveAdminConfig(adminConfig);

    return NextResponse.json(
      { ok: true },
      {
        headers: {
          'Cache-Control': 'no-store', // 不缓存结果
        },
      }
    );
  } catch (error) {
    console.error('更新站点配置失败:', error);
    return NextResponse.json(
      {
        error: '更新站点配置失败',
        details: (error as Error).message,
      },
      { status: 500 }
    );
  }
}
