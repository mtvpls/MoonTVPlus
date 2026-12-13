'use client';

import { useEffect } from 'react';
import { type Socket,io } from 'socket.io-client';

import { getAuthInfoFromBrowserCookie } from '@/lib/auth';
import {
  applyTVRemoteText,
  fireTVRemoteKey,
} from '@/lib/tv-remote-core';
import type {
  TVRemoteKeyCommand,
  TVRemoteTextCommand,
} from '@/lib/tv-remote-types';

const DEVICE_ID_KEY = 'moontv_tv_remote_device_id';
const LOCAL_REMOTE_URL_KEY = 'moontv_local_remote_url';

type TVRemoteReceiverSingleton = {
  socket: Socket | null;
  refCount: number;
  disconnectTimer: number | null;
};

const receiverState: TVRemoteReceiverSingleton = {
  socket: null,
  refCount: 0,
  disconnectTimer: null,
};

function getDeviceId() {
  let id = localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    id =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `tv-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}

function getDeviceName() {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android TV Web';
  if (/Windows/i.test(ua)) return 'Windows TV Web';
  if (/Macintosh|Mac OS/i.test(ua)) return 'Mac TV Web';
  return 'Web TV';
}

export default function TVRemoteReceiver() {
  useEffect(() => {
    const syncLocalRemoteUrl = () => {
      const hash = window.location.hash || '';
      const match = hash.match(/(?:^|[#&])localRemoteUrl=([^&]+)/);
      if (!match?.[1]) return;

      try {
        const url = decodeURIComponent(match[1]);
        if (url.startsWith('http://') || url.startsWith('https://')) {
          localStorage.setItem(LOCAL_REMOTE_URL_KEY, url);
          window.__MOONTV_LOCAL_REMOTE_URL = url;
          window.dispatchEvent(new CustomEvent('moontv:local-remote-info', {
            detail: { url },
          }));
        }
      } catch {}
    };

    const onLocalRemoteKey = (event: Event) => {
      const detail = (event as CustomEvent<TVRemoteKeyCommand>).detail;
      if (detail?.key) {
        fireTVRemoteKey(detail);
      }
    };

    const onLocalRemoteText = (event: Event) => {
      const detail = (event as CustomEvent<TVRemoteTextCommand>).detail;
      if (detail?.mode) {
        applyTVRemoteText(detail);
      }
    };

    syncLocalRemoteUrl();
    window.addEventListener('hashchange', syncLocalRemoteUrl);
    window.addEventListener('moontv:local-remote-key', onLocalRemoteKey);
    window.addEventListener('moontv:local-remote-text', onLocalRemoteText);

    const auth = getAuthInfoFromBrowserCookie();
    if (!auth?.username) {
      return () => {
        window.removeEventListener('hashchange', syncLocalRemoteUrl);
        window.removeEventListener('moontv:local-remote-key', onLocalRemoteKey);
        window.removeEventListener('moontv:local-remote-text', onLocalRemoteText);
      };
    }

    receiverState.refCount += 1;
    if (receiverState.disconnectTimer) {
      window.clearTimeout(receiverState.disconnectTimer);
      receiverState.disconnectTimer = null;
    }

    if (!receiverState.socket) {
      receiverState.socket = io({
        path: '/socket.io',
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 30000,
        reconnectionAttempts: 8,
      });
    }

    const socket = receiverState.socket;

    const register = () => {
      socket.timeout(5000).emit(
        'tv-remote:register-tv',
        {
          deviceId: getDeviceId(),
          deviceName: getDeviceName(),
          currentPath: window.location.pathname,
          title: document.title,
        },
        (error: Error | null, response?: { success: boolean; error?: string }) => {
          if (error || !response?.success) {
            // eslint-disable-next-line no-console
            console.warn('[TVRemote] TV registration failed:', error || response?.error);
          }
        }
      );
    };

    let lastState = '';
    const updateState = () => {
      if (!socket.connected || document.hidden) return;
      const state = window.location.pathname + '|' + document.title;
      if (state === lastState) return;
      lastState = state;
      socket.emit('tv-remote:tv-state', {
        deviceId: getDeviceId(),
        currentPath: window.location.pathname,
        title: document.title,
      });
    };

    const onConnect = () => { lastState = ''; register(); };
    socket.on('connect', onConnect);
    if (socket.connected) onConnect();
    socket.on('tv-remote:key', (command: TVRemoteKeyCommand) => {
      fireTVRemoteKey(command);
    });
    socket.on('tv-remote:text', (command: TVRemoteTextCommand) => {
      applyTVRemoteText(command);
    });

    const interval = window.setInterval(updateState, 15000);
    const onVisibilityChange = () => {
      if (!document.hidden) updateState();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', updateState);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', updateState);
      window.removeEventListener('hashchange', syncLocalRemoteUrl);
      window.removeEventListener('moontv:local-remote-key', onLocalRemoteKey);
      window.removeEventListener('moontv:local-remote-text', onLocalRemoteText);
      socket.off('connect', onConnect);
      socket.off('tv-remote:key');
      socket.off('tv-remote:text');
      receiverState.refCount = Math.max(0, receiverState.refCount - 1);
      if (receiverState.refCount === 0) {
        receiverState.disconnectTimer = window.setTimeout(() => {
          if (receiverState.refCount > 0) return;
          receiverState.socket?.disconnect();
          receiverState.socket = null;
          receiverState.disconnectTimer = null;
        }, 1000);
      }
    };
  }, []);

  return null;
}
