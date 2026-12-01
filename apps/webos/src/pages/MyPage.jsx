import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, UserRound } from 'lucide-react';

import {
  ensurePageFocus,
  getServerUrl,
  getToken,
  getWebOSInfo,
  login,
  logout,
  probeServer,
  setServerUrl,
} from '../lib';
import { Icon, Shelf, buildItemFocusSelector } from '../components/Common';

export function MyPage({ onNavigate, onOpen, onPlay, onAuthChanged, library, restoreItemId }) {
  const [server, setServer] = useState(getServerUrl());
  const [savedServer, setSavedServer] = useState(getServerUrl());
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [saved, setSaved] = useState(false);
  const [connection, setConnection] = useState({ status: 'idle', message: '' });
  const [auth, setAuth] = useState({ status: getToken() ? 'success' : 'idle', message: getToken() ? '已登录' : '' });
  const [logoutState, setLogoutState] = useState('idle');
  const probeRequestIdRef = useRef(0);
  const loginRequestIdRef = useRef(0);
  const info = getWebOSInfo();
  const restoreSelector = buildItemFocusSelector(restoreItemId);
  const hasToken = Boolean(getToken());

  useEffect(() => () => {
    probeRequestIdRef.current += 1;
    loginRequestIdRef.current += 1;
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => ensurePageFocus('my', restoreSelector));
    return () => window.cancelAnimationFrame(frame);
  }, [library, restoreSelector]);

  const testConnection = async () => {
    const requestId = ++probeRequestIdRef.current;
    setConnection({ status: 'loading', message: '正在检查连接…' });
    try {
      const result = await probeServer(server);
      if (requestId !== probeRequestIdRef.current) return;
      setConnection({ status: 'success', message: `${result.siteName} · v${result.version} · ${result.latency}ms` });
    } catch (error) {
      if (requestId !== probeRequestIdRef.current) return;
      setConnection({ status: 'error', message: error instanceof Error ? error.message : '无法连接服务器' });
    }
  };

  const submitLogin = async () => {
    const reqId = ++loginRequestIdRef.current;
    setAuth({ status: 'loading', message: '' });
    try {
      await login({ server, username, password });
      if (reqId !== loginRequestIdRef.current) return;
      const committedServer = getServerUrl();
      setServer(committedServer);
      setSavedServer(committedServer);
      setSaved(true);
      setPassword('');
      setAuth({ status: 'success', message: '已登录，可访问订阅源和直播' });
      onAuthChanged?.();
    } catch (error) {
      if (reqId !== loginRequestIdRef.current || error?.code === 'LOGIN_STALE') return;
      setAuth({ status: 'error', message: error instanceof Error ? error.message : '登录失败' });
    }
  };

  const handleLogout = async () => {
    const reqId = ++loginRequestIdRef.current;
    setLogoutState('loading');
    try {
      await logout();
      if (reqId !== loginRequestIdRef.current) return;
      setSavedServer(getServerUrl());
      setAuth({ status: 'idle', message: '' });
      onAuthChanged?.();
    } finally {
      if (reqId === loginRequestIdRef.current) {
        setLogoutState('idle');
      }
    }
  };

  const connectionMessage = connection.status === 'success'
    ? `连接成功 · ${connection.message}`
    : connection.status === 'loading'
      ? connection.message
      : connection.status === 'error'
        ? `连接失败 · ${connection.message}`
        : savedServer && server === savedServer
          ? '已保存服务器地址，可测试连接'
          : server
            ? '服务器地址尚未保存，可先测试连接或点击保存'
            : '尚未配置服务器';
  const continueItems = library?.recordItems?.filter((item) => item.origin !== 'live') || [];
  const favoriteItems = library?.favoriteItems?.filter((item) => item.origin !== 'live') || [];
  const continueItem = continueItems[0];
  const favoriteItem = favoriteItems[0];

  return (
    <div className="my-page page-shell">
      <div className="page-heading">
        <div>
          <span className="eyebrow">账号与设置</span>
          <h1>我的</h1>
        </div>
      </div>
      <div className="my-layout">
        <section>
          <div className="profile-card">
            <div className="profile-avatar"><UserRound size={32} /></div>
            <div>
              <strong>电视用户</strong>
              <span>{(auth.status === 'success' || hasToken) && savedServer ? `${savedServer} · 已登录` : savedServer ? `${savedServer} · 未登录` : '未配置服务器'}</span>
            </div>
            {(auth.status === 'success' || hasToken) && <span className="profile-check"><Icon name="Check" size={19} /></span>}
          </div>
          <div className="my-links">
            <button type="button" className="my-link tv-focusable" onClick={() => continueItem ? onOpen?.(continueItem) : onNavigate('home')}>
              <Icon name="Clock3" />
              <span>
                <strong>继续观看</strong>
                <small>{continueItem ? `${continueItems.length} 部内容有播放记录` : '找回你上次观看的内容'}</small>
              </span>
              <Icon name="ChevronRight" size={18} />
            </button>
            <button type="button" className="my-link tv-focusable" onClick={() => favoriteItem ? onOpen?.(favoriteItem) : onNavigate('home')}>
              <Icon name="Heart" />
              <span>
                <strong>我的收藏</strong>
                <small>{favoriteItem ? `${favoriteItems.length} 部已收藏内容` : '收藏的影片和剧集'}</small>
              </span>
              <Icon name="ChevronRight" size={18} />
            </button>
          </div>
          {(auth.status === 'success' || hasToken) && (
            <button
              type="button"
              className="text-action tv-focusable account-logout"
              onClick={handleLogout}
              disabled={logoutState === 'loading' || auth.status === 'loading'}
            >
              {logoutState === 'loading' ? '正在退出…' : '退出当前账号'}
            </button>
          )}
        </section>
        <section className="settings-card">
          <div className="section-heading">
            <h2>连接设置</h2>
            <Icon name="Settings" size={22} />
          </div>
          <label className="setting-label">
            MoonTVPlus 服务器地址
            <input
              value={server}
              onChange={(event) => {
                probeRequestIdRef.current += 1;
                setServer(event.target.value);
                setSaved(false);
                setConnection({ status: 'idle', message: '' });
              }}
              placeholder="https://example.com"
            />
          </label>
          <div className="settings-actions">
            <button
              type="button"
              className="save-button tv-focusable"
              onClick={() => {
                const prevServer = getServerUrl();
                const normalized = setServerUrl(server);
                setServer(normalized);
                setSavedServer(normalized);
                setSaved(true);
                if (normalized !== prevServer) {
                  loginRequestIdRef.current += 1;
                  setLogoutState('idle');
                  const nextHasToken = Boolean(getToken());
                  setAuth({
                    status: nextHasToken ? 'success' : 'idle',
                    message: nextHasToken ? '已登录' : '',
                  });
                }
                onAuthChanged?.();
              }}
            >
              {saved ? <><Icon name="Check" />已保存</> : '保存服务器地址'}
            </button>
            <button
              type="button"
              className="test-button tv-focusable"
              onClick={testConnection}
              disabled={connection.status === 'loading'}
            >
              {connection.status === 'loading' ? <><LoaderCircle className="spin" size={18} />检查中</> : '测试连接'}
            </button>
          </div>
          <div className={`connection-note is-${connection.status}`} aria-live="polite">
            <span className="status-dot" />
            {connectionMessage}
            <small>webOS 引擎 {info.engine}</small>
          </div>
          <div className="login-divider"><span>账号登录</span></div>
          <label className="setting-label">
            用户名
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="服务器用户名"
              autoComplete="username"
            />
          </label>
          <label className="setting-label">
            密码
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="服务器密码"
              autoComplete="current-password"
            />
          </label>
          <button
            type="button"
            className="save-button login-button tv-focusable"
            onClick={submitLogin}
            disabled={auth.status === 'loading' || !server}
          >
            {auth.status === 'loading' ? (
              <><LoaderCircle className="spin" size={18} />登录中</>
            ) : auth.status === 'success' ? (
              <><Icon name="Check" />已登录</>
            ) : (
              '登录并同步订阅'
            )}
          </button>
          <div className={`connection-note is-${auth.status}`} aria-live="polite">
            <span className="status-dot" />
            {auth.status === 'error' ? `登录失败 · ${auth.message}` : auth.status === 'success' ? auth.message : '登录后才能读取订阅源与直播频道'}
          </div>
        </section>
      </div>
      {(continueItems.length > 0 || favoriteItems.length > 0) && (
        <div className="my-library-section">
          {continueItems.length > 0 && (
            <Shelf
              title="继续观看"
              items={continueItems}
              selectedId={null}
              onSelect={(item) => onPlay ? onPlay(item, Number(item.index || item.episodeNumber || 1)) : onOpen?.(item)}
              showProgress
            />
          )}
          {favoriteItems.length > 0 && (
            <Shelf
              title="我的收藏"
              items={favoriteItems}
              selectedId={null}
              onSelect={(item) => onOpen?.(item)}
            />
          )}
        </div>
      )}
    </div>
  );
}
