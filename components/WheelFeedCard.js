"use client";

import { memo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useLoginPrompt } from "@app/LoginPromptProvider";
import { timeAgo } from "@utils/HelperFunctions";
import { Play, ChevronRight, Users, MessageCircle } from "lucide-react";
import WheelMenu from "./WheelMenu";
import { getWheelUrl } from "@utils/UrlHandler";
import { formatTopicTagLabel } from "@lib/slug";
import ReactionButton from "@components/ReactionButton";
import SharePopup from "@components/SharePopup";
import QuoteRemixMenu from "@components/QuoteRemixMenu";

/**
 * WheelFeedCard — renders a full-width social feed card for a wheel.
 * Mimics the look of PostCard to sit interchangeably in the same stream.
 */
function WheelFeedCard({ wheel, currentCommunityId = null }) {
  const router = useRouter();
  const { data: session } = useSession();
  const openLoginPrompt = useLoginPrompt();
  const [isHidden, setIsHidden] = useState(false);
  const [imgSrc, setImgSrc] = useState(() => {
    const full = wheel.wheelPreview || null;
    if (!full) return null;
    return full.endsWith(".webp") ? full.replace(".webp", "-thumb.webp") : full;
  });
  
  // UNIFIED ROUTING: Prefer slug (official/indexed) -> fallback to ID (user/fresh).
  const wheelUrl = getWheelUrl(wheel);
  
  // Sanitize display name (hide email)
  const authorNameRaw = wheel.authorName || "Community";
  const authorHandle = wheel.authorHandle || authorNameRaw;
  const authorName = authorHandle === authorNameRaw && authorNameRaw.includes("@") 
    ? authorNameRaw.split("@")[0] 
    : authorNameRaw;

  const isOwner = session?.user?.username === authorHandle || session?.user?.name === authorNameRaw;
  const showCommunityBadge = Boolean(
    wheel.community?.slug &&
      wheel.community?.name &&
      String(wheel.community.id || wheel.communityId || "") !== String(currentCommunityId || "")
  );
  const primaryHeaderTag = !showCommunityBadge
    ? (wheel.tags || []).find((tag) => {
        if (!tag) return false;
        const clean = String(tag).trim();
        return clean.length >= 2 && !/^\d+[-_]/.test(clean);
      }) || null
    : null;

  const firstLetter = authorName.charAt(0).toUpperCase();
  const handleRemixWheel = () => {
    router.push(`/wheels/create?remix=${encodeURIComponent(wheel._id || wheel.id)}`);
  };

  // If the card is hidden (e.g. deleted by owner), don't render it at all.
  // We don't show an "Undo" button here because deletion requires multiple
  // confirmations and also triggers asset cleanup in the background.
  if (isHidden) return null;

  return (
    <article className="w-full border-b border-border/40 bg-card/60 dark:bg-muted/20 sm:shadow-2xs py-4 sm:border sm:border-border/60 sm:px-5 sm:py-5 transition-all duration-200 hover:bg-card hover:shadow-xs dark:hover:bg-muted/30 sm:mb-0">
      {/* Header: Author + Time + Menu */}
      <div className="flex items-center justify-between gap-2 mb-2.5 px-4 sm:px-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex-shrink-0 w-8 h-8 rounded-full bg-gradient-to-tr from-primary/10 to-primary/5 border border-primary/10 flex items-center justify-center text-xs font-bold text-primary">
            {firstLetter}
          </div>
          <div className="leading-tight min-w-0">
            <div className="flex items-center gap-1 text-[15px] min-w-0">
              <Link
                href={`/u/${encodeURIComponent(authorHandle.toLowerCase())}`}
                className="font-bold text-foreground hover:underline truncate max-w-[140px] sm:max-w-[200px]"
                title={authorName}
              >
                {authorName}
              </Link>
              {showCommunityBadge && (
                <>
                  <ChevronRight size={14} className="text-muted-foreground/50 shrink-0 -mx-0.5" />
                  <Link
                    href={`/c/${wheel.community.slug}`}
                    className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 px-2 py-0.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/15 transition truncate max-w-[140px] sm:max-w-[180px]"
                    title={`In ${wheel.community.name}`}
                  >
                    <Users size={12} className="shrink-0" />
                    <span className="truncate">{wheel.community.name}</span>
                  </Link>
                </>
              )}
              {primaryHeaderTag && (
                <>
                  <ChevronRight size={14} className="text-muted-foreground/50 shrink-0 -mx-0.5" />
                  <Link
                    href={`/search?q=${encodeURIComponent(primaryHeaderTag)}`}
                    className="font-bold text-foreground/85 hover:text-primary hover:underline transition truncate max-w-[155px] sm:max-w-[220px]"
                    title={formatTopicTagLabel(primaryHeaderTag)}
                  >
                    {formatTopicTagLabel(primaryHeaderTag)}
                  </Link>
                </>
              )}
              <span className="text-[13px] text-muted-foreground/40 shrink-0 px-0.5">•</span>
              <span className="text-[13px] font-medium text-muted-foreground/70 whitespace-nowrap shrink-0">
                {timeAgo(wheel.createdAt)}
              </span>
              {isOwner && !wheel.isPublic && (
                <span className="inline-flex items-center gap-0.5 text-xs bg-amber-50 text-amber-600 border border-amber-200 px-2 py-0.5 rounded-full font-bold dark:bg-amber-950/20 dark:text-amber-400 dark:border-amber-900/50">
                  Private
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Action Menu */}
        <WheelMenu
          wheel={wheel}
          wheelId={wheel._id || wheel.id}
          isPublic={wheel.isPublic}
          authorHandle={authorHandle}
          userId={wheel.userId || null}
          onDeleted={() => setIsHidden(true)}
        />
      </div>

      {/* Wheel Title & Description */}
      <div className="mb-2.5 px-4 sm:px-0">
        <Link href={wheelUrl} className="block">
          <h2 className="font-bold text-foreground text-[15px] sm:text-base leading-snug hover:text-primary">
            {wheel.title}
          </h2>
        </Link>
        {wheel.description && (
          <p className="text-[14px] text-muted-foreground leading-[1.45] mt-1 line-clamp-2">
            {wheel.description}
          </p>
        )}
      </div>

      {/* Vertical Feed-Optimized Wheel Showcase (Zero-canvas static graphic with CTA pill) */}
      <div className="px-4 sm:px-0">
        <Link
          href={wheelUrl}
          className="relative block w-full aspect-square max-w-[200px] sm:max-w-[220px] max-h-[220px] mx-auto rounded-2xl bg-muted/20 border border-border/50 overflow-hidden p-2 sm:p-2.5"
        >
          {/* Wheel Graphic Container */}
          <div className="relative w-full h-full flex items-center justify-center">
            {imgSrc ? (
              <Image
                src={imgSrc}
                alt={wheel.title}
                width={220}
                height={220}
                className="w-full h-full object-contain drop-shadow-md"
                onError={() => {
                  if (imgSrc !== wheel.wheelPreview && wheel.wheelPreview) {
                    setImgSrc(wheel.wheelPreview);
                  } else {
                    setImgSrc(null);
                  }
                }}
              />
            ) : (
              <div className="w-32 h-32 rounded-full border-4 border-dashed border-border/60 flex items-center justify-center">
                <span className="text-3xl font-black text-muted-foreground/30">
                  {wheel.title?.charAt(0).toUpperCase()}
                </span>
              </div>
            )}

            {/* Floating Pill CTA */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-background/90 dark:bg-card/90 backdrop-blur-md border border-border/80 text-foreground font-black text-xs tracking-wide shadow-lg">
                <Play size={11} fill="currentColor" />
                <span>SPIN WHEEL</span>
              </span>
            </div>
          </div>
        </Link>
      </div>

      {/* Unified Flat Action Bar: Like -> Comment -> Remix -> Share */}
      <div className="flex items-center justify-between gap-2 pt-2.5 mt-1.5 px-4 sm:px-0">
        <div className="flex items-center gap-1.5 sm:gap-3 -ml-2.5">
          <ReactionButton
            entityType="uwheel"
            entityId={wheel._id || wheel.id}
            reactionType="like"
            initialCount={wheel.likeCount || 0}
            reactedByCurrentUser={false}
            isLoggedIn={!!session}
            openLoginPrompt={openLoginPrompt}
            variant="flat"
          />

          <Link
            href={wheelUrl}
            aria-label={wheel.commentCount > 0 ? `${wheel.commentCount} comments` : "Comment"}
            title="Comment"
            className="relative inline-flex items-center justify-center gap-1.5 min-h-[40px] min-w-[40px] px-2.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60 text-sm font-medium transition leading-none active:scale-95 touch-manipulation"
          >
            <MessageCircle size={20} strokeWidth={1.8} />
            {wheel.commentCount > 0 && (
              <span className="text-[13px] font-semibold tabular-nums">
                {wheel.commentCount}
              </span>
            )}
          </Link>

          <QuoteRemixMenu
            content={{
              type: "wheel",
              id: String(wheel._id || wheel.id),
              title: wheel.title || "Untitled Wheel",
              slug: wheel.slug || null,
              authorName,
              authorHandle,
              description: wheel.description || "",
              image: wheel.wheelPreview || null,
            }}
            quoteCount={wheel.quoteCount || 0}
            onRemix={handleRemixWheel}
          />

          <SharePopup
            variant="flat"
            url={wheelUrl}
            activityType="wheel"
            activityId={wheel._id || wheel.id}
            initialShareCount={wheel.shareCount || 0}
          />
        </div>
      </div>
    </article>
  );
}

// Memo prevents unnecessary re-renders when InfiniteFeedStream's parent state
// changes (e.g., scroll/load-more). Ads are rendered outside this component,
// so they are unaffected. Internal hooks/state still work normally.
export default memo(WheelFeedCard);
