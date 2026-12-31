'use client';

import React, { useEffect, useRef, useState } from 'react';

import { useProcessedImageUrl } from '@/hooks/useBangumiMirror';
import {
  clearBangumiImageFallbackCacheIfFailed,
  ensureBangumiImagePrimaryProbed,
  getBangumiImageFallbackUrl,
  processImageUrl,
  tryApplyBangumiImageFallback,
  tryApplyDoubanImageFallback,
} from '@/lib/utils';

interface ProxyImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  originalSrc: string;
  displaySrc?: string;
  retryDelay?: number;
  retryOnError?: boolean;
}

const ProxyImage: React.FC<ProxyImageProps> = ({
  originalSrc,
  displaySrc,
  retryDelay = 2000,
  retryOnError = true,
  loading = 'lazy',
  decoding = 'async',
  onError,
  src: _src,
  ...props
}) => {
  const processedSrc = useProcessedImageUrl(displaySrc ? '' : originalSrc);
  const initialSrc = displaySrc || processedSrc;
  const [currentSrc, setCurrentSrc] = useState(initialSrc);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setCurrentSrc(initialSrc);
  }, [initialSrc]);

  // 主源图片域主页探测：失败则 sticky 走备源（替代原 5s complete 误判）
  useEffect(() => {
    if (displaySrc) return;

    let cancelled = false;
    void (async () => {
      const reachable = await ensureBangumiImagePrimaryProbed(originalSrc);
      if (cancelled || reachable) return;
      setCurrentSrc(
        getBangumiImageFallbackUrl(originalSrc) || processImageUrl(originalSrc)
      );
    })();

    return () => {
      cancelled = true;
    };
  }, [displaySrc, originalSrc]);

  const handleError = (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
    const img = e.currentTarget;

    if (tryApplyDoubanImageFallback(img, originalSrc)) {
      setCurrentSrc(img.src);
      return;
    }
    if (tryApplyBangumiImageFallback(img, originalSrc, setCurrentSrc)) return;

    if (clearBangumiImageFallbackCacheIfFailed(img, originalSrc)) {
      setCurrentSrc(processImageUrl(originalSrc));
      return;
    }

    if (retryOnError && !img.dataset.retried) {
      img.dataset.retried = 'true';
      const failedSrc = img.src;
      window.setTimeout(() => {
        if (img.isConnected && img.src === failedSrc) {
          setCurrentSrc(displaySrc || processImageUrl(originalSrc));
        }
      }, retryDelay);
    }

    onError?.(e);
  };

  return (
    <img
      {...props}
      ref={imgRef}
      src={currentSrc || undefined}
      loading={loading}
      decoding={decoding}
      onError={handleError}
    />
  );
};

export default ProxyImage;
