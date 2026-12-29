import { NextRequest, NextResponse } from 'next/server';

import { getAuthInfoFromCookie } from '@/lib/auth';
import { getStorage } from '@/lib/db';
import { bindUserEmail, unbindUserEmail } from '@/lib/email-account';

export const runtime = 'nodejs';

/**
 * GET - 获取用户通知设置
 */
export async function GET(request: NextRequest) {
  const authInfo = getAuthInfoFromCookie(request);
  if (!authInfo || !authInfo.username) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const storage = getStorage();
    const username = authInfo.username;

    const email = storage.getUserEmail
      ? await storage.getUserEmail(username)
      : null;

    const emailNotifications = storage.getEmailNotificationPreference
      ? await storage.getEmailNotificationPreference(username)
      : false;

    return NextResponse.json({
      email: email || '',
      emailNotifications,
    });
  } catch (error) {
    console.error('获取用户通知设置失败:', error);
    return NextResponse.json(
      { error: (error as Error).message },
      { status: 500 }
    );
  }
}

/**
 * POST - 保存用户通知设置
 */
export async function POST(request: NextRequest) {
  const authInfo = getAuthInfoFromCookie(request);
  if (!authInfo || !authInfo.username) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const storage = getStorage();
    const username = authInfo.username;
    const body = await request.json();
    const { email, emailNotifications } = body;

    // 邮箱修改：保留原有邮件通知绑定能力，同时维护邮箱反向索引
    // 是否可用于登录 / 找回密码由各自的后台开关控制
    if (email !== undefined && typeof email !== 'string') {
      return NextResponse.json({ error: '邮箱格式不正确' }, { status: 400 });
    }

    if (email !== undefined) {
      if (email) {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
          return NextResponse.json(
            { error: '邮箱格式不正确' },
            { status: 400 }
          );
        }
        try {
          await bindUserEmail(username, email);
        } catch (err) {
          return NextResponse.json(
            { error: err instanceof Error ? err.message : '邮箱绑定失败' },
            { status: 400 }
          );
        }
      } else {
        await unbindUserEmail(username);
      }
    }

    // 保存邮件通知偏好
    if (typeof emailNotifications === 'boolean') {
      if (storage.setEmailNotificationPreference) {
        await storage.setEmailNotificationPreference(username, emailNotifications);
      }
    }



    return NextResponse.json({
      success: true,
      message: '通知设置保存成功',
    });
  } catch (error) {
    console.error('保存用户通知设置失败:', error);
    return NextResponse.json(
      { error: (error as Error).message },
      { status: 500 }
    );
  }
}
