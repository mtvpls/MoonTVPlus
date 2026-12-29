/* eslint-disable no-console,@typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from 'next/server';

import { invalidateDeviceAccessToken } from '@/lib/access-token-invalidation';
import { getConfig } from '@/lib/config';
import { db, getStorage } from '@/lib/db';
import {
  isValidEmail,
  verifyPasswordResetCode,
} from '@/lib/email-account';
import { getUserDevices, revokeRefreshToken } from '@/lib/refresh-token';

export const runtime = 'nodejs';

/**
 * 使用邮箱动态验证码重置密码
 * 验证码一次性有效，成功后撤销该账号所有设备会话
 */
export async function POST(req: NextRequest) {
  const storageType = process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage';
  if (storageType === 'localstorage') {
    return NextResponse.json(
      { error: '本地存储模式不支持找回密码' },
      { status: 400 }
    );
  }

  try {
    const config = await getConfig();
    if (
      !config.SiteConfig.EnableForgotPassword ||
      !config.EmailConfig?.enabled
    ) {
      return NextResponse.json(
        { error: '找回密码功能未开启' },
        { status: 403 }
      );
    }

    const { email, code, newPassword } = await req.json();

    if (typeof email !== 'string' || !isValidEmail(email)) {
      return NextResponse.json({ error: '请输入正确的邮箱地址' }, { status: 400 });
    }
    if (typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) {
      return NextResponse.json({ error: '请输入 6 位数字验证码' }, { status: 400 });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      return NextResponse.json(
        { error: '新密码长度至少为 6 位' },
        { status: 400 }
      );
    }

    const verification = await verifyPasswordResetCode(email, code);
    if (!verification.ok || !verification.username) {
      return NextResponse.json(
        { error: verification.error || '验证码无效' },
        { status: 400 }
      );
    }

    const username = verification.username;

    // 站长账号不通过此方式重置
    if (username === process.env.USERNAME) {
      return NextResponse.json(
        { error: '站长账号不能通过找回密码重置' },
        { status: 403 }
      );
    }

    await db.changePasswordV2(username, newPassword);

    // 重置密码后撤销所有设备会话，避免旧密码继续可用
    try {
      const devices = await getUserDevices(username);
      const storage = getStorage();
      for (const device of devices) {
        invalidateDeviceAccessToken(username, device.tokenId);
        await revokeRefreshToken(username, device.tokenId);
        await storage.deletePushSubscriptionsByTokenId?.(username, device.tokenId);
      }
      console.log(`Password reset for ${username}, revoked ${devices.length} devices`);
    } catch (error) {
      console.error('Failed to revoke devices after password reset:', error);
      // 不影响密码重置结果
    }

    return NextResponse.json({ ok: true, message: '密码重置成功，请使用新密码登录' });
  } catch (error) {
    console.error('重置密码失败:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : '重置失败，请稍后重试' },
      { status: 400 }
    );
  }
}
