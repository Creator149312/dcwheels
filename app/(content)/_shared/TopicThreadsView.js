"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import { useLoginPrompt } from "@app/LoginPromptProvider";
import { useEntityTracking } from "@components/EntityTrackingProvider";
import TrackQuickButton from "@components/TrackQuickButton";
import AddToListButton from "@components/AddToListButton";
import InfiniteFeedStream from "@components/feed/InfiniteFeedStream";
import CreatePostTeaser from "@components/CreatePostTeaser";
import toast from "react-hot-toast";
import {
  MoreHorizontal,
  Star,
  ThumbsUp,
  Disc3,
  Layers,
  Share2,
  Film,
  Tv,
  Gamepad2,
  User as UserIcon,
  ChevronDown,
  ChevronUp,
  Check,
  Filter,
  X,
} from "lucide-react";

const QuickRateModal = dynamic(() => import("@components/QuickRateModal"), {
  ssr: false,
});

const TYPE_ICONS = {
  anime: Tv,
  movie: Film,
  game: Gamepad2,
  character: UserIcon,
};

const DONE_LABELS = {
  movie: "Watched",
  tv: "Watched",
  anime: "Watched",
  game: "Played",
  character: "Favourite",
};

const DOC_FILTERS = [
  { key: "post,wheel,list", label: "All activity" },
  { key: "post", label: "Posts only" },
  { key: "wheel", label: "Wheels only" },
  { key: "list", label: "Lists only" },
];

function cleanDescription(text = "") {
  if (!text) return "";
  return String(text)
    .replace(/<[^>]*>/g, " ")
    .replace(/\[Written by [^\]]+\]/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function TopicPageHeader({ topic, communitySlot = null }) {
  const { status: authStatus } = useSession();
  const openLoginPrompt = useLoginPrompt();
  const ctx = useEntityTracking();
  const userRating = ctx?.userRating;
  const setUserRating = ctx?.setUserRating;

  const [expanded, setExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [openRate, setOpenRate] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    function handleOutside(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const type = String(topic.type || "anime").toLowerCase();
  const Icon = TYPE_ICONS[type] || Tv;
  const entityId = String(topic._id || topic.id || "");
  const description = cleanDescription(topic.description);
  const isExpandable = description.length > 160;

  const subInfoParts = [
    topic.releaseYear ? String(topic.releaseYear) : null,
    topic.studioOrDirector || null,
    topic.episodes ? `${topic.episodes} eps` : null,
    topic.runtime ? `${topic.runtime}m` : null,
  ].filter(Boolean);

  const avgScore =
    typeof topic.rating === "number" && topic.rating > 0
      ? topic.rating.toFixed(1)
      : null;

  const worthItPct =
    typeof topic.worthItPct === "number" ? topic.worthItPct : null;

  const createQuery = new URLSearchParams({
    cr_type: type,
    cr_id: String(topic.relatedId || entityId),
    cr_topic_page_id: entityId,
    cr_slug: topic.slug || "",
    cr_title: (topic.title || "").slice(0, 100),
  }).toString();

  const handleCopyLink = async () => {
    setMenuOpen(false);
    try {
      const url = `${window.location.origin}/${type}/${topic.slug}`;
      await navigator.clipboard.writeText(url);
      toast.success("Link copied");
    } catch {
      toast.error("Unable to copy link");
    }
  };

  const handleOpenRate = () => {
    setMenuOpen(false);
    if (authStatus === "unauthenticated") {
      openLoginPrompt?.("Log in to rate this title");
      return;
    }
    setOpenRate(true);
  };

  return (
    <header className="pb-4">
      <div className="flex items-start justify-between gap-3">
        {/* Left: Compact Poster/Avatar + H1 Title + Subtitle */}
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="relative h-20 w-14 shrink-0 rounded-xl overflow-hidden bg-muted border border-border/60 shadow-2xs flex items-center justify-center sm:w-16 sm:h-16">
            {topic.cover ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={topic.cover}
                alt={topic.title}
                fetchPriority="high"
                className="h-full w-full object-cover"
              />
            ) : (
              <Icon size={20} className="text-primary" />
            )}
          </div>

          <div className="min-w-0 pt-0.5">
            <h1 className="text-base sm:text-lg font-extrabold text-foreground leading-snug">
              {topic.title}
            </h1>

            {/* Compact subtitle row (Year, Studio, Rating, Worth It) */}
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
              <span className="uppercase font-bold tracking-wider text-[10px] text-primary bg-primary/10 px-1.5 py-0.5 rounded">
                {type}
              </span>
              {subInfoParts.map((part) => (
                <span key={part} className="truncate max-w-[150px]">
                  • {part}
                </span>
              ))}
              {avgScore && (
                <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                  • <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                  {avgScore}
                </span>
              )}
              {worthItPct !== null && (
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                  • <ThumbsUp className="w-3 h-3" />
                  {worthItPct}% Worth It
                </span>
              )}
            </div>

            {communitySlot && <div className="mt-1.5">{communitySlot}</div>}
          </div>
        </div>

        {/* Right: Primary Status Action + (...) Menu */}
        <div className="flex items-center gap-2 shrink-0 pt-0.5">
          <TrackQuickButton
            type={type}
            entityId={entityId}
            name={topic.title}
            slug={topic.slug}
            image={topic.cover || ""}
            size="compact"
          />

          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Topic actions"
              aria-expanded={menuOpen}
              className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <MoreHorizontal size={18} />
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-full mt-2 z-50 w-56 rounded-2xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl animate-in fade-in slide-in-from-top-1 duration-150">
                <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Actions
                </div>

                {type !== "character" && (
                  <button
                    type="button"
                    onClick={handleOpenRate}
                    className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-semibold hover:bg-muted transition-colors text-left"
                  >
                    <Star
                      size={15}
                      className={
                        userRating
                          ? "text-amber-400 fill-amber-400"
                          : "text-amber-500"
                      }
                    />
                    <span>
                      {userRating ? `Rated ${userRating}/5 (Update)` : `Rate ${topic.title}`}
                    </span>
                  </button>
                )}

                <div className="px-1 py-1">
                  <AddToListButton
                    type={type}
                    entityId={entityId}
                    name={topic.title}
                    slug={topic.slug}
                    image={topic.cover || ""}
                    size="compact"
                  />
                </div>

                <div className="my-1.5 border-t border-border/60" />

                <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Create
                </div>
                <Link
                  href={`/wheels/create?${createQuery}`}
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-semibold hover:bg-muted transition-colors"
                >
                  <Disc3 size={15} className="text-muted-foreground" />
                  <span>Create Wheel</span>
                </Link>
                <Link
                  href={`/lists/create?${createQuery}`}
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-semibold hover:bg-muted transition-colors"
                >
                  <Layers size={15} className="text-emerald-500" />
                  <span>Create List</span>
                </Link>

                <div className="my-1.5 border-t border-border/60" />
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium hover:bg-muted transition-colors text-left"
                >
                  <Share2 size={14} className="text-muted-foreground" />
                  <span>Copy link</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Expandable SEO-friendly Synopsis */}
      {description && (
        <div className="mt-3">
          <p
            onClick={isExpandable ? () => setExpanded((v) => !v) : undefined}
            className={`text-[15px] leading-[1.4] text-muted-foreground ${
              expanded ? "" : "line-clamp-2"
            } ${isExpandable ? "cursor-pointer" : ""}`}
          >
            {description}
          </p>
          {isExpandable && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="mt-1 inline-flex items-center gap-0.5 text-[13px] font-semibold text-foreground/80 hover:text-foreground"
            >
              <span>{expanded ? "Show less" : "More"}</span>
              {expanded ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>
      )}

      {openRate && (
        <QuickRateModal
          open={openRate}
          onOpenChange={setOpenRate}
          name={topic.title}
          doneLabel={DONE_LABELS[type] || "Watched"}
          topicPageId={entityId}
          onRated={(score) => setUserRating?.(score)}
        />
      )}
    </header>
  );
}

export function TopicFeedShell({
  type,
  relatedId,
  topicPageId,
  tag,
  displayTitle,
  slug,
  cover,
  initialFeed = [],
  initialCursor = null,
  relatedPages = [],
}) {
  const [sortTab, setSortTab] = useState("top"); // "top" | "recent"
  const [docFilter, setDocFilter] = useState("post,wheel,list");

  const activeFilterLabel =
    docFilter !== "post,wheel,list"
      ? DOC_FILTERS.find((f) => f.key === docFilter)?.label
      : null;

  return (
    <div className="rounded-t-2xl sm:rounded-2xl border border-border/70 bg-card/30 overflow-hidden">
      {/* Threads-style Top / Recent Tabs */}
      <div className="grid grid-cols-2 border-b border-border/70">
        <button
          type="button"
          onClick={() => setSortTab("top")}
          className={`py-3 text-sm font-semibold transition-colors relative ${
            sortTab === "top"
              ? "text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Top
          {sortTab === "top" && (
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-foreground rounded-full" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setSortTab("recent")}
          className={`py-3 text-sm font-semibold transition-colors relative ${
            sortTab === "recent"
              ? "text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Recent
          {sortTab === "recent" && (
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-foreground rounded-full" />
          )}
        </button>
      </div>

      {/* Inline Quick Composer row ("Post about ...") */}
      <div className="border-b border-border/60">
        <CreatePostTeaser
          flat
          defaultTag={displayTitle}
          contentRef={
            relatedId
              ? {
                  type,
                  topicPageId: String(topicPageId || ""),
                  externalId: String(relatedId),
                  slug,
                  title: displayTitle,
                  image: cover || null,
                }
              : null
          }
        />
      </div>

      {activeFilterLabel && (
        <div className="px-4 pt-3 flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 border border-primary/25 px-3 py-1 text-xs font-semibold text-primary">
            <Filter size={11} />
            <span>Showing: {activeFilterLabel}</span>
            <button
              type="button"
              onClick={() => setDocFilter("post,wheel,list")}
              aria-label="Clear feed filter"
              className="hover:text-destructive"
            >
              <X size={13} />
            </button>
          </span>
        </div>
      )}

      {/* Feed Stream */}
      <div className="w-full">
        <InfiniteFeedStream
          key={`${type}-${topicPageId || relatedId || tag}-${sortTab}-${docFilter}`}
          initialItems={sortTab === "top" && docFilter === "post,wheel,list" ? initialFeed : []}
          initialNextCursor={sortTab === "top" && docFilter === "post,wheel,list" ? initialCursor : null}
          type={type}
          externalId={relatedId}
          topicPageId={topicPageId}
          tag={tag}
          relatedPages={relatedPages}
          currentContextId={relatedId}
          docType={docFilter}
          sort={sortTab === "recent" ? "recent" : ""}
        />
      </div>
    </div>
  );
}
