"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import {
  Search,
  X,
  User,
  Hash,
  Film,
  Tv,
  Gamepad2,
  Lock,
  Plus,
  Layers,
  Disc3,
  Users,
} from "lucide-react";
import { matchCommunityFromText } from "@lib/communityUtils.mjs";

const TYPE_ICONS = {
  anime: Tv,
  movie: Film,
  game: Gamepad2,
  character: User,
  wheel: Disc3,
  list: Layers,
};

const TYPE_LABELS = {
  anime: "Anime",
  movie: "Movie",
  game: "Game",
  character: "Character",
  wheel: "Wheel",
  list: "List",
};

// Lightweight module-level cache for active communities list
let cachedCommunitiesPromise = null;
let cachedCommunitiesList = null;

// Short-lived client cache for autocomplete queries (60s TTL, max 100 entries)
const AUTOCOMPLETE_CACHE = new Map();
const AUTOCOMPLETE_TTL_MS = 60_000;
const AUTOCOMPLETE_MAX_ENTRIES = 100;

function getCachedAutocomplete(key) {
  const hit = AUTOCOMPLETE_CACHE.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    AUTOCOMPLETE_CACHE.delete(key);
    return null;
  }
  return hit.data;
}

function setCachedAutocomplete(key, data) {
  if (AUTOCOMPLETE_CACHE.size >= AUTOCOMPLETE_MAX_ENTRIES) {
    const oldestKey = AUTOCOMPLETE_CACHE.keys().next().value;
    if (oldestKey !== undefined) AUTOCOMPLETE_CACHE.delete(oldestKey);
  }
  AUTOCOMPLETE_CACHE.set(key, { data, expiresAt: Date.now() + AUTOCOMPLETE_TTL_MS });
}

export function fetchActiveCommunitiesCached() {
  if (cachedCommunitiesList) return Promise.resolve(cachedCommunitiesList);
  if (!cachedCommunitiesPromise) {
    cachedCommunitiesPromise = fetch("/api/communities")
      .then(async (res) => {
        if (!res.ok) return [];
        const data = await res.json();
        cachedCommunitiesList = data.communities || [];
        return cachedCommunitiesList;
      })
      .catch(() => [])
      .finally(() => {
        cachedCommunitiesPromise = null;
      });
  }
  return cachedCommunitiesPromise;
}

/**
 * Resolve a community slug or ObjectId string to an active community object.
 */
export async function resolveCommunityByParam(param) {
  if (!param) return null;
  const list = await fetchActiveCommunitiesCached();
  const normalized = String(param).trim().toLowerCase();
  return (
    list.find(
      (c) => String(c.id) === String(param).trim() || c.slug === normalized
    ) || null
  );
}

/**
 * AboutTopicPicker
 *
 * Unified "What is this about?" picker for Posts, Wheels, and Lists.
 * Lets users choose one Topic Page, one Community, or no destination.
 */
export default function AboutTopicPicker({
  entities = [],
  onEntitiesChange,
  communityId = undefined,
  onCommunityChange,
  suggestionText = "",
  locked = false,
  maxEntities = 1,
  maxTotal = 1,
  compact = false,
  threadsInline = false,
  inlineDropdown = false,
  disabled = false,
  label = "What is this about?",
  placeholder = "Search an anime, movie, game, character, or community...",
}) {
  const selectedEntities = useMemo(
    () => (Array.isArray(entities) ? entities : []),
    [entities]
  );
  const [query, setQuery] = useState("");
  const [topicSuggestions, setTopicSuggestions] = useState([]);
  const [communitySuggestions, setCommunitySuggestions] = useState([]);
  const [allCommunities, setAllCommunities] = useState(cachedCommunitiesList || []);
  const [isLoading, setIsLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(!compact);
  const [suggestedCommunity, setSuggestedCommunity] = useState(null);
  const [dismissedSuggestionId, setDismissedSuggestionId] = useState(null);
  const [mounted, setMounted] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [isMobileSheetOpen, setIsMobileSheetOpen] = useState(false);
  const [dropdownCoords, setDropdownCoords] = useState({ top: 0, left: 0, width: 320 });

  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const mobileInputRef = useRef(null);
  const dropdownRef = useRef(null);
  const debounceTimerRef = useRef(null);
  const abortControllerRef = useRef(null);

  useEffect(() => {
    setMounted(true);
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 640);
    };
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  // Update floating dropdown position for desktop portal
  const updateDropdownPosition = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const dropdownWidth = 320;
    const left = Math.max(16, Math.min(rect.left, window.innerWidth - dropdownWidth - 16));
    setDropdownCoords({
      top: rect.bottom + 6,
      left,
      width: dropdownWidth,
    });
  }, []);

  useEffect(() => {
    if (!isOpen || isMobile) return;
    updateDropdownPosition();
    window.addEventListener("resize", updateDropdownPosition);
    window.addEventListener("scroll", updateDropdownPosition, true);
    return () => {
      window.removeEventListener("resize", updateDropdownPosition);
      window.removeEventListener("scroll", updateDropdownPosition, true);
    };
  }, [isOpen, isMobile, updateDropdownPosition]);

  // Load active communities once so we can always display the selected community name
  useEffect(() => {
    let active = true;
    fetchActiveCommunitiesCached().then((list) => {
      if (active) setAllCommunities(list);
    });
    return () => {
      active = false;
    };
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e) {
      const inContainer = containerRef.current && containerRef.current.contains(e.target);
      const inDropdown = dropdownRef.current && dropdownRef.current.contains(e.target);
      if (!inContainer && !inDropdown) {
        setIsOpen(false);
        setIsSearching(false);
        setQuery("");
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const activeCommunity = communityId
    ? allCommunities.find((c) => String(c.id) === String(communityId)) || null
    : null;

  const subjectCommunityIds = useMemo(
    () => [
      ...new Set(
        selectedEntities
          .map((entity) => entity?.communityId)
          .filter(Boolean)
          .map(String)
      ),
    ],
    [selectedEntities]
  );

  // Match plain text only to offer a suggestion; never assign without confirmation.
  useEffect(() => {
    if (!onCommunityChange || disabled || !allCommunities.length || communityId || subjectCommunityIds.length > 0) {
      setSuggestedCommunity(null);
      return;
    }

    const timer = setTimeout(() => {
      const matched = matchCommunityFromText(suggestionText, allCommunities);

      const suggestion = matched && String(matched.id) !== String(dismissedSuggestionId)
        ? matched
        : null;
      setSuggestedCommunity(suggestion);
    }, 250);

    return () => clearTimeout(timer);
  }, [
    allCommunities,
    communityId,
    dismissedSuggestionId,
    disabled,
    onCommunityChange,
    subjectCommunityIds.length,
    suggestionText,
  ]);

  const handleAcceptCommunitySuggestion = () => {
    if (!suggestedCommunity || !onCommunityChange) return;
    onCommunityChange(suggestedCommunity.id, suggestedCommunity);
    setSuggestedCommunity(null);
    setDismissedSuggestionId(null);
  };

  const isSingleSlot = maxTotal === 1;
  const manualCommunityCount = communityId ? 1 : 0;
  const totalManualCount = selectedEntities.length + manualCommunityCount;
  const canReplaceSingleSlot = isSingleSlot && !locked;
  const canAddMoreEntities =
    Boolean(onEntitiesChange) &&
    (canReplaceSingleSlot ||
      (selectedEntities.length < maxEntities && totalManualCount < maxTotal));
  const canPickCommunity =
    Boolean(onCommunityChange) &&
    (canReplaceSingleSlot || (!communityId && totalManualCount < maxTotal));
  const canOpenPicker =
    canAddMoreEntities || canPickCommunity;
  const hasAnySelection =
    selectedEntities.length > 0 || Boolean(communityId);
  const showResults =
    (canAddMoreEntities && topicSuggestions.length > 0) ||
    (canPickCommunity && communitySuggestions.length > 0);

  const searchUnified = useCallback(
    (text) => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (abortControllerRef.current) abortControllerRef.current.abort();

      const q = text.trim();
      if (q.length < 2) {
        setTopicSuggestions([]);
        setCommunitySuggestions([]);
        setIsLoading(false);
        return;
      }

      const cacheKey = q.toLowerCase();
      const applyData = (data) => {
        const availableTopics = canAddMoreEntities
          ? (data.topics || []).filter(
              (t) =>
                !selectedEntities.some(
                  (s) =>
                    String(s.externalId) === String(t.id) ||
                    (s.slug && t.slug && s.slug === t.slug)
                )
            )
          : [];
        const availableCommunities = canPickCommunity
          ? (data.communities || []).filter(
              (c) => String(c.id) !== String(communityId || "")
            )
          : [];

        setTopicSuggestions(availableTopics);
        setCommunitySuggestions(availableCommunities);
        setIsOpen(true);
      };

      const cached = getCachedAutocomplete(cacheKey);
      if (cached) {
        applyData(cached);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      debounceTimerRef.current = setTimeout(async () => {
        const ctrl = new AbortController();
        abortControllerRef.current = ctrl;

        try {
          const res = await fetch(
            `/api/topicpage/autocomplete?q=${encodeURIComponent(q)}&includeCommunities=1`,
            { signal: ctrl.signal }
          );
          if (!res.ok) throw new Error("Search failed");
          const data = await res.json();
          setCachedAutocomplete(cacheKey, data);
          applyData(data);
        } catch (err) {
          if (err.name !== "AbortError") {
            setTopicSuggestions([]);
            setCommunitySuggestions([]);
          }
        } finally {
          setIsLoading(false);
        }
      }, 200);
    },
    [selectedEntities, communityId, canAddMoreEntities, canPickCommunity]
  );

  const handleInputChange = (e) => {
    const text = e.target.value;
    setQuery(text);
    if (text.trim().length < 2) {
      setIsOpen(false);
    }
    searchUnified(text);
  };

  const handleSelectTopic = (topic) => {
    let nextEntities = selectedEntities;
    if (onEntitiesChange && canAddMoreEntities) {
      const newEntity = {
        type: topic.type,
        topicPageId: String(topic._id || ""),
        externalId: String(topic.id),
        slug: topic.slug,
        title: topic.title,
        image: topic.cover || null,
        communityId: topic.community?.id || null,
        segmentCount: 0,
      };
      nextEntities = isSingleSlot ? [newEntity] : [...selectedEntities, newEntity];
      onEntitiesChange(nextEntities);
    }

    if (isSingleSlot && onCommunityChange) {
      onCommunityChange(null, null);
    }

    setQuery("");
    setTopicSuggestions([]);
    setCommunitySuggestions([]);
    setIsOpen(false);
    setIsMobileSheetOpen(false);
    if (compact) setIsSearching(false);
  };

  const handleSelectCommunity = (community) => {
    if (onCommunityChange && canPickCommunity) {
      if (isSingleSlot && onEntitiesChange && selectedEntities.length > 0) {
        onEntitiesChange([]);
      }
      onCommunityChange(community.id, community);
    }
    setQuery("");
    setTopicSuggestions([]);
    setCommunitySuggestions([]);
    setIsOpen(false);
    setIsMobileSheetOpen(false);
    if (compact) setIsSearching(false);
  };

  const handleRemoveEntity = (index) => {
    if (locked && index === 0) return;
    const updated = selectedEntities.filter((_, i) => i !== index);
    onEntitiesChange?.(updated);
  };

  const handleClearCommunity = () => {
    onCommunityChange?.(null, null);
  };

  const handleTriggerOpen = () => {
    if (isMobile) {
      setIsMobileSheetOpen(true);
      setTimeout(() => mobileInputRef.current?.focus(), 60);
    } else {
      setIsSearching(true);
      setIsOpen(true);
      setTimeout(() => {
        inputRef.current?.focus();
        updateDropdownPosition();
      }, 20);
    }
  };

  const renderResultsList = (isMobileView = false) => (
    <div className={isMobileView ? "divide-y divide-border/20" : "max-h-72 overflow-y-auto divide-y divide-border/30"}>
      {/* Empty query: Show Communities list */}
      {query.trim().length < 2 && allCommunities.length > 0 && canPickCommunity && (
        <div>
          <p className="px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/30">
            Communities
          </p>
          <div className="divide-y divide-border/20">
            {allCommunities.map((comm) => (
              <button
                key={comm.id}
                type="button"
                onClick={() => handleSelectCommunity(comm)}
                className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left hover:bg-muted/60 transition-colors group"
              >
                <div className="w-6 h-6 rounded-full bg-muted text-muted-foreground flex items-center justify-center shrink-0">
                  <Users className="w-3.5 h-3.5" />
                </div>
                <span className="text-xs sm:text-sm font-semibold text-foreground group-hover:text-foreground transition-colors">
                  {comm.name}
                </span>
              </button>
            ))}
          </div>
          <div className="px-3.5 py-2 text-[11px] text-muted-foreground/70 bg-muted/10">
            Type to search anime, movies, games, or characters...
          </div>
        </div>
      )}

      {/* Matched Communities */}
      {canPickCommunity && communitySuggestions.length > 0 && (
        <div>
          <p className="px-3.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/30">
            Communities
          </p>
          <div className="divide-y divide-border/20">
            {communitySuggestions.map((comm) => (
              <button
                key={comm.id}
                type="button"
                onClick={() => handleSelectCommunity(comm)}
                className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left hover:bg-muted/60 transition-colors group"
              >
                <div className="w-6 h-6 rounded-full bg-muted text-muted-foreground flex items-center justify-center shrink-0">
                  <Users className="w-3.5 h-3.5" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs sm:text-sm font-semibold text-foreground truncate group-hover:text-foreground">
                    {comm.name}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Matched Subjects */}
      {topicSuggestions.length > 0 && canAddMoreEntities && (
        <div>
          <p className="px-3.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/30">
            Topics
          </p>
          <div className="divide-y divide-border/20">
            {topicSuggestions.map((topic) => {
              const Icon = TYPE_ICONS[topic.type] || Hash;
              const typeLabel = TYPE_LABELS[topic.type] || topic.type;

              return (
                <button
                  key={`${topic.type}-${topic.id}`}
                  type="button"
                  onClick={() => handleSelectTopic(topic)}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left hover:bg-muted/60 transition-colors group"
                >
                  {topic.cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={topic.cover}
                      alt={topic.title}
                      className="w-7 h-9 rounded-sm object-cover shrink-0 bg-muted border border-border/40"
                    />
                  ) : (
                    <div className="w-7 h-9 rounded-sm bg-muted flex items-center justify-center shrink-0 border border-border/40 text-muted-foreground">
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-primary/80 bg-primary/10 px-1 py-0.2 rounded-xs">
                        {typeLabel}
                      </span>
                      {topic.community?.name && (
                        <span className="text-[10px] font-medium text-muted-foreground truncate">
                          • {topic.community.name}
                        </span>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm font-semibold text-foreground truncate mt-0.5 group-hover:text-primary transition-colors">
                      {topic.title}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* No results */}
      {query.trim().length >= 2 && !isLoading && !showResults && (
        <div className="p-4 text-center">
          <p className="text-xs text-muted-foreground">
            No topic or community found for &ldquo;{query}&rdquo;.
          </p>
        </div>
      )}
    </div>
  );

  if (threadsInline) {
    return (
      <div ref={containerRef} className="relative inline-flex items-center min-w-0 max-w-full">
        <span className="text-muted-foreground/60 text-xs shrink-0 select-none mr-1.5" aria-hidden="true">
          ›
        </span>

        {/* State 1: Active typing / searching on Desktop */}
        {!isMobile && isSearching && canOpenPicker ? (
          <div className="inline-flex items-center min-w-0">
            <input
              ref={inputRef}
              type="text"
              value={query}
              disabled={disabled}
              onChange={handleInputChange}
              onFocus={() => {
                if (query.trim().length >= 2 || (canPickCommunity && allCommunities.length > 0)) {
                  setIsOpen(true);
                  updateDropdownPosition();
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setIsOpen(false);
                  setIsSearching(false);
                  setQuery("");
                }
              }}
              placeholder="Add a topic..."
              className="bg-transparent border-none outline-none p-0 text-xs sm:text-sm font-medium text-foreground placeholder:text-muted-foreground/50 min-w-[70px] max-w-[160px] sm:max-w-[220px]"
              autoFocus
            />
            {isLoading && (
              <span className="w-3 h-3 ml-1.5 border-2 border-primary/30 border-t-primary rounded-full animate-spin shrink-0" />
            )}
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setIsSearching(false);
                setIsOpen(false);
              }}
              className="ml-1 text-muted-foreground/60 hover:text-foreground p-0.5 rounded-full"
              title="Cancel"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        ) : hasAnySelection ? (
          /* State 2: Selection exists */
          <div className="inline-flex items-center gap-1.5 min-w-0">
            {communityId && (
              <div
                onClick={!disabled && canOpenPicker ? handleTriggerOpen : undefined}
                title={!disabled && canOpenPicker ? "Click to change" : undefined}
                className={`inline-flex items-center gap-1.5 pl-2 pr-1.5 py-0.5 rounded-full bg-muted/60 border border-border/70 text-xs font-semibold text-foreground max-w-[180px] sm:max-w-[240px] truncate ${
                  !disabled && canOpenPicker
                    ? "cursor-pointer hover:bg-muted transition-colors"
                    : ""
                }`}
              >
                <Users className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  {activeCommunity ? activeCommunity.name : "Community"}
                </span>
                {!disabled && onCommunityChange && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleClearCommunity();
                    }}
                    className="text-muted-foreground hover:text-destructive transition-colors p-0.5 rounded-full hover:bg-muted"
                    aria-label="Remove community"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

            {selectedEntities.map((entity, idx) => {
              const Icon = TYPE_ICONS[entity.type] || Hash;
              const isEntityLocked = locked && idx === 0;
              const canClickToSwap = !disabled && canOpenPicker && !isEntityLocked;

              return (
                <div
                  key={`${entity.type}-${entity.externalId || entity.slug || idx}`}
                  onClick={canClickToSwap ? handleTriggerOpen : undefined}
                  title={canClickToSwap ? "Click to change" : undefined}
                  className={`inline-flex items-center gap-1.5 pl-1.5 pr-1.5 py-0.5 rounded-full bg-primary/10 border border-primary/25 text-xs font-semibold text-primary max-w-[180px] sm:max-w-[240px] truncate ${
                    canClickToSwap ? "cursor-pointer hover:bg-primary/15 transition-colors" : ""
                  }`}
                >
                  {entity.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={entity.image}
                      alt=""
                      className="w-3.5 h-3.5 rounded-full object-cover shrink-0"
                    />
                  ) : (
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="truncate" title={entity.title}>
                    {entity.title || entity.slug}
                  </span>
                  {isEntityLocked ? (
                    <span title="Locked to this Topic" className="text-primary/70 shrink-0">
                      <Lock className="w-3 h-3" />
                    </span>
                  ) : (
                    !disabled &&
                    onEntitiesChange && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveEntity(idx);
                        }}
                        className="text-primary/70 hover:text-destructive transition-colors p-0.5 rounded-full hover:bg-primary/20"
                        aria-label={`Remove ${entity.title}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          /* State 3: Nothing selected and not typing -> Button "Add a topic" */
          <button
            type="button"
            onClick={handleTriggerOpen}
            className="text-xs sm:text-sm font-medium text-muted-foreground/70 hover:text-foreground hover:underline transition-colors cursor-pointer truncate"
          >
            Add a topic
          </button>
        )}

        {/* Desktop: Portaled Floating Threads-Style Dropdown Menu */}
        {mounted && isOpen && canOpenPicker && !isMobile && createPortal(
          <div
            ref={dropdownRef}
            style={{
              position: "fixed",
              top: dropdownCoords.top,
              left: dropdownCoords.left,
              width: dropdownCoords.width,
              zIndex: 1000,
            }}
            className="rounded-2xl border border-border/80 bg-popover/95 backdrop-blur-md shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            {renderResultsList(false)}
          </div>,
          document.body
        )}

        {/* Mobile: Full-height Bottom Sheet Search (matching Threads mobile) */}
        {mounted && isMobileSheetOpen && canOpenPicker && createPortal(
          <div className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-xs flex flex-col justify-end animate-in fade-in duration-200">
            <div
              className="absolute inset-0"
              onClick={() => {
                setIsMobileSheetOpen(false);
                setQuery("");
              }}
            />
            <div className="relative z-10 w-full bg-card border-t border-border rounded-t-3xl shadow-2xl flex flex-col h-[85vh] max-h-[85vh] overflow-hidden animate-in slide-in-from-bottom duration-200 pb-safe">
              <div className="w-12 h-1.5 bg-muted-foreground/30 rounded-full mx-auto mt-3 mb-2 shrink-0" />
              <div className="flex items-center justify-between px-4 py-2 border-b border-border/40 shrink-0">
                <span className="text-sm font-bold text-foreground">Tag community or topic</span>
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileSheetOpen(false);
                    setQuery("");
                  }}
                  className="text-sm font-semibold text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
              </div>
              <div className="p-3 shrink-0">
                <div className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-muted/60 border border-border/60 text-sm focus-within:ring-2 focus-within:ring-primary/40">
                  <Search className="w-4 h-4 text-muted-foreground shrink-0" />
                  <input
                    ref={mobileInputRef}
                    type="text"
                    value={query}
                    onChange={handleInputChange}
                    placeholder="Search Topics"
                    className="w-full bg-transparent border-none outline-none text-sm text-foreground placeholder:text-muted-foreground/60"
                    autoFocus
                  />
                  {isLoading && (
                    <span className="w-3.5 h-3.5 border-2 border-primary/30 border-t-primary rounded-full animate-spin shrink-0" />
                  )}
                  {query && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery("");
                        searchUnified("");
                      }}
                      className="text-muted-foreground hover:text-foreground p-0.5 rounded-full"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
              <div className="flex-1 overflow-y-auto px-3 pb-6">
                {renderResultsList(true)}
              </div>
            </div>
          </div>,
          document.body
        )}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative w-full">
      {!compact && label && (
        <label className="block text-xs font-bold text-foreground mb-1.5">
          {label}{" "}
          <span className="font-normal text-muted-foreground">
            (optional)
          </span>
        </label>
      )}

      {/* Selected Chips Row (and inline trigger when threadsInline is enabled) */}
      {(hasAnySelection || (threadsInline && compact && !isSearching && !disabled && canOpenPicker)) && (
        <div
          className={`flex flex-wrap items-center gap-1.5 ${
            threadsInline ? (isSearching ? "mb-2" : "") : "mb-2"
          }`}
        >
          {/* Consistent Threads-style separator before selected chip(s) */}
          {threadsInline && hasAnySelection && (
            <span className="text-xs text-muted-foreground/60 select-none" aria-hidden="true">
              ›
            </span>
          )}

          {/* Selected Community Chip */}
          {communityId && (
            <div
              onClick={
                threadsInline && compact && !disabled && canOpenPicker
                  ? () => {
                      setIsSearching(true);
                      setTimeout(() => inputRef.current?.focus(), 40);
                    }
                  : undefined
              }
              title={
                threadsInline && compact && !disabled && canOpenPicker
                  ? "Click to change topic or community"
                  : undefined
              }
              className={`inline-flex items-center gap-1.5 pl-2 pr-2 py-0.5 rounded-full bg-muted/60 border border-border/70 text-xs font-semibold text-foreground ${
                threadsInline && compact && !disabled && canOpenPicker
                  ? "cursor-pointer hover:bg-muted transition-colors"
                  : ""
              }`}
            >
              <Users className="w-3 h-3 shrink-0" />
              <span className="truncate max-w-[200px]">
                {activeCommunity ? activeCommunity.name : "Community"}
              </span>
              {!disabled && onCommunityChange && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleClearCommunity();
                  }}
                  className="text-muted-foreground hover:text-destructive transition-colors ml-0.5 p-0.5 rounded-full hover:bg-muted"
                  aria-label="Remove community"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          {/* Selected Subject Chips */}
          {selectedEntities.map((entity, idx) => {
            const Icon = TYPE_ICONS[entity.type] || Hash;
            const isEntityLocked = locked && idx === 0;
            const canClickToSwap =
              threadsInline && compact && !disabled && canOpenPicker && !isEntityLocked;

            return (
              <div
                key={`${entity.type}-${entity.externalId || entity.slug || idx}`}
                onClick={
                  canClickToSwap
                    ? () => {
                        setIsSearching(true);
                        setTimeout(() => inputRef.current?.focus(), 40);
                      }
                    : undefined
                }
                title={canClickToSwap ? "Click to change topic or community" : undefined}
                className={`inline-flex items-center gap-1.5 pl-1.5 pr-2 py-0.5 rounded-full bg-primary/10 border border-primary/25 text-xs font-semibold text-primary max-w-[240px] ${
                  canClickToSwap ? "cursor-pointer hover:bg-primary/15 transition-colors" : ""
                }`}
              >
                {entity.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={entity.image}
                    alt={entity.title}
                    className="w-3.5 h-3.5 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate" title={entity.title}>
                  {entity.title || entity.slug}
                </span>
                {isEntityLocked ? (
                  <span title="Locked to this Topic" className="text-primary/70 shrink-0">
                    <Lock className="w-3 h-3" />
                  </span>
                ) : (
                  !disabled &&
                  onEntitiesChange && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveEntity(idx);
                      }}
                      className="text-primary/70 hover:text-destructive transition-colors p-0.5 rounded-full hover:bg-primary/20"
                      aria-label={`Remove ${entity.title}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )
                )}
              </div>
            );
          })}

          {/* Inline Trigger inside the same row when threadsInline is enabled */}
          {threadsInline &&
            compact &&
            !isSearching &&
            !disabled &&
            canOpenPicker &&
            (!hasAnySelection || !isSingleSlot) && (
              <button
                type="button"
                onClick={() => {
                  setIsSearching(true);
                  setTimeout(() => inputRef.current?.focus(), 40);
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground/80 hover:text-foreground transition-colors cursor-pointer whitespace-nowrap"
              >
                <span className="text-muted-foreground/60">›</span>
                <span>{hasAnySelection ? "Add topic" : "Add a topic"}</span>
              </button>
            )}
        </div>
      )}

      {suggestedCommunity && !disabled && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">
            Looks like <strong className="text-foreground">{suggestedCommunity.name}</strong>?
          </span>
          <button
            type="button"
            onClick={handleAcceptCommunitySuggestion}
            className="font-semibold text-primary hover:underline"
          >
            Add Community
          </button>
          <button
            type="button"
            onClick={() => {
              setDismissedSuggestionId(String(suggestedCommunity.id));
              setSuggestedCommunity(null);
            }}
            className="text-muted-foreground hover:text-foreground"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Compact Trigger Pill (standard mode) */}
      {!threadsInline && compact && !isSearching && !disabled && canOpenPicker && (
        <button
          type="button"
          onClick={() => {
            setIsSearching(true);
            setTimeout(() => inputRef.current?.focus(), 40);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-border/80 bg-muted/40 hover:bg-muted text-xs font-medium text-muted-foreground hover:text-foreground transition-all cursor-pointer shadow-2xs"
        >
          <Plus className="w-3 h-3 text-primary" />
          <span>
            {hasAnySelection
              ? isSingleSlot
                ? "Change topic"
                : "Add topic or community"
              : "What is this about?"}
          </span>
        </button>
      )}

      {/* Unified Search Input */}
      {(!compact || isSearching) && canOpenPicker && (
        <div className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2 text-sm focus-within:ring-2 focus-within:ring-primary/40 transition-all">
          <Search className="w-4 h-4 text-muted-foreground shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            disabled={disabled}
            onChange={handleInputChange}
            onFocus={() => {
              if (query.trim().length >= 2 || (canPickCommunity && allCommunities.length > 0)) {
                setIsOpen(true);
              }
            }}
            placeholder={
              canAddMoreEntities || canPickCommunity
                ? placeholder
                  : "Search is unavailable"
            }
            className="w-full bg-transparent text-xs sm:text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-hidden"
          />
          {isLoading && (
            <span className="w-3.5 h-3.5 border-2 border-primary/30 border-t-primary rounded-full animate-spin shrink-0" />
          )}
          {compact && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setIsSearching(false);
                setIsOpen(false);
              }}
              className="text-muted-foreground hover:text-foreground p-0.5 rounded-full hover:bg-muted"
              title="Close"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Unified Dropdown */}
      {isOpen && canOpenPicker && (
        <div
          className={
            inlineDropdown
              ? "mt-1.5 bg-popover text-popover-foreground border border-border rounded-xl shadow-sm overflow-hidden animate-in fade-in duration-150"
              : "absolute left-0 right-0 top-full mt-1.5 z-50 bg-popover text-popover-foreground border border-border rounded-xl shadow-lg overflow-hidden animate-in fade-in slide-in-from-top-1 duration-150"
          }
        >
          <div className="max-h-72 overflow-y-auto p-1.5 space-y-2">
            {/* Quick Community suggestions when input is empty or < 2 chars */}
            {query.trim().length < 2 && allCommunities.length > 0 && canPickCommunity && (
              <div>
                <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Communities
                </p>
                <div className="flex flex-wrap gap-1.5 px-2 pb-1.5">
                  {allCommunities.slice(0, 8).map((comm) => (
                    <button
                      key={comm.id}
                      type="button"
                      onClick={() => handleSelectCommunity(comm)}
                      className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 hover:bg-muted hover:border-border hover:text-foreground px-2.5 py-1 text-xs font-medium transition-colors"
                    >
                      <Users className="w-3 h-3" />
                      <span>{comm.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Matched Communities */}
            {canPickCommunity && communitySuggestions.length > 0 && (
              <div>
                <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Communities
                </p>
                <div className="space-y-0.5">
                  {communitySuggestions.map((comm) => (
                    <button
                      key={comm.id}
                      type="button"
                      onClick={() => handleSelectCommunity(comm)}
                      className="w-full flex items-center gap-2.5 p-2 rounded-lg text-left hover:bg-muted/60 transition-colors group"
                    >
                      <div className="w-7 h-7 rounded-full bg-muted text-muted-foreground flex items-center justify-center shrink-0">
                        <Users className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-foreground truncate group-hover:text-foreground">
                          {comm.name}
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          Community • /{comm.slug}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Matched Subjects */}
            {topicSuggestions.length > 0 && canAddMoreEntities && (
              <div>
                <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Subjects
                </p>
                <div className="space-y-0.5">
                  {topicSuggestions.map((topic) => {
                    const Icon = TYPE_ICONS[topic.type] || Hash;
                    const typeLabel = TYPE_LABELS[topic.type] || topic.type;

                    return (
                      <button
                        key={`${topic.type}-${topic.id}`}
                        type="button"
                        onClick={() => handleSelectTopic(topic)}
                        className="w-full flex items-center gap-3 p-2 rounded-lg text-left hover:bg-muted/60 transition-colors group"
                      >
                        {topic.cover ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={topic.cover}
                            alt={topic.title}
                            className="w-8 h-10 rounded-sm object-cover shrink-0 bg-muted border border-border/40"
                          />
                        ) : (
                          <div className="w-8 h-10 rounded-sm bg-muted flex items-center justify-center shrink-0 border border-border/40 text-muted-foreground">
                            <Icon className="w-4 h-4" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-primary/80 bg-primary/10 px-1.5 py-0.2 rounded-xs">
                              {typeLabel}
                            </span>
                            {topic.community?.name && (
                              <span className="text-[10px] font-medium text-muted-foreground truncate">
                                • {topic.community.name}
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-bold text-foreground truncate mt-0.5 group-hover:text-primary transition-colors">
                            {topic.title}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* No results */}
            {query.trim().length >= 2 && !isLoading && !showResults && (
              <div className="p-3 text-center">
                <p className="text-xs text-muted-foreground">
                  No subject or community found for &ldquo;{query}&rdquo;.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
}
