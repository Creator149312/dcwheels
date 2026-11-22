"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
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
  Sparkles,
} from "lucide-react";
import { inferCommunitySuggestionFromTextAndTags } from "@lib/communityUtils.mjs";
import { validateCustomTopicTag, formatTopicTagLabel } from "@lib/slug";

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
 * Lets users search & attach Subjects (TopicPages) and/or Communities
 * from a single input, with automatic Subject -> Primary Community resolution
 * and #tag fallback.
 */
export default function AboutTopicPicker({
  entities = [],
  onEntitiesChange,
  communityId = undefined,
  onCommunityChange,
  tags = [],
  onTagsChange,
  suggestedTags = [],
  suggestionText = "",
  suggestionTags = [],
  onAddTagFallback,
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
  const selectedTags = useMemo(
    () => (Array.isArray(tags) ? tags : []),
    [tags]
  );
  const [query, setQuery] = useState("");
  const [topicSuggestions, setTopicSuggestions] = useState([]);
  const [communitySuggestions, setCommunitySuggestions] = useState([]);
  const [allCommunities, setAllCommunities] = useState(cachedCommunitiesList || []);
  const [isLoading, setIsLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(!compact);
  const [autoLinkedCommunity, setAutoLinkedCommunity] = useState(false);

  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const debounceTimerRef = useRef(null);
  const abortControllerRef = useRef(null);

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
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
        if (compact) setIsSearching(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [compact]);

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

  const effectiveSuggestionTags = useMemo(
    () => (Array.isArray(suggestionTags) && suggestionTags.length > 0 ? suggestionTags : selectedTags),
    [suggestionTags, selectedTags]
  );

  // Live debounced auto-suggestion from #tags and plain text when untouched
  useEffect(() => {
    if (!onCommunityChange || disabled || !allCommunities.length) return;
    if (subjectCommunityIds.length > 0) return;
    if (communityId !== undefined && !autoLinkedCommunity) return;

    const timer = setTimeout(() => {
      const matched = inferCommunitySuggestionFromTextAndTags({
        tags: effectiveSuggestionTags,
        text: suggestionText,
        communities: allCommunities,
      });

      if (matched?.id) {
        if (String(communityId || "") !== String(matched.id) || !autoLinkedCommunity) {
          onCommunityChange(matched.id, matched);
          setAutoLinkedCommunity(true);
        }
      } else if (autoLinkedCommunity) {
        onCommunityChange(undefined, null);
        setAutoLinkedCommunity(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [
    allCommunities,
    autoLinkedCommunity,
    communityId,
    disabled,
    effectiveSuggestionTags,
    onCommunityChange,
    subjectCommunityIds.length,
    suggestionText,
  ]);

  const isSingleSlot = maxTotal === 1;
  const manualCommunityCount = communityId && !autoLinkedCommunity ? 1 : 0;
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
    canAddMoreEntities || canPickCommunity || Boolean(onTagsChange);
  const hasAnySelection =
    selectedEntities.length > 0 || Boolean(communityId) || selectedTags.length > 0;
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
        externalId: String(topic.id),
        slug: topic.slug,
        title: topic.title,
        image: topic.cover || null,
        communityId: topic.community?.id || null,
        segmentCount: 0,
      };
      nextEntities = isSingleSlot ? [newEntity] : [...selectedEntities, newEntity];
      onEntitiesChange(nextEntities);
      if (isSingleSlot && onTagsChange && selectedTags.length > 0) {
        onTagsChange([]);
      }
    }

    // Refresh inferred context as subjects change, but never override a manual choice or opt-out (null) unless replacing in single-slot mode.
    if ((isSingleSlot || communityId === undefined || autoLinkedCommunity) && onCommunityChange) {
      const distinctIds = [
        ...new Set(
          nextEntities
            .map((entity) => entity?.communityId)
            .filter(Boolean)
            .map(String)
        ),
      ];
      if (distinctIds.length === 1) {
        const matchedComm =
          topic.community?.id && String(topic.community.id) === distinctIds[0]
            ? topic.community
            : allCommunities.find((c) => String(c.id) === distinctIds[0]) || null;
        onCommunityChange(distinctIds[0], matchedComm);
        setAutoLinkedCommunity(true);
      } else {
        onCommunityChange(undefined, null);
        setAutoLinkedCommunity(false);
      }
    }

    setQuery("");
    setTopicSuggestions([]);
    setCommunitySuggestions([]);
    setIsOpen(false);
    if (compact) setIsSearching(false);
  };

  const handleSelectCommunity = (community) => {
    if (onCommunityChange && canPickCommunity) {
      if (isSingleSlot && onEntitiesChange && selectedEntities.length > 0) {
        onEntitiesChange([]);
      }
      if (isSingleSlot && onTagsChange && selectedTags.length > 0) {
        onTagsChange([]);
      }
      onCommunityChange(community.id, community);
      setAutoLinkedCommunity(false);
    }
    setQuery("");
    setTopicSuggestions([]);
    setCommunitySuggestions([]);
    setIsOpen(false);
    if (compact) setIsSearching(false);
  };

  const handleRemoveEntity = (index) => {
    if (locked && index === 0) return;
    const updated = selectedEntities.filter((_, i) => i !== index);
    onEntitiesChange?.(updated);
    if (autoLinkedCommunity && onCommunityChange) {
      const distinctIds = [
        ...new Set(
          updated
            .map((entity) => entity?.communityId)
            .filter(Boolean)
            .map(String)
        ),
      ];
      if (distinctIds.length === 1) {
        const matchedComm = allCommunities.find((c) => String(c.id) === distinctIds[0]) || null;
        onCommunityChange(distinctIds[0], matchedComm);
        setAutoLinkedCommunity(true);
      } else {
        onCommunityChange(undefined, null);
        setAutoLinkedCommunity(false);
      }
    }
  };

  const handleClearCommunity = () => {
    onCommunityChange?.(null, null);
    setAutoLinkedCommunity(false);
  };

  const customTagCheck = useMemo(
    () => (query.trim().length >= 2 ? validateCustomTopicTag(query) : null),
    [query]
  );

  const handleCreateTagFallback = () => {
    const result = validateCustomTopicTag(query);
    if (!result.valid) return;
    if (onTagsChange) {
      if (isSingleSlot) {
        if (onEntitiesChange && selectedEntities.length > 0 && !locked) {
          onEntitiesChange([]);
        }
        if (onCommunityChange && communityId) {
          onCommunityChange(null, null);
          setAutoLinkedCommunity(false);
        }
        onTagsChange([result.slug]);
      } else if (!selectedTags.includes(result.slug)) {
        onTagsChange([...selectedTags, result.slug]);
      }
    } else {
      onAddTagFallback?.(result.slug);
    }
    setQuery("");
    setIsOpen(false);
    if (compact) setIsSearching(false);
  };

  const handleRemoveTag = (tagToRemove) => {
    if (!onTagsChange) return;
    onTagsChange(selectedTags.filter((t) => t !== tagToRemove));
  };

  return (
    <div ref={containerRef} className="relative w-full">
      {!compact && label && (
        <label className="block text-xs font-bold text-foreground mb-1.5">
          {label}{" "}
          <span className="font-normal text-muted-foreground">
            (optional — auto-routes to the right community)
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
              className={`inline-flex items-center gap-1.5 pl-2 pr-2 py-0.5 rounded-full bg-indigo-500/10 border border-indigo-500/25 text-xs font-semibold text-indigo-700 dark:text-indigo-300 ${
                threadsInline && compact && !disabled && canOpenPicker
                  ? "cursor-pointer hover:bg-indigo-500/15 transition-colors"
                  : ""
              }`}
            >
              <Users className="w-3 h-3 shrink-0" />
              <span className="truncate max-w-[200px]">
                {activeCommunity ? activeCommunity.name : "Community"}
              </span>
              {autoLinkedCommunity && (
                <span
                  title={
                    subjectCommunityIds.length > 0
                      ? "Auto-matched from selected subject"
                      : "Auto-matched from your content — click × to remove"
                  }
                  className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-wide text-indigo-600/80 dark:text-indigo-300/80"
                >
                  <Sparkles className="w-2.5 h-2.5" />
                  Auto
                </span>
              )}
              {!disabled && onCommunityChange && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleClearCommunity();
                  }}
                  className="text-indigo-600/70 dark:text-indigo-300/70 hover:text-destructive transition-colors ml-0.5 p-0.5 rounded-full hover:bg-indigo-500/15"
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

          {/* Selected Tag Chips */}
          {selectedTags.map((tag) => {
            const canClickTagToSwap = threadsInline && compact && !disabled && canOpenPicker;
            return (
              <div
                key={`tag-${tag}`}
                onClick={
                  canClickTagToSwap
                    ? () => {
                        setIsSearching(true);
                        setTimeout(() => inputRef.current?.focus(), 40);
                      }
                    : undefined
                }
                title={canClickTagToSwap ? "Click to change topic or community" : undefined}
                className={`inline-flex items-center gap-1 pl-2 pr-1.5 py-0.5 rounded-full bg-muted border border-border text-xs font-semibold text-foreground/90 max-w-[200px] ${
                  canClickTagToSwap ? "cursor-pointer hover:bg-muted/80 transition-colors" : ""
                }`}
              >
                {!threadsInline && <Hash className="w-3 h-3 shrink-0 text-muted-foreground" />}
                <span className="truncate">{formatTopicTagLabel(tag)}</span>
                {!disabled && onTagsChange && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRemoveTag(tag);
                    }}
                    className="text-muted-foreground/70 hover:text-destructive transition-colors p-0.5 rounded-full hover:bg-muted-foreground/15"
                    aria-label={`Remove ${tag}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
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
                : "Add a #tag..."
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
                      className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 hover:bg-indigo-500/10 hover:border-indigo-500/30 hover:text-indigo-700 dark:hover:text-indigo-300 px-2.5 py-1 text-xs font-medium transition-colors"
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
                      <div className="w-7 h-7 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                        <Users className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-foreground truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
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
                              <span className="text-[10px] font-medium text-indigo-600 dark:text-indigo-300 truncate">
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

            {/* No results + safe custom topic fallback */}
            {query.trim().length >= 2 && !isLoading && !showResults && (
              <div className="p-3 text-center">
                <p className="text-xs text-muted-foreground">
                  No subject or community found for &ldquo;{query}&rdquo;.
                </p>
                {(onTagsChange || onAddTagFallback) && customTagCheck && (
                  customTagCheck.valid ? (
                    <button
                      type="button"
                      onClick={handleCreateTagFallback}
                      className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 text-xs font-bold transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Use &ldquo;{customTagCheck.label}&rdquo; as topic</span>
                    </button>
                  ) : (
                    <p className="mt-1.5 text-[11px] font-medium text-destructive/90">
                      {customTagCheck.error}
                    </p>
                  )
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Optional Suggested Tag Chips */}
      {suggestedTags.length > 0 && onTagsChange && (
        <div className="flex flex-wrap items-center gap-1.5 mt-2">
          <span className="text-[11px] text-muted-foreground mr-0.5">Suggested:</span>
          {suggestedTags
            .filter((tag) => !selectedTags.includes(tag))
            .map((tag) => (
              <button
                key={tag}
                type="button"
                disabled={disabled}
                onClick={() => onTagsChange([...selectedTags, tag])}
                className="text-xs bg-secondary/70 hover:bg-secondary px-2 py-0.5 rounded-full transition-colors font-medium text-muted-foreground hover:text-foreground"
              >
                +{tag}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
