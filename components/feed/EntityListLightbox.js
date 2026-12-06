"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import { useLoginPrompt } from "@app/LoginPromptProvider";
import {
  X,
  Star,
  ThumbsUp,
  Disc3,
  ArrowUpRight,
  Sparkles,
  Tv,
  Film,
  Gamepad2,
  User,
  Users,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { EntityTrackingProvider, useEntityTracking } from "@components/EntityTrackingProvider";
import TrackQuickButton from "@components/TrackQuickButton";
import AddToListButton from "@components/AddToListButton";

const QuickRateModal = dynamic(() => import("@components/QuickRateModal"), { ssr: false });

const PREVIEW_CACHE_MAX = 100;
const PREVIEW_CACHE_TTL_MS = 5 * 60 * 1000;
const previewCache = new Map();

function getCachedPreview(key) {
  const entry = previewCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    previewCache.delete(key);
    return null;
  }
  return entry.data;
}

function setCachedPreview(key, data) {
  if (previewCache.has(key)) previewCache.delete(key);
  while (previewCache.size >= PREVIEW_CACHE_MAX) {
    const oldestKey = previewCache.keys().next().value;
    if (oldestKey === undefined) break;
    previewCache.delete(oldestKey);
  }
  previewCache.set(key, { data, expiresAt: Date.now() + PREVIEW_CACHE_TTL_MS });
}

const TYPE_META = {
  anime: { label: "Anime", Icon: Tv },
  movie: { label: "Movie", Icon: Film },
  game: { label: "Game", Icon: Gamepad2 },
  character: { label: "Character", Icon: User },
};

const DONE_LABELS = {
  movie: "Watched",
  tv: "Watched",
  anime: "Watched",
  game: "Played",
  character: "Favourite",
};

function PreviewRateButton({ type, topicPageId, name }) {
  const { status: authStatus } = useSession();
  const openLoginPrompt = useLoginPrompt();
  const ctx = useEntityTracking();
  const userRating = ctx?.userRating;
  const setUserRating = ctx?.setUserRating;
  const [openRate, setOpenRate] = useState(false);

  if (type === "character") return null;

  const handleClick = () => {
    if (authStatus === "unauthenticated") {
      openLoginPrompt?.("Log in to rate this title");
      return;
    }
    setOpenRate(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all active:scale-95 whitespace-nowrap ${
          userRating
            ? "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
            : "border-border bg-muted/40 text-foreground hover:bg-muted"
        }`}
      >
        <Star
          size={14}
          className={userRating ? "text-amber-400 fill-amber-400" : "text-amber-500/80"}
        />
        <span>{userRating ? `${userRating}/5` : "Rate"}</span>
      </button>

      {openRate && (
        <QuickRateModal
          open={openRate}
          onOpenChange={setOpenRate}
          name={name}
          doneLabel={DONE_LABELS[type] || "Watched"}
          topicPageId={topicPageId}
          onRated={(score) => setUserRating?.(score)}
        />
      )}
    </>
  );
}

function getItemData(item) {
  if (!item) return null;
  const isEntity = item.type === "entity";
  const type = String(item.entityType || item.type || "anime").toLowerCase();
  const title = (isEntity ? item.name : item.word) || item.name || item.word || "Untitled";
  const image = item.image || (item.wordData?.startsWith("http") || item.wordData?.startsWith("data:") ? item.wordData : null);
  const slug = item.slug || "";
  const entityId = item.entityId || item.id || item._id || "";
  const href = isEntity && type && slug ? `/${type}/${slug}` : item.href || (slug ? `/${type}/${slug}` : "#");

  return {
    raw: item,
    isEntity,
    type,
    title,
    image,
    slug,
    entityId: String(entityId),
    href,
    badgeText: item.tier ? `Tier ${item.tier}` : item.rank ? `#${item.rank}` : null,
  };
}

export default function EntityListLightbox({
  items = [],
  initialIndex = 0,
  onIndexChange,
  onClose,
}) {
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, Math.min(initialIndex, Math.max(items.length - 1, 0))));
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const pushedHistoryRef = useRef(false);
  const closedByPopStateRef = useRef(false);
  const dismissingRef = useRef(false);
  const touchStartXRef = useRef(null);
  const didSwipeRef = useRef(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onIndexChangeRef = useRef(onIndexChange);
  onIndexChangeRef.current = onIndexChange;

  const totalItems = items.length;
  const currentItemData = getItemData(items[activeIndex]);

  const dismiss = useCallback(() => {
    if (dismissingRef.current) return;
    if (pushedHistoryRef.current && !closedByPopStateRef.current) {
      dismissingRef.current = true;
      window.history.back();
      return;
    }
    onCloseRef.current?.();
  }, []);

  const navigateItem = useCallback((direction) => {
    setActiveIndex((prev) => {
      const next = prev + direction;
      if (next < 0 || next >= totalItems) return prev;
      onIndexChangeRef.current?.(next);
      return next;
    });
  }, [totalItems]);

  const navigateItemRef = useRef(navigateItem);
  navigateItemRef.current = navigateItem;

  // History & Body Scroll Lock
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    if (!pushedHistoryRef.current) {
      window.history.pushState({ __spinpapaOverlay: "entity-lightbox" }, "");
      pushedHistoryRef.current = true;
      closedByPopStateRef.current = false;
      dismissingRef.current = false;
    }

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        dismiss();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        navigateItemRef.current(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        navigateItemRef.current(-1);
      }
    };

    const handlePopState = () => {
      if (pushedHistoryRef.current) {
        closedByPopStateRef.current = true;
        pushedHistoryRef.current = false;
        dismissingRef.current = false;
        onCloseRef.current?.();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("popstate", handlePopState);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [dismiss]);

  // Fetch Entity Preview Details for Active Item
  useEffect(() => {
    if (!currentItemData) return;

    const { type, slug, entityId, isEntity } = currentItemData;

    // For non-entity / plain words, no remote topicPage lookup needed
    if (!isEntity && !slug && !entityId) {
      setDetail(null);
      setLoading(false);
      setFetchError(false);
      return;
    }

    const cacheKey = `${type}:${slug || entityId}`;
    const cached = getCachedPreview(cacheKey);
    if (cached) {
      setDetail(cached);
      setFetchError(false);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;
    setLoading(true);
    setFetchError(false);

    const params = new URLSearchParams();
    if (type) params.set("type", type);
    if (slug) params.set("slug", slug);
    if (entityId) params.set("id", String(entityId));

    fetch(`/api/topicpage/preview?${params.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Preview request failed (${res.status})`);
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        if (data?.entity) {
          setCachedPreview(cacheKey, data.entity);
          setDetail(data.entity);
        } else {
          setDetail(null);
        }
      })
      .catch((err) => {
        if (!cancelled && err.name !== "AbortError") {
          setFetchError(true);
          setDetail(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [currentItemData, retryCount]);

  if (!currentItemData) return null;

  const { type, title, image, href, badgeText } = currentItemData;
  const meta = TYPE_META[type] || TYPE_META.anime;
  const TypeIcon = meta.Icon;

  const displayTitle = detail?.title || title || "Untitled";
  const displayCover = detail?.cover || image || null;
  const canonicalEntityId = detail?._id || currentItemData.entityId || null;
  const resolvedSlug = detail?.slug || currentItemData.slug || "";

  const subInfoParts = [
    detail?.details?.releaseYear ? String(detail.details.releaseYear) : null,
    detail?.details?.studioOrDirector || null,
    detail?.details?.episodes ? `${detail.details.episodes} eps` : null,
    detail?.details?.runtime ? `${detail.details.runtime}m` : null,
    detail?.details?.platform || null,
  ].filter(Boolean);

  return (
    <div
      className="fixed inset-0 z-[110] bg-black/95 flex flex-col md:flex-row h-[100dvh] w-screen animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label={displayTitle}
    >
      {/* ── Left / Main Stage: High-Res Poster + Navigation ── */}
      <div
        className="relative flex-1 flex items-center justify-center min-w-0 min-h-0 p-3 sm:p-6"
        onClick={() => {
          if (didSwipeRef.current) {
            didSwipeRef.current = false;
            return;
          }
          dismiss();
        }}
        onTouchStart={(event) => {
          touchStartXRef.current = event.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(event) => {
          const startX = touchStartXRef.current;
          const endX = event.changedTouches[0]?.clientX;
          touchStartXRef.current = null;
          if (startX == null || endX == null || totalItems < 2) return;
          const deltaX = startX - endX;
          if (Math.abs(deltaX) < 48) return;
          didSwipeRef.current = true;
          window.setTimeout(() => {
            didSwipeRef.current = false;
          }, 300);
          navigateItem(deltaX > 0 ? 1 : -1);
        }}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            dismiss();
          }}
          aria-label="Close viewer"
          className="absolute top-3 right-3 md:top-4 md:left-4 md:right-auto z-20 min-w-[44px] min-h-[44px] rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 flex items-center justify-center transition active:scale-95"
        >
          <X size={20} />
        </button>

        {/* Counter Badge */}
        {totalItems > 1 && (
          <div
            className="absolute left-3 top-3 md:left-auto md:right-4 z-20 rounded-full bg-black/60 px-3 py-1 text-xs font-semibold tabular-nums text-white border border-white/10"
            aria-live="polite"
            aria-label={`Item ${activeIndex + 1} of ${totalItems}`}
          >
            {activeIndex + 1} / {totalItems}
          </div>
        )}

        {/* Left Arrow Button */}
        {totalItems > 1 && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              navigateItem(-1);
            }}
            disabled={activeIndex === 0}
            aria-label="Previous item"
            className="absolute left-3 top-1/2 z-20 hidden md:flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white transition hover:bg-black/80 disabled:pointer-events-none disabled:opacity-0 active:scale-95"
          >
            <ChevronLeft size={24} />
          </button>
        )}

        {/* Right Arrow Button */}
        {totalItems > 1 && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              navigateItem(1);
            }}
            disabled={activeIndex >= totalItems - 1}
            aria-label="Next item"
            className="absolute right-3 top-1/2 z-20 hidden md:flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white transition hover:bg-black/80 disabled:pointer-events-none disabled:opacity-0 active:scale-95"
          >
            <ChevronRight size={24} />
          </button>
        )}

        {/* Main Artwork / Poster */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative max-h-[calc(100dvh-13.5rem)] md:max-h-[90vh] aspect-[2/3] w-auto h-auto rounded-2xl overflow-hidden shadow-2xl border border-white/10 bg-muted/20 flex items-center justify-center"
        >
          {displayCover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={displayCover}
              alt={displayTitle}
              draggable="false"
              className="w-full h-full object-contain select-none"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-muted-foreground text-center">
              <Sparkles className="w-12 h-12 mb-2 text-muted-foreground/40" />
              <span className="text-xl font-black text-white/80">{displayTitle}</span>
            </div>
          )}

          {badgeText && (
            <span className="absolute top-3 left-3 rounded-md border border-black/20 bg-black/80 px-2 py-0.5 text-xs font-black uppercase text-white shadow-md backdrop-blur-md">
              {badgeText}
            </span>
          )}

          {detail?.avgScore != null && (
            <div className="absolute top-3 right-3 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/80 backdrop-blur-md text-white text-xs font-bold border border-white/10">
              <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
              <span>{detail.avgScore.toFixed(1)}</span>
            </div>
          )}
        </div>
      </div>

      {/* ── Desktop Right Sidebar: Entity Metadata & Actions ── */}
      <aside
        className="hidden md:flex w-[380px] lg:w-[420px] shrink-0 bg-card border-l border-border flex-col h-full"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="p-5 border-b border-border/60 shrink-0 space-y-3">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary">
            <TypeIcon size={14} />
            <span>{meta.label}</span>
          </div>

          <h2 className="text-xl font-extrabold text-foreground leading-snug">
            {displayTitle}
          </h2>

          {(subInfoParts.length > 0 || detail?.worthItPct != null || detail?.wheelsCount > 0) && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              {subInfoParts.map((part, idx) => (
                <React.Fragment key={part}>
                  {idx > 0 && <span className="opacity-40">•</span>}
                  <span className="capitalize">{part}</span>
                </React.Fragment>
              ))}
              {detail?.worthItPct != null && (
                <>
                  {subInfoParts.length > 0 && <span className="opacity-40">•</span>}
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                    <ThumbsUp className="w-3 h-3" />
                    {detail.worthItPct}% Worth It
                  </span>
                </>
              )}
              {detail?.wheelsCount > 0 && (
                <>
                  <span className="opacity-40">•</span>
                  <span className="inline-flex items-center gap-1 font-medium">
                    <Disc3 className="w-3 h-3" />
                    {detail.wheelsCount} {detail.wheelsCount === 1 ? "Wheel" : "Wheels"}
                  </span>
                </>
              )}
            </div>
          )}

          {/* Quick Action Bar: [Watched] [Save to List] [Rate] */}
          {canonicalEntityId && (
            <div className="pt-2 border-t border-border/50">
              <EntityTrackingProvider entityId={canonicalEntityId}>
                <div className="flex items-center gap-2 flex-wrap">
                  <TrackQuickButton
                    type={type}
                    entityId={canonicalEntityId}
                    name={displayTitle}
                    slug={resolvedSlug}
                    image={displayCover || ""}
                    size="compact"
                  />
                  <AddToListButton
                    type={type}
                    entityId={canonicalEntityId}
                    name={displayTitle}
                    slug={resolvedSlug}
                    image={displayCover || ""}
                    size="compact"
                    className="!w-auto shrink-0"
                  />
                  <PreviewRateButton
                    type={type}
                    topicPageId={canonicalEntityId}
                    name={displayTitle}
                  />
                </div>
              </EntityTrackingProvider>
            </div>
          )}
        </div>

        {/* Scrollable details: Synopsis, community, tags */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-4">
          {loading && !detail ? (
            <div className="space-y-2">
              <div className="h-3 w-full rounded bg-muted animate-pulse" />
              <div className="h-3 w-5/6 rounded bg-muted animate-pulse" />
              <div className="h-3 w-2/3 rounded bg-muted animate-pulse" />
            </div>
          ) : fetchError && !detail ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>Couldn&apos;t load details.</span>
              <button
                type="button"
                onClick={() => setRetryCount((n) => n + 1)}
                className="font-semibold text-primary hover:underline"
              >
                Retry
              </button>
            </div>
          ) : detail?.description ? (
            <div>
              <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">
                Synopsis
              </h4>
              <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap">
                {detail.description}
              </p>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Explore wheels, discussions, and ratings on the full hub.
            </p>
          )}

          {detail?.community?.slug && (
            <div>
              <Link
                href={`/c/${detail.community.slug}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/10 border border-indigo-500/25 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/15 transition"
              >
                <Users className="w-3.5 h-3.5 shrink-0" />
                <span>Part of {detail.community.name} Community</span>
              </Link>
            </div>
          )}

          {detail?.tags?.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {detail.tags.slice(0, 5).map((tag) => (
                <span
                  key={tag}
                  className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-muted/60 text-muted-foreground capitalize"
                >
                  #{String(tag).replace(/-/g, " ")}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Footer Link */}
        <div className="p-4 border-t border-border/60 bg-card shrink-0">
          <Link
            href={href}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary text-primary-foreground font-bold text-sm py-2.5 px-4 hover:opacity-95 transition active:scale-[0.98]"
          >
            <span>Open Full Hub</span>
            <ArrowUpRight size={16} />
          </Link>
        </div>
      </aside>

      {/* ── Mobile Responsive Bottom Drawer ── */}
      <div
        className="md:hidden shrink-0 border-t border-white/10 bg-black/90 backdrop-blur-md px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] text-white space-y-2.5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="font-extrabold text-sm sm:text-base text-white truncate">
              {displayTitle}
            </h3>
            <div className="flex items-center gap-2 text-[11px] text-white/70">
              <span className="uppercase font-bold text-primary">{type}</span>
              {detail?.avgScore != null && (
                <>
                  <span>•</span>
                  <span className="flex items-center gap-0.5 text-amber-400 font-bold">
                    <Star size={11} className="fill-amber-400" />
                    {detail.avgScore.toFixed(1)}
                  </span>
                </>
              )}
              {detail?.worthItPct != null && (
                <>
                  <span>•</span>
                  <span className="text-emerald-400 font-semibold">{detail.worthItPct}% Worth It</span>
                </>
              )}
            </div>
          </div>

          <Link
            href={href}
            className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/20 transition shrink-0"
          >
            <span>Hub</span>
            <ArrowUpRight size={13} />
          </Link>
        </div>

        {/* Mobile Quick Action Buttons */}
        {canonicalEntityId && (
          <EntityTrackingProvider entityId={canonicalEntityId}>
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1">
              <TrackQuickButton
                type={type}
                entityId={canonicalEntityId}
                name={displayTitle}
                slug={resolvedSlug}
                image={displayCover || ""}
                size="compact"
              />
              <AddToListButton
                type={type}
                entityId={canonicalEntityId}
                name={displayTitle}
                slug={resolvedSlug}
                image={displayCover || ""}
                size="compact"
                className="!w-auto shrink-0"
              />
              <PreviewRateButton
                type={type}
                topicPageId={canonicalEntityId}
                name={displayTitle}
              />
            </div>
          </EntityTrackingProvider>
        )}
      </div>
    </div>
  );
}
