"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Film, Gamepad2, Tv, User, Users } from "lucide-react";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import FollowButton from "@components/FollowButton";

const CATEGORY_ICONS = {
  anime: Tv,
  movie: Film,
  game: Gamepad2,
  character: User,
};

function formatMemberCount(count) {
  const formattedCount = new Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(count);
  return `${formattedCount} ${count === 1 ? "member" : "members"}`;
}

export default function CommunitiesDirectoryClient({ communities = [] }) {
  const { status: sessionStatus } = useSession();
  const [followedCommunityIds, setFollowedCommunityIds] = useState(null);

  useEffect(() => {
    if (sessionStatus === "loading") return;
    if (sessionStatus === "unauthenticated") {
      setFollowedCommunityIds(new Set());
      return;
    }

    let cancelled = false;
    setFollowedCommunityIds(null);
    fetch("/api/communities?followed=1")
      .then((response) => {
        if (!response.ok) throw new Error("Unable to load joined communities");
        return response.json();
      })
      .then((data) => {
        if (cancelled) return;
        const ids = Array.isArray(data?.communities)
          ? data.communities.map((community) => String(community.id))
          : [];
        setFollowedCommunityIds(new Set(ids));
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("Failed to load joined communities:", error);
        toast.error("Unable to load joined communities");
      });

    return () => {
      cancelled = true;
    };
  }, [sessionStatus]);

  if (communities.length === 0) {
    return (
      <div className="rounded-3xl border border-border/70 px-5 py-12 text-center">
        <p className="text-sm text-muted-foreground">No active communities yet.</p>
      </div>
    );
  }

  return (
    <section
      className="overflow-hidden rounded-3xl border border-border/70 px-3 sm:px-5"
      aria-label="Active communities"
    >
      <ul className="divide-y divide-border/40">
        {communities.map((community) => {
          const Icon = CATEGORY_ICONS[community.categories?.[0]] || Users;
          return (
            <li
              key={community.id}
              className="flex min-h-[84px] items-center justify-between gap-4 py-3"
            >
              <Link
                href={`/c/${community.slug}`}
                className="group flex min-w-0 items-center gap-4"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
                  <Icon size={25} strokeWidth={2} aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-base font-bold text-foreground group-hover:text-primary">
                    {community.name}
                  </span>
                  <span className="mt-1 block text-sm text-muted-foreground">
                    {formatMemberCount(community.followerCount)}
                  </span>
                </span>
              </Link>
              <FollowButton
                entityType="community"
                entityId={community.id}
                initialCount={community.followerCount}
                initialFollow={followedCommunityIds?.has(community.id) || false}
                labelFollow="Join"
                labelFollowing="Joined"
                showCount={false}
                fetchInitialStatus={false}
                statusLoading={
                  sessionStatus === "loading" ||
                  (sessionStatus === "authenticated" && followedCommunityIds === null)
                }
                onToggle={(isFollowing) => {
                  setFollowedCommunityIds((current) => {
                    if (current === null) return current;
                    const next = new Set(current);
                    if (isFollowing) next.add(community.id);
                    else next.delete(community.id);
                    return next;
                  });
                }}
                className="!min-w-[76px] !rounded-xl !border-white !bg-white !px-5 !py-2 !text-sm !font-semibold !text-black hover:!bg-neutral-200 aria-pressed:!border-border aria-pressed:!bg-muted aria-pressed:!text-foreground"
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
