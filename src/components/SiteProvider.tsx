'use client';

import { createContext, ReactNode, useContext } from 'react';

const SiteContext = createContext<{
  siteName: string;
  announcement?: string;
  announcementDisplayMode?: 'once' | 'every';
  tmdbConfigured: boolean;
}>({
  // 默认值
  siteName: 'MoonTVPlus',
  announcement:
    '本网站仅提供影视信息搜索服务，所有内容均来自第三方网站。本站不存储任何视频资源，不对任何内容的准确性、合法性、完整性负责。',
  announcementDisplayMode: 'once',
  tmdbConfigured: false,
});

export const useSite = () => useContext(SiteContext);

export function SiteProvider({
  children,
  siteName,
  announcement,
  announcementDisplayMode,
  tmdbConfigured,
}: {
  children: ReactNode;
  siteName: string;
  announcement?: string;
  announcementDisplayMode?: 'once' | 'every';
  tmdbConfigured: boolean;
}) {
  return (
    <SiteContext.Provider
      value={{ siteName, announcement, announcementDisplayMode, tmdbConfigured }}
    >
      {children}
    </SiteContext.Provider>
  );
}
