/* eslint-disable @typescript-eslint/no-explicit-any,no-console */

import { NextRequest, NextResponse } from 'next/server';

import { getAuthInfoFromCookie } from '@/lib/auth';
import { getConfig, setCachedConfig } from '@/lib/config';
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
      Enabled,
      BaseUrl,
      Token,
      ProxyEnabled,
      CrossPlatformFallback,
    } = body as {
      Enabled?: boolean;
      BaseUrl?: string;
      Token?: string;
      ProxyEnabled?: boolean;
      CrossPlatformFallback?: boolean;
    };

    // 参数校验
    if (
      (Enabled !== undefined && typeof Enabled !== 'boolean') ||
      (BaseUrl !== undefined && typeof BaseUrl !== 'string') ||
      (Token !== undefined && typeof Token !== 'string') ||
      (ProxyEnabled !== undefined && typeof ProxyEnabled !== 'boolean') ||
      (CrossPlatformFallback !== undefined && typeof CrossPlatformFallback !== 'boolean')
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

    const musicConfig = adminConfig.MusicConfig;
    const nextConfig = {
      ...adminConfig,
      MusicConfig: {
        ...musicConfig,
        Enabled: Enabled ?? musicConfig?.Enabled,
        BaseUrl: normalizeApiBaseUrl(BaseUrl ?? musicConfig?.BaseUrl),
        Token: Token ?? musicConfig?.Token,
        ProxyEnabled: ProxyEnabled ?? musicConfig?.ProxyEnabled ?? true,
        CrossPlatformFallback: CrossPlatformFallback ?? musicConfig?.CrossPlatformFallback ?? false,
      },
    };

    await db.saveAdminConfig(nextConfig);
    await setCachedConfig(nextConfig);

    return NextResponse.json(
      { ok: true },
      {
        headers: {
          'Cache-Control': 'no-store', // 不缓存结果
        },
      }
    );
  } catch (error) {
    console.error('更新音乐配置失败:', error);
    return NextResponse.json(
      {
        error: '更新音乐配置失败',
        details: (error as Error).message,
      },
      { status: 500 }
    );
  }
}
