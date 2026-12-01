import { useCallback, useEffect, useRef, useState } from 'react';

import {
  acquireAuthImage,
  buildImageProxyUrl,
  getServerUrl,
  getToken,
  isAuthImageUrl,
  peekCachedAuthImage,
  subscribeAuthToken,
} from '../lib';

export const posterFallback = './logo.png';

function isPassthroughImageUrl(value, fallback) {
  if (!value) return true;
  if (value === fallback || value === posterFallback) return true;
  return /^(?:data:|blob:|\.?\/logo\.png)/i.test(value);
}

function verifyBlobImageDecode(blobUrl, cancelRef) {
  if (!blobUrl) return Promise.resolve(false);
  if (typeof Image !== 'function') return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const img = new Image();
    const cleanup = () => {
      img.onload = null;
      img.onerror = null;
    };
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(ok);
    };
    img.onload = () => finish(true);
    img.onerror = () => finish(false);
    if (cancelRef) {
      cancelRef.cancel = () => {
        if (settled) return;
        settled = true;
        cleanup();
        img.src = '';
        resolve(false);
      };
    }
    img.src = blobUrl;
  });
}

export function useResolvedImage(rawSrc, fallback = posterFallback, options = {}) {
  const src = typeof rawSrc === 'string' ? rawSrc.trim() : '';
  const preferProxy = Boolean(options?.preferProxy);
  const [authNonce, setAuthNonce] = useState(0);
  const [state, setState] = useState(() => ({
    forSrc: '',
    forPreferProxy: false,
    phase: 'idle',
    resolvedSrc: '',
    authUrl: '',
    proxyFailed: false,
  }));

  const serverRef = useRef(getServerUrl());
  const phaseRef = useRef('idle');
  const proxyFailedRef = useRef(false);

  const directPassthrough = isPassthroughImageUrl(src, fallback);
  const directAuthUrl = !directPassthrough && isAuthImageUrl(src) ? src : '';
  const rawProxyUrl = !directPassthrough && !directAuthUrl && getServerUrl()
    ? buildImageProxyUrl(src)
    : '';
  const fallbackProxyUrl = rawProxyUrl && rawProxyUrl !== src && isAuthImageUrl(rawProxyUrl)
    ? rawProxyUrl
    : '';
  const cachedProxyBlob = fallbackProxyUrl
    ? peekCachedAuthImage(fallbackProxyUrl)
    : '';

  const isCurrentState = state.forSrc === src && state.forPreferProxy === preferProxy;
  const proxyFailed = isCurrentState && Boolean(state.proxyFailed);
  const shouldUseProxy = Boolean(
    fallbackProxyUrl
    && !proxyFailed
    && (cachedProxyBlob || preferProxy),
  );
  const activeAuthUrl = directAuthUrl
    || (shouldUseProxy ? fallbackProxyUrl : '')
    || (isCurrentState && state.authUrl ? state.authUrl : '');

  useEffect(() => subscribeAuthToken((nextToken, meta = {}) => {
    const nextServer = getServerUrl();
    const serverChanged = nextServer !== serverRef.current;
    serverRef.current = nextServer;
    if (serverChanged || meta?.sessionChanged) {
      setState({
        forSrc: '',
        forPreferProxy: false,
        phase: 'idle',
        resolvedSrc: '',
        authUrl: '',
        proxyFailed: false,
      });
      setAuthNonce((value) => value + 1);
      return;
    }
    if (nextToken && (phaseRef.current === 'error' || proxyFailedRef.current)) {
      setState((prev) => ({ ...prev, proxyFailed: false }));
      setAuthNonce((value) => value + 1);
    }
  }), []);

  useEffect(() => {
    if (!activeAuthUrl || !isAuthImageUrl(activeAuthUrl)) {
      return undefined;
    }
    let active = true;
    let acquiredHandle = null;
    const decodeCancel = { cancel: null };
    const tokenAtStart = getToken();
    const cached = preferProxy ? '' : peekCachedAuthImage(activeAuthUrl);
    setState({
      forSrc: src,
      forPreferProxy: preferProxy,
      phase: cached ? 'loaded' : 'proxy-loading',
      resolvedSrc: cached || '',
      authUrl: activeAuthUrl,
      proxyFailed: false,
    });

    acquireAuthImage(activeAuthUrl)
      .then(async (handle) => {
        const blobUrl = typeof handle === 'string' ? handle : (handle?.url || '');
        const release = typeof handle?.release === 'function' ? handle.release : null;
        if (!active) {
          release?.();
          return;
        }
        acquiredHandle = release ? handle : null;
        if (preferProxy) {
          const decoded = await verifyBlobImageDecode(blobUrl, decodeCancel);
          decodeCancel.cancel = null;
          if (!active) return;
          if (!decoded) {
            if (acquiredHandle) {
              acquiredHandle.release?.();
              acquiredHandle = null;
            } else {
              release?.();
            }
            if (!directAuthUrl) {
              setState({
                forSrc: src,
                forPreferProxy: preferProxy,
                phase: 'direct',
                resolvedSrc: src,
                authUrl: '',
                proxyFailed: true,
              });
              return;
            }
            setState({
              forSrc: src,
              forPreferProxy: preferProxy,
              phase: 'decode-error',
              resolvedSrc: fallback,
              authUrl: activeAuthUrl,
              proxyFailed: true,
            });
            return;
          }
        }
        setState({
          forSrc: src,
          forPreferProxy: preferProxy,
          phase: 'loaded',
          resolvedSrc: blobUrl,
          authUrl: activeAuthUrl,
          proxyFailed: false,
        });
      })
      .catch(() => {
        if (!active) return;
        const latestToken = getToken();
        if (latestToken && latestToken !== tokenAtStart) {
          setAuthNonce((value) => value + 1);
          return;
        }
        if (preferProxy && !directAuthUrl) {
          setState({
            forSrc: src,
            forPreferProxy: preferProxy,
            phase: 'direct',
            resolvedSrc: src,
            authUrl: '',
            proxyFailed: true,
          });
          return;
        }
        setState({
          forSrc: src,
          forPreferProxy: preferProxy,
          phase: 'error',
          resolvedSrc: fallback,
          authUrl: activeAuthUrl,
          proxyFailed: true,
        });
      });

    return () => {
      active = false;
      decodeCancel.cancel?.();
      decodeCancel.cancel = null;
      if (acquiredHandle) {
        acquiredHandle.release?.();
        acquiredHandle = null;
      }
    };
  }, [src, preferProxy, directAuthUrl, activeAuthUrl, fallback, authNonce]);

  let displaySrc = '';
  let phase = 'idle';
  if (!src) {
    displaySrc = fallback;
    phase = fallback ? 'fallback' : 'empty';
  } else if (directPassthrough) {
    displaySrc = src;
    phase = 'loaded';
  } else if (activeAuthUrl) {
    if (isCurrentState && state.authUrl === activeAuthUrl && state.phase === 'loaded' && state.resolvedSrc) {
      displaySrc = state.resolvedSrc;
      phase = 'loaded';
    } else if (isCurrentState && state.authUrl === activeAuthUrl && (state.phase === 'error' || state.phase === 'decode-error')) {
      displaySrc = fallback;
      phase = state.phase;
    } else {
      const peeked = preferProxy ? '' : peekCachedAuthImage(activeAuthUrl);
      displaySrc = peeked || '';
      phase = peeked ? 'loaded' : 'proxy-loading';
    }
  } else if (isCurrentState && (state.phase === 'error' || state.phase === 'decode-error')) {
    displaySrc = fallback;
    phase = state.phase;
  } else {
    displaySrc = src;
    phase = 'direct';
  }

  phaseRef.current = phase;
  proxyFailedRef.current = proxyFailed;

  const onError = useCallback((event) => {
    const failedAttrSrc = event?.currentTarget?.getAttribute?.('src') || '';
    if (failedAttrSrc && displaySrc && failedAttrSrc !== displaySrc) return;
    if (!src || directPassthrough) return;
    if (phase === 'direct' && !proxyFailed) {
      const proxyUrl = getServerUrl() ? buildImageProxyUrl(src) : '';
      if (proxyUrl && proxyUrl !== src && isAuthImageUrl(proxyUrl)) {
        setState({
          forSrc: src,
          forPreferProxy: preferProxy,
          phase: 'proxy-loading',
          resolvedSrc: '',
          authUrl: proxyUrl,
          proxyFailed: false,
        });
        return;
      }
    }
    if (phase !== 'error' && phase !== 'decode-error' && displaySrc !== fallback) {
      setState({
        forSrc: src,
        forPreferProxy: preferProxy,
        phase: activeAuthUrl ? 'decode-error' : 'error',
        resolvedSrc: fallback,
        authUrl: activeAuthUrl,
        proxyFailed: true,
      });
    }
  }, [src, preferProxy, directPassthrough, phase, proxyFailed, displaySrc, fallback, activeAuthUrl]);

  return {
    src: displaySrc,
    status: phase,
    onError: phase === 'error' || phase === 'decode-error' || directPassthrough ? undefined : onError,
  };
}
