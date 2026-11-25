"use client";

import Link from "next/link";
import { Users, ChevronRight } from "lucide-react";

export default function HomepageCommunitiesStrip({ communities = [] }) {
  if (!communities.length) return null;

  return (
    <section
      aria-label="Explore communities"
      className="mb-3 px-2 sm:px-0"
    >
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-hide">
        <Link
          href="/communities"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-primary/10 border border-primary/25 px-3 py-1.5 text-xs font-bold text-primary hover:bg-primary/15 transition-colors"
        >
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Communities</span>
          <ChevronRight className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
        </Link>

        {communities.map((community) => (
          <Link
            key={community.id}
            href={`/communities/${community.slug}`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:border-primary/40 hover:text-primary transition-colors"
          >
            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-primary/10 text-[10px] font-bold text-primary">
              {community.name.charAt(0).toUpperCase()}
            </span>
            <span className="max-w-[140px] truncate">{community.name}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
