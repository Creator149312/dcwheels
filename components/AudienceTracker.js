"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

const HUB_ROOTS = ["anime", "movie", "game", "character", "tags"];

function getPageType(pathname) {
  if (["/", "/explore", "/search"].includes(pathname)) return "feed";
  const root = pathname.split("/").filter(Boolean)[0];
  if (["dashboard", "auth", "api", "embed"].includes(root)) return null;
  return HUB_ROOTS.includes(root) ? "hub" : "other";
}

export default function AudienceTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname) return;
    const pageType = getPageType(pathname);
    if (!pageType) return;

    const key = `spinpapa-audience:${pageType}:${pathname}`;
    const now = Date.now();
    try {
      const lastSentAt = Number(sessionStorage.getItem(key));
      if (lastSentAt && now - lastSentAt < 5000) return;
      sessionStorage.setItem(key, String(now));
    } catch {
      // Analytics should still work when session storage is unavailable.
    }

    fetch("/api/audience/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pageType }),
      keepalive: true,
    }).catch(() => {});
  }, [pathname]);

  return null;
}