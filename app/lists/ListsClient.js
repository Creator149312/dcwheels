"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BookMarked } from "lucide-react";
import EmptyState from "@components/EmptyState";
import { getListUrl } from "@utils/UrlHandler";

export default function ListsClient({ initialLists, initialNextCursor = null, initialHasMore = false }) {
  const searchParams = useSearchParams();
  const isContentMode = searchParams.get("mode") === "content";
  const [lists, setLists] = useState(initialLists);
  const [cursor, setCursor] = useState(initialNextCursor);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(initialHasMore);

  async function loadMore() {
    if (!cursor || loading) return;
    setLoading(true);

    try {
      const res = await fetch(`/api/unifiedlist/all?limit=20&cursor=${encodeURIComponent(cursor)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't load more lists.");
      setLists((prev) => [...prev, ...(data.lists || [])]);
      setCursor(data.nextCursor || null);
      setHasMore(!!data.nextCursor);
    } catch (error) {
      console.error("Failed to load lists:", error);
      setLoadError("Couldn't load more lists. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const [loadError, setLoadError] = useState("");

  function getCoverImage(item) {
    if (item?.type === "entity" && item.image) return item.image;
    if (item?.type === "word" && /^(https?:\/\/|data:image\/)/i.test(item.wordData || "")) return item.wordData;
    return null;
  }

  return (
    <div className="px-4 py-3 md:px-6 md:py-4 min-h-screen">
      <h1 className="text-xl font-bold text-foreground mb-4">
        All Lists
      </h1>

      {isContentMode && (
        <div className="mb-4 rounded-xl border border-emerald-300/60 bg-emerald-50 px-3 py-2 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
          Select a list to spin it as a Content Wheel.
        </div>
      )}

      {lists.length === 0 && (
        <div className="mt-16">
          <EmptyState
            icon={BookMarked}
            title="No lists yet"
            description="Create a list to collect items you can rank, tier, or spin into decisions."
            action={{ label: "Create a list", href: "/lists/create" }}
          />
        </div>
      )}

      {/* ✅ Lists Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 md:gap-4">
        {lists.map((list) => {
          const previews = list.previewItems?.length ? list.previewItems : list.items || [];
          const formatBadge =
            list.format === "tiered"
              ? "Tier List"
              : list.format === "ranked"
              ? "Ranked"
              : null;

          return (
            <Link
              key={list.id}
              href={getListUrl(list)}
              className="group block bg-card border border-border shadow-sm rounded-lg overflow-hidden hover:shadow-md transition"
            >
              {/* ✅ Cover Image */}
              <div className="relative w-full h-32 md:h-40 bg-muted flex items-center justify-center overflow-hidden border-b border-border/50">
                {formatBadge && (
                  <span className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-black/70 text-white backdrop-blur-xs">
                    {formatBadge}
                  </span>
                )}
                {previews.some(getCoverImage) ? (
                  <div className="flex w-full h-full gap-0.5">
                    {previews.slice(0, 3).map((item, index) => {
                      const image = getCoverImage(item);
                      return image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={index} src={image} alt="" className="min-w-0 flex-1 h-full object-cover" loading="lazy" />
                      ) : (
                        <span key={index} className="min-w-0 flex-1 flex items-center justify-center bg-muted text-muted-foreground text-lg font-bold">
                          {(item.word || item.name || "?").charAt(0).toUpperCase()}
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <span className="text-muted-foreground text-4xl font-black group-hover:scale-110 transition-transform duration-300">
                    {list.name.charAt(0).toUpperCase()}
                  </span>
                )}
              </div>

              {/* ✅ Text Content */}
              <div className="p-3 md:p-4 bg-card group-hover:bg-muted/30 transition-colors">
                <h3 className="text-base sm:text-lg font-bold text-foreground line-clamp-2 leading-tight group-hover:text-primary transition-colors">
                  {list.name}
                </h3>

                <p className="text-xs sm:text-sm font-semibold text-muted-foreground mt-1.5 uppercase tracking-wider">
                  {list.itemCount ?? list.items?.length ?? 0} item{(list.itemCount ?? list.items?.length) !== 1 ? 's' : ''}
                </p>
              </div>
            </Link>
          );
        })}
      </div>

      {/* ✅ Load More */}
      {loadError && <p role="alert" className="mt-4 text-center text-sm text-red-600">{loadError}</p>}
      {hasMore && (
        <div className="text-center mt-6">
          <button
            onClick={() => { setLoadError(""); loadMore(); }}
            disabled={loading}
            className="px-4 py-2 bg-primary text-primary-foreground rounded-lg shadow hover:bg-primary/90 disabled:opacity-50"
          >
            {loading ? "Loading..." : "Load More"}
          </button>
        </div>
      )}
    </div>
  );
}
