/* eslint-disable no-console */

import { NextRequest, NextResponse } from 'next/server';

import { getConfig } from '@/lib/config';
import { CURRENT_VERSION } from '@/lib/version';

const displayBrandName = (name?: string) => !name || /^(SamTV|MoonTVPlus)$/i.test(name.trim()) ? '4UTV' : name;

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic'; // 禁用缓存

export async function GET(request: NextRequest) {
  console.log('server-config called: ', request.url);

  const storageType = process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage';

  // 4UTV Slim intentionally has no shared-room service.
  const watchRoomConfig = { enabled: false, serverType: 'external' as const };

  // 如果使用 localStorage，返回默认配置
  if (storageType === 'localstorage') {
    return NextResponse.json({
      SiteName: displayBrandName(process.env.NEXT_PUBLIC_SITE_NAME),
      StorageType: 'localstorage',
      Version: CURRENT_VERSION,
      TVModeEnabled: process.env.ENABLE_TV_MODE !== 'false',
      WatchRoom: watchRoomConfig,
      EnableOfflineDownload: process.env.NEXT_PUBLIC_ENABLE_OFFLINE_DOWNLOAD === 'true',
      DanmakuAutoLoadDefault: false,
      EnableTelegramLogin: false,
      TelegramBotUsername: '',
    });
  }

  // 非 localStorage 模式，从数据库读取配置
  const config = await getConfig();
  const result = {
    SiteName: displayBrandName(config.SiteConfig.SiteName),
    StorageType: storageType,
    Version: CURRENT_VERSION,
    TVModeEnabled: process.env.ENABLE_TV_MODE !== 'false',
    WatchRoom: watchRoomConfig,
    EnableOfflineDownload: process.env.NEXT_PUBLIC_ENABLE_OFFLINE_DOWNLOAD === 'true',
    EnableRegistration: false,
    RequireRegistrationInviteCode: false,
    RegistrationRequireTurnstile: false,
    LoginRequireTurnstile: config.SiteConfig.LoginRequireTurnstile || false,
    TurnstileSiteKey: config.SiteConfig.TurnstileSiteKey || '',
    EnableOIDCLogin: false,
    EnableOIDCRegistration: false,
    OIDCButtonText: config.SiteConfig.OIDCButtonText || '',
    EnableTelegramLogin: false,
    TelegramBotUsername: '',
    DanmakuAutoLoadDefault: false,
    loginBackgroundImage: '',
    registerBackgroundImage: '',
    homeBackgroundImage: '',
    progressThumbType: 'default',
    loadingStyle: 'talisman',
    rateBadgeStyle: 'flag',
    progressThumbPresetId: '',
    progressThumbCustomUrl: '',
    // AI配置（只暴露功能开关，不暴露API密钥等敏感信息）
    AIEnabled: false,
    AIEnableHomepageEntry: false,
    AIEnableVideoCardEntry: false,
    AIEnablePlayPageEntry: false,
    AIDefaultMessageNoVideo: '',
    AIDefaultMessageWithVideo: '',
  };
  return NextResponse.json(result);
}
