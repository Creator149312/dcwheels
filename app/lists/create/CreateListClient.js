"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import Link from "next/link";
import {
  ListOrdered,
  ArrowLeft,
  Loader2,
  Trophy,
  RotateCcw,
  GitFork,
  ChevronDown,
  Save,
  Earth,
  Lock,
} from "lucide-react";
import { getListUrl } from "@utils/UrlHandler";
import { useLoginPrompt } from "@app/LoginPromptProvider";
import toast from "react-hot-toast";
import CreateItemPanel from "./components/CreateItemPanel";
import DraftItemsEditor from "./components/DraftItemsEditor";
import AboutTopicPicker, { resolveCommunityByParam } from "@components/AboutTopicPicker";

const LS_DRAFT_KEY = "SpinpapaListDraft";
const MAX_LIST_ITEMS = 250;
const RESERVED_LIST_NAMES = new Set(["saved", "favorites", "my collection"]);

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
  { label: "Top 10 Anime", name: "Top 10 Anime", format: "ranked", presetId: "classic", category: "anime" },
  { label: "Movie Night Tier List", name: "Movie Night Tier List", format: "tiered", presetId: "verdict", category: "movie" },
  { label: "Game Tier List", name: "Game Tier List", format: "tiered", presetId: "classic", category: "game" },
  { label: "Hot Take Ranking", name: "Hot Take Ranking", format: "tiered", presetId: "hottake", category: "all" },
];

export default function CreateListClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editListId = searchParams.get("edit");
  const isEditMode = Boolean(editListId);
  const topicPageIdParam = searchParams.get("cr_topic_page_id");
  const queryTopicType = searchParams.get("cr_type");
  const queryTopicId = searchParams.get("cr_id");
  const { data: session } = useSession();
  const openLoginPrompt = useLoginPrompt();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [format, setFormat] = useState("ranked");
  const [tierConfig, setTierConfig] = useState(DEFAULT_TIERS);
  const [isPublic, setIsPublic] = useState(true);
  const communityParam = topicPageIdParam ? null : searchParams.get("community");
  const [communityId, setCommunityId] = useState(undefined);
  const [selectedEntities, setSelectedEntities] = useState(() => {
    if (
      editListId ||
      searchParams.get("remix") ||
      searchParams.get("fork") ||
      !topicPageIdParam ||
      !queryTopicType ||
      !queryTopicId
    ) {
      return [];
    }
    return [{
      type: queryTopicType,
      topicPageId: topicPageIdParam,
      externalId: queryTopicId,
      slug: searchParams.get("cr_slug") || "",
      title: searchParams.get("cr_title") || queryTopicId,
    }];
  });
  const [items, setItems] = useState([]);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const [itemPanelBusy, setItemPanelBusy] = useState(false);
  const [itemCategory, setItemCategory] = useState("all");

  useEffect(() => {
    if (!communityParam) return;
    resolveCommunityByParam(communityParam).then((comm) => {
      if (comm?.id) {
        setCommunityId((prev) => prev || comm.id);
      }
    });
  }, [communityParam]);
  const [loading, setLoading] = useState(false);
  const [savedWithoutLink, setSavedWithoutLink] = useState(false);
  const [editConflict, setEditConflict] = useState(false);
  const [editReturnUrl, setEditReturnUrl] = useState("/lists");
  const [editUpdatedAt, setEditUpdatedAt] = useState(null);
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

  // Load an existing list for explicit editing, otherwise restore a draft/remix.
  useEffect(() => {
    if (typeof window === "undefined") return;

    if (editListId) {
      fetch(`/api/unifiedlist/${encodeURIComponent(editListId)}?edit=1`)
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.list) throw new Error(data.error || "Couldn't load this list for editing.");
          const existing = data.list;
          setName(existing.name || "");
          setDescription(existing.description || "");
          setFormat(existing.format === "tiered" ? "tiered" : "ranked");
          if (existing.tierConfig?.length) setTierConfig(existing.tierConfig);
          setIsPublic(existing.isPublic ?? true);
          setCommunityId(
            existing.topicPageId || existing.topicPage?._id
              ? null
              : existing.communityId || null
          );
          const existingTopics = Array.isArray(existing.relatedTopics)
            ? existing.relatedTopics.map((topic) => ({
                ...topic,
                externalId: String(topic.externalId || topic.id || ""),
                title: topic.title || topic.slug || String(topic.id || ""),
              }))
            : [];
          if (existing.topicPage?._id) {
            setSelectedEntities([
              {
                type: existing.topicPage.type,
                topicPageId: String(existing.topicPage._id),
                externalId: String(existing.topicPage.relatedId || existing.topicPage._id),
                slug: existing.topicPage.slug || "",
                title: existing.topicPage.title || existing.topicPage.slug || "Topic Page",
                image: existing.topicPage.cover || null,
              },
              ...existingTopics.filter((topic) =>
                String(topic.externalId) !== String(existing.topicPage.relatedId || existing.topicPage._id)
              ),
            ]);
          } else {
            setSelectedEntities(existingTopics);
          }
          setForkedFrom(existing.forkedFrom?.listId ? existing.forkedFrom : null);
          setItems((existing.items || []).map((item, index) => ({
            ...item,
            draftId: `edit-${item._id || index}`,
          })));
          setEditReturnUrl(getListUrl(existing));
          setEditUpdatedAt(existing.updatedAt || null);
        })
        .catch((loadError) => setError(loadError.message))
        .finally(() => setHasLoadedDraft(true));
      return;
    }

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
            if (["standard", "ranked", "tiered"].includes(parent.format)) {
              setFormat(parent.format === "standard" ? "ranked" : parent.format);
            }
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
          if (["standard", "ranked", "tiered"].includes(parsed.format)) {
            setFormat(parsed.format === "standard" ? "ranked" : parsed.format);
          }
          if (Array.isArray(parsed.tierConfig) && parsed.tierConfig.length > 0) {
            setTierConfig(parsed.tierConfig);
          }
          if (typeof parsed.isPublic === "boolean") {
            setIsPublic(parsed.isPublic);
          }
          if (parsed.communityId !== undefined) {
            setCommunityId(
              parsed.topicPageId
                ? null
                : parsed.communityId
                  ? String(parsed.communityId)
                  : null
            );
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
  }, [editListId, searchParams]);

  // 2. Auto-save draft changes to localStorage (debounced) + instant sync on app background
  const saveDraftToStorage = useCallback(() => {
    if (isEditMode || !hasLoadedDraft || typeof window === "undefined" || loading) return;
    try {
      if (!name.trim() && !description.trim() && items.length === 0) {
        localStorage.removeItem(LS_DRAFT_KEY);
        return;
      }
      const safeDraftItems = items.map((it) => ({
        ...it,
        // Never persist raw base64 data URLs in localStorage to avoid QuotaExceededError
        wordData:
          typeof it.wordData === "string" && it.wordData.startsWith("data:")
            ? ""
            : it.wordData,
        image:
          typeof it.image === "string" && it.image.startsWith("data:")
            ? ""
            : it.image,
      }));
      const draftObj = {
        name,
        description,
        format,
        tierConfig,
        isPublic,
        communityId,
        relatedTopics: selectedEntities,
        items: safeDraftItems,
        forkedFrom,
        updatedAt: Date.now(),
      };
      localStorage.setItem(LS_DRAFT_KEY, JSON.stringify(draftObj));
    } catch (e) {
      console.warn("Failed to save draft to localStorage:", e);
    }
  }, [isEditMode, name, description, format, tierConfig, isPublic, communityId, selectedEntities, items, forkedFrom, hasLoadedDraft, loading]);

  useEffect(() => {
    if (!hasLoadedDraft || typeof window === "undefined") return;

    const debounceMs = items.length > 20 ? 750 : 400;
    const timer = setTimeout(() => {
      saveDraftToStorage();
    }, debounceMs);

    return () => clearTimeout(timer);
  }, [saveDraftToStorage, hasLoadedDraft, items.length]);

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
    ? isEditMode ? editReturnUrl : `/u/${encodeURIComponent(session.user.name.toLowerCase())}`
    : "/lists";

  // Item additions & manipulations
  const handleAddItem = useCallback((newItem) => {
    const prev = itemsRef.current;
    if (prev.length >= MAX_LIST_ITEMS) {
      toast.error(`Lists can hold up to ${MAX_LIST_ITEMS} items.`);
      return false;
    }
    if (
        newItem?.type === "entity" &&
        newItem.entityType &&
        newItem.entityId != null &&
        prev.some(
          (it) =>
            it.type === "entity" &&
            it.entityType === newItem.entityType &&
            String(it.entityId) === String(newItem.entityId)
        )
    ) {
      toast("Already in your list");
      return false;
    }
    const next = [...prev, {
      ...newItem,
      draftId: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    }];
    itemsRef.current = next;
    setItems(next);
    return true;
  }, []);

  const handleAddBulkItems = useCallback((words, tier = null) => {
    const prev = itemsRef.current;
    const remaining = Math.max(0, MAX_LIST_ITEMS - prev.length);
    if (words.length > remaining) {
      toast.error(`Only ${remaining} more item${remaining === 1 ? "" : "s"} can be added (maximum ${MAX_LIST_ITEMS}).`);
      return false;
    }
    const newItems = words.map((word, idx) => ({
        type: "word",
        word,
        wordData: "",
        tier: tier || null,
        draftId: `draft-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    }));
    const next = [...prev, ...newItems];
    itemsRef.current = next;
    setItems(next);
    return true;
  }, []);

  const handleUpdateItems = useCallback((updatedItems) => {
    itemsRef.current = updatedItems;
    setItems(updatedItems);
  }, []);

  const handleRemoveItem = useCallback((draftId) => {
    const updatedItems = itemsRef.current.filter((item) => item.draftId !== draftId);
    itemsRef.current = updatedItems;
    setItems(updatedItems);
  }, []);

  const handleResetDraft = () => {
    setName("");
    setDescription("");
    setFormat("ranked");
    setTierConfig(DEFAULT_TIERS);
    setIsPublic(true);
    setItems([]);
    itemsRef.current = [];
    setForkedFrom(null);
    setError("");
    if (typeof window !== "undefined") {
      localStorage.removeItem(LS_DRAFT_KEY);
    }
    setShowClearConfirm(false);
  };

  // Submit to API
  async function handleSubmit(e) {
    if (e) e.preventDefault();
    if (itemPanelBusy || loading || savedWithoutLink || !hasLoadedDraft) return;
    const trimmedName = name.trim();
    const trimmedDesc = description.trim();

    if (!trimmedName) {
      setError("Give your list a name to publish.");
      nameInputRef.current?.focus();
      nameInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    if (trimmedName.length < 2 || !/[a-z0-9]/i.test(trimmedName)) {
      setError("List name must be at least 2 characters and include a letter or number.");
      nameInputRef.current?.focus();
      nameInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    if (RESERVED_LIST_NAMES.has(trimmedName.toLowerCase())) {
      setError(`"${trimmedName}" is a reserved list name. Please choose a different name.`);
      nameInputRef.current?.focus();
      nameInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    const descriptionLimit = isEditMode ? 1000 : 300;
    if (trimmedDesc.length > descriptionLimit) {
      setError(`Description must be ${descriptionLimit} characters or less.`);
      return;
    }

    if (items.length > MAX_LIST_ITEMS) {
      setError(`Lists can have at most ${MAX_LIST_ITEMS} items.`);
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
      const requestItems = items.map((it, idx) => {
        const imageData = it.wordData || it.image;
        return {
          ...(isEditMode && it._id ? { _id: it._id } : {}),
          type: it.type || "word",
          word: it.word || it.name,
          wordData: isEditMode && typeof imageData === "string" && imageData.startsWith("data:") ? undefined : imageData,
          entityType: it.entityType,
          entityId: it.entityId,
          name: it.name,
          slug: it.slug,
          image: isEditMode && typeof it.image === "string" && it.image.startsWith("data:") ? undefined : it.image,
          status: it.status || "want",
          tier: it.tier || null,
          rank: idx + 1,
        };
      });
      const requestBody = {
        name: trimmedName,
        description: trimmedDesc,
        format,
        ...(format === "tiered" ? { tierConfig } : {}),
        ...(isEditMode
          ? { items: requestItems, expectedUpdatedAt: editUpdatedAt }
          : {
              isPublic,
              forkedFromListId: forkedFrom?.listId || undefined,
              items: requestItems,
            }),
        communityId,
        topicPageId: communityId
          ? null
          : selectedEntities.find((entity) => entity?.topicPageId)?.topicPageId || null,
        relatedTopics: selectedEntities
          .filter((entity) => entity?.type && entity?.externalId)
          .map((entity) => ({ type: entity.type, id: String(entity.externalId) })),
      };
      const res = await fetch(isEditMode ? `/api/unifiedlist/${encodeURIComponent(editListId)}` : "/api/unifiedlist", {
        method: isEditMode ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        const saveError = new Error(
          data.error ||
            (res.status === 413
              ? "List payload is too large. Try removing oversized images."
              : "Failed to create list. Please try again.")
        );
        saveError.status = res.status;
        throw saveError;
      }

      const targetUrl = isEditMode ? editReturnUrl : data.url || (data.list ? getListUrl(data.list) : null);
      if (!targetUrl || targetUrl === "#") {
        setError("Your list was saved, but its link was not returned. Find it in your profile before trying again.");
        setSavedWithoutLink(true);
        setLoading(false);
        return;
      }

      if (!isEditMode) {
        try {
          localStorage.removeItem(LS_DRAFT_KEY);
        } catch (storageError) {
          console.warn("List saved, but the local draft could not be cleared:", storageError);
        }
      }
      router.push(targetUrl);
    } catch (err) {
      setError(err.message);
      if (isEditMode && err.status === 409) setEditConflict(true);
      setLoading(false);
    }
  }

  const unrankedCount = format === "tiered" ? items.filter((it) => !it.tier).length : 0;
  const activeTierPreset = TIER_PRESETS.find(
    (preset) =>
      tierConfig.length === preset.tiers.length &&
      tierConfig.every((t, i) => t.key === preset.tiers[i]?.key)
  );
  const detailsBadgeCount =
    (description.trim() ? 1 : 0) +
    (selectedEntities.length > 0 ? 1 : 0) +
    (communityId ? 1 : 0) +
    (!isPublic ? 1 : 0);

  if (isEditMode && !hasLoadedDraft) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">Loading list editor…</div>;
  }

  if (isEditMode && error && !name) {
    return (
      <div className="max-w-xl mx-auto px-4 py-12">
        <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>
        <Link href={editReturnUrl} className="text-sm font-semibold text-primary hover:underline">Return to list</Link>
      </div>
    );
  }

  return (
    <div
      className={`max-w-4xl mx-auto px-3.5 sm:px-4 py-4 md:py-8 min-h-screen ${
        format === "tiered" && unrankedCount > 0 ? "pb-60 md:pb-12" : "pb-36 md:pb-12"
      }`}
    >
      {/* Compact Top Bar */}
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <Link
          href={backUrl}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors font-medium"
        >
          <ArrowLeft size={16} />
          <span>Back</span>
        </Link>

        {/* Action Bar */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {!isEditMode && (name || items.length > 0) && (
            <button
              type="button"
              disabled={itemPanelBusy}
              onClick={() => setShowClearConfirm(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-muted-foreground hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-xl transition-colors border border-border"
              title="Clear draft"
            >
              <RotateCcw size={13} />
              <span className="hidden sm:inline">Clear</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSubmit}
            disabled={loading || !hasLoadedDraft || savedWithoutLink || editConflict || itemPanelBusy || (!name.trim() && items.length === 0)}
            className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-1.5 sm:py-2 bg-violet-600 hover:bg-violet-700 text-white font-bold text-xs sm:text-sm rounded-xl transition-all shadow-sm shadow-violet-600/20 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {savedWithoutLink ? <span>Saved</span> : loading ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Save size={15} />
                <span>{isEditMode ? "Save changes" : "Save"}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {!isEditMode && forkedFrom?.listId && (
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
          {editConflict ? (
            <button type="button" onClick={() => window.location.reload()} className="text-xs font-bold underline ml-2">
              Reload list
            </button>
          ) : (
            <button type="button" onClick={() => setError("")} className="text-xs font-bold underline ml-2">
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* Main Workspace Layout — Minimal Mobile-First Order: Title & Format -> Add Items -> Board -> Collapsible Details */}
      <div className="space-y-4">
        {/* Section 1: Minimal Title + Format Switch */}
        <div className="bg-card border border-border shadow-xs rounded-2xl p-3.5 sm:p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            {/* Prominent 2-Tab Format Switch */}
            <div
              role="group"
              aria-label="List format"
              className="inline-flex items-center rounded-xl bg-muted/60 p-1 border border-border/60"
            >
              <button
                type="button"
                disabled={itemPanelBusy}
                onClick={() => setFormat("ranked")}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                  format === "ranked"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <ListOrdered size={13} />
                <span>Ranked List</span>
              </button>
              <button
                type="button"
                disabled={itemPanelBusy}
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

            {items.length > 0 && (
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-violet-50 dark:bg-violet-950/40 text-violet-600 dark:text-violet-400 border border-violet-200 dark:border-violet-800/50">
                {items.length} {items.length === 1 ? "item" : "items"}
              </span>
            )}
          </div>

          {/* List Title */}
          <input
            ref={nameInputRef}
            id="listName"
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError("");
            }}
            placeholder={
              format === "tiered"
                ? "Name your tier list (e.g. Best Anime Arcs)"
                : "Name your list (e.g. Best Sci-Fi Movies)"
            }
            aria-label="List Name"
            className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm sm:text-base font-bold focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all placeholder:text-muted-foreground/60 placeholder:font-medium"
            required
          />

          {/* 1-Tap Starter Chips when starting from a blank slate */}
          {!name.trim() && items.length === 0 && !forkedFrom?.listId && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap pt-0.5">
              <span className="text-[11px] font-medium text-muted-foreground shrink-0">
                Try:
              </span>
              {LIST_STARTERS.map((starter) => (
                <button
                  key={starter.label}
                  type="button"
                  disabled={itemPanelBusy}
                  onClick={() => {
                    setName(starter.name);
                    setFormat(starter.format);
                    const matchedPreset = TIER_PRESETS.find((p) => p.id === starter.presetId);
                    if (matchedPreset) setTierConfig(matchedPreset.tiers);
                    if (starter.category) {
                      setItemCategory(starter.category);
                    }
                    setError("");
                  }}
                  className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-muted/50 hover:bg-violet-500/10 hover:text-violet-600 dark:hover:text-violet-400 border border-border/70 hover:border-violet-500/30 text-muted-foreground transition-colors"
                >
                  + {starter.label}
                </button>
              ))}
            </div>
          )}
          {items.filter((item) => item?.type === "entity").length < 5 && (
            <p className="text-xs text-muted-foreground">
              Add {5 - items.filter((item) => item?.type === "entity").length} more catalog item
              {5 - items.filter((item) => item?.type === "entity").length === 1 ? "" : "s"} for discovery feeds.
            </p>
          )}
        </div>

        {/* Section 2 & 3: In Tier Board mode, Board sits at top and Adder lives inside the Unranked Pool directly below it */}
        {format === "tiered" ? (
          <DraftItemsEditor
            items={items}
            format={format}
            tierConfig={tierConfig}
            onUpdateItems={handleUpdateItems}
            onRemoveItem={handleRemoveItem}
            adderSlot={
              <CreateItemPanel
                onAddItem={handleAddItem}
                onAddBulkItems={handleAddBulkItems}
                onBusyChange={setItemPanelBusy}
                existingItems={items}
                selectedType={itemCategory}
                onSelectedTypeChange={setItemCategory}
              />
            }
          />
        ) : (
          <>
            <CreateItemPanel
              onAddItem={handleAddItem}
              onAddBulkItems={handleAddBulkItems}
              onBusyChange={setItemPanelBusy}
              existingItems={items}
              selectedType={itemCategory}
              onSelectedTypeChange={setItemCategory}
            />

            <DraftItemsEditor
              items={items}
              format={format}
              tierConfig={tierConfig}
              onUpdateItems={handleUpdateItems}
              onRemoveItem={handleRemoveItem}
            />
          </>
        )}

        {/* Section 4: Progressive Disclosure — Details, Community, Tags & Tier Presets */}
        <div className="bg-card border border-border shadow-xs rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowDetails((prev) => !prev)}
            className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left hover:bg-muted/30 transition-colors select-none"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-bold text-foreground">
                Details, Community &amp; Settings
              </span>
              {detailsBadgeCount > 0 && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-violet-500/15 text-violet-600 dark:text-violet-400">
                  {detailsBadgeCount}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0 text-[11px] text-muted-foreground">
              <span className="hidden sm:inline">
                {isPublic ? "Public" : "Private"}
                {format === "tiered" && activeTierPreset ? ` · ${activeTierPreset.name}` : ""}
              </span>
              <ChevronDown
                size={15}
                className={`transition-transform duration-200 ${showDetails ? "rotate-180" : ""}`}
              />
            </div>
          </button>

          {showDetails && (
            <div className="px-4 pb-4 pt-2 border-t border-border/50 space-y-3.5 animate-in fade-in slide-in-from-top-1 duration-150">
              <AboutTopicPicker
                compact
                entities={selectedEntities}
                onEntitiesChange={setSelectedEntities}
                communityId={communityId}
                onCommunityChange={setCommunityId}
                suggestionText={suggestionText}
                disabled={loading}
              />

              {/* Description */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="listDesc" className="block text-xs font-bold text-foreground">
                    Description <span className="text-muted-foreground font-normal">(Optional)</span>
                  </label>
                  <span className="text-[11px] text-muted-foreground">
                    {description.length}/{isEditMode ? 1000 : 300}
                  </span>
                </div>
                <textarea
                  id="listDesc"
                  rows={2}
                  maxLength={isEditMode ? 1000 : 300}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Add notes, context, or why you ranked these items this way..."
                  className="w-full px-3.5 py-2 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all resize-y min-h-[68px]"
                />
              </div>

              {/* Tier Presets (Tier Board mode only) */}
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

              {isEditMode ? (
                <p className="pt-2 border-t border-border/40 text-xs text-muted-foreground">
                  Visibility stays {isPublic ? "public" : "private"}.
                </p>
              ) : (
                <div className="pt-2 border-t border-border/40 flex items-center justify-between">
                  <span className="text-xs font-semibold text-muted-foreground">Visibility</span>
                  <button
                    type="button"
                    onClick={() => setIsPublic((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-border/70 bg-muted/30 hover:bg-muted text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
                    title={isPublic ? "Public list (click to make private)" : "Private list (click to make public)"}
                  >
                    {isPublic ? <Earth size={13} /> : <Lock size={13} />}
                    <span>{isPublic ? "Public" : "Private"}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Return Link */}
        <div className="pt-2 flex items-center justify-between border-t border-border/60">
          <Link
            href={backUrl}
            className="text-xs text-muted-foreground hover:text-foreground font-semibold"
          >
            Cancel &amp; Return
          </Link>
        </div>
      </div>

      {/* Sticky Mobile Floating Publish Bar — sits above MobileNavChrome and yields to Tier Unranked Dock */}
      {!(format === "tiered" && unrankedCount > 0) && (
        <div
          className="md:hidden fixed left-0 right-0 z-40 bg-background/95 backdrop-blur-md border-t border-border px-4 py-2.5 shadow-lg"
          style={{ bottom: "calc(3rem + env(safe-area-inset-bottom))" }}
        >
          <div className="flex items-center justify-between gap-3 max-w-md mx-auto">
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-bold text-foreground truncate">
                {name.trim() || (format === "tiered" ? "Untitled Tier List" : "Untitled List")}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {items.length} {items.length === 1 ? "item" : "items"}
              </span>
            </div>

            <button
              type="button"
              onClick={handleSubmit}
              disabled={loading || !hasLoadedDraft || savedWithoutLink || editConflict || itemPanelBusy || (!name.trim() && items.length === 0)}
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
                  <span>{isEditMode ? "Save changes" : "Publish"}</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
