import { NextRequest, NextResponse } from 'next/server';
import { getAuthInfoFromCookie } from '@/lib/auth';
import { getConfig, setCachedConfig } from '@/lib/config';
import { db } from '@/lib/db';
import { requireFeaturePermission } from '@/lib/permissions';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const permission = await requireFeaturePermission(
    request, 'private_library', '无权限访问私人影库'
  );
  if (permission instanceof NextResponse) return permission;

  const config = await getConfig();
  const local = config.LocalAlistConfig;

  return NextResponse.json({
    Enabled: local?.Enabled ?? true,
    URL: local?.URL ?? 'https://local.4u2x.com:5245',
    Timeout: local?.Timeout ?? 2000,
  }, {
    headers: { 'Cache-Control': 'no-store' }
  });
}

export async function POST(request: NextRequest) {
  try {
    const auth = getAuthInfoFromCookie(request);
    if (!auth?.username) {
      return NextResponse.json(
        { error: '未登录' }, { status: 401 }
      );
    }

    if (auth.username !== process.env.USERNAME) {
      const user = await db.getUserInfoV2(auth.username);
      if (!user || user.role !== 'admin' || user.banned) {
        return NextResponse.json(
          { error: '权限不足' }, { status: 403 }
        );
      }
    }

    const body = await request.json();
    const enabled = body.Enabled === true;
    const url = new URL(String(body.URL || ''));

    if (
      url.protocol !== 'https:' ||
      url.username || url.password ||
      url.search || url.hash ||
      url.pathname !== '/'
    ) {
      return NextResponse.json(
        { error: '请输入有效的 HTTPS 服务器地址' },
        { status: 400 }
      );
    }

    const timeout = Number(body.Timeout);
    if (!Number.isInteger(timeout) ||
        timeout < 1000 || timeout > 10000) {
      return NextResponse.json(
        { error: '超时时间必须为 1000-10000 毫秒' },
        { status: 400 }
      );
    }

    const config = await getConfig();
    const updated = {
      ...config,
      LocalAlistConfig: {
        Enabled: enabled,
        URL: url.origin,
        Timeout: timeout
      }
    };
    await db.saveAdminConfig(updated);
    await setCachedConfig(updated);

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json(
      { error: '本地播放配置保存失败' },
      { status: 500 }
    );
  }
}
