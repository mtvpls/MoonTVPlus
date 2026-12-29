/* eslint-disable no-console,@typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from 'next/server';

import { getConfig } from '@/lib/config';
import { isValidEmail, sendPasswordResetCode } from '@/lib/email-account';

export const runtime = 'nodejs';

/**
 * 发送找回密码验证码
 * 前置条件：非 localstorage 模式 + 后台开启找回密码 + 邮件服务已配置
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

    const { email } = await req.json();
    if (typeof email !== 'string' || !isValidEmail(email)) {
      return NextResponse.json({ error: '请输入正确的邮箱地址' }, { status: 400 });
    }

    const result = await sendPasswordResetCode(email);
    return NextResponse.json(result);
  } catch (error) {
    console.error('发送找回密码验证码失败:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : '发送失败，请稍后重试' },
      { status: 400 }
    );
  }
}
