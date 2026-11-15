/**
 * useScrollRestoration.js
 *
 * Ensures route navigations land cleanly at the top of the page (unless a
 * URL hash target is present) without relying on fragile vertical or
 * horizontal scroll-position restoration.
 *
 * Why manual scroll restoration is disabled:
 *  - On long virtualized feeds, saving/restoring scrollY via sessionStorage
 *    races with Next.js App Router streaming/redirects and causes forward
 *    navigations (e.g. clicking a wheel from the feed) to land mid-page.
 */

'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

export function useScrollRestoration() {
  const pathname = usePathname();

  // Disable browser-native scroll restoration so back/forward or redirected
  // navigations don't unexpectedly jump to stale scroll offsets.
  useEffect(() => {
    if (typeof window === 'undefined' || !('scrollRestoration' in window.history)) {
      return;
    }
    window.history.scrollRestoration = 'manual';
  }, []);

  // Scroll to top on route changes when no hash anchor is targeted.
  // Run both immediately and on the next animation frame so streaming
  // Suspense boundaries or server redirects settle at y = 0.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.hash) return;

    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    const rafId = requestAnimationFrame(() => {
      if (!window.location.hash) {
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      }
    });

    return () => cancelAnimationFrame(rafId);
  }, [pathname]);
}

export default useScrollRestoration;
