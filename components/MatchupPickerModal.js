"use client";

import { useState, useEffect, useRef } from "react";
import { Search, X, Swords, Loader2, Film, Tv, Gamepad2, User as UserIcon } from "lucide-react";

const TYPE_LABELS = {
  anime: "Anime",
  movie: "Movie",
  game: "Game",
  character: "Character",
  custom: "Topic",
};

const TYPE_ICONS = {
  anime: Tv,
  movie: Film,
  game: Gamepad2,
  character: UserIcon,
};

function formatSubtitle(topic) {
  const typeKey = String(topic?.type || "").toLowerCase();
  const label = TYPE_LABELS[typeKey] || "Topic";
  if (topic?.releaseYear) {
    return `${label} · ${topic.releaseYear}`;
  }
  return label;
}

export default function MatchupPickerModal({
  open,
  onClose,
  topicA,
  onSelectOpponent,
}) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [searchResults, setSearchResults] = useState([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [loadingSearch, setLoadingSearch] = useState(false);
  const inputRef = useRef(null);
  const loadedForIdRef = useRef(null);

  const topicAId = String(topicA?._id || topicA?.id || "");
  const trimmedQuery = query.trim();
  const isSearching = trimmedQuery.length >= 2;

  // Reset search query when modal opens/closes and focus input
  useEffect(() => {
    if (!open) {
      setQuery("");
      setSearchResults([]);
      return;
    }

    const focusTimer = setTimeout(() => {
      inputRef.current?.focus();
    }, 60);

    const handleKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  // Zero-query default sibling suggestions
  useEffect(() => {
    if (!open || !topicAId) return;
    if (loadedForIdRef.current === topicAId && suggestions.length > 0) return;

    let cancelled = false;
    setLoadingSuggestions(true);
    fetch(`/api/topicpage/autocomplete?suggestFor=${encodeURIComponent(topicAId)}`)
      .then((res) => (res.ok ? res.json() : { topics: [] }))
      .then((data) => {
        if (cancelled) return;
        const filtered = (data.topics || []).filter(
          (t) => String(t._id) !== topicAId
        );
        setSuggestions(filtered);
        loadedForIdRef.current = topicAId;
      })
      .catch(() => {
        if (!cancelled) setSuggestions([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingSuggestions(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, topicAId, suggestions.length]);

  // Debounced live search (250ms)
  useEffect(() => {
    if (!open || !isSearching) {
      setSearchResults([]);
      setLoadingSearch(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoadingSearch(true);
      try {
        const params = new URLSearchParams({
          q: trimmedQuery,
          excludeId: topicAId,
        });
        const res = await fetch(`/api/topicpage/autocomplete?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = res.ok ? await res.json() : { topics: [] };
        if (cancelled) return;
        const filtered = (data.topics || []).filter(
          (t) => String(t._id) !== topicAId
        );
        setSearchResults(filtered);
      } catch (err) {
        if (!cancelled && err.name !== "AbortError") {
          setSearchResults([]);
        }
      } finally {
        if (!cancelled) setLoadingSearch(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, isSearching, trimmedQuery, topicAId]);

  if (!open || !topicA) return null;

  const displayedTopics = isSearching ? searchResults : suggestions;
  const isLoading = isSearching ? loadingSearch : loadingSuggestions;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px] p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`Choose opponent for ${topicA.title}`}
    >
      <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-border bg-card text-card-foreground shadow-2xl overflow-hidden flex flex-col max-h-[82dvh] sm:max-h-[75vh] animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border/70">
          <div className="flex items-center gap-2 min-w-0">
            <Swords size={16} className="text-muted-foreground shrink-0" />
            <h2 className="text-sm font-bold text-foreground truncate">
              Choose opponent for {topicA.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close opponent picker"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {/* Search Input (16px font to prevent iOS Safari auto-zoom) */}
        <div className="px-4 py-3 border-b border-border/50">
          <div className="relative flex items-center">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 text-muted-foreground"
            />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search any movie, anime, game, or character..."
              className="w-full rounded-xl border border-border bg-muted/40 py-2.5 pl-9 pr-9 text-base text-foreground placeholder:text-muted-foreground/70 focus:border-foreground/30 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute right-2.5 flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Results / Suggestions List */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-2 py-2">
          <div className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
            {isSearching ? "Search results" : "Suggested matchups"}
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center py-10 text-muted-foreground">
              <Loader2 size={18} className="animate-spin" />
            </div>
          ) : displayedTopics.length === 0 ? (
            <div className="px-3 py-10 text-center text-sm text-muted-foreground">
              {isSearching
                ? `No topics found for "${trimmedQuery}".`
                : "Type a name above to search any opponent."}
            </div>
          ) : (
            <ul className="space-y-0.5">
              {displayedTopics.map((opponent) => {
                const isCharacter = String(opponent.type || "").toLowerCase() === "character";
                const FallbackIcon = TYPE_ICONS[String(opponent.type || "").toLowerCase()] || Tv;
                return (
                  <li key={opponent._id}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectOpponent?.(opponent);
                        onClose?.();
                      }}
                      className="w-full flex items-center gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-muted/70 active:bg-muted transition-colors"
                    >
                      <div
                        className={`shrink-0 overflow-hidden rounded-lg bg-muted ring-1 ring-inset ring-border/70 flex items-center justify-center ${
                          isCharacter ? "h-10 w-10" : "h-14 w-10"
                        }`}
                      >
                        {opponent.cover ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={opponent.cover}
                            alt={opponent.title}
                            loading="lazy"
                            className="h-full w-full object-cover object-[50%_20%]"
                          />
                        ) : (
                          <FallbackIcon size={16} className="text-muted-foreground" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="text-[15px] font-semibold leading-snug text-foreground truncate">
                          {opponent.title}
                        </p>
                        <p className="text-[13px] text-muted-foreground truncate">
                          {formatSubtitle(opponent)}
                        </p>
                      </div>

                      <span className="shrink-0 rounded-full border border-border/80 bg-muted/40 px-2.5 py-1 text-xs font-semibold text-muted-foreground">
                        VS
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
