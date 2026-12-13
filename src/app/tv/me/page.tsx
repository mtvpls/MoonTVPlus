'use client';

import { Check, Gauge, Loader2, LogOut, Wifi } from 'lucide-react';
import { useRouter } from 'next/navigation';
import {
  useEffect,
  useMemo,
  useState,
} from 'react';

import { clearAuthCookie, getAuthInfoFromBrowserCookie } from '@/lib/auth';
import TVLayout from '@/components/tv/TVLayout';
import { loadTVQuarkAutoNext, saveTVQuarkAutoNext } from '@/lib/tv-preferences';

const LOCAL_REMOTE_URL_KEY = 'moontv_local_remote_url';

type MoonTVLocalRemoteBridge = {
  getRemoteUrl?: () => string;
};

declare global {
  interface Window {
    MoonTVLocalRemote?: MoonTVLocalRemoteBridge;
    __MOONTV_LOCAL_REMOTE_URL?: string;
  }
}

type AuthInfo = {
  username?: string;
  role?: 'owner' | 'admin' | 'user';
  timestamp?: number;
  refreshExpires?: number;
};

function getRoleText(role?: AuthInfo['role']) {
  switch (role) {
    case 'owner':
      return '站长';
    case 'admin':
      return '管理员';
    case 'user':
      return '用户';
    default:
      return '访客';
  }
}

function formatDateTime(value?: number) {
  if (!value) return '当前会话';
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(value));
  } catch {
    return '当前会话';
  }
}

export default function TVSettingsPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [authInfo, setAuthInfo] = useState<AuthInfo | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState('');
  const [localRemoteUrl, setLocalRemoteUrl] = useState('');
  const [autoNext, setAutoNext] = useState(true);
  useEffect(() => {
    const auth = getAuthInfoFromBrowserCookie();
    setAuthInfo(auth);
    setAutoNext(loadTVQuarkAutoNext());
    setReady(true);
  }, []);

  useEffect(() => {
    const readLocalRemoteUrl = () => {
      const bridgeUrl = window.MoonTVLocalRemote?.getRemoteUrl?.() || '';
      setLocalRemoteUrl(
        bridgeUrl ||
          window.__MOONTV_LOCAL_REMOTE_URL ||
          localStorage.getItem(LOCAL_REMOTE_URL_KEY) ||
          ''
      );
    };

    const onLocalRemoteInfo = (event: Event) => {
      const detail = (event as CustomEvent<{ url?: string }>).detail;
      setLocalRemoteUrl(detail?.url || '');
    };

    readLocalRemoteUrl();
    window.addEventListener('moontv:local-remote-info', onLocalRemoteInfo);
    const timer = window.setInterval(readLocalRemoteUrl, 1500);

    return () => {
      window.removeEventListener('moontv:local-remote-info', onLocalRemoteInfo);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (ready && !authInfo) {
      router.replace('/tv/login?redirect=/tv/me');
    }
  }, [authInfo, ready, router]);

  const username = authInfo?.username || 'default';
  const roleText = getRoleText(authInfo?.role || 'user');
  const avatarText = useMemo(
    () => username.trim().charAt(0).toUpperCase() || 'D',
    [username]
  );

  const handleLogout = async () => {
    setLoggingOut(true);
    setError('');
    try {
      await fetch('/api/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
    } catch {
      setError('登出请求失败，已清理本地登录状态。');
    } finally {
      clearAuthCookie();
      try { localStorage.removeItem('4utv_webos_last_route_v1'); } catch {}
      router.replace('/tv/login');
    }
  };

  if (!ready || !authInfo) {
    return (
      <TVLayout>
        <section
          role='status'
          className='flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-[#19191b] p-6 text-xl text-[#a1a1a6]'
        >
          <Loader2
            className='h-[18px] w-[18px] animate-spin motion-reduce:animate-none'
            strokeWidth={1.5}
            aria-hidden='true'
          />
          正在读取登录信息
        </section>
      </TVLayout>
    );
  }

  return (
    <TVLayout>
      <div className='samtv-tv-settings space-y-6'>
      <h1 className='samtv-tv-settings-title'>设置</h1>
      <section className='samtv-tv-settings-card'>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <h2 className='text-2xl font-semibold lg:text-3xl'>账户</h2>
          <span className='text-lg text-[#a1a1a6]'>已登录</span>
        </div>
        <div className='mt-6'>
          <div className='min-w-0'>
            <div className='flex items-center gap-4'>
              <div
                aria-hidden='true'
                className='flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-[#232325] text-4xl font-medium'
              >
                {avatarText}
              </div>
              <p className='min-w-0 break-all text-3xl font-medium leading-tight lg:text-4xl'>{username}</p>
            </div>
            <dl className='mt-6 flex flex-wrap gap-x-12 gap-y-4'>
              <div>
                <dt className='text-lg text-[#a1a1a6]'>账号角色</dt>
                <dd className='mt-1 text-xl'>{roleText}</dd>
              </div>
              <div>
                <dt className='text-lg text-[#a1a1a6]'>登录时间</dt>
                <dd className='mt-1 text-xl tabular-nums'>
                  {formatDateTime(authInfo.timestamp)}
                </dd>
              </div>
            </dl>
          </div>

        </div>
      </section>

      <section className='samtv-tv-settings-card'>
        <h2 className='mb-5 text-2xl font-semibold lg:text-3xl'>播放设置</h2>
        <button type='button' className='tv-focusable samtv-tv-settings-row w-full' aria-pressed={autoNext}
          data-tv-focus-id='settings:quark-auto-next' onClick={() => {
            const next = !autoNext;
            setAutoNext(next);
            saveTVQuarkAutoNext(next);
          }}>
          <Gauge className='h-7 w-7 shrink-0' aria-hidden='true' />
          <span className='flex-1'>夸克视频自动连播</span>
          <span className='flex items-center gap-2 text-[#d3e4ed]'>{autoNext && <Check className='h-6 w-6' />}{autoNext ? '开启' : '关闭'}</span>
        </button>
      </section>

      <section className='samtv-tv-settings-card'>
        <div className='flex flex-col gap-6 md:flex-row md:items-center md:justify-between'>
          <div className='min-w-0 flex-1'>
            <h2 className='text-2xl font-medium lg:text-3xl'>手机扫码遥控</h2>
            <p className='mt-3 text-lg leading-7 text-[#a1a1a6] lg:text-xl'>
              手机与电视连接同一 Wi-Fi，扫码或打开遥控地址
            </p>
            {localRemoteUrl ? (
              <div className='mt-6'>
                <p className='flex items-center gap-2 text-lg text-[#a1a1a6]'>
                  <Wifi
                    className='h-[18px] w-[18px]'
                    strokeWidth={1.5}
                    aria-hidden='true'
                  />
                  局域网遥控地址
                </p>
                <p className='mt-2 break-all font-mono text-lg leading-7'>
                  {localRemoteUrl}
                </p>
              </div>
            ) : (
              <p
                role='status'
                className='mt-6 text-lg leading-7 text-[#a1a1a6]'
              >
                当前设备未提供局域网遥控地址
              </p>
            )}
          </div>
          {localRemoteUrl && (
            <div
              tabIndex={0}
              role='img'
              aria-label='局域网遥控地址二维码，手机扫码打开遥控器'
              className='tv-focusable tv-focusable-light w-full max-w-64 shrink-0 self-start rounded-2xl bg-white p-4 text-[#141415] outline-none md:self-center'
            >
              <img
                src={`/api/auth/qr/image?data=${encodeURIComponent(
                  localRemoteUrl
                )}`}
                alt='局域网遥控地址二维码'
                className='pointer-events-none aspect-square w-full'
                draggable={false}
              />
              <p className='mt-3 text-center text-base'>手机扫码打开遥控器</p>
            </div>
          )}
        </div>
      </section>
      <section aria-label='退出登录' className='samtv-tv-settings-card space-y-4'>
            {error && (
              <p role='alert' className='text-lg text-rose-200'>
                {error}
              </p>
            )}
            <button
              type='button'
              onClick={handleLogout}
              disabled={loggingOut}
              className='tv-focusable samtv-tv-settings-row w-full justify-center disabled:opacity-60' data-tv-focus-id='settings:logout'
            >
              {loggingOut ? (
                <Loader2
                  className='h-[18px] w-[18px] animate-spin motion-reduce:animate-none'
                  strokeWidth={1.5}
                  aria-hidden='true'
                />
              ) : (
                <LogOut
                  className='h-[18px] w-[18px]'
                  strokeWidth={1.5}
                  aria-hidden='true'
                />
              )}
              {loggingOut ? '正在退出' : '退出登录'}
            </button>
      </section>
      </div>
    </TVLayout>
  );
}
