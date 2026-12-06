"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import {
  Users,
  MoreHorizontal,
  Disc3,
  Layers,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Check,
  Share2,
  Filter,
  X,
  Film,
  Tv,
  Gamepad2,
  User as UserIcon,
  Search,
} from "lucide-react";
import toast from "react-hot-toast";
import FollowButton from "@components/FollowButton";
import CreatePostTeaser from "@components/CreatePostTeaser";
import InfiniteFeedStream from "@components/feed/InfiniteFeedStream";

const CATEGORY_LABELS = {
  anime: "Anime",
  movie: "Movies",
  game: "Games",
  character: "Characters",
};

const TYPE_ICONS = {
  anime: Tv,
  movie: Film,
  game: Gamepad2,
  character: UserIcon,
};

const DOC_FILTERS = [
  { key: "post,wheel,list", label: "All activity" },
  { key: "post", label: "Posts only" },
  { key: "wheel", label: "Wheels only" },
  { key: "list", label: "Lists only" },
];

function formatFollowerCount(count) {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(count);
}

function SubjectCarousel({ subjects = [] }) {
  const scrollRef = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [arrows, setArrows] = useState({ left: false, right: false });

  const updateArrows = () => {
    const el = scrollRef.current;
    if (!el) return;
    setArrows({
      left: el.scrollLeft > 8,
      right: el.scrollLeft < el.scrollWidth - el.clientWidth - 8,
    });
  };

  useEffect(() => {
    if (!expanded) return;
    updateArrows();
    const timer = setTimeout(updateArrows, 120);
    window.addEventListener("resize", updateArrows);
    const el = scrollRef.current;
    el?.addEventListener("scroll", updateArrows, { passive: true });
    return () => {
      window.removeEventListener("resize", updateArrows);
      el?.removeEventListener("scroll", updateArrows);
      clearTimeout(timer);
    };
  }, [subjects, expanded]);

  const scroll = (dir) => {
    if (!scrollRef.current) return;
    const amount = scrollRef.current.clientWidth * 0.72;
    scrollRef.current.scrollBy({
      left: dir === "left" ? -amount : amount,
      behavior: "smooth",
    });
  };

  if (!subjects.length) return null;

  return (
    <section className="pb-3" aria-labelledby="community-subjects-title">
      <button
        type="button"
        id="community-subjects-title"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card/70 px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:border-primary/40 hover:text-foreground transition-colors"
      >
        <span>Browse subjects · {subjects.length}</span>
        <ChevronDown
          size={14}
          className={`transition-transform duration-200 ${expanded ? "rotate-180" : ""}`}
        />
      </button>

      {expanded && (
        <div className="relative group mt-3">
          {arrows.left && (
            <button
              type="button"
              onClick={() => scroll("left")}
              aria-label="Scroll subjects left"
              className="hidden md:flex absolute -left-2.5 top-1/2 -translate-y-1/2 z-10 h-8 w-8 items-center justify-center rounded-full border border-border bg-card/95 text-foreground shadow-md backdrop-blur-xs hover:bg-primary hover:text-primary-foreground transition-colors"
            >
              <ChevronLeft size={16} />
            </button>
          )}

          <div
            ref={scrollRef}
            className="flex gap-2.5 overflow-x-auto pb-1 scroll-smooth snap-x [&::-webkit-scrollbar]:hidden"
            style={{ scrollbarWidth: "none" }}
          >
            {subjects.map((subj) => {
              const Icon = TYPE_ICONS[subj.type] || Tv;
              return (
                <Link
                  key={subj.id}
                  href={subj.path}
                  className="snap-start shrink-0 w-24 sm:w-28 rounded-xl border border-border/60 bg-card/70 hover:bg-card hover:border-primary/40 overflow-hidden transition-all group/card flex flex-col"
                >
                  <div className="relative aspect-[3/4] w-full bg-muted overflow-hidden">
                    {subj.cover ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={subj.cover}
                        alt={subj.title}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover group-hover/card:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-muted-foreground/60">
                        <Icon size={20} />
                      </div>
                    )}
                    <span className="absolute bottom-1.5 left-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white backdrop-blur-xs">
                      {subj.type}
                    </span>
                  </div>
                  <div className="p-2">
                    <p className="text-[11px] font-semibold leading-tight text-foreground line-clamp-2 group-hover/card:text-primary transition-colors">
                      {subj.title}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>

          {arrows.right && (
            <button
              type="button"
              onClick={() => scroll("right")}
              aria-label="Scroll subjects right"
              className="hidden md:flex absolute -right-2.5 top-1/2 -translate-y-1/2 z-10 h-8 w-8 items-center justify-center rounded-full border border-border bg-card/95 text-foreground shadow-md backdrop-blur-xs hover:bg-primary hover:text-primary-foreground transition-colors"
            >
              <ChevronRight size={16} />
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export default function CommunityHubClient({
  community,
  subjects = [],
  initialFollowerCount = 0,
}) {
  const [followerCount, setFollowerCount] = useState(initialFollowerCount);
  const [sortTab, setSortTab] = useState("top"); // "top" | "recent"
  const [docFilter, setDocFilter] = useState("post,wheel,list");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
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

  const handleCopyLink = async () => {
    setMenuOpen(false);
    try {
      const url = `${window.location.origin}/c/${community.slug}`;
      await navigator.clipboard.writeText(url);
      toast.success("Community link copied");
    } catch {
      toast.error("Unable to copy link");
    }
  };

  const activeFilterLabel =
    docFilter !== "post,wheel,list"
      ? DOC_FILTERS.find((f) => f.key === docFilter)?.label
      : null;

  return (
    <main className="mx-auto min-h-screen max-w-2xl px-0 py-6">
      {/* Clean Threads-style Header */}
      <header className="pb-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary border border-primary/20">
              <Users size={20} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-xl sm:text-2xl font-bold text-foreground">
                {community.name}
              </h1>
              <p className="text-xs text-muted-foreground">
                {formatFollowerCount(followerCount)}{" "}
                {followerCount === 1 ? "follower" : "followers"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <FollowButton
              entityType="community"
              entityId={community.id}
              initialCount={initialFollowerCount}
              showCount={false}
              labelFollow="Follow"
              labelFollowing="Joined"
              onToggle={(_nextState, nextCount) => {
                if (typeof nextCount === "number") setFollowerCount(nextCount);
              }}
              className="px-4 py-1.5 text-xs sm:text-sm font-semibold"
            />

            {/* Overflow Menu (...) for Create Wheel/List, Filters, Categories, Share */}
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label="Community actions and filters"
                aria-expanded={menuOpen}
                className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <MoreHorizontal size={18} />
              </button>

              {menuOpen && (
                <div className="absolute right-0 top-full mt-2 z-50 w-56 rounded-2xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl animate-in fade-in slide-in-from-top-1 duration-150">
                  <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Create in {community.name}
                  </div>
                  <Link
                    href={`/wheels/create?community=${encodeURIComponent(community.slug)}`}
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-semibold hover:bg-muted transition-colors"
                  >
                    <Disc3 size={15} className="text-violet-500" />
                    <span>Create Wheel</span>
                  </Link>
                  <Link
                    href={`/lists/create?community=${encodeURIComponent(community.slug)}`}
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-semibold hover:bg-muted transition-colors"
                  >
                    <Layers size={15} className="text-emerald-500" />
                    <span>Create List</span>
                  </Link>

                  <div className="my-1.5 border-t border-border/60" />

                  <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                    <Filter size={10} />
                    <span>Filter Feed</span>
                  </div>
                  {DOC_FILTERS.map((f) => {
                    const active = docFilter === f.key;
                    return (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => {
                          setDocFilter(f.key);
                          setMenuOpen(false);
                        }}
                        className="w-full flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs font-medium hover:bg-muted transition-colors text-left"
                      >
                        <span className={active ? "font-bold text-primary" : "text-foreground"}>
                          {f.label}
                        </span>
                        {active && <Check size={14} className="text-primary" />}
                      </button>
                    );
                  })}

                  {community.categories?.length > 0 && (
                    <>
                      <div className="my-1.5 border-t border-border/60" />
                      <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Browse Categories
                      </div>
                      <div className="flex flex-wrap gap-1 px-2 pb-1.5">
                        {community.categories.map((cat) => (
                          <Link
                            key={cat}
                            href={`/${cat}`}
                            onClick={() => setMenuOpen(false)}
                            className="rounded-md border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:text-primary hover:border-primary/40"
                          >
                            {CATEGORY_LABELS[cat] || cat}
                          </Link>
                        ))}
                      </div>
                    </>
                  )}

                  <div className="my-1.5 border-t border-border/60" />
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium hover:bg-muted transition-colors text-left"
                  >
                    <Share2 size={14} className="text-muted-foreground" />
                    <span>Copy community link</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {community.description && (
          <p className="mt-3 text-xs sm:text-sm leading-relaxed text-muted-foreground">
            {community.description}
          </p>
        )}
      </header>

      {/* Horizontal Subject Carousel */}
      <SubjectCarousel subjects={subjects} />

      {/* Rounded Threads-style Feed Container */}
      <div className="mt-2 rounded-t-2xl sm:rounded-2xl border border-border/70 bg-card/30 overflow-hidden">
        {/* Top / Recent Tabs */}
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

        <form
          className="flex items-center gap-2 border-b border-border/60 px-3 py-2"
          onSubmit={(event) => {
            event.preventDefault();
            setSearchQuery(searchInput.trim());
          }}
          role="search"
        >
          <Search size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder={`Search ${community.name}`}
            aria-label={`Search ${community.name}`}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                setSearchQuery("");
              }}
              aria-label="Clear community search"
              className="rounded-full p-1 text-muted-foreground hover:text-foreground"
            >
              <X size={15} />
            </button>
          )}
          <button
            type="submit"
            className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground"
          >
            Search
          </button>
        </form>

        {/* Inline Quick Composer */}
        <div className="border-b border-border/60">
          <CreatePostTeaser
            flat
            defaultTag={community.slug}
            communityId={community.id}
            communityName={community.name}
            communitySlug={community.slug}
          />
        </div>

        {/* Active Filter Pill (only shown when user selects a specific filter from ...) */}
        {activeFilterLabel && (
          <div className="px-4 pt-3 flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 border border-primary/25 px-3 py-1 text-xs font-semibold text-primary">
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

        {/* Community Feed Stream */}
        <section aria-label="Community activity">
          <InfiniteFeedStream
            key={`${community.id}-${sortTab}-${docFilter}-${searchQuery}`}
            communityId={community.id}
            docType={docFilter}
            sort={sortTab === "recent" ? "recent" : ""}
            q={searchQuery || null}
          />
        </section>
      </div>
    </main>
  );
}
