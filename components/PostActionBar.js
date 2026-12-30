"use client";

import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { MessageCircle, Repeat2 } from "lucide-react";
import ReactionButton from "@components/ReactionButton";
import SharePopup from "@components/SharePopup";
import { useLoginPrompt } from "@app/LoginPromptProvider";
import { useStatsBatch } from "@components/providers/StatsBatchProvider";
import { getContentStats } from "@components/actions/actions";

function formatCompactCount(n) {
  if (!n || n <= 0) return "";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(n);
}

/**
 * PostActionBar — Threads-style flat single-row action bar for feed posts and lightbox.
 *
 * Left zone (fixed across all posts): Like (ThumbsUp) -> Comment -> Quote (Repeat2) -> Share (Send)
 * Right zone (optional 1-slot contextual CTA): e.g. "Rank this" on live list posts, "Spin this" on wheels
 */
export default function PostActionBar({
  postId,
  session: sessionProp,
  likeCount = 0,
  commentCount = 0,
  quoteCount = 0,
  shareCount = 0,
  shareUrl,
  shareTitle = "",
  onCommentClick,
  onQuoteClick,
  rightSlot = null,
  tone = "default",
  className = "",
}) {
  const openLoginPrompt = useLoginPrompt();
  const batch = useStatsBatch();
  const { data: hookSession } = useSession();
  const session = sessionProp ?? hookSession;

  const [reactedLike, setReactedLike] = useState(false);
  const resolvedForUserRef = useRef(false);

  useEffect(() => {
    if (!postId) return;
    const userId = session?.user?.id;
    const userEmail = session?.user?.email;
    if (!userId && !userEmail) return;
    if (resolvedForUserRef.current) return;

    let ignore = false;
    const key = `post:${postId}`;

    async function resolveViewerLike() {
      if (batch) {
        const cached = batch.getCached(key);
        if (cached) {
          if (!ignore) setReactedLike(!!cached.like);
          resolvedForUserRef.current = true;
          return;
        }
        try {
          const result = await batch.register(key);
          if (!ignore && result) {
            setReactedLike(!!result.like);
          }
          resolvedForUserRef.current = true;
          return;
        } catch (err) {
          console.error("[PostActionBar] batch register failed:", err);
        }
      }

      try {
        const result = await getContentStats({
          entityType: "post",
          entityId: postId,
          show: { like: true, share: false, save: false, follow: false, comment: false },
          userId,
          userEmail,
          knownCounts: { like: likeCount || 0 },
        });
        if (!ignore && result) {
          setReactedLike(!!result.reactedByUser?.like);
        }
      } catch {
        // leave default false
      }
      resolvedForUserRef.current = true;
    }

    resolveViewerLike();
    return () => {
      ignore = true;
    };
  }, [postId, session?.user?.id, session?.user?.email, batch, likeCount]);

  if (!postId) return null;

  const flatBtnClass =
    tone === "dark"
      ? "relative inline-flex items-center justify-center gap-1.5 min-h-[40px] min-w-[40px] px-2.5 rounded-full text-white/80 hover:text-white hover:bg-white/10 text-sm font-medium transition leading-none active:scale-95 touch-manipulation cursor-pointer"
      : "relative inline-flex items-center justify-center gap-1.5 min-h-[40px] min-w-[40px] px-2.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60 text-sm font-medium transition leading-none active:scale-95 touch-manipulation cursor-pointer";

  return (
    <div className={`flex items-center justify-between gap-2 ${className}`.trim()}>
      {/* Left Zone: Universal Social Actions (Like -> Comment -> Quote -> Share) */}
      <div className="flex items-center gap-1.5 sm:gap-3 -ml-2.5">
        <ReactionButton
          entityType="post"
          entityId={postId}
          reactionType="like"
          initialCount={likeCount || 0}
          reactedByCurrentUser={reactedLike}
          isLoggedIn={!!session}
          openLoginPrompt={openLoginPrompt}
          variant="flat"
          tone={tone}
        />

        <button
          type="button"
          onClick={onCommentClick}
          aria-label={commentCount > 0 ? `${commentCount} comments` : "Comment"}
          title="Comment"
          className={flatBtnClass}
        >
          <MessageCircle size={20} strokeWidth={1.8} />
          {commentCount > 0 && (
            <span className="text-[13px] font-semibold tabular-nums">
              {formatCompactCount(commentCount)}
            </span>
          )}
        </button>

        {onQuoteClick && (
          <button
            type="button"
            onClick={onQuoteClick}
            aria-label={quoteCount > 0 ? `${quoteCount} quotes — Quote post` : "Quote post"}
            title="Quote post"
            className={flatBtnClass}
          >
            <Repeat2 size={21} strokeWidth={1.8} />
            {quoteCount > 0 && (
              <span className="text-[13px] font-semibold tabular-nums">
                {formatCompactCount(quoteCount)}
              </span>
            )}
          </button>
        )}

        <SharePopup
          variant="flat"
          tone={tone}
          url={shareUrl || `/posts/${postId}`}
          title={shareTitle}
          activityType="post"
          activityId={postId}
          initialShareCount={shareCount || 0}
        />
      </div>

      {/* Right Zone: Single Contextual Core-Loop Action (e.g. Rank this / Spin this) */}
      {rightSlot && <div className="shrink-0">{rightSlot}</div>}
    </div>
  );
}
