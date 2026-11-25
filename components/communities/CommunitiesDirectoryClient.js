"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Users, ArrowRight, Search, X } from "lucide-react";
import FollowButton from "@components/FollowButton";

const CATEGORY_LABELS = {
  anime: "Anime",
  movie: "Movies",
  game: "Games",
  character: "Characters",
};

const CATEGORY_ORDER = ["anime", "game", "movie", "character"];

export default function CommunitiesDirectoryClient({ communities = [] }) {
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [query, setQuery] = useState("");

  const availableCategories = useMemo(() => {
    const present = new Set();
    communities.forEach((c) => {
      (c.categories || []).forEach((cat) => present.add(cat));
    });
    return CATEGORY_ORDER.filter((cat) => present.has(cat));
  }, [communities]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return communities.filter((c) => {
      if (selectedCategory !== "all" && !(c.categories || []).includes(selectedCategory)) {
        return false;
      }
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q) ||
        (c.description || "").toLowerCase().includes(q)
      );
    });
  }, [communities, selectedCategory, query]);

  if (communities.length === 0) {
    return (
      <div className="py-16 text-center">
        <p className="text-sm text-muted-foreground">No active communities yet.</p>
      </div>
    );
  }

  return (
    <div className="mt-5 space-y-5">
      {/* Filter bar: Category pills + instant search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter communities by category">
          <button
            type="button"
            role="tab"
            aria-selected={selectedCategory === "all"}
            onClick={() => setSelectedCategory("all")}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
              selectedCategory === "all"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground"
            }`}
          >
            All ({communities.length})
          </button>
          {availableCategories.map((cat) => {
            const count = communities.filter((c) => (c.categories || []).includes(cat)).length;
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedCategory(cat)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground"
                }`}
              >
                {CATEGORY_LABELS[cat] || cat} ({count})
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a community..."
            aria-label="Search communities"
            className="w-full rounded-full border border-border bg-card py-1.5 pl-8 pr-8 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-border/70 bg-card/50 py-12 text-center">
          <p className="text-sm font-medium text-foreground">No communities match that filter.</p>
          <button
            type="button"
            onClick={() => {
              setSelectedCategory("all");
              setQuery("");
            }}
            className="mt-2 text-xs font-semibold text-primary hover:underline"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Active communities">
          {filtered.map((community) => (
            <article
              key={community.id}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-5 transition-colors hover:border-primary/40"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <Link href={`/communities/${community.slug}`} className="group flex items-center gap-3 min-w-0">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <Users size={18} aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <h2 className="truncate text-base font-bold text-foreground group-hover:text-primary">
                        {community.name}
                      </h2>
                      <span className="text-xs text-muted-foreground">
                        {community.subjectCount} {community.subjectCount === 1 ? "subject" : "subjects"}
                      </span>
                    </span>
                  </Link>
                  <FollowButton
                    entityType="community"
                    entityId={community.id}
                    initialCount={community.followerCount}
                    className="px-3 py-1 text-xs shrink-0"
                  />
                </div>

                {community.description && (
                  <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                    {community.description}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-3">
                <div className="flex flex-wrap gap-1.5">
                  {community.categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className="rounded border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:border-primary/40 hover:text-primary transition-colors"
                    >
                      {CATEGORY_LABELS[cat] || cat}
                    </button>
                  ))}
                </div>
                <Link
                  href={`/communities/${community.slug}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline shrink-0"
                >
                  <span>Explore</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
