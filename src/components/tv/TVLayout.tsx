'use client';

import {
  Clapperboard,
  Film,
  Cloud,
  Home,
  MonitorPlay,
  Search,
  Tv,
  Settings,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useEffect, useRef } from 'react';

import TVVirtualRemote from './TVVirtualRemote';

const navItems = [
  { label: '主页', href: '/tv', icon: Home },
  { label: '电影', href: '/tv/movie', icon: Film },
  { label: '剧集', href: '/tv/series', icon: Tv },
  { label: '动漫', href: '/tv/anime', icon: Clapperboard },
  { label: '综艺', href: '/tv/variety', icon: MonitorPlay },
  { label: '夸克', href: '/tv/private/quark', icon: Cloud },
  { label: '搜索', href: '/tv/search', icon: Search },
  { label: '设置', href: '/tv/me', icon: Settings },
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
  const router = useRouter();
  const navTimer = useRef<number | null>(null);
  const cancelNav = () => {
    if (navTimer.current !== null) window.clearTimeout(navTimer.current);
    navTimer.current = null;
  };
  useEffect(() => () => { if (navTimer.current !== null) window.clearTimeout(navTimer.current); }, []);
  useEffect(() => {
    if (!showNav) return;
    document.documentElement.classList.add('cinema-tv');
    return () => document.documentElement.classList.remove('cinema-tv');
  }, [showNav]);


  return (
    <main className={`min-h-screen bg-[#08090c] text-[#ededed] ${showNav ? 'cinema-layout' : 'overflow-x-hidden'}`}>
      {showNav && (
        <header data-tv-side-nav='true'
          className='cinema-nav fixed inset-y-0 left-0 z-40 flex flex-col overflow-y-auto px-2 py-4'>
          <nav
            aria-label='电视导航'
            className='flex min-h-0 flex-1 flex-col overflow-y-auto p-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
          >
            <div className='cinema-nav-brand mb-4 text-left text-2xl font-black tracking-tighter text-cyan-300' aria-label='4UTV'>4U<span className='text-sm'>TV</span></div>
            <div className='cinema-nav-items flex min-h-0 flex-1 flex-col'>
              {navItems.map((item) => {
                const active =
                  item.href === '/tv'
                    ? pathname === '/tv'
                    : pathname === item.href ||
                      pathname.startsWith(`${item.href}/`);
                const Icon = item.icon;
                const isSettings = item.href === '/tv/me';
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={false}
                    onFocus={(event) => {
                      cancelNav();
                      if (active || isSettings || !document.documentElement.classList.contains('fourutv-ten-foot')) return;
                      const target = event.currentTarget;
                      navTimer.current = window.setTimeout(() => {
                        if (document.activeElement === target) router.replace(item.href, { scroll: false });
                      }, 350);
                    }}
                    onBlur={cancelNav}
                    onClick={cancelNav}
                    aria-current={active ? 'page' : undefined}
                    aria-label={item.label}
                    data-tv-focus-id={'nav:' + item.href}
                    data-tv-home-nav={item.href === '/tv' ? 'true' : undefined}
                    className={`tv-focusable cinema-nav-item ${isSettings ? 'cinema-nav-settings' : ''} relative flex min-h-0 flex-1 cursor-pointer flex-row items-center justify-start gap-3 rounded-xl px-3 py-1 font-semibold outline-none ${
                      active
                        ? 'text-white'
                        : 'text-[#a1a1a6]'
                    }`}
                  >
                    <Icon
                      className='cinema-nav-icon shrink-0'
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
        data-tv-content={showNav ? 'true' : undefined}
        className={`relative z-10 ${showNav ? 'cinema-content' : ''} ${
          fullBleed
            ? ''
            : `mx-auto max-w-[1800px] px-5 pb-12 lg:px-8 ${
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
