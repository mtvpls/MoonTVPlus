'use client';

import { useEffect, useSyncExternalStore } from 'react';

import {
  getCachedBangumiMirror,
  loadBangumiMirrors,
  subscribeBangumiMirrors,
} from '@/lib/bangumi-mirrors.client';
import { processImageUrl, usesBangumiMirrorForImage } from '@/lib/utils';

const noMirror = () => undefined;
const noSubscription = () => () => undefined;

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

export function useProcessedImageUrl(imageUrl: string): string {
  useBangumiMirror(usesBangumiMirrorForImage(imageUrl));
  return processImageUrl(imageUrl);
}
