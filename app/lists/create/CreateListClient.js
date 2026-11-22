"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import Link from "next/link";
import {
  List,
  ListOrdered,
  ArrowLeft,
  Loader2,
  Layers,
  Trophy,
  RotateCcw,
  Sparkles,
  GitFork,
  ChevronDown,
  Zap,
  Save,
  Earth,
  Lock,
} from "lucide-react";
import { getListUrl } from "@utils/UrlHandler";
import { buildWheelFromList } from "@utils/listToWheelBridge";
import { useLoginPrompt } from "@app/LoginPromptProvider";
import CreateItemPanel from "./components/CreateItemPanel";
import DraftItemsEditor from "./components/DraftItemsEditor";
import AboutTopicPicker, { resolveCommunityByParam } from "@components/AboutTopicPicker";

const LS_DRAFT_KEY = "SpinpapaListDraft";

const DEFAULT_TIERS = [
  { key: "S", label: "S", color: "#EF4444" },
  { key: "A", label: "A", color: "#F97316" },
  { key: "B", label: "B", color: "#EAB308" },
  { key: "C", label: "C", color: "#10B981" },
  { key: "D", label: "D", color: "#3B82F6" },
];

const TIER_PRESETS = [
  {
    id: "classic",
    name: "Classic (S–D)",
    tiers: DEFAULT_TIERS,
  },
  {
    id: "verdict",
    name: "Verdict",
    tiers: [
      { key: "MUST", label: "Must Watch", color: "#10B981" },
      { key: "WORTH", label: "Worth It", color: "#3B82F6" },
      { key: "SOLID", label: "Solid", color: "#EAB308" },
      { key: "SKIP", label: "Skip", color: "#EF4444" },
    ],
  },
  {
    id: "hottake",
    name: "Hot Take",
    tiers: [
      { key: "GOAT", label: "GOAT", color: "#EF4444" },
      { key: "PEAK", label: "Peak", color: "#F97316" },
      { key: "GOOD", label: "Good", color: "#EAB308" },
      { key: "MID", label: "Mid", color: "#10B981" },
      { key: "OVER", label: "Overrated", color: "#64748B" },
    ],
  },
  {
    id: "stars",
    name: "5★ Scale",
    tiers: [
      { key: "5S", label: "5★", color: "#EF4444" },
      { key: "4S", label: "4★", color: "#F97316" },
      { key: "3S", label: "3★", color: "#EAB308" },
      { key: "2S", label: "2★", color: "#10B981" },
      { key: "1S", label: "1★", color: "#3B82F6" },
    ],
  },
];

const LIST_STARTERS = [
  { label: "Top 10 Anime", name: "Top 10 Anime", format: "standard", presetId: "classic", tags: ["anime"] },
  { label: "Movie Night Tier List", name: "Movie Night Tier List", format: "tiered", presetId: "verdict", tags: ["movies"] },
  { label: "Game Tier List", name: "Game Tier List", format: "tiered", presetId: "classic", tags: ["gaming"] },
  { label: "Hot Take Ranking", name: "Hot Take Ranking", format: "tiered", presetId: "hottake", tags: [] },
];

export default function CreateListClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: session } = useSession();
  const openLoginPrompt = useLoginPrompt();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState([]);
  const [format, setFormat] = useState("standard"); // "standard" | "tiered"
  const [tierConfig, setTierConfig] = useState(DEFAULT_TIERS);
  const [isPublic, setIsPublic] = useState(true);
  const communityParam = searchParams.get("community");
  const [communityId, setCommunityId] = useState(undefined);
  const [selectedEntities, setSelectedEntities] = useState([]);
  const [items, setItems] = useState([]);

  useEffect(() => {
    if (!communityParam) return;
    resolveCommunityByParam(communityParam).then((comm) => {
      if (comm?.id) {
        setCommunityId((prev) => prev || comm.id);
      }
    });
  }, [communityParam]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [hasLoadedDraft, setHasLoadedDraft] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [forkedFrom, setForkedFrom] = useState(null); // { listId, name, username }
  const [showDetails, setShowDetails] = useState(false);
  const nameInputRef = useRef(null);

  const suggestionText = useMemo(
    () => [name, description].filter(Boolean).join(" "),
    [name, description]
  );

  // 1. Restore from localStorage or from ?remix= query param on mount
  useEffect(() => {
    if (typeof window === "undefined") return;

    const remixParam = searchParams.get("remix") || searchParams.get("fork");

    if (remixParam) {
      // Fetch parent list to hydrate remix directly
      fetch(`/api/unifiedlist/${remixParam}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.list) {
            const parent = data.list;
            const ts = Date.now();
            const baseName = parent.name || "List";
            setName(baseName.endsWith("(Remix)") ? baseName : `${baseName} (Remix)`);
            setDescription(parent.description || "");
            if (Array.isArray(parent.tags)) setTags(parent.tags);
            if (["standard", "tiered"].includes(parent.format)) setFormat(parent.format);
            if (parent.tierConfig?.length) setTierConfig(parent.tierConfig);
            setForkedFrom({
              listId: String(parent.id || parent._id),
              name: parent.name,
              username: parent.ownerUsername || null,
            });
            const hydrated = (parent.items || []).map((it, idx) => ({
              ...it,
              draftId: `remix-${ts}-${idx}`,
            }));
            setItems(hydrated);
          }
        })
        .catch((err) => console.warn("Failed fetching remix source:", err))
        .finally(() => setHasLoadedDraft(true));
      return;
    }

    try {
      const saved = localStorage.getItem(LS_DRAFT_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") {
          if (parsed.name) setName(parsed.name);
          if (parsed.description) setDescription(parsed.description);
          if (Array.isArray(parsed.tags)) setTags(parsed.tags);
          if (parsed.format && ["standard", "tiered"].includes(parsed.format)) {
            setFormat(parsed.format);
          }
          if (Array.isArray(parsed.tierConfig) && parsed.tierConfig.length > 0) {
            setTierConfig(parsed.tierConfig);
          }
          if (typeof parsed.isPublic === "boolean") {
            setIsPublic(parsed.isPublic);
          }
          if (parsed.communityId !== undefined) {
            setCommunityId(parsed.communityId ? String(parsed.communityId) : null);
          }
          if (Array.isArray(parsed.relatedTopics)) setSelectedEntities(parsed.relatedTopics);
          if (parsed.forkedFrom?.listId) {
            setForkedFrom(parsed.forkedFrom);
          }
          if (Array.isArray(parsed.items) && parsed.items.length > 0) {
            // Ensure every item has a unique draftId for stable keying
            const hydrated = parsed.items.map((it, idx) => ({
              ...it,
              draftId: it.draftId || `draft-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            }));
            setItems(hydrated);
          }
        }
      }
    } catch (e) {
      console.warn("Failed to load draft list from localStorage:", e);
    } finally {
      setHasLoadedDraft(true);
    }
  }, [searchParams]);

  // 2. Auto-save draft changes to localStorage (debounced) + instant sync on app background
  const saveDraftToStorage = useCallback(() => {
    if (!hasLoadedDraft || typeof window === "undefined" || loading) return;
    try {
      if (!name.trim() && !description.trim() && items.length === 0) {
        localStorage.removeItem(LS_DRAFT_KEY);
        return;
      }
      const draftObj = {
        name,
        description,
        tags,
        format,
        tierConfig,
        isPublic,
        communityId,
        relatedTopics: selectedEntities,
        items,
        forkedFrom,
        updatedAt: Date.now(),
      };
      localStorage.setItem(LS_DRAFT_KEY, JSON.stringify(draftObj));
    } catch (e) {
      console.warn("Failed to save draft to localStorage:", e);
    }
  }, [name, description, tags, format, tierConfig, isPublic, communityId, selectedEntities, items, forkedFrom, hasLoadedDraft, loading]);

  useEffect(() => {
    if (!hasLoadedDraft || typeof window === "undefined") return;

    const timer = setTimeout(() => {
      saveDraftToStorage();
    }, 300);

    return () => clearTimeout(timer);
  }, [saveDraftToStorage, hasLoadedDraft]);

  // Protect draft from mobile tab switching or background reclamation
  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleVisibilityOrPageHide = () => {
      saveDraftToStorage();
    };

    window.addEventListener("visibilitychange", handleVisibilityOrPageHide);
    window.addEventListener("pagehide", handleVisibilityOrPageHide);
    window.addEventListener("beforeunload", handleVisibilityOrPageHide);

    return () => {
      window.removeEventListener("visibilitychange", handleVisibilityOrPageHide);
      window.removeEventListener("pagehide", handleVisibilityOrPageHide);
      window.removeEventListener("beforeunload", handleVisibilityOrPageHide);
    };
  }, [saveDraftToStorage]);

  // Back URL
  const backUrl = session?.user?.name
    ? `/u/${encodeURIComponent(session.user.name.toLowerCase())}`
    : "/lists";

  // Item additions & manipulations
  const handleAddItem = useCallback((newItem) => {
    setItems((prev) => [
      ...prev,
      {
        ...newItem,
        draftId: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      },
    ]);
  }, []);

  const handleAddBulkItems = useCallback((words) => {
    const newItems = words.map((word, idx) => ({
      type: "word",
      word,
      wordData: "",
      draftId: `draft-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    }));
    setItems((prev) => [...prev, ...newItems]);
  }, []);

  const handleUpdateItems = useCallback((updatedItems) => {
    setItems(updatedItems);
  }, []);

  const handleRemoveItem = useCallback((draftId) => {
    setItems((prev) => prev.filter((i) => i.draftId !== draftId));
  }, []);

  const handleResetDraft = () => {
    setName("");
    setDescription("");
    setTags([]);
    setFormat("standard");
    setTierConfig(DEFAULT_TIERS);
    setIsPublic(true);
    setItems([]);
    setForkedFrom(null);
    setError("");
    if (typeof window !== "undefined") {
      localStorage.removeItem(LS_DRAFT_KEY);
    }
    setShowClearConfirm(false);
  };

  const handleSpinDraft = () => {
    const targetUrl = buildWheelFromList({
      list: {
        name: name.trim() || "My List Spin",
        description: description.trim(),
        tags,
        communityId,
        items,
      },
    });
    if (targetUrl) {
      router.push(targetUrl);
    }
  };

  // Submit to API
  async function handleSubmit(e) {
    if (e) e.preventDefault();
    if (!name.trim()) {
      setError("Give your list a name to publish.");
      nameInputRef.current?.focus();
      nameInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    // Auth gate: if user is not logged in, prompt login
    if (!session?.user) {
      if (openLoginPrompt) {
        openLoginPrompt();
      } else {
        router.push("/login?callbackUrl=/lists/create");
      }
      return;
    }

    setLoading(true);
    setError("");

    try {
      const res = await fetch("/api/unifiedlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          tags,
          isPublic,
          communityId,
          relatedTopics: selectedEntities
            .filter((entity) => entity?.type && entity?.externalId)
            .map((entity) => ({ type: entity.type, id: String(entity.externalId) })),
          format,
          tierConfig: format === "tiered" ? tierConfig : undefined,
          forkedFromListId: forkedFrom?.listId || undefined,
          items: items.map((it, idx) => ({
            type: it.type || "word",
            word: it.word || it.name,
            wordData: it.wordData || it.image,
            entityType: it.entityType,
            entityId: it.entityId,
            name: it.name,
            slug: it.slug,
            image: it.image,
            status: it.status || "want",
            tier: it.tier || null,
            rank: idx + 1,
          })),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to create list");
      }

      // Success! Clear the draft from localStorage
      if (typeof window !== "undefined") {
        localStorage.removeItem(LS_DRAFT_KEY);
      }

      const targetUrl = data.url || (data.list ? getListUrl(data.list) : null);
      if (targetUrl && targetUrl !== "#") {
        window.location.href = targetUrl;
      } else {
        router.push("/lists");
      }
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 md:py-10 min-h-screen pb-24 md:pb-12">
      {/* Top Header & Breadcrumb */}
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <Link
          href={backUrl}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors font-medium"
        >
          <ArrowLeft size={16} />
          Back
        </Link>

        {/* Action Bar (Reset / Spin / Save buttons) */}
        <div className="flex items-center gap-2">
          {(name || items.length > 0) && (
            <button
              type="button"
              onClick={() => setShowClearConfirm(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-xl transition-colors border border-border"
            >
              <RotateCcw size={13} />
              <span>Clear Draft</span>
            </button>
          )}

          {items.length > 0 && (
            <button
              type="button"
              onClick={handleSpinDraft}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/25 font-bold text-xs sm:text-sm rounded-xl transition-all active:scale-95"
              title="Spin this draft as a Wheel"
            >
              <Zap size={15} className="fill-current" />
              <span>Spin Draft</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSubmit}
            disabled={loading || (!name.trim() && items.length === 0)}
            className="inline-flex items-center gap-2 px-4 py-2 bg-violet-600 hover:bg-violet-700 text-white font-bold text-sm rounded-xl transition-all shadow-sm shadow-violet-600/20 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Save size={16} />
                <span>Save List</span>
              </>
            )}
          </button>
        </div>
      </div>

      {forkedFrom?.listId && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-violet-500/30 bg-violet-500/5 px-3 py-2 text-xs text-foreground">
          <GitFork size={14} className="text-violet-500 shrink-0" />
          <span className="flex-1 min-w-0 truncate">
            Remixing from {forkedFrom.username ? `@${forkedFrom.username}` : (forkedFrom.name || "original list")}. Your changes save as a new creation.
          </span>
        </div>
      )}

      {/* Clear Draft Confirmation Modal */}
      {showClearConfirm && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-card border border-border rounded-2xl p-6 max-w-sm w-full shadow-xl">
            <h3 className="text-base font-bold text-foreground mb-2">Clear draft list?</h3>
            <p className="text-xs text-muted-foreground mb-5">
              This will remove all entered titles, items, and rankings from your browser storage.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowClearConfirm(false)}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-xl border border-border hover:bg-muted text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleResetDraft}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-xl bg-red-600 hover:bg-red-700 text-white"
              >
                Yes, Clear
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Error alert */}
      {error && (
        <div className="mb-6 p-4 rounded-xl bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 text-sm border border-red-200 dark:border-red-800/50 flex items-center justify-between">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError("")}
            className="text-xs font-bold underline ml-2"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Workspace Layout */}
      <div className="space-y-5">
        {/* Section 1: List Metadata & Format Settings */}
        <div className="bg-card border border-border shadow-xs rounded-2xl p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-violet-100 dark:bg-violet-900/40 text-violet-600 dark:text-violet-400 rounded-xl">
                <List size={18} />
              </div>
              <h1 className="text-lg sm:text-xl font-black text-foreground">Create List</h1>
              {items.length > 0 && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-violet-50 dark:bg-violet-950/40 text-violet-600 dark:text-violet-400 border border-violet-200 dark:border-violet-800/50">
                  {items.length} {items.length === 1 ? "Item" : "Items"}
                </span>
              )}
            </div>

            {/* Prominent 2-Tab Format Switch */}
            <div
              role="group"
              aria-label="List format"
              className="inline-flex items-center rounded-xl bg-muted/60 p-1 border border-border/60"
            >
              <button
                type="button"
                onClick={() => setFormat("standard")}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                  format === "standard"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <ListOrdered size={13} />
                <span>Ranked List</span>
              </button>
              <button
                type="button"
                onClick={() => setFormat("tiered")}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                  format === "tiered"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Trophy size={13} className={format === "tiered" ? "text-amber-500" : ""} />
                <span>Tier Board</span>
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {/* List Title */}
            <div>
              <input
                ref={nameInputRef}
                id="listName"
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError("");
                }}
                placeholder="Name your list (e.g. Best Sci-Fi Movies of All Time)"
                aria-label="List Name"
                className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm sm:text-base font-bold focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all placeholder:text-muted-foreground/60 placeholder:font-medium"
                required
              />
            </div>

            {/* 1-Tap Starter Chips when starting from a blank slate */}
            {!name.trim() && items.length === 0 && !forkedFrom?.listId && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-muted-foreground mr-0.5">
                  Try a starter:
                </span>
                {LIST_STARTERS.map((starter) => (
                  <button
                    key={starter.label}
                    type="button"
                    onClick={() => {
                      setName(starter.name);
                      setFormat(starter.format);
                      const matchedPreset = TIER_PRESETS.find((p) => p.id === starter.presetId);
                      if (matchedPreset) setTierConfig(matchedPreset.tiers);
                      if (starter.tags.length > 0) {
                        setTags((prev) => Array.from(new Set([...prev, ...starter.tags])));
                      }
                      setError("");
                    }}
                    className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-muted/50 hover:bg-violet-500/10 hover:text-violet-600 dark:hover:text-violet-400 border border-border/70 hover:border-violet-500/30 text-muted-foreground transition-colors"
                  >
                    + {starter.label}
                  </button>
                ))}
              </div>
            )}

            <AboutTopicPicker
              compact
              entities={selectedEntities}
              onEntitiesChange={(nextEntities) => {
                setSelectedEntities(nextEntities);
                // Also sync selected subject slugs as tags so list feed matching works seamlessly
                const subjectTags = nextEntities
                  .map((e) => (e.slug || e.title || "").toLowerCase().trim())
                  .filter(Boolean);
                if (subjectTags.length > 0) {
                  setTags((prev) => Array.from(new Set([...prev, ...subjectTags])));
                }
              }}
              communityId={communityId}
              onCommunityChange={setCommunityId}
              tags={tags}
              onTagsChange={setTags}
              suggestionText={suggestionText}
              suggestionTags={tags}
              disabled={loading}
            />

            {/* Compact Options Row: Description toggle + Visibility pill */}
            <div className="flex items-center justify-between flex-wrap gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setShowDetails((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors py-1 select-none"
              >
                <ChevronDown
                  size={15}
                  className={`transition-transform duration-200 ${
                    showDetails || description.trim() ? "rotate-180" : ""
                  }`}
                />
                <span>
                  {showDetails || description.trim()
                    ? "Hide description"
                    : "+ Add description (optional)"}
                </span>
                {description.trim() && (
                  <span className="w-1.5 h-1.5 rounded-full bg-violet-500 inline-block ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setIsPublic((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-border/70 bg-muted/30 hover:bg-muted text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
                title={isPublic ? "Public list (click to make private)" : "Private list (click to make public)"}
              >
                {isPublic ? <Earth size={13} /> : <Lock size={13} />}
                <span>{isPublic ? "Public" : "Private"}</span>
              </button>
            </div>

            {(showDetails || description.trim()) && (
              <div className="space-y-2 pt-2 border-t border-border/40 animate-in fade-in slide-in-from-top-1 duration-150">
                <div className="flex items-center justify-between">
                  <label htmlFor="listDesc" className="block text-xs font-bold text-foreground">
                    Description <span className="text-muted-foreground font-normal">(Optional)</span>
                  </label>
                  <span className="text-[11px] text-muted-foreground">
                    {description.length}/300
                  </span>
                </div>
                <textarea
                  id="listDesc"
                  rows={2}
                  maxLength={300}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Add notes, context, or why you ranked these items this way..."
                  className="w-full px-3.5 py-2 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all resize-y min-h-[68px]"
                />
              </div>
            )}
          </div>

          {format === "tiered" && (
            <div className="pt-2 border-t border-border/40 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-muted-foreground mr-1">
                Tier preset:
              </span>
              {TIER_PRESETS.map((preset) => {
                const isActive =
                  tierConfig.length === preset.tiers.length &&
                  tierConfig.every((t, i) => t.key === preset.tiers[i]?.key);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      const prevIndexByKey = new Map(
                        tierConfig.map((t, idx) => [t.key, idx])
                      );
                      setTierConfig(preset.tiers);
                      setItems((prev) =>
                        prev.map((it) => {
                          if (!it.tier) return it;
                          const oldIdx = prevIndexByKey.get(it.tier);
                          if (oldIdx === undefined) return it;
                          const nextTier =
                            preset.tiers[Math.min(oldIdx, preset.tiers.length - 1)]?.key || null;
                          return { ...it, tier: nextTier };
                        })
                      );
                    }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                      isActive
                        ? "bg-violet-600 text-white border-violet-600"
                        : "bg-muted/40 text-muted-foreground border-border hover:text-foreground hover:bg-muted"
                    }`}
                  >
                    {preset.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Section 2: Interactive Item Adder (Omnibox + Bulk + Image) */}
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Sparkles size={16} className="text-violet-600 dark:text-violet-400" />
              <span>Add Items</span>
            </h3>
          </div>

          <CreateItemPanel onAddItem={handleAddItem} onAddBulkItems={handleAddBulkItems} />
        </div>

        {/* Section 3: Draft Items Preview & Interactive Ordering / Tiering */}
        <div className="space-y-3 pt-2">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Layers size={16} className="text-violet-600 dark:text-violet-400" />
              <span>Items ({items.length})</span>
            </h3>
          </div>

          <DraftItemsEditor
            items={items}
            format={format}
            tierConfig={tierConfig}
            onUpdateItems={handleUpdateItems}
            onRemoveItem={handleRemoveItem}
          />
        </div>

        {/* Bottom Return Link */}
        <div className="pt-3 flex items-center justify-between border-t border-border/60">
          <Link
            href={backUrl}
            className="text-xs text-muted-foreground hover:text-foreground font-semibold"
          >
            Cancel &amp; Return
          </Link>
        </div>
      </div>

      {/* Sticky Mobile Floating Publish Bar */}
      <div
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-background/95 backdrop-blur-md border-t border-border px-4 py-3 shadow-lg"
        style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      >
        <div className="flex items-center justify-between gap-3 max-w-md mx-auto">
          <div className="flex flex-col min-w-0">
            <span className="text-xs font-bold text-foreground truncate">
              {name.trim() || "Untitled List"}
            </span>
            <span className="text-[11px] text-muted-foreground">
              {items.length} {items.length === 1 ? "item added" : "items added"}
            </span>
          </div>

          <button
            type="button"
            onClick={handleSubmit}
            disabled={loading || (!name.trim() && items.length === 0)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-violet-600 hover:bg-violet-700 active:scale-95 text-white font-bold text-xs rounded-xl transition-all shadow-sm shadow-violet-600/25 disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
          >
            {loading ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Save size={14} />
                <span>Publish List</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
