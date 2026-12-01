import { useCallback, useEffect, useRef, useState } from 'react';

import {
  acquireAuthImage,
  buildImageProxyUrl,
  getServerUrl,
  getToken,
  isAuthImageUrl,
  peekCachedAuthImage,
  releaseAuthImage,
  subscribeAuthToken,
} from '../lib';

export const posterFallback = './logo.png';

function isPassthroughImageUrl(value, fallback) {
  if (!value) return true;
  if (value === fallback || value === posterFallback) return true;
  return /^(?:data:|blob:|\.?\/logo\.png)/i.test(value);
}

export function useResolvedImage(rawSrc, fallback = posterFallback) {
  const src = typeof rawSrc === 'string' ? rawSrc.trim() : '';
  const [authNonce, setAuthNonce] = useState(0);
  const [state, setState] = useState(() => ({
    forSrc: '',
    phase: 'idle',
    resolvedSrc: '',
    authUrl: '',
  }));

  const serverRef = useRef(getServerUrl());
  const phaseRef = useRef('idle');

  const directPassthrough = isPassthroughImageUrl(src, fallback);
  const directAuthUrl = !directPassthrough && isAuthImageUrl(src) ? src : '';
  const fallbackProxyUrl = !directPassthrough && !directAuthUrl && getServerUrl()
    ? buildImageProxyUrl(src)
    : '';
  const cachedProxyBlob = !directPassthrough && !directAuthUrl && fallbackProxyUrl
    ? peekCachedAuthImage(fallbackProxyUrl)
    : '';

  const isCurrentState = state.forSrc === src;
  const activeAuthUrl = directAuthUrl
    || (cachedProxyBlob ? fallbackProxyUrl : '')
    || (isCurrentState && state.authUrl ? state.authUrl : '');

  useEffect(() => subscribeAuthToken((nextToken) => {
    const nextServer = getServerUrl();
    const serverChanged = nextServer !== serverRef.current;
    serverRef.current = nextServer;
    if (serverChanged) {
      setState({ forSrc: '', phase: 'idle', resolvedSrc: '', authUrl: '' });
      setAuthNonce((value) => value + 1);
      return;
    }
    if (nextToken && phaseRef.current === 'error') {
      setAuthNonce((value) => value + 1);
    }
  }), []);

  useEffect(() => {
    if (!activeAuthUrl || !isAuthImageUrl(activeAuthUrl)) {
      return undefined;
    }
    let active = true;
    let acquiredUrl = '';
    const tokenAtStart = getToken();
    const cached = peekCachedAuthImage(activeAuthUrl);
    setState({
      forSrc: src,
      phase: cached ? 'loaded' : 'proxy-loading',
      resolvedSrc: cached || '',
      authUrl: activeAuthUrl,
    });

    acquireAuthImage(activeAuthUrl)
      .then((blobUrl) => {
        if (!active) {
          releaseAuthImage(activeAuthUrl);
          return;
        }
        acquiredUrl = activeAuthUrl;
        setState({
          forSrc: src,
          phase: 'loaded',
          resolvedSrc: blobUrl,
          authUrl: activeAuthUrl,
        });
      })
      .catch(() => {
        if (!active) return;
        const latestToken = getToken();
        if (latestToken && latestToken !== tokenAtStart) {
          setAuthNonce((value) => value + 1);
          return;
        }
        setState({
          forSrc: src,
          phase: 'error',
          resolvedSrc: fallback,
          authUrl: activeAuthUrl,
        });
      });

    return () => {
      active = false;
      if (acquiredUrl) {
        releaseAuthImage(acquiredUrl);
        acquiredUrl = '';
      }
    };
  }, [src, activeAuthUrl, fallback, authNonce]);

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
      const peeked = peekCachedAuthImage(activeAuthUrl);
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

  const onError = useCallback((event) => {
    const failedAttrSrc = event?.currentTarget?.getAttribute?.('src') || '';
    if (failedAttrSrc && displaySrc && failedAttrSrc !== displaySrc) return;
    if (!src || directPassthrough) return;
    if (phase === 'direct') {
      const proxyUrl = getServerUrl() ? buildImageProxyUrl(src) : '';
      if (proxyUrl && proxyUrl !== src && isAuthImageUrl(proxyUrl)) {
        setState({
          forSrc: src,
          phase: 'proxy-loading',
          resolvedSrc: '',
          authUrl: proxyUrl,
        });
        return;
      }
    }
    if (phase !== 'error' && phase !== 'decode-error' && displaySrc !== fallback) {
      setState({
        forSrc: src,
        phase: activeAuthUrl ? 'decode-error' : 'error',
        resolvedSrc: fallback,
        authUrl: activeAuthUrl,
      });
    }
  }, [src, directPassthrough, phase, displaySrc, fallback, activeAuthUrl]);

  return {
    src: displaySrc,
    status: phase,
    onError: phase === 'error' || phase === 'decode-error' || directPassthrough ? undefined : onError,
  };
}
