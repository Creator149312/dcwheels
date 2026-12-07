"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import { Trash2, Pencil, Zap, Eye, EyeOff, Loader2, Layers, Trophy, GitFork, Share2, Repeat2, X } from "lucide-react";
import dynamic from "next/dynamic";
import { usePostComposer } from "@app/PostComposerProvider";
import { useLoginPrompt } from "@app/LoginPromptProvider";
import { getListUrl } from "@utils/UrlHandler";
import { buildWheelFromList } from "@utils/listToWheelBridge";
import { renderTierBoardSnapshot } from "@utils/tierBoardSnapshot";

import ListItems from "./components/ListItems";

const TierBoard = dynamic(() => import("./components/TierBoard"), { ssr: false });

// Lazy-loaded — SharePopup is only rendered inside the ⋮ dropdown (owner only,
// click-triggered). Keeps BrandIcons SVGs + react-hot-toast out of the initial chunk.
const SharePopup = dynamic(() => import("@components/SharePopup"), { ssr: false });

// Lazy-loaded — these sections render below the fold and pull in comment/reaction bundles.
const UniversalCommentsSection = dynamic(() => import("@components/UniversalCommentsSection"), { ssr: false });
const StatsBar = dynamic(() => import("@app/(content)/[type]/StatsBar"), { ssr: false });
const AdsUnit = dynamic(() => import("@components/ads/AdsUnit"), { ssr: false });
import { isListAdEligible } from "@/lib/adEligibility";

export default function ListDetailClient({ initialList, listId, listOwnerId }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isContentMode = searchParams.get("mode") === "content";
  const isInitialRemix = searchParams.get("mode") === "remix";
  const { data: session, status } = useSession();
  const openPostComposer = usePostComposer();
  const openLoginPrompt = useLoginPrompt();

  const [list, setList] = useState(initialList);
  // System list if isSystem flag is true or a systemKey is set (covers SYS_SAVED and legacy lists)
  const isSystemList = (initialList?.isSystem ?? false) || !!initialList?.systemKey;
  const [listMenuOpen, setListMenuOpen] = useState(false);
  const [commentCount, setCommentCount] = useState(initialList?.commentCount || 0);
  const [likeCount, setLikeCount] = useState(initialList?.likeCount || 0);
  const [shareCount, setShareCount] = useState(initialList?.shareCount || 0);
  const [forkCount, setForkCount] = useState(initialList?.forkCount || 0);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);

  // In-place Tier Remix sandbox state (lets any visitor tweak & post their own ranking in 10s)
  const [isTierRemixMode, setIsTierRemixMode] = useState(isInitialRemix);
  const [remixItems, setRemixItems] = useState(() => (initialList?.items || []).map((it) => ({ ...it })));
  const [isGeneratingTierPost, setIsGeneratingTierPost] = useState(false);
  const [isRemixHintDismissed, setIsRemixHintDismissed] = useState(false);
  const originalRemixItems = initialList?.items || [];
  const hasTierRemixChanges =
    remixItems.length !== originalRemixItems.length ||
    remixItems.some((item, index) => {
      const originalItem = originalRemixItems[index];
      return (
        !originalItem ||
        String(item._id) !== String(originalItem._id) ||
        (item.tier || null) !== (originalItem.tier || null)
      );
    });

  useEffect(() => {
    if (hasTierRemixChanges) setIsRemixHintDismissed(true);
  }, [hasTierRemixChanges]);

  // Visibility state (sort order is a local UI preference only)
  const [sortBy, setSortBy] = useState("custom");
  const [isPublic, setIsPublic] = useState(initialList?.isPublic ?? true);
  const [activeFormat, setActiveFormat] = useState(() => {
    if (isInitialRemix) return "tiered";
    const viewParam = searchParams.get("view");
    if (viewParam && ["standard", "ranked", "tiered"].includes(viewParam)) {
      return viewParam;
    }
    return initialList?.format || "standard";
  });
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [shareLink, setShareLink] = useState("");
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  useEffect(() => {
    if (!listId || initialList?.isSystem || initialList?.systemKey) return;

    let ignore = false;
    let requestInFlight = false;

    async function refreshMeta() {
      if (requestInFlight || document.visibilityState === "hidden") return;
      requestInFlight = true;
      try {
        const response = await fetch(`/api/activity/list/${encodeURIComponent(listId)}/meta`, {
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error(`List metadata request failed (${response.status})`);
        }
        const { meta } = await response.json();
        if (ignore || !meta) return;

        setLikeCount(meta.likeCount || 0);
        setCommentCount(meta.commentCount || 0);
        setShareCount(meta.shareCount || 0);
        setForkCount(meta.forkCount || 0);
        setList((current) => ({
          ...current,
          likeCount: meta.likeCount || 0,
          commentCount: meta.commentCount || 0,
          shareCount: meta.shareCount || 0,
          forkCount: meta.forkCount || 0,
        }));
        window.dispatchEvent(new CustomEvent("list:comment-count-updated", {
          detail: { entityId: String(listId), count: meta.commentCount || 0 },
        }));
      } catch (error) {
        if (!ignore) console.error("Failed to refresh list metadata:", error);
      } finally {
        requestInFlight = false;
      }
    }

    const handleCommentCountUpdated = (event) => {
      if (String(event.detail?.entityId) !== String(listId)) return;
      setCommentCount(event.detail.count || 0);
    };
    window.addEventListener("list:comment-count-updated", handleCommentCountUpdated);
    refreshMeta();

    const interval = window.setInterval(refreshMeta, 300_000);
    const onFocus = () => refreshMeta();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") refreshMeta();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      ignore = true;
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("list:comment-count-updated", handleCommentCountUpdated);
    };
  }, [initialList?.isSystem, initialList?.systemKey, listId]);

  // isOwner starts false (safe default for guests/cached pages).
  // Resolves client-side after session is known — keeps page ISR-cacheable.
  const [isOwner, setIsOwner] = useState(false);
  useEffect(() => {
    if (status === "loading") return;
    if (status === "unauthenticated" || !listOwnerId) return;
    if (session?.user?.id) {
      setIsOwner(session.user.id === listOwnerId);
    } else if (session) {
      // Old JWT without mongoId — fall back to server-side email lookup
      fetch("/api/auth/me")
        .then((r) => r.json())
        .then(({ userId }) => { if (userId) setIsOwner(userId === listOwnerId); })
        .catch(() => {});
    }
  }, [session, status, listOwnerId]);

  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);

  const listMenuRef = useRef(null);

  // ✅ Close menu when clicking outside
  useEffect(() => {
    function handleClickOutside(e) {
      if (listMenuRef.current && !listMenuRef.current.contains(e.target)) {
        setListMenuOpen(false);
        setDeleteConfirm(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // ✅ Auto-reset delete confirmation
  useEffect(() => {
    if (deleteConfirm) {
      const timer = setTimeout(() => setDeleteConfirm(false), 3000);
      return () => clearTimeout(timer);
    }
  }, [deleteConfirm]);

  // ✅ Delete entire list
  async function deleteList() {
    if (!deleteConfirm) {
      setDeleteConfirm(true);
      return;
    }

    setDeleteSubmitting(true);
    try {
      const res = await fetch(`/api/unifiedlist/${listId}`, { method: "DELETE" });
      if (res.ok) {
        toast.success("List deleted");
        router.push("/lists");
      } else {
        toast.error("Failed to delete list");
      }
    } catch (err) {
      toast.error("An error occurred");
    } finally {
      setDeleteSubmitting(false);
      setDeleteConfirm(false);
    }
  }

  // ✅ Update sort order (local UI preference — not persisted to the list)
  function updateSort(newSortBy) {
    setSortBy(newSortBy);
  }

  // ✅ Publish list to public (one-way door: once public, cannot revert to private)
  async function updateVisibility(newIsPublic) {
    if (!newIsPublic) {
      toast.error("Public lists cannot be made private. You can delete the list if you wish to remove it.");
      return;
    }

    setIsPublic(true);
    setSettingsSaving(true);
    try {
      const res = await fetch(`/api/unifiedlist/${listId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPublic: true }),
      });
      if (res.ok) {
        const data = await res.json();
        const updatedList = data.list || list;
        // Update local list state with full server response
        setList(prev => ({
          ...prev,
          ...updatedList,
          isPublic: true,
        }));
        toast.success("List is now published publicly!");
        if (typeof window !== 'undefined') {
          setShareLink(`${window.location.origin}${getListUrl(updatedList)}`);
        }
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || "Failed to publish list");
        setIsPublic(false); // revert
      }
    } catch (err) {
      console.error("Failed to update visibility:", err);
      toast.error("Failed to publish list");
      setIsPublic(false); // revert
    } finally {
      setSettingsSaving(false);
    }
  }

  // ✅ Spin this list on the home wheel
  function spinList(overrideItems = null, customTitle = null) {
    const targetUrl = buildWheelFromList({
      list,
      overrideItems,
      customTitle,
    });
    if (!targetUrl) return;
    router.push(targetUrl);
  }

  // ✅ Copy this list into the create-page draft so anyone can fix/remix it as their own
  function remixList() {
    const LS_DRAFT_KEY = "SpinpapaListDraft";
    try {
      const existing = JSON.parse(localStorage.getItem(LS_DRAFT_KEY) || "null");
      const hasUnsaved = existing && (existing.name?.trim() || existing.items?.length);
      if (hasUnsaved && !window.confirm("You have an unsaved list draft. Replace it with this remix?")) {
        return;
      }

      const ts = Date.now();
      const draft = {
        name: isOwner ? `${list.name} (Copy)` : list.name,
        description: list.description || "",
        format: activeFormat === "tiered" ? "tiered" : "standard",
        tierConfig: list.tierConfig,
        isPublic: true,
        items: (list.items || []).map((it, idx) => ({
          draftId: `remix-${ts}-${idx}`,
          type: it.type,
          word: it.word,
          wordData: it.wordData,
          entityType: it.entityType,
          entityId: it.entityId,
          name: it.name,
          slug: it.slug,
          image: it.image,
          tier: it.tier || null,
        })),
        forkedFrom: {
          listId: String(listId),
          name: list.name,
          username: list.ownerUsername || null,
        },
        updatedAt: ts,
      };
      localStorage.setItem(LS_DRAFT_KEY, JSON.stringify(draft));
      router.push("/lists/create");
    } catch (err) {
      console.error("Failed to remix list:", err);
      toast.error("Couldn't open this list for editing");
    }
  }

  function updateFormat(newFormat) {
    setActiveFormat(newFormat);
  }

  const listModeLabel =
    activeFormat === "tiered"
      ? list.format === "ranked"
        ? "Ranked"
        : "Collection"
      : activeFormat === "ranked"
      ? "Ranked"
      : "Collection";

  const firstItem = list.items?.[0];
  const coverImage =
    firstItem?.type === "entity" && firstItem?.image
      ? firstItem.image
      : firstItem?.type === "word" &&
        (firstItem?.wordData?.startsWith("data:image") || firstItem?.wordData?.startsWith("http"))
      ? firstItem.wordData
      : null;

  const startTierRemix = () => {
    setRemixItems((list.items || []).map((it) => ({ ...it })));
    setIsRemixHintDismissed(false);
    setActiveFormat("tiered");
    setIsTierRemixMode(true);
  };

  const resetRemixTiers = () => {
    setRemixItems(originalRemixItems.map((it) => ({ ...it })));
  };

  const handlePostTierRanking = async () => {
    if (!session?.user) {
      openLoginPrompt();
      return;
    }
    const itemsToRender = isTierRemixMode && !isOwner ? remixItems : list.items || [];
    const hasTieredItem = itemsToRender.some((it) => Boolean(it.tier));
    if (!hasTieredItem) {
      toast.error("Place at least one item into a tier before posting!");
      return;
    }

    setIsGeneratingTierPost(true);
    try {
      const snapshotDataUrl = await renderTierBoardSnapshot({
        title: list.name,
        tiers: list.tierConfig,
        items: itemsToRender,
      });
      const alreadyMentionsRank = /\b(tier|rank|ranked|ranking)\b/i.test(list.name || "");
      const defaultCaption = alreadyMentionsRank
        ? `My take on ${list.name} — what would you change?`
        : `My version of ${list.name} ranked — what would you change?`;
      openPostComposer({
        initialText: defaultCaption,
        initialImageDataUrl: snapshotDataUrl,
        contentRef: {
          type: "list",
          externalId: String(listId),
          slug: list.slug || "",
          title: list.name,
          image: coverImage || "",
        },
      });
    } catch (err) {
      console.error("Failed to generate tier snapshot:", err);
      toast.error("Couldn't generate tier list image. Please try again.");
    } finally {
      setIsGeneratingTierPost(false);
    }
  };

  return (
    <div className={`relative max-w-4xl mx-auto ${initialList?.systemKey === "SYS_SAVED" ? "" : "px-2 py-2 sm:px-4 sm:py-4 md:px-6 md:py-6"}`}>

      {/* Content Mode Banner */}
      {isContentMode && (
        <div className="mb-4 flex items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-50/80 dark:bg-emerald-950/40 p-3 text-emerald-900 dark:text-emerald-200 backdrop-blur-sm shadow-sm">
          <Zap size={18} className="flex-shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="text-sm font-medium flex-1">You&apos;re in Content Wheel mode. Click <strong>Quick Pick</strong> to load this list into the wheel.</span>
          <button
            onClick={spinList}
            disabled={list.items.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold rounded-full shadow transition-all active:scale-95"
          >
            <Zap size={13} /> Quick Pick
          </button>
        </div>
      )}

      {/* ✅ Header (Clean, borderless typography design) */}
      {isSystemList ? (
        <div className="mb-4 sm:mb-6">
          <button
            onClick={spinList}
            disabled={list.items.length === 0}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-primary hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed text-primary-foreground text-sm font-bold rounded-xl shadow transition-all active:scale-95 group"
          >
            <Zap size={18} className="fill-current group-hover:scale-110 transition-transform" />
            Quick Pick
          </button>
        </div>
      ) : (
        <div className="mb-6 sm:mb-8 pt-1 sm:pt-2">
          {/* Top row: title + owner actions */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap mb-1.5">
                <h1 className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-foreground tracking-tight leading-tight">
                  {list.name}
                </h1>
                {isSystemList && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] sm:text-[10px] font-semibold bg-primary/10 text-primary border border-primary/20">
                    🔒 System
                  </span>
                )}
                {isOwner && !isSystemList && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                      isPublic
                        ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
                        : "bg-muted text-muted-foreground border-border"
                    }`}
                  >
                    {isPublic ? <Eye size={11} /> : <EyeOff size={11} />}
                    <span>{isPublic ? "Public" : "Private"}</span>
                  </span>
                )}
              </div>

              <div className="flex flex-col gap-1.5 mt-1">
                {list.forkedFrom && (
                  <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <GitFork size={12} className="shrink-0" />
                    <span>Remixed from</span>
                    {list.forkedFrom.listId ? (
                      <a href={getListUrl({ slug: list.forkedFrom.slug, id: list.forkedFrom.listId })} className="font-semibold text-foreground hover:underline truncate">
                        {list.forkedFrom.name}
                      </a>
                    ) : (
                      <span className="italic">a list that&apos;s no longer available</span>
                    )}
                    {list.forkedFrom.username && (
                      <>
                        <span>by</span>
                        <a href={`/u/${encodeURIComponent(list.forkedFrom.username)}`} className="font-semibold text-foreground hover:underline">
                          @{list.forkedFrom.username}
                        </a>
                      </>
                    )}
                  </p>
                )}
                {list.description && (
                  <div className="max-w-3xl mt-0.5">
                    <p className={`text-sm sm:text-base text-muted-foreground/90 leading-relaxed font-normal ${descriptionExpanded ? "" : "line-clamp-2"}`}>
                      {list.description}
                    </p>
                    {list.description.length > 140 && (
                      <button
                        type="button"
                        aria-expanded={descriptionExpanded}
                        onClick={() => setDescriptionExpanded((expanded) => !expanded)}
                        className="mt-1 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
                      >
                        {descriptionExpanded ? "Read less" : "Read more"}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Owner actions */}
            {isOwner && !isSystemList && (
              <div className="flex items-center shrink-0 mt-1" ref={listMenuRef}>
                <div className="relative">
                  <button
                    onClick={() => setListMenuOpen((prev) => !prev)}
                    className="p-2 rounded-xl hover:bg-muted/80 text-muted-foreground hover:text-foreground transition-colors border border-transparent hover:border-border font-bold text-base flex items-center justify-center w-8 h-8"
                    title="List options"
                    aria-label="List options"
                  >
                    ⋮
                  </button>

                  {listMenuOpen && (
                    <div className="absolute right-0 mt-2 bg-popover shadow-xl border border-border rounded-xl w-48 z-50 overflow-hidden divide-y divide-border">
                      <div className="p-1">
                        {!isPublic && (
                          <button
                            onClick={() => {
                              updateVisibility(true);
                              setListMenuOpen(false);
                            }}
                            disabled={settingsSaving}
                            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-muted rounded-lg transition-colors text-left"
                          >
                            <Eye size={14} className="shrink-0" />
                            <span>Publish to Public</span>
                          </button>
                        )}
                        <button
                          onClick={() => {
                            router.push(`/lists/create?edit=${encodeURIComponent(listId)}`);
                            setListMenuOpen(false);
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted rounded-lg transition-colors text-left"
                        >
                          <Pencil size={14} className="text-muted-foreground shrink-0" />
                          <span>Edit List</span>
                        </button>
                      </div>

                      <div className="p-1">
                        <button
                          onClick={deleteList}
                          disabled={deleteSubmitting}
                          className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs rounded-lg transition-colors ${
                            deleteConfirm
                              ? "bg-red-50 text-red-600 hover:bg-red-100 font-bold dark:bg-red-950/40"
                              : "text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"
                          }`}
                        >
                          {deleteSubmitting ? (
                            <Loader2 size={13} className="animate-spin shrink-0" />
                          ) : deleteConfirm ? (
                            "Confirm Delete?"
                          ) : (
                            <>
                              <Trash2 size={14} className="shrink-0" />
                              <span>Delete List</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* List format and social actions share one responsive toolbar. */}
          <div className="mt-4 border-t border-border/40 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StatsBar
                entityType="list"
                entityId={listId}
                session={session}
                variant="flat"
                knownCounts={{ like: likeCount }}
                shareCount={shareCount}
                middleSlot={
                  <button
                    type="button"
                    onClick={remixList}
                    disabled={list.items.length === 0}
                    aria-label={isOwner ? "Duplicate list" : "Remix list"}
                    title={isOwner ? "Duplicate this list as a new draft" : "Make your own version of this list"}
                    className="relative inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-full px-2.5 text-sm font-medium leading-none text-muted-foreground transition hover:bg-muted/60 hover:text-foreground active:scale-95 touch-manipulation disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Repeat2 size={21} strokeWidth={1.8} />
                    {forkCount > 0 && (
                      <span className="hidden text-[13px] font-semibold tabular-nums sm:inline">{forkCount}</span>
                    )}
                  </button>
                }
                show={{ like: true, share: true, save: false, follow: false, comment: true }}
                shareUrl={origin ? `${origin}${getListUrl(list)}` : ""}
                commentCount={commentCount}
                onCommentClick={() => {
                  if (typeof window !== 'undefined') {
                    if (window.innerWidth < 768) {
                      window.dispatchEvent(new CustomEvent("comments:open-drawer", {
                        detail: { entityId: String(listId) }
                      }));
                    } else {
                      const el = document.getElementById("comments-section");
                      if (el) {
                        el.scrollIntoView({ behavior: "smooth" });
                        setTimeout(() => {
                          window.dispatchEvent(new CustomEvent("comment-form:focus"));
                        }, 300);
                      }
                    }
                  }
                }}
              />
              <div className="ml-auto flex shrink-0 items-center gap-1.5">
                <button
                  onClick={spinList}
                  disabled={list.items.length === 0}
                  className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-primary px-2.5 text-xs font-bold text-primary-foreground shadow-xs transition-all hover:bg-primary/90 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 sm:gap-1.5 sm:px-3.5 sm:text-sm"
                >
                  <Zap size={14} className="fill-current" />
                  <span className="sm:hidden">Pick</span>
                  <span className="hidden sm:inline">Quick Pick</span>
                </button>
                {!isSystemList && (
                  <div className="inline-flex h-9 items-center rounded-full border border-border bg-muted/40 p-0.5">
                    <button
                      type="button"
                      onClick={() => updateFormat(listModeLabel === "Ranked" ? "ranked" : "standard")}
                      aria-label={`Show ${listModeLabel.toLowerCase()}`}
                      aria-pressed={activeFormat !== "tiered"}
                      title={listModeLabel}
                      className={`flex h-8 w-8 items-center justify-center gap-1.5 rounded-full text-xs font-bold transition-all sm:w-auto sm:px-2.5 ${
                        activeFormat !== "tiered"
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Layers size={14} />
                      <span className="hidden sm:inline">{listModeLabel}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateFormat("tiered")}
                      aria-label="Show tier board"
                      aria-pressed={activeFormat === "tiered"}
                      title="Tier Board"
                      className={`flex h-8 w-8 items-center justify-center gap-1.5 rounded-full text-xs font-bold transition-all sm:w-auto sm:px-2.5 ${
                        activeFormat === "tiered"
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Trophy size={14} />
                      <span className="hidden sm:inline">Tier</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ✅ Render Items by Selected Format */}
      {activeFormat === "tiered" && !isSystemList ? (
        <div className="space-y-2">
          {/* Tier Action / Remix Bar */}
          {list.items?.length > 0 &&
            (!(isTierRemixMode && !isOwner) || (!isRemixHintDismissed && !hasTierRemixChanges)) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/30 px-2.5 py-1.5">
              {isTierRemixMode && !isOwner ? (
                <>
                  <p className="min-w-0 flex-1 text-xs sm:text-sm font-medium text-foreground">
                    <span className="font-bold text-primary">Your Version:</span> Drag or tap items to rearrange, then post your take.
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsRemixHintDismissed(true)}
                    aria-label="Dismiss ranking instructions"
                    title="Dismiss"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <X size={14} />
                  </button>
                </>
              ) : isOwner ? (
                <>
                  <p className="text-xs sm:text-sm text-muted-foreground">
                    Share your tier list to the feed so others can debate or rank it their way.
                  </p>
                  <button
                    type="button"
                    onClick={handlePostTierRanking}
                    disabled={isGeneratingTierPost}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-60 text-primary-foreground text-xs font-bold shadow-xs transition-all active:scale-95 shrink-0"
                  >
                    {isGeneratingTierPost ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <Share2 size={13} />
                    )}
                    <span>Post My Ranking</span>
                  </button>
                </>
              ) : (
                <>
                  <p className="text-xs sm:text-sm text-muted-foreground">
                    Disagree with this ranking? Move items into your own order and post your version.
                  </p>
                  <button
                    type="button"
                    onClick={startTierRemix}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold shadow-xs transition-all active:scale-95 shrink-0"
                  >
                    <Trophy size={13} />
                    <span>Rank Your Way</span>
                  </button>
                </>
              )}
            </div>
          )}

          <TierBoard
            list={isTierRemixMode && !isOwner ? { ...list, items: remixItems } : list}
            isOwner={false}
            canEdit={isTierRemixMode && !isOwner}
            onReorder={isTierRemixMode && !isOwner ? setRemixItems : undefined}
            onSpinTier={spinList}
            isDirty={isTierRemixMode && !isOwner && hasTierRemixChanges}
            onReset={resetRemixTiers}
            onPost={handlePostTierRanking}
            isPosting={isGeneratingTierPost}
          />
        </div>
      ) : (
        <ListItems
          list={list}
          sortBy={sortBy}
          onSortChange={updateSort}
          isOwner={false}
          isSystemList={isSystemList}
        />
      )}

      {isListAdEligible(list) && (
        <div className="min-h-[90px] my-4 px-1">
          <AdsUnit slot="4694567949" />
        </div>
      )}

      <UniversalCommentsSection
        entityId={listId}
        entityType="list"
        initialCount={initialList?.commentCount || 0}
        onCountChange={setCommentCount}
      />
    </div>
  );
}
