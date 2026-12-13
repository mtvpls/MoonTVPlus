'use client';

import {
  Clapperboard,
  Film,
  Heart,
  Home,
  MonitorPlay,
  Radio,
  Search,
  Tv,
  User,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ReactNode, useEffect } from 'react';

import TVVirtualRemote from './TVVirtualRemote';

const navItems = [
  { label: '搜索', href: '/tv/search', icon: Search },
  { label: '主页', href: '/tv', icon: Home },
  { label: '电影', href: '/tv/movie', icon: Film },
  { label: '剧集', href: '/tv/series', icon: Tv },
  { label: '动漫', href: '/tv/anime', icon: Clapperboard },
  { label: '综艺', href: '/tv/variety', icon: MonitorPlay },
  { label: '直播', href: '/tv/live', icon: Radio },
  { label: '私人影库', href: '/tv/private', icon: Heart },
  { label: '我的', href: '/tv/me', icon: User },
];

export default function TVLayout({
  children,
  showNav = true,
  fullBleed = false,
}: {
  children: ReactNode;
  showNav?: boolean;
  fullBleed?: boolean;
}) {
  const pathname = usePathname();
  useEffect(() => {
    if (!showNav) return;
    document.documentElement.classList.add('cinema-tv');
    return () => document.documentElement.classList.remove('cinema-tv');
  }, [showNav]);

  useEffect(() => {
    if (!showNav || pathname !== '/tv') return;

    window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== document.body) return;

      document
        .querySelector<HTMLElement>('[data-tv-home-nav="true"]')
        ?.focus({ preventScroll: true });
    });
  }, [pathname, showNav]);

  return (
    <main className={`min-h-screen bg-[#08090c] text-[#ededed] ${showNav ? 'cinema-layout' : 'overflow-x-hidden'}`}>
      {showNav && (
        <header data-tv-side-nav='true'
          className='cinema-nav fixed inset-y-0 left-0 z-40 flex w-[88px] flex-col overflow-y-auto bg-[#090b0e] px-2 py-6'>
          <nav
            aria-label='电视导航'
            className='flex min-h-0 flex-1 flex-col overflow-y-auto p-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
          >
            <div className='mb-7 text-center text-2xl font-black tracking-tighter text-cyan-300' aria-label='4UTV'>4U<span className='text-sm'>TV</span></div>
            <div className='flex flex-col gap-3'>
              {navItems.map((item) => {
                const active =
                  item.href === '/tv'
                    ? pathname === '/tv'
                    : pathname === item.href ||
                      pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    aria-label={item.label}
                    title={item.label}
                    data-tv-home-nav={item.href === '/tv' ? 'true' : undefined}
                    className={`tv-focusable cinema-nav-item relative flex min-h-14 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-xs font-medium outline-none ${
                      active
                        ? 'bg-[#232325] text-[#ededed] after:absolute after:left-0 after:inset-y-2 after:w-0.5 after:rounded-sm after:bg-cyan-300'
                        : 'text-[#a1a1a6] hover:bg-[#232325] hover:text-[#ededed]'
                    }`}
                  >
                    <Icon
                      className='h-6 w-6 shrink-0'
                      strokeWidth={1.5}
                      aria-hidden='true'
                    />
                    <span className='cinema-nav-label'>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </nav>
        </header>
      )}
      <div
        className={`relative z-10 ${showNav ? 'cinema-content' : ''} ${
          fullBleed
            ? ''
            : `mx-auto max-w-[1800px] px-6 pb-16 lg:px-12 ${
                showNav ? 'pt-6' : 'pt-12'
              }`
        }`}
      >
        {children}
      </div>
      <TVVirtualRemote />
    </main>
  );
}
