/* eslint-disable no-console */
import { NextRequest, NextResponse } from 'next/server';

import type { AdminConfig } from '@/lib/admin.types';
import { getAuthInfoFromCookie } from '@/lib/auth';
import { getConfig } from '@/lib/config';
import { db, getStorage } from '@/lib/db';
import {
  DEFAULT_FEATURE_SERVICES,
  FEATURE_SERVICE_KEYS,
} from '@/lib/experimental';

export const runtime = 'nodejs';

type ExperimentalConfig = NonNullable<AdminConfig['ExperimentalConfig']>;
type FeatureServices = NonNullable<ExperimentalConfig['FeatureServices']>;
type LabConfig = NonNullable<ExperimentalConfig['Lab']>;

const LAB_LANGUAGE_CODES = [
  'zh-CN',
  'zh-TW',
  'en',
  'ja',
  'ko',
  'fr',
  'de',
  'es',
  'ru',
  'it',
  'ar',
  'he',
  'tr',
  'fa',
];

/** 校验管理员身份：站长或 admin，且未被封禁 */
async function requireAdmin(request: NextRequest) {
  const authInfo = getAuthInfoFromCookie(request);
  if (!authInfo || !authInfo.username) return null;

  // 站长直接放行
  if (authInfo.username === process.env.USERNAME) return authInfo.username;

  const storage = getStorage();
  if (!storage) return null;
  const userInfo = await storage.getUserInfoV2?.(authInfo.username);
  if (!userInfo || (userInfo.role !== 'admin' && userInfo.role !== 'owner') || userInfo.banned) {
    return null;
  }
  return authInfo.username;
}

/** 规范化传入的功能服务开关：仅保留布尔值，缺省沿用默认（全部显示） */
function normalizeFeatureServices(input: unknown): FeatureServices {
  const result: FeatureServices = { ...DEFAULT_FEATURE_SERVICES };
  if (input && typeof input === 'object') {
    const source = input as Record<string, unknown>;
    FEATURE_SERVICE_KEYS.forEach((key) => {
      if (typeof source[key] === 'boolean') {
        result[key] = source[key] as boolean;
      }
    });
  }
  return result;
}

export async function GET(request: NextRequest) {
  if (!(await requireAdmin(request))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const config = await getConfig();
    const experimental = config.ExperimentalConfig || {
      FeatureServices: { ...DEFAULT_FEATURE_SERVICES },
      Lab: { language: { enabled: false, locale: 'zh-CN' } },
    };
    return NextResponse.json(experimental);
  } catch (error) {
    console.error('获取实验拓展配置失败:', error);
    return NextResponse.json(
      { error: (error as Error).message },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const storageType = process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage';
  if (storageType === 'localstorage') {
    return NextResponse.json(
      { error: '不支持本地存储进行管理员配置' },
      { status: 400 }
    );
  }

  if (!(await requireAdmin(request))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { FeatureServices, Lab } = body as {
      FeatureServices?: unknown;
      Lab?: LabConfig;
    };

    // 参数校验
    if (
      FeatureServices !== undefined &&
      (typeof FeatureServices !== 'object' || FeatureServices === null)
    ) {
      return NextResponse.json({ error: '功能服务配置格式错误' }, { status: 400 });
    }
    if (Lab !== undefined && (typeof Lab !== 'object' || Lab === null)) {
      return NextResponse.json({ error: '实验室配置格式错误' }, { status: 400 });
    }
    if (Lab?.language) {
      if (typeof Lab.language.enabled !== 'boolean') {
        return NextResponse.json({ error: '语言实验开关格式错误' }, { status: 400 });
      }
      if (
        typeof Lab.language.locale !== 'string' ||
        !LAB_LANGUAGE_CODES.includes(Lab.language.locale)
      ) {
        return NextResponse.json({ error: '语言选项不支持' }, { status: 400 });
      }
    }

    const adminConfig = await getConfig();
    if (!adminConfig) {
      return NextResponse.json({ error: '管理员配置不存在' }, { status: 500 });
    }

    const language = Lab?.language || adminConfig.ExperimentalConfig?.Lab?.language || {
      enabled: false,
      locale: 'zh-CN',
    };

    adminConfig.ExperimentalConfig = {
      FeatureServices: normalizeFeatureServices(FeatureServices),
      Lab: {
        language: {
          enabled: language.enabled,
          locale: language.locale,
        },
      },
    };

    await db.saveAdminConfig(adminConfig);

    return NextResponse.json({
      success: true,
      message: '实验拓展配置保存成功',
      config: adminConfig.ExperimentalConfig,
    });
  } catch (error) {
    console.error('保存实验拓展配置失败:', error);
    return NextResponse.json(
      { error: (error as Error).message },
      { status: 500 }
    );
  }
}
