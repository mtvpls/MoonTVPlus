'use client';

import { type ImgHTMLAttributes, type ReactNode, useState } from 'react';

type CoverImageProps = Pick<ImgHTMLAttributes<HTMLImageElement>, 'alt' | 'className' | 'loading'> & {
  fallback?: ReactNode;
};

function getCoverUrl(value?: string) {
  if (typeof value !== 'string') return undefined;
  const url = value.trim();
  return url && /^http:\/\//i.test(url)
    ? `/api/image-proxy?url=${encodeURIComponent(url)}`
    : url;
}

function CoverImage({ src, alternate, fallback, ...props }: CoverImageProps & {
  src?: string;
  alternate?: string;
}) {
  const [displayUrl, setDisplayUrl] = useState(src);
  if (!displayUrl) return <>{fallback}</>;

  return (
    <img
      {...props}
      key={displayUrl}
      src={displayUrl}
      referrerPolicy="no-referrer"
      onError={() => setDisplayUrl(displayUrl === src ? alternate : undefined)}
    />
  );
}

export default function MusicCover({ cover, originalCover, ...props }: CoverImageProps & {
  cover?: string;
  originalCover?: string;
}) {
  const original = getCoverUrl(originalCover);
  const src = getCoverUrl(cover) || original;
  const alternate = original === src ? undefined : original;

  return <CoverImage key={JSON.stringify([src, alternate])} src={src} alternate={alternate} {...props} />;
}
