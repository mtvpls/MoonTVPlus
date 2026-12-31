'use client';

import { useEffect, useSyncExternalStore } from 'react';

import {
  getCachedBangumiMirror,
  loadBangumiMirrors,
  subscribeBangumiMirrors,
} from '@/lib/bangumi-mirrors.client';
import {
  BANGUMI_IMAGE_SOURCE_CHANGE_EVENT,
  isBangumiImageUrl,
  processImageUrl,
  usesBangumiMirrorForImage,
} from '@/lib/utils';

const noMirror = () => undefined;
const noSubscription = () => () => undefined;

type BangumiRuntimeConfig = {
  BANGUMI_DATA_SOURCE?: string;
  BANGUMI_IMAGE_BASE_URL?: string;
  BANGUMI_CUSTOM_BASE_URL?: string;
  BANGUMI_CUSTOM_IMAGE_BASE_URL?: string;
};

function getBangumiImageSourceSnapshot(): string {
  if (typeof window === 'undefined') return 'hydrating';
  const runtimeConfig = (window as Window & {
    RUNTIME_CONFIG?: BangumiRuntimeConfig;
  }).RUNTIME_CONFIG;
  return JSON.stringify([
    localStorage.getItem('animeDataSource'),
    localStorage.getItem('animeDataSourceBackup'),
    localStorage.getItem('animeCustomBaseUrl'),
    localStorage.getItem('animeImageBaseUrl'),
    runtimeConfig?.BANGUMI_DATA_SOURCE,
    runtimeConfig?.BANGUMI_IMAGE_BASE_URL,
    runtimeConfig?.BANGUMI_CUSTOM_BASE_URL,
    runtimeConfig?.BANGUMI_CUSTOM_IMAGE_BASE_URL,
  ]);
}

function subscribeBangumiImageSource(onChange: () => void) {
  window.addEventListener(BANGUMI_IMAGE_SOURCE_CHANGE_EVENT, onChange);
  return () =>
    window.removeEventListener(BANGUMI_IMAGE_SOURCE_CHANGE_EVENT, onChange);
}

export function useBangumiMirror(enabled: boolean) {
  const mirror = useSyncExternalStore(
    enabled ? subscribeBangumiMirrors : noSubscription,
    enabled ? getCachedBangumiMirror : noMirror,
    noMirror
  );
  useEffect(() => {
    if (enabled && !mirror) void loadBangumiMirrors();
  }, [enabled, mirror]);
  return mirror;
}

export function useProcessedImageUrl(
  imageUrl: string,
  isAnimeImage = false
): string {
  const imageSourceSnapshot = useSyncExternalStore(
    subscribeBangumiImageSource,
    getBangumiImageSourceSnapshot,
    () => 'hydrating'
  );
  useBangumiMirror(usesBangumiMirrorForImage(imageUrl));
  if (
    (isBangumiImageUrl(imageUrl) || isAnimeImage) &&
    imageSourceSnapshot === 'hydrating'
  ) {
    return '';
  }
  return processImageUrl(imageUrl, isAnimeImage);
}
