import type { ReactNode } from 'react';

interface BrandLoaderProps {
  message: ReactNode;
  onDark?: boolean;
}

/** Lightweight indeterminate animation: no fake progress, no timers. */
export default function BrandLoader({ message, onDark = false }: BrandLoaderProps) {
  return (
    <div className={`fouru-loader${onDark ? ' fouru-loader-dark' : ''}`} role='status' aria-live='polite'>
      <div className='fouru-loader-orbit' aria-hidden='true'>
        <span className='fouru-loader-track' />
        <span className='fouru-loader-ring' />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src='/icons/4utv-192.png' alt='' className='fouru-loader-logo' width={56} height={56} />
      </div>
      <span className='fouru-loader-wordmark' aria-hidden='true'>4U<span>TV</span></span>
      <span className='fouru-loader-message'>{message}</span>
      <span className='fouru-loader-bar' aria-hidden='true'><i /></span>
    </div>
  );
}
