"use client";

import { memo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useLoginPrompt } from "@app/LoginPromptProvider";
import {
  ChevronLeft,
  ChevronRight,
  Users,
  MessageCircle,
  Repeat2,
  Trophy,
  Zap,
  ArrowRight,
} from "lucide-react";
import { getListUrl } from "@utils/UrlHandler";
import { timeAgo } from "@utils/HelperFunctions";
import { formatTopicTagLabel } from "@lib/slug";
import { LIST_SHELF_PREVIEW_LIMIT } from "@lib/feedConstants";
import ReactionButton from "@components/ReactionButton";
import SharePopup from "@components/SharePopup";

const PREVIEWABLE_ENTITY_TYPES = new Set(["anime", "movie", "game", "character"]);

const EntityQuickViewSheet = dynamic(
  () => import("@components/feed/EntityQuickViewSheet"),
  { ssr: false }
);

function getItemImage(item) {
  if (!item) return null;
  if (item.image) return item.image;
  if (item.wordData && item.wordData.startsWith("http")) return item.wordData;
  return null;
}

const ListCarouselItem = memo(function ListCarouselItem({
  item,
  index,
  format,
  tierConfig,
  onPreview,
}) {
  const isEntity = item.type === "entity";
  const title = (isEntity ? item.name : item.word) || item.name || item.word || "Untitled item";
  const image = getItemImage(item);
  const href = isEntity && item.entityType && item.slug ? `/${item.entityType}/${item.slug}` : null;
  const canPreview = Boolean(
    href && onPreview && PREVIEWABLE_ENTITY_TYPES.has(String(item.entityType).toLowerCase())
  );
  const tier = format === "tiered"
    ? tierConfig?.find((configuredTier) => configuredTier.key === item.tier)
    : null;
  const rank = Number(item.rank);
  const badgeLabel = format === "tiered"
    ? tier?.label || item.tier || "—"
    : `#${Number.isFinite(rank) && rank > 0 ? Math.floor(rank) : index + 1}`;

  const CardContent = (
    <div className="w-[142px] sm:w-[160px] flex-shrink-0 snap-start select-none">
      <div className="aspect-[2/3] bg-muted border border-border/50 rounded-xl overflow-hidden transition-all duration-200 group relative shadow-2xs">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image}
            alt={title}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center p-3">
            <span className="text-xs font-bold text-muted-foreground/80 text-center line-clamp-4 break-words">
              {title}
            </span>
          </div>
        )}
        <span className="absolute left-2 top-2 rounded-md border border-black/10 bg-black/75 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white shadow-sm">
          {badgeLabel}
        </span>
      </div>
      <span
        title={title}
        className="mt-1 block truncate text-[11px] leading-4 text-muted-foreground"
      >
        {title}
      </span>
    </div>
  );

  if (href) {
    return (
      <Link
        href={href}
        aria-label={title}
        className="block flex-shrink-0 snap-start"
        onClick={(e) => {
          if (!canPreview) return;
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          onPreview({
            type: item.entityType,
            slug: item.slug,
            entityId: item.entityId,
            title,
            image,
            href,
          });
        }}
      >
        {CardContent}
      </Link>
    );
  }

  return CardContent;
});

function ListShelf({ list, currentCommunityId = null }) {
  const { data: session } = useSession();
  const openLoginPrompt = useLoginPrompt();
  const router = useRouter();
  const scrollerRef = useRef(null);
  const [previewEntity, setPreviewEntity] = useState(null);

  const items = list.items || [];
  const hasMinItems = items.length >= 5;
  const isEntityList = items.some((item) => item.type === "entity");

  if (!hasMinItems || !isEntityList) return null;

  const listUrl = getListUrl(list);
  const authorName = list.authorName || "Someone";
  const authorHandle = list.authorHandle || authorName;
  const previewItems = items.slice(0, LIST_SHELF_PREVIEW_LIMIT);
  const totalCount = Math.max(Number(list.itemCount) || 0, items.length);
  const remainingCount = Math.max(totalCount - previewItems.length, 0);
  const hasMoreItems = Boolean(list.hasMoreItems || remainingCount > 0);
  const showCommunityBadge = Boolean(
    list.community?.slug &&
      list.community?.name &&
      String(list.community.id || list.communityId || "") !== String(currentCommunityId || "")
  );
  const primaryHeaderTag = !showCommunityBadge
    ? (list.tags || []).find((tag) => {
        if (!tag) return false;
        const clean = String(tag).trim();
        return clean.length >= 2 && !/^\d+[-_]/.test(clean);
      }) || null
    : null;

  const handleRemixList = (e) => {
    e.preventDefault();
    e.stopPropagation();

    if (!session) {
      openLoginPrompt?.("Sign in to remix and customize this list");
      return;
    }

    const targetId = String(list.id || list._id || "");
    if (!targetId) {
      router.push(listUrl);
      return;
    }
    router.push(`/lists/create?remix=${encodeURIComponent(targetId)}`);
  };

  return (
    <article className="border-b border-border/40 bg-card/60 dark:bg-muted/20 sm:shadow-2xs py-4 sm:border sm:border-border/60 sm:rounded-2xl sm:px-5 sm:py-5 transition-all duration-200 hover:bg-card hover:shadow-xs dark:hover:bg-muted/30 sm:mb-0">
      {/* Header: Unified with PostCard & WheelFeedCard */}
      <div className="flex items-center justify-between gap-2 mb-2.5 px-4 sm:px-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link href={`/u/${encodeURIComponent(authorHandle.toLowerCase())}`}>
            <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full border border-primary/10 bg-gradient-to-tr from-primary/10 to-primary/5 text-xs font-bold text-primary">
              {authorName.charAt(0).toUpperCase()}
            </div>
          </Link>
          <div className="flex items-center gap-1 text-[15px] min-w-0 leading-tight">
            <Link
              href={`/u/${encodeURIComponent(authorHandle.toLowerCase())}`}
              className="truncate font-bold text-foreground hover:underline max-w-[140px] sm:max-w-[200px]"
            >
              {authorName}
            </Link>
            {showCommunityBadge && (
              <>
                <ChevronRight size={14} className="text-muted-foreground/50 shrink-0 -mx-0.5" />
                <Link
                  href={`/communities/${list.community.slug}`}
                  className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 px-2 py-0.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/15 transition truncate max-w-[140px] sm:max-w-[180px]"
                  title={`In ${list.community.name}`}
                >
                  <Users size={12} className="shrink-0" />
                  <span className="truncate">{list.community.name}</span>
                </Link>
              </>
            )}
            {primaryHeaderTag && (
              <>
                <ChevronRight size={14} className="text-muted-foreground/50 shrink-0 -mx-0.5" />
                <Link
                  href={`/tags/${encodeURIComponent(primaryHeaderTag)}`}
                  className="font-bold text-foreground/85 hover:text-primary hover:underline transition truncate max-w-[155px] sm:max-w-[220px]"
                  title={formatTopicTagLabel(primaryHeaderTag)}
                >
                  {formatTopicTagLabel(primaryHeaderTag)}
                </Link>
              </>
            )}
            <span className="text-[13px] text-muted-foreground/40 px-0.5">•</span>
            <Link
              href={listUrl}
              className="whitespace-nowrap text-[13px] font-medium text-muted-foreground/70 hover:text-foreground hover:underline"
            >
              {timeAgo(list.createdAt)}
            </Link>
          </div>
        </div>

      </div>

      {/* List Title & Description */}
      <div className="mb-3 px-4 sm:px-0">
        <Link href={listUrl} className="inline-flex items-center gap-2 flex-wrap group/title">
          <h3 className="text-[15px] sm:text-base font-bold leading-snug text-foreground group-hover/title:text-primary line-clamp-2">
            {list.name || list.title || "Untitled List"}
          </h3>
          {list.format === "tiered" && (
            <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 px-2 py-0.5 rounded-full">
              Tier List
            </span>
          )}
          {list.format === "ranked" && (
            <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider bg-violet-500/10 text-violet-600 dark:text-violet-400 border border-violet-500/20 px-2 py-0.5 rounded-full">
              Ranked
            </span>
          )}
        </Link>
        {list.description && (
          <p className="mt-1 text-[14px] text-muted-foreground line-clamp-2 leading-[1.45]">
            {list.description}
          </p>
        )}
      </div>

      {/* Horizontal preview carousel with a final Explore card when more items exist */}
      <div className="relative group/carousel mb-2">
        {previewItems.length > 3 && (
          <>
            <button
              type="button"
              onClick={() => scrollerRef.current?.scrollBy({ left: -420, behavior: "smooth" })}
              aria-label="Scroll left"
              className="hidden sm:flex items-center justify-center absolute left-2 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-background/90 border border-border/80 text-foreground shadow-md opacity-0 group-hover/carousel:opacity-100 transition-opacity hover:bg-background"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              onClick={() => scrollerRef.current?.scrollBy({ left: 420, behavior: "smooth" })}
              aria-label="Scroll right"
              className="hidden sm:flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-background/90 border border-border/80 text-foreground shadow-md opacity-0 group-hover/carousel:opacity-100 transition-opacity hover:bg-background"
            >
              <ChevronRight size={16} />
            </button>
          </>
        )}

        <div
          ref={scrollerRef}
          className="flex items-stretch gap-2.5 overflow-x-auto pb-2 snap-x snap-mandatory px-4 sm:px-0 scrollbar-hide"
          style={{ scrollbarWidth: "none", WebkitOverflowScrolling: "touch" }}
        >
          {previewItems.map((item, idx) => (
            <ListCarouselItem
              key={item._id || idx}
              item={item}
              index={idx}
              format={list.format}
              tierConfig={list.tierConfig}
              onPreview={setPreviewEntity}
            />
          ))}

          {hasMoreItems && (
            <Link
              href={listUrl}
              className="w-[142px] sm:w-[160px] flex-shrink-0 snap-start"
            >
              <div className="aspect-[2/3] rounded-xl border border-primary/30 bg-primary/5 hover:bg-primary/10 transition-colors flex flex-col items-center justify-center p-4 text-center group">
                <div className="w-10 h-10 rounded-full bg-primary/15 text-primary flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
                  <ArrowRight className="w-5 h-5" />
                </div>
                <span className="text-sm font-extrabold text-foreground">
                  {remainingCount > 0 ? `+${remainingCount} more` : "More items"}
                </span>
                <span className="text-[11px] font-semibold text-muted-foreground mt-0.5">
                  Explore list
                </span>
              </div>
            </Link>
          )}
        </div>
      </div>

      {/* Footer: Unified Flat Action Bar + Contextual "Rank this" */}
      <div className="flex items-center justify-between gap-2 pt-2.5 mt-1 px-4 sm:px-0">
        <div className="flex items-center gap-1.5 sm:gap-3 -ml-2.5">
          <ReactionButton
            entityType="list"
            entityId={list.id || list._id}
            reactionType="like"
            initialCount={list.likeCount || 0}
            reactedByCurrentUser={false}
            isLoggedIn={!!session}
            openLoginPrompt={openLoginPrompt}
            variant="flat"
          />

          <Link
            href={listUrl}
            aria-label={list.commentCount > 0 ? `${list.commentCount} comments` : "Comment"}
            title="Comment"
            className="relative inline-flex items-center justify-center gap-1.5 min-h-[40px] min-w-[40px] px-2.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60 text-sm font-medium transition leading-none active:scale-95 touch-manipulation"
          >
            <MessageCircle size={20} strokeWidth={1.8} />
            {list.commentCount > 0 && (
              <span className="text-[13px] font-semibold tabular-nums">
                {list.commentCount}
              </span>
            )}
          </Link>

          <button
            type="button"
            onClick={handleRemixList}
            aria-label="Remix list"
            title="Remix and customize your own list"
            className="relative inline-flex items-center justify-center gap-1.5 min-h-[40px] min-w-[40px] px-2.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60 text-sm font-medium transition leading-none active:scale-95 touch-manipulation cursor-pointer"
          >
            <Repeat2 size={21} strokeWidth={1.8} />
          </button>

          <SharePopup
            variant="flat"
            url={listUrl}
            activityType="list"
            activityId={list.id || list._id}
            initialShareCount={list.shareCount || 0}
          />
        </div>

        <Link
          href={list.format === "tiered" ? `${listUrl}?view=tiered&mode=remix` : `${listUrl}?mode=content`}
          onClick={(e) => e.stopPropagation()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary/10 hover:bg-primary/15 text-primary border border-primary/20 text-xs font-bold transition-colors active:scale-95 shrink-0"
          title={list.format === "tiered" ? "Rank this list in your own tier board" : "Quick Pick from this list"}
        >
          {list.format === "tiered" ? <Trophy size={13} /> : <Zap size={13} />}
          <span>{list.format === "tiered" ? "Rank this" : "Quick Pick"}</span>
        </Link>
      </div>

      {previewEntity && (
        <EntityQuickViewSheet
          entity={previewEntity}
          onClose={() => setPreviewEntity(null)}
        />
      )}
    </article>
  );
}

export default memo(ListShelf);
