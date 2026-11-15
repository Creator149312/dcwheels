import Link from "next/link";
import { Users } from "lucide-react";
import FollowButton from "@components/FollowButton";

export default function CategoryCommunityRail({ communities = [] }) {
  if (!communities.length) return null;

  return (
    <section className="mb-5" aria-labelledby="category-communities-title">
      <div className="mb-2.5 flex items-center justify-between">
        <h2 id="category-communities-title" className="text-sm font-semibold text-foreground">
          Communities to follow
        </h2>
        <Link href="/communities" className="text-xs font-medium text-primary hover:underline">
          View all
        </Link>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-2 snap-x snap-mandatory">
        {communities.map((community) => (
          <article
            key={community.id}
            className="flex w-[min(82vw,300px)] shrink-0 snap-start flex-col justify-between gap-3 rounded-lg border border-border bg-card p-3 sm:w-[280px]"
          >
            <Link href={`/communities/${community.slug}`} className="group min-w-0">
              <span className="flex items-center gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Users size={16} aria-hidden="true" />
                </span>
                <span className="truncate text-sm font-semibold text-foreground group-hover:text-primary">
                  {community.name}
                </span>
              </span>
              {community.description && (
                <span className="mt-2 line-clamp-2 block text-xs leading-relaxed text-muted-foreground">
                  {community.description}
                </span>
              )}
            </Link>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs tabular-nums text-muted-foreground">
                {community.followerCount} followers
              </span>
              <FollowButton
                entityType="community"
                entityId={community.id}
                initialCount={community.followerCount}
                className="px-3 py-1 text-xs"
              />
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}