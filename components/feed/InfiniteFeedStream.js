"use client";

import { Activity, Loader2, ChevronLeft, ChevronRight, RotateCw } from "lucide-react";
import { useCallback, useEffect, useState, useRef } from "react";
import { useSession } from "next-auth/react";
import { useFeedCache } from "@/hooks/useFeedCache";
import PostCard from "@components/PostCard";
import WheelFeedCard from "@components/WheelFeedCard";
import ListShelf from "@components/feed/ListShelf";
import TopicFeedCard from "@components/feed/TopicFeedCard";
import VirtualizedFeed from "@components/feed/VirtualizedFeed";
import { buildOrderedFeed, buildStageAwareFeed, applyWarmOrder } from "@/utils/feedUtils";
import { getAffinityShares } from "@/utils/affinity";
import dynamic from "next/dynamic";

// Reserve the ad's height before its chunk loads so the feed doesn't jump.
const AdsUnit = dynamic(() => import("@components/ads/AdsUnit"), {
  ssr: false,
  loading: () => <div className="w-full my-2 sm:my-6" style={{ minHeight: 250 }} />,
});

const EntityQuickViewSheet = dynamic(
  () => import("@components/feed/EntityQuickViewSheet"),
  { ssr: false }
);

const PREVIEWABLE_ENTITY_TYPES = new Set(["anime", "movie", "game", "character"]);

const FEED_LAYOUT = { adInterval: 6, firstAdPosition: 2, topicPosition: 5 };
const EMPTY_RELATED = [];

let cachedFollowSignals = null;
let cachedFollowPromise = null;

function loadFollowSignals() {
  if (cachedFollowSignals) return Promise.resolve(cachedFollowSignals);
  if (!cachedFollowPromise) {
    cachedFollowPromise = fetch("/api/follow?mine=1", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : { communityIds: [], userIds: [] }))
      .then((data) => {
        cachedFollowSignals = {
          communityIds: Array.isArray(data?.communityIds) ? data.communityIds : [],
          userIds: Array.isArray(data?.userIds) ? data.userIds : [],
        };
        return cachedFollowSignals;
      })
      .catch(() => ({ communityIds: [], userIds: [] }))
      .finally(() => {
        cachedFollowPromise = null;
      });
  }
  return cachedFollowPromise;
}

function buildContextFeed(items, options, isFilteredFeed) {
  return isFilteredFeed
    ? buildOrderedFeed(items, options)
    : buildStageAwareFeed(items, options);
}

function RelatedTopicCard({ related, onPreview }) {
  const relatedTitle =
    related.title?.default ||
    related.title?.english ||
    related.title?.romaji ||
    related.title?.localized ||
    related.title?.original ||
    "Untitled";
  const href = `/${related.type}/${related.slug}`;
  const canPreview = Boolean(
    onPreview && PREVIEWABLE_ENTITY_TYPES.has(String(related.type || "").toLowerCase())
  );

  return (
    <a
      href={href}
      onClick={(e) => {
        if (!canPreview) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        onPreview({
          type: related.type,
          slug: related.slug,
          entityId: String(related._id || ""),
          title: relatedTitle,
          image: related.cover || null,
          href,
          isTopicPageId: true,
        });
      }}
      className="block w-[142px] sm:w-[160px] flex-shrink-0 snap-start group"
    >
      <div className="relative aspect-[2/3] bg-muted border border-border/50 rounded-xl overflow-hidden transition-all duration-200 shadow-2xs">
        {related.cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={related.cover}
            alt={relatedTitle}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center p-3">
            <span className="text-xs text-muted-foreground/60">No Cover</span>
          </div>
        )}
        <span className="absolute left-2 top-2 rounded-md border border-black/10 bg-black/75 px-1.5 py-0.5 text-[10px] font-bold leading-none uppercase text-white shadow-sm">
          {related.type}
        </span>
      </div>
      <span
        title={relatedTitle}
        className="mt-1 block truncate text-[11px] leading-4 text-muted-foreground"
      >
        {relatedTitle}
      </span>
    </a>
  );
}

function RelatedTopicCarousel({ title = "Recommended for You", relatedPages = [] }) {
  const scrollRef = useRef(null);
  const [arrows, setArrows] = useState({ left: false, right: true });
  const [previewEntity, setPreviewEntity] = useState(null);

  const updateArrows = () => {
    if (!scrollRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = scrollRef.current;
    setArrows({
      left: scrollLeft > 10,
      right: scrollLeft < scrollWidth - clientWidth - 10,
    });
  };

  useEffect(() => {
    updateArrows();
    const timer = setTimeout(updateArrows, 100);
    window.addEventListener("resize", updateArrows);
    const scrollEl = scrollRef.current;
    scrollEl?.addEventListener("scroll", updateArrows);

    return () => {
      window.removeEventListener("resize", updateArrows);
      scrollEl?.removeEventListener("scroll", updateArrows);
      clearTimeout(timer);
    };
  }, [relatedPages]);

  const scroll = (direction) => {
    if (!scrollRef.current) return;
    const scrollAmount = scrollRef.current.clientWidth * 0.7;
    scrollRef.current.scrollBy({
      left: direction === "left" ? -scrollAmount : scrollAmount,
      behavior: "smooth",
    });
  };

  if (!relatedPages || relatedPages.length === 0) return null;

  return (
    <article className="w-full border-b border-border/40 bg-card/60 dark:bg-muted/20 sm:shadow-2xs py-4 sm:border sm:border-border/60 sm:px-5 sm:py-5 transition-all duration-200 hover:bg-card hover:shadow-xs dark:hover:bg-muted/30 sm:mb-0">
      <div className="mb-3 flex items-center justify-between gap-2 px-4 sm:px-0">
        <h3 className="text-[15px] sm:text-base font-bold leading-snug text-foreground">
          {title}
        </h3>
        <span className="text-[11px] font-semibold text-muted-foreground/50 sm:hidden">
          Swipe →
        </span>
      </div>

      <div className="relative group/carousel mb-2">
        {/* Left Arrow Button */}
        {arrows.left && (
          <button
            onClick={() => scroll("left")}
            className="hidden sm:flex items-center justify-center absolute left-2 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-background/90 border border-border/80 text-foreground shadow-md opacity-0 group-hover/carousel:opacity-100 transition-opacity hover:bg-background"
            aria-label="Scroll Left"
          >
            <ChevronLeft size={16} />
          </button>
        )}

        {/* Scrollable Container */}
        <div
          ref={scrollRef}
          className="flex items-stretch gap-2.5 overflow-x-auto pb-2 snap-x snap-mandatory px-4 scroll-pl-4 sm:px-0 sm:scroll-pl-0 scrollbar-hide"
          style={{ scrollbarWidth: "none", WebkitOverflowScrolling: "touch" }}
        >
          {relatedPages.slice(0, 10).map((related) => (
            <RelatedTopicCard
              key={String(related._id)}
              related={related}
              onPreview={setPreviewEntity}
            />
          ))}
        </div>

        {/* Right Arrow Button */}
        {arrows.right && (
          <button
            onClick={() => scroll("right")}
            className="hidden sm:flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-background/90 border border-border/80 text-foreground shadow-md opacity-0 group-hover/carousel:opacity-100 transition-opacity hover:bg-background"
            aria-label="Scroll Right"
          >
            <ChevronRight size={16} />
          </button>
        )}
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

// A reusable Infinite Feed Stream Component
export default function InfiniteFeedStream({ 
  initialItems = [], 
  type = null, 
  externalId = null, 
  tag = null, 
  userId = null,
  docType = null,
  communityId = null,
  topicPageId = null,
  sort = '',
  q = null,
  endpoint = "/api/feed",
  cacheScope = "",
  emptyMessage = null,
  relatedPages = EMPTY_RELATED, 
  initialNextCursor = null,
  currentContextId = null
}) {
  // Use session cache hook for feed management
  const { 
    items, 
    relatedTail,
    loading: loadingMore,
    error,
    retry,
    hasMore, 
    sentinelRef
  } = useFeedCache({
    type: type || '',
    externalId: externalId ? String(externalId) : '',
    tag: tag || '',
    userId: userId || '',
    docType: docType || '',
    communityId: communityId ? String(communityId) : '',
    topicPageId: topicPageId ? String(topicPageId) : '',
    sort: sort || '',
    q: q || '',
    endpoint,
    cacheScope: [
      cacheScope,
      topicPageId ? `topic:${topicPageId}:staged-v1` : "",
      sort ? `sort:${sort}` : "",
    ].filter(Boolean).join(":"),
    limit: 8,
    initialItems,
    initialNextCursor,
    rootMargin: '500px' // Pre-fetch next page before reaching bottom without over-fetching
  });

  const { status: authStatus } = useSession();
  const isGlobalFeed = type === "global" || !type;
  const followSignalsRef = useRef(cachedFollowSignals);

  useEffect(() => {
    if (!isGlobalFeed) return;
    if (authStatus === "unauthenticated") {
      cachedFollowSignals = null;
      followSignalsRef.current = null;
      return;
    }
    if (authStatus !== "authenticated") return;
    let active = true;
    loadFollowSignals().then((signals) => {
      if (active) followSignalsRef.current = signals;
    });
    return () => {
      active = false;
    };
  }, [isGlobalFeed, authStatus]);

  // Keep a stable, layout-frozen copy of all displayed feed items with hydration-safe initial items
  const [stableItems, setStableItems] = useState(() => {
    if (initialItems && initialItems.length > 0) {
      // No warm ordering here: localStorage differs server vs client → hydration mismatch.
      return buildContextFeed(initialItems, FEED_LAYOUT, Boolean(communityId || topicPageId));
    }
    return [];
  });

  const processedIdsRef = useRef(new Set(initialItems ? initialItems.map(item => item._id || item.id) : []));
  // Running count of content slots (excluding ad markers) so batches continue the cadence.
  const slotCountRef = useRef(null);
  if (slotCountRef.current === null) {
    slotCountRef.current = stableItems.filter((it) => !it.isAdMarker).length;
  }

  useEffect(() => {
    if (items.length === 0) {
      setStableItems([]);
      processedIdsRef.current.clear();
      slotCountRef.current = 0;
      return;
    }

    // Capture ONLY raw items that have not been compiled into stable layout yet
    const newRawItems = items.filter(item => !processedIdsRef.current.has(item._id || item.id));
    if (newRawItems.length === 0) return;

    newRawItems.forEach(item => processedIdsRef.current.add(item._id || item.id));

    const shares = isGlobalFeed ? getAffinityShares() : null;
    const followSignals = isGlobalFeed ? followSignalsRef.current : null;
    const ordered =
      shares || followSignals
        ? applyWarmOrder(newRawItems, shares, 0.15, followSignals)
        : newRawItems;
    const batch = buildContextFeed(
      ordered,
      { ...FEED_LAYOUT, slotOffset: slotCountRef.current },
      Boolean(communityId || topicPageId)
    );
    slotCountRef.current += batch.filter((it) => !it.isAdMarker).length;

    // Append-only: rendered rows never move, so the scroll position never jumps.
    setStableItems(prev => [...prev, ...batch]);
  }, [items, isGlobalFeed, communityId, topicPageId]);

  // Listen for instant / optimistic client-side post creation events
  useEffect(() => {
    const handleNewPost = (e) => {
      const newPost = e.detail;
      if (!newPost || !newPost._id) return;
      if (communityId && String(newPost.communityId || "") !== String(communityId)) return;
      if (topicPageId && String(newPost.topicPageId || "") !== String(topicPageId)) return;
      if (processedIdsRef.current.has(newPost._id)) return;
      processedIdsRef.current.add(newPost._id);

      const formattedPost = {
        ...newPost,
        docType: "post",
        likeCount: 0,
        commentCount: 0,
        createdAt: newPost.createdAt || new Date().toISOString(),
      };

      setStableItems(prev => [formattedPost, ...prev]);
    };

    const handlePostConfirmed = (e) => {
      const { tempId, realPost } = e.detail || {};
      if (!tempId || !realPost?._id) return;
      processedIdsRef.current.delete(tempId);
      processedIdsRef.current.add(realPost._id);
      setStableItems((prev) =>
        prev.map((item) =>
          (item._id || item.id) === tempId
            ? {
                ...item,
                ...realPost,
                _id: realPost._id,
                id: realPost._id,
                isOptimistic: false,
              }
            : item
        )
      );
    };

    const handlePostFailed = (e) => {
      const { tempId } = e.detail || {};
      if (!tempId) return;
      processedIdsRef.current.delete(tempId);
      setStableItems((prev) => prev.filter((item) => (item._id || item.id) !== tempId));
    };

    const handlePostUpdated = (e) => {
      const { postId, updatedPost } = e.detail || {};
      if (!postId || !updatedPost) return;
      const updatedPostId = String(postId);
      setStableItems((prev) =>
        prev.flatMap((item) => {
          if (String(item._id || item.id) !== updatedPostId) return [item];
          if (communityId && String(updatedPost.communityId || "") !== String(communityId)) {
            return [];
          }
          if (topicPageId && String(updatedPost.topicPageId || "") !== String(topicPageId)) {
            return [];
          }
          return [{
            ...item,
            ...updatedPost,
            _id: updatedPostId,
            id: updatedPostId,
            docType: "post",
          }];
        })
      );
    };

    window.addEventListener("spinpapa:postCreated", handleNewPost);
    window.addEventListener("spinpapa:postConfirmed", handlePostConfirmed);
    window.addEventListener("spinpapa:postFailed", handlePostFailed);
    window.addEventListener("spinpapa:postUpdated", handlePostUpdated);
    return () => {
      window.removeEventListener("spinpapa:postCreated", handleNewPost);
      window.removeEventListener("spinpapa:postConfirmed", handlePostConfirmed);
      window.removeEventListener("spinpapa:postFailed", handlePostFailed);
      window.removeEventListener("spinpapa:postUpdated", handlePostUpdated);
    };
  }, [communityId, topicPageId]);

  const renderItem = useCallback((item, index) => {
    const showRecommendations = index === 2 && relatedPages.length > 0;
    const previousContentItem = stableItems
      .slice(0, index)
      .reverse()
      .find((feedItem) => !feedItem.isAdMarker);
    const showCommunityHeading =
      item._feedStage === "community" &&
      previousContentItem?._feedStage !== "community";
    const showRelatedHeading =
      item._feedStage === "related" &&
      previousContentItem?._feedStage !== "related";

    if (item.isAdMarker) {
      return <AdsUnit slot="4694567949" />;
    }

    return (
      <>
        {showCommunityHeading && (
          <div className="mb-3 rounded-xl border border-border/60 bg-muted/40 px-4 py-3">
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              More from {item._feedStageLabel || "the linked Community"}
            </p>
          </div>
        )}
        {showRelatedHeading && (
          <div className="mb-3 rounded-xl border border-border/60 bg-muted/40 px-4 py-3">
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Related across Spinpapa
            </p>
          </div>
        )}
        {showRecommendations && (
          <RelatedTopicCarousel title="Recommended for You" relatedPages={relatedPages} />
        )}

        {item.docType === "post" ? (
          <PostCard
            post={item}
            currentContextId={currentContextId}
            currentTopicPageId={topicPageId}
            currentCommunityId={communityId}
          />
        ) : item.docType === "wheel" ? (
          <WheelFeedCard wheel={item} currentCommunityId={communityId} />
        ) : item.docType === "list" ? (
          <ListShelf list={item} currentCommunityId={communityId} />
        ) : item.docType === "topic" ? (
          <TopicFeedCard topic={item} />
        ) : null}
      </>
    );
  }, [relatedPages, currentContextId, topicPageId, communityId, stableItems]);

  if (!items || items.length === 0) {
    if (error && !loadingMore) {
      return (
        <div className="rounded-xl border border-border bg-muted/30 p-12 text-center text-muted-foreground mt-4">
          <p className="text-sm font-medium text-foreground">Couldn&apos;t load this feed.</p>
          <button
            type="button"
            onClick={retry}
            className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-border bg-card text-xs font-bold text-foreground hover:bg-muted transition"
          >
            <RotateCw size={13} /> Tap to retry
          </button>
        </div>
      );
    }

    return (
      <div className="w-full">
        {/* Soft hint with the Carousel if feed is empty */}
        {relatedPages.length > 0 && (
          <RelatedTopicCarousel title="You Might Also Like" relatedPages={relatedPages} />
        )}

        <div className="rounded-xl border border-border bg-muted/30 p-12 text-center text-muted-foreground mt-4">
          <Activity className="mx-auto h-10 w-10 text-muted-foreground mb-3 opacity-50" />
          <p className="text-lg font-medium text-foreground">It&apos;s quiet... too quiet.</p>
          <p className="text-sm mt-2 max-w-sm mx-auto">
            {emptyMessage
              ? emptyMessage
              : communityId
              ? "No community activity has been linked yet."
              : docType === 'wheel'
              ? "No wheels found here yet. Explore or create your first spin wheel to get started!"
              : "No discussions yet. Have a topic decision or poll? Create a post to get started!"
            }
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col border-border">
      <VirtualizedFeed
        items={stableItems}
        renderItem={renderItem}
        overscan={2}
        rootMargin="500px"
        minHeight={420}
      />

      {relatedTail?.items?.length > 0 && (
        <section className="mt-3" aria-label={relatedTail.label || "Related across Spinpapa"}>
          <div className="mb-3 rounded-xl border border-border/60 bg-muted/40 px-4 py-3">
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              {relatedTail.label || "Related across Spinpapa"}
            </p>
          </div>
          <div className="flex flex-col">
            {relatedTail.items.map((topic) => (
              <TopicFeedCard key={topic._id || topic.id} topic={topic} />
            ))}
          </div>
        </section>
      )}

      {/* Loading States & Sentinel */}
      {error && !loadingMore ? (
        <div className="flex flex-col items-center gap-2 p-8 min-h-[100px] text-muted-foreground">
          <span className="text-xs font-medium">Couldn&apos;t load more right now.</span>
          <button
            type="button"
            onClick={retry}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-border bg-card text-xs font-bold text-foreground hover:bg-muted transition"
          >
            <RotateCw size={13} /> Tap to retry
          </button>
        </div>
      ) : (hasMore || loadingMore) && (
        <div ref={sentinelRef} className="flex justify-center p-8 min-h-[100px]">
          {loadingMore && (
            <div className="flex flex-col items-center gap-2 text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin" />
              <span className="text-xs font-medium">Brewing more content...</span>
            </div>
          )}
        </div>
      )}

      {!hasMore && !error && items.length > 0 && (
        <div className="text-center py-12 px-4 border-t border-dashed border-border mt-4">
          <p className="text-muted-foreground/60 text-xs font-medium italic">
            You&apos;ve reached the end of this feed.
          </p>
        </div>
      )}
    </div>
  );
}
