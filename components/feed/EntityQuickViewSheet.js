"use client";

import React, { useEffect, useRef, useState } from "react";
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
        className={`inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-semibold border transition-colors active:scale-95 whitespace-nowrap ${
          userRating
            ? "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
            : "border-border bg-muted/40 text-foreground hover:bg-muted"
        }`}
      >
        <Star
          size={13}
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

export default function EntityQuickViewSheet({ entity, onClose }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const pushedHistoryRef = useRef(false);
  const closedByPopStateRef = useRef(false);
  const dismissingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const type = String(entity?.type || "anime").toLowerCase();
  const slug = entity?.slug || "";
  const fallbackId = entity?.entityId || "";
  const href = entity?.href || (slug ? `/${type}/${slug}` : "#");
  const cacheKey = `${type}:${slug || fallbackId}`;

  const dismiss = () => {
    if (dismissingRef.current) return;
    if (pushedHistoryRef.current && !closedByPopStateRef.current) {
      dismissingRef.current = true;
      window.history.back();
      return;
    }
    onCloseRef.current?.();
  };

  useEffect(() => {
    if (!entity) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    if (!pushedHistoryRef.current) {
      window.history.pushState({ __spinpapaOverlay: "entity-preview" }, "");
      pushedHistoryRef.current = true;
      closedByPopStateRef.current = false;
      dismissingRef.current = false;
    }

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        dismiss();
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
  }, [entity]);

  useEffect(() => {
    if (!entity) return;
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
    if (fallbackId) params.set("id", String(fallbackId));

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
        }
      })
      .catch((err) => {
        if (!cancelled && err.name !== "AbortError") {
          setFetchError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [cacheKey, entity, fallbackId, retryCount, slug, type]);

  if (!entity) return null;

  const meta = TYPE_META[type] || TYPE_META.anime;
  const TypeIcon = meta.Icon;

  const displayTitle = detail?.title || entity.title || "Untitled";
  const displayCover = detail?.cover || entity.image || null;
  const canonicalEntityId = detail?._id || (entity.isTopicPageId ? String(fallbackId) : null);
  const resolvedSlug = detail?.slug || slug;

  const subInfoParts = [
    detail?.details?.releaseYear ? String(detail.details.releaseYear) : null,
    detail?.details?.studioOrDirector || null,
    detail?.details?.episodes ? `${detail.details.episodes} eps` : null,
    detail?.details?.runtime ? `${detail.details.runtime}m` : null,
    detail?.details?.platform || null,
  ].filter(Boolean);

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px] animate-in fade-in duration-150"
      onClick={dismiss}
      role="dialog"
      aria-modal="true"
      aria-label={displayTitle}
    >
      <div
        className="w-full sm:max-w-lg bg-card border-t sm:border border-border rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[85dvh] flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile drag handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1 rounded-full bg-muted-foreground/25" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 pt-2 sm:pt-4 pb-2 border-b border-border/50 shrink-0">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary">
            <TypeIcon size={14} />
            <span>{meta.label}</span>
            {entity.badgeText && (
              <span className="ml-1 px-1.5 py-0.5 rounded bg-muted text-foreground text-[10px] font-black">
                {entity.badgeText}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={dismiss}
            aria-label="Close preview"
            className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center rounded-full hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="overflow-y-auto overscroll-contain px-4 sm:px-5 py-4 space-y-4">
          <div className="flex gap-3.5 sm:gap-4 items-start">
            <div className="relative shrink-0 w-24 sm:w-28 aspect-[2/3] rounded-xl overflow-hidden bg-muted border border-border/60 shadow-xs">
              {displayCover ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={displayCover}
                  alt={displayTitle}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-muted-foreground">
                  <Sparkles className="w-6 h-6" />
                </div>
              )}

              {detail?.avgScore != null && (
                <div className="absolute top-1.5 left-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/80 backdrop-blur-md text-white text-[11px] font-bold">
                  <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                  <span>{detail.avgScore.toFixed(1)}</span>
                </div>
              )}
            </div>

            <div className="flex-1 min-w-0">
              <h3 className="text-base sm:text-lg font-extrabold text-foreground leading-snug">
                {displayTitle}
              </h3>

              {(subInfoParts.length > 0 || detail?.worthItPct != null || detail?.wheelsCount > 0) && (
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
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

              {loading && !detail ? (
                <div className="mt-3 space-y-2">
                  <div className="h-3 w-full rounded bg-muted animate-pulse" />
                  <div className="h-3 w-5/6 rounded bg-muted animate-pulse" />
                  <div className="h-3 w-2/3 rounded bg-muted animate-pulse" />
                </div>
              ) : fetchError && !detail ? (
                <div className="mt-2.5 flex items-center gap-2 text-xs text-muted-foreground">
                  <span>Couldn&apos;t load preview details.</span>
                  <button
                    type="button"
                    onClick={() => setRetryCount((n) => n + 1)}
                    className="font-semibold text-primary hover:underline"
                  >
                    Retry
                  </button>
                </div>
              ) : detail?.description ? (
                <p className="mt-2.5 text-xs sm:text-sm text-foreground/85 leading-relaxed line-clamp-5">
                  {detail.description}
                </p>
              ) : (
                <p className="mt-2.5 text-xs text-muted-foreground">
                  Open the full hub to view discussions, wheels, and community ratings.
                </p>
              )}

              {detail?.community?.slug && (
                <div className="mt-2.5">
                  <Link
                    href={`/communities/${detail.community.slug}`}
                    className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/10 border border-indigo-500/25 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/15 transition"
                  >
                    <Users className="w-3 h-3 shrink-0" />
                    <span>Part of {detail.community.name} Community</span>
                    {detail.extraCommunityCount > 0 && (
                      <span className="opacity-75">+{detail.extraCommunityCount}</span>
                    )}
                  </Link>
                </div>
              )}

              {detail?.tags?.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {detail.tags.slice(0, 4).map((tag) => (
                    <span
                      key={tag}
                      className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-muted/60 text-muted-foreground capitalize"
                    >
                      #{String(tag).replace(/-/g, " ")}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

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

        {/* Sticky Footer CTA */}
        <div className="px-4 sm:px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4 border-t border-border/50 bg-card shrink-0">
          <Link
            href={href}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-full bg-primary text-primary-foreground font-bold text-sm py-2.5 px-4 hover:opacity-95 transition"
          >
            <span>Open Full Hub</span>
            <ArrowUpRight size={16} />
          </Link>
        </div>
      </div>
    </div>
  );
}
