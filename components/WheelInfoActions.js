"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import StatsBar from "@app/(content)/[type]/StatsBar";
import QuickSaveButton from "@components/QuickSaveButton";
import QuoteRemixMenu from "@components/QuoteRemixMenu";
import { BarChart2, Code2, MoreHorizontal } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Lazy-load on interaction only — removes embed and stats modal from
// the initial JS parse path, cutting TBT.
const EmbedCodePopup = dynamic(() => import("@components/EmbedCodePopup"), { ssr: false });
const WheelSpinStatsModal = dynamic(() => import("@components/WheelSpinStatsModal"), { ssr: false });

function formatCount(n) {
  if (!n || n === 0) return "0";
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(1).replace(/\.0$/, "") + "K";
  return n.toLocaleString();
}

/**
 * WheelInfoActions — interactive client layer for wheel info.
 *
 * Handles everything that requires JS or live data:
 *   - Views/spins counter (optimistically updated on spin events)
 *   - Reaction buttons (like, share) via StatsBar + useSession()
 *   - Comments toggle + CommentsPanel (lazy-loaded on click)
 *   - Embed code popup (lazy-loaded on click)
 *
 * Rendered inside a Suspense boundary in SuspendedMetaSection so it
 * always receives SSR-seeded `initialMeta` and never issues its own
 * analytics fetch on mount.
 *
 * Props:
 *   wheelId    — MongoDB ObjectId string for the wheel
 *   createdBy  — Creator name/username for display
 *   authorHandle — Creator username for profile link routing
 *   initialMeta — server-fetched meta: analytics, reactions, commentCount
 */
export default function WheelInfoActions({ wheelId, wheelTitle, wheelEntityType = "wheel", wheelSlug = "", authorHandle, initialMeta = null }) {
  const router = useRouter();
  const { data: session } = useSession();

  const [engagement, setEngagement] = useState({
    view_count: initialMeta?.analytics?.view_count || 0,
    spin_count: initialMeta?.analytics?.spin_count || 0,
  });
  const [commentCount, setCommentCount] = useState(initialMeta?.commentCount || 0);
  const [likeCount, setLikeCount] = useState(initialMeta?.reactions?.like || 0);
  const [shareCount, setShareCount] = useState(initialMeta?.shareCount || 0);
  const [showEmbed, setShowEmbed] = useState(false);
  const [showSpinStats, setShowSpinStats] = useState(false);

  const displayCreator = authorHandle || "Community";

  useEffect(() => {
    let ignore = false;

    let requestInFlight = false;

    async function refreshMeta() {
      if (requestInFlight || document.visibilityState === "hidden") return;
      requestInFlight = true;
      try {
        const res = await fetch(`/api/wheel/${wheelId}/meta`);
        if (!res.ok) return;
        const json = await res.json();
        if (!ignore && json.meta) {
          setEngagement({
            view_count: json.meta.analytics?.view_count || 0,
            spin_count: json.meta.analytics?.spin_count || 0,
          });
          setCommentCount(json.meta.commentCount || 0);
          setLikeCount(json.meta.reactions?.like || 0);
          setShareCount(json.meta.shareCount || 0);
          window.dispatchEvent(new CustomEvent("wheel:comment-count-updated", {
            detail: {
              entityId: String(wheelId),
              count: json.meta.commentCount || 0,
            },
          }));
        }
      } catch (e) {
        // Silent failure by design
      } finally {
        requestInFlight = false;
      }
    }

    refreshMeta();
    const interval = window.setInterval(refreshMeta, 300_000);
    const onFocus = () => refreshMeta();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") refreshMeta();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);

    // Optimistic spin & view counters — no fetch, just increment locally.
    const onSpinCounted = (event) => {
      if (event?.detail?.wheelId !== wheelId) return;
      setEngagement((prev) => ({
        ...prev,
        spin_count: (prev.spin_count || 0) + 1,
      }));
    };

    const onViewCounted = (event) => {
      if (event?.detail?.wheelId !== wheelId) return;
      setEngagement((prev) => ({
        ...prev,
        view_count: (prev.view_count || 0) + 1,
      }));
    };
    const onCommentCountUpdated = (event) => {
      if (String(event.detail?.entityId) !== String(wheelId)) return;
      setCommentCount(event.detail.count || 0);
    };

    if (typeof window !== "undefined") {
      window.addEventListener("wheel:spin-counted", onSpinCounted);
      window.addEventListener("wheel:view-counted", onViewCounted);
      window.addEventListener("wheel:comment-count-updated", onCommentCountUpdated);
    }

    return () => {
      ignore = true;
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (typeof window !== "undefined") {
        window.removeEventListener("wheel:spin-counted", onSpinCounted);
        window.removeEventListener("wheel:view-counted", onViewCounted);
        window.removeEventListener("wheel:comment-count-updated", onCommentCountUpdated);
      }
    };
  }, [wheelId]);

  return (
    <div className="w-full px-2 sm:px-3 text-left text-foreground mb-1">
      <div className="flex items-center justify-between gap-1.5 sm:gap-2 flex-nowrap overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {/* Left: Avatar + (Desktop: Username + Views) + Spins */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {authorHandle ? (
            <Link
              href={`/u/${encodeURIComponent(authorHandle)}`}
              className="flex items-center gap-1.5 hover:opacity-80 transition group shrink-0"
              title={`@${authorHandle}`}
            >
              <div className="h-7 w-7 md:h-8 md:w-8 rounded-full bg-muted flex items-center justify-center text-xs font-bold text-foreground flex-shrink-0">
                {displayCreator ? displayCreator.charAt(0).toUpperCase() : ""}
              </div>
              <span className="hidden sm:inline text-sm font-semibold text-foreground group-hover:underline truncate max-w-[160px]">
                @{authorHandle}
              </span>
            </Link>
          ) : (
            <div className="flex items-center gap-1.5 shrink-0">
              <div className="h-7 w-7 md:h-8 md:w-8 rounded-full bg-muted flex items-center justify-center text-xs font-bold text-foreground flex-shrink-0">
                {displayCreator ? displayCreator.charAt(0).toUpperCase() : ""}
              </div>
              <span className="hidden sm:inline text-sm font-semibold text-foreground truncate">
                {displayCreator}
              </span>
            </div>
          )}

          <span className="hidden sm:inline text-xs text-muted-foreground opacity-40 shrink-0">•</span>

          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground whitespace-nowrap shrink-0">
            <span className="hidden sm:inline">{formatCount(engagement.view_count)} views</span>
            <span className="hidden sm:inline opacity-40">•</span>
            <button
              type="button"
              onClick={() => setShowSpinStats(true)}
              className="inline-flex items-center gap-1 hover:text-primary transition font-medium group cursor-pointer"
              title="View Spin Distribution & Pro Analytics"
            >
              <span>{formatCount(engagement.spin_count)} spins</span>
              <BarChart2 className="w-3 h-3 text-muted-foreground group-hover:text-primary transition" />
            </button>
          </div>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
          <StatsBar
            entityType="wheel"
            entityId={wheelId}
            session={session}
            variant="flat"
            knownCounts={{
              like: likeCount,
            }}
            initialStats={
              initialMeta
                ? {
                    reactions: initialMeta.reactions,
                    reactedByUser: initialMeta.reactedByUser,
                  }
                : null
            }
            show={{ like: true, share: true, save: false, follow: false, comment: true }}
            commentCount={commentCount}
            shareCount={shareCount}
            shareTitle={wheelTitle ? `Spin: ${wheelTitle}` : "Spin this wheel on Spinpapa"}
            middleSlot={
              <QuoteRemixMenu
                content={{
                  type: "wheel",
                  id: String(wheelId),
                  title: wheelTitle || "Untitled Wheel",
                  slug: wheelSlug || null,
                  authorName: displayCreator,
                  authorHandle: authorHandle || null,
                  description: "",
                  image: null,
                }}
                onRemix={() => {
                  router.push(`/wheels/create?remix=${encodeURIComponent(wheelId)}`);
                }}
              />
            }
            onCommentClick={() => {
              document.getElementById("comments-section")?.scrollIntoView({
                behavior: "smooth",
                block: "start",
              });
              setTimeout(() => {
                window.dispatchEvent(new CustomEvent("comment-form:focus"));
              }, 300);
            }}
          />

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="More wheel actions"
                title="More"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted/60 hover:text-foreground active:scale-95 touch-manipulation"
              >
                <MoreHorizontal size={21} strokeWidth={1.8} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 p-2">
              <QuickSaveButton
                entityType={wheelEntityType}
                entityId={wheelId}
                itemTitle={wheelTitle}
                itemSlug={wheelSlug || wheelId}
                variant="button"
                showText
                className="w-full justify-start"
              />
              <DropdownMenuItem onSelect={() => setShowEmbed(true)}>
                <Code2 size={15} className="mr-2" />
                <span>Embed wheel</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {showEmbed && (
        <EmbedCodePopup wheelId={wheelId} onClose={() => setShowEmbed(false)} />
      )}

      {showSpinStats && (
        <WheelSpinStatsModal
          isOpen={showSpinStats}
          onClose={() => setShowSpinStats(false)}
          wheelId={wheelId}
          wheelTitle={wheelTitle}
        />
      )}
    </div>
  );
}
