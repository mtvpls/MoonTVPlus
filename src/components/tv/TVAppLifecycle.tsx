'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { rememberTVRoute, restoreTVRoute } from '@/lib/tv-navigation';

/** Runs in the site's own origin so existing authentication and media work.
 * The packaged app starts here; a warm relaunch never reloads the document. */
export default function TVAppLifecycle() {
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const booted = useRef(false);
  useEffect(() => {
    document.documentElement.classList.add('fourutv-ten-foot');
    return () => document.documentElement.classList.remove('fourutv-ten-foot');
  }, []);
  useEffect(() => {
    const params = new URLSearchParams(query);
    if (!booted.current && params.get('webos') === '1' && params.get('resume') === '1') {
      booted.current = true;
      const saved = restoreTVRoute();
      router.replace(saved);
      return;
    }
    booted.current = true;
    rememberTVRoute(window.location.href);
  }, [pathname, query, router]);

  useEffect(() => {
    let wasPlaying = false;
    const visibility = () => {
      const video = document.querySelector<HTMLVideoElement>('[data-tv-player-root] video');
      if (document.hidden) {
        if (new URLSearchParams(window.location.search).get('resume') !== '1') {
          rememberTVRoute(window.location.href);
        }
        wasPlaying = Boolean(video && !video.paused && !video.ended);
        if (wasPlaying) video?.pause();
      } else {
        if (wasPlaying && video) void video.play().catch(() => undefined);
        wasPlaying = false;
        window.dispatchEvent(new Event('4utv:foreground'));
      }
    };
    const saveRoute = () => {
      const params = new URLSearchParams(window.location.search);
      if (params.get('resume') !== '1') rememberTVRoute(window.location.href);
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', saveRoute);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', saveRoute);
    };
  }, []);
  return null;
}
