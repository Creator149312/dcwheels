"use client";

import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { MessageCircle } from "lucide-react";
import ReactionButton from "@components/ReactionButton";
import { useLoginPrompt } from "@app/LoginPromptProvider";
import SharePopup from "@components/SharePopup";
import { getContentStats } from "@components/actions/actions";
import { useStatsBatch } from "@components/providers/StatsBatchProvider";

export default function StatsBar({
  entityType,
  entityId,
  session: sessionProp,
  show = {
    like: true,
    share: true,
    save: true,
    follow: true,
    comment: false,
  },
  onSaveClick,
  onCommentClick,
  commentCount,
  shareCount = 0,
  shareUrl,
  shareTitle = "",
  variant = "buttoned",
  middleSlot = null,
  initialStats = null,
  knownCounts = null,
  useBatch = true,
}) {
  const openLoginPrompt = useLoginPrompt();
  const batch = useStatsBatch();
  // Prefer the prop for backward-compat; fall back to the client hook so the
  // component works on CDN-cached static pages where no server session exists.
  const { data: hookSession } = useSession();
  const session = sessionProp ?? hookSession;
  const [stats, setStats] = useState(
    initialStats || {
      reactions: { like: knownCounts?.like ?? 0 },
      reactedByUser: { like: false },
      followCount: 0,
      isFollowing: false,
      saveCount: 0,
    }
  );
  const [loading, setLoading] = useState(
    !initialStats && (!!show?.save || !!show?.follow || (session?.user && !!show?.like))
  );
  const resolvedForUserRef = useRef(false);
  const showRef = useRef(show);
  const knownCountsRef = useRef(knownCounts);
  showRef.current = show;
  knownCountsRef.current = knownCounts;

  useEffect(() => {
    if (knownCounts?.like == null) return;
    setStats((prev) => ({
      ...prev,
      reactions: {
        ...prev.reactions,
        like: knownCounts.like,
      },
    }));
  }, [knownCounts?.like]);

  useEffect(() => {
    if (!entityId) return;
    const hasUser = !!session?.user;

    // Once we have resolved viewer state for a logged-in user, don't re-run.
    // If we previously resolved as a guest and the user just logged in, we
    // must re-run to fetch their actual reaction state.
    if (resolvedForUserRef.current && hasUser) return;
    let ignore = false;

    const userId = session?.user?.id;
    const userEmail = session?.user?.email;
    const showCfg = showRef.current;

    async function resolveStats() {
      // Guest users don't need any viewer-state network call.
      if (!hasUser) {
        if (!ignore) setLoading(false);
        return;
      }

      // Try the batched viewer-state provider first.
      if (useBatch && batch) {
        const key = `${entityType}:${entityId}`;
        const cached = batch.getCached(key);
        if (cached) {
          setStats((prev) => ({
            ...prev,
            reactedByUser: { like: showCfg?.like ? cached.like || false : prev?.reactedByUser?.like },
            isFollowing: showCfg?.follow ? cached.follow || false : prev?.isFollowing,
          }));
          if (!ignore) setLoading(false);
          resolvedForUserRef.current = true;
          return;
        }

        try {
          const result = await batch.register(key);
          if (!ignore && result) {
            setStats((prev) => ({
              ...prev,
              reactedByUser: { like: showCfg?.like ? result.like || false : prev?.reactedByUser?.like },
              isFollowing: showCfg?.follow ? result.follow || false : prev?.isFollowing,
            }));
          }
          if (!ignore) setLoading(false);
          resolvedForUserRef.current = true;
          return;
        } catch (err) {
          console.error("[StatsBar] batch register failed:", err);
          // Fall through to per-card fetch.
        }
      }

      // Fallback / single-card path. We already have denormalized counts from
      // the feed model, so this only queries user-specific state.
      try {
        const result = await getContentStats({
          entityType,
          entityId,
          show: showCfg,
          userId,
          userEmail,
          knownCounts: knownCountsRef.current,
        });
        if (!ignore) setStats(result);
      } catch {
        // leave existing/pre-populated stats
      } finally {
        if (!ignore) setLoading(false);
      }
      resolvedForUserRef.current = true;
    }

    resolveStats();

    return () => { ignore = true; };
  }, [entityType, entityId, session?.user?.id, session?.user?.email, useBatch, batch]);

  if (!entityId) return null;

  const isFlat = variant === "flat";

  // Keep actions that already have their display data visible while fetching
  // viewer-only reaction state. Save/follow controls still wait for their counts.
  if (loading && (show?.save || show?.follow)) {
    if (isFlat) {
      return (
        <div className="flex items-center gap-1.5 sm:gap-3">
          {show.like && <div className="h-10 w-10 rounded-full bg-muted animate-pulse" />}
          {show.comment && <div className="h-10 w-10 rounded-full bg-muted animate-pulse" />}
          {middleSlot}
          {show.share && <div className="h-10 w-10 rounded-full bg-muted animate-pulse" />}
        </div>
      );
    }

    // YouTube-style skeleton: pill shapes that match final buttons
    return (
      <div className="flex items-center gap-2">
        <div className="h-9 w-20 bg-muted rounded-full animate-pulse" />
        <div className="h-9 w-20 bg-muted rounded-full animate-pulse" />
      </div>
    );
  }

  const commentButton = show.comment && (
    <button
      type="button"
      onClick={onCommentClick}
      aria-label={commentCount > 0 ? `${commentCount} comments` : "Comment"}
      title="Comment"
      className={
        isFlat
          ? "relative inline-flex items-center justify-center gap-1.5 min-h-[40px] min-w-[40px] px-2.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60 text-sm font-medium transition leading-none active:scale-95 touch-manipulation"
          : "relative flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full border border-border bg-muted/60 hover:bg-muted text-foreground text-sm font-medium transition leading-none shadow-xs min-h-[34px] sm:min-h-[36px] md:h-9 active:scale-95 touch-manipulation"
      }
    >
      <MessageCircle size={isFlat ? 20 : 15} strokeWidth={isFlat ? 1.8 : 2} />
      {commentCount > 0 && (
        <span className={`${isFlat ? "text-[13px]" : "text-xs sm:text-sm"} font-semibold tabular-nums`}>
          {commentCount >= 1000 ? `${(commentCount / 1000).toFixed(1).replace(/\.0$/, "")}K` : commentCount}
        </span>
      )}
    </button>
  );

  return (
    <div className={`flex items-center ${isFlat ? "gap-1.5 sm:gap-3" : "gap-2 flex-wrap"}`}>
      {/* Like pill */}
      {show.like && stats && (
        <ReactionButton
          entityType={entityType}
          entityId={entityId}
          reactionType="like"
          initialCount={stats.reactions?.like || 0}
          reactedByCurrentUser={stats.reactedByUser?.like || false}
          isLoggedIn={!!session}
          openLoginPrompt={openLoginPrompt}
          variant={isFlat ? "flat" : "pill"}
        />
      )}

      {isFlat && commentButton}
      {isFlat && middleSlot}

      {/* Share action */}
      {show.share && (
        <SharePopup
          variant={isFlat ? "flat" : "buttoned"}
          url={shareUrl}
          title={shareTitle}
          activityType={["post", "wheel", "list"].includes(entityType) ? entityType : null}
          activityId={entityId}
          initialShareCount={shareCount}
        />
      )}

      {!isFlat && commentButton}
      {!isFlat && middleSlot}

      {/* Save pill */}
      {show.save && (
        <button
          onClick={onSaveClick}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-border bg-muted hover:bg-accent text-foreground text-sm font-medium transition"
        >
          📌 {stats?.saveCount || 0}
        </button>
      )}
    </div>
  );
}
