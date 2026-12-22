"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Loader2, RotateCcw, Share2, Zap, X } from "lucide-react";
import dynamic from "next/dynamic";

const EntityListLightbox = dynamic(() => import("@components/feed/EntityListLightbox"), { ssr: false });

const DEFAULT_TIERS = [
  { key: "S", label: "S", color: "#EF4444" },
  { key: "A", label: "A", color: "#F97316" },
  { key: "B", label: "B", color: "#EAB308" },
  { key: "C", label: "C", color: "#10B981" },
  { key: "D", label: "D", color: "#3B82F6" },
];
const EMPTY_LIST_ITEMS = [];

export default function TierBoard({
  list,
  isOwner,
  canEdit = undefined,
  onReorder,
  onSpinTier,
  isDirty = false,
  onReset,
  onPost,
  isPosting = false,
}) {
  const editable = canEdit !== undefined ? canEdit : isOwner;
  const tiers = list.tierConfig?.length ? list.tierConfig : DEFAULT_TIERS;
  const items = list.items || EMPTY_LIST_ITEMS;

  const [draggedItemId, setDraggedItemId] = useState(null);
  const [selectedItemId, setSelectedItemId] = useState(null);
  const [brokenImages, setBrokenImages] = useState(() => new Set());
  const [isTouchPointer, setIsTouchPointer] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches
  );
  const [isTrayCollapsed, setIsTrayCollapsed] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(null);
  const carouselRef = useRef(null);

  useEffect(() => {
    const pointerQuery = window.matchMedia("(pointer: coarse)");
    const updatePointerType = () => setIsTouchPointer(pointerQuery.matches);
    updatePointerType();
    pointerQuery.addEventListener("change", updatePointerType);
    return () => pointerQuery.removeEventListener("change", updatePointerType);
  }, []);

  // Group items by tier
  const tieredItems = {};
  tiers.forEach((t) => {
    tieredItems[t.key] = [];
  });
  const unrankedItems = [];

  items.forEach((item) => {
    if (item.tier && tieredItems[item.tier]) {
      tieredItems[item.tier].push(item);
    } else {
      unrankedItems.push(item);
    }
  });
  const selectedItem = items.find((item) => String(item._id) === selectedItemId);
  const isDockVisible = editable && (unrankedItems.length > 0 || selectedItem || isDirty);
  const showCarousel = unrankedItems.length > 0 && !isTrayCollapsed;
  const dockPaddingClass = !isDockVisible
    ? "pb-12"
    : showCarousel
    ? "pb-[calc(13rem+env(safe-area-inset-bottom))] md:pb-52"
    : "pb-[calc(7rem+env(safe-area-inset-bottom))] md:pb-16";

  const moveItem = useCallback((itemId, targetTierKey) => {
    const updated = items.map((it) => {
      if (String(it._id) === String(itemId)) {
        return {
          ...it,
          tier: targetTierKey || null,
        };
      }
      return it;
    });

    onReorder?.(updated);
    setSelectedItemId(null);
  }, [items, onReorder]);

  useEffect(() => {
    if (!editable || !selectedItemId) return undefined;

    const handleKeyDown = (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.matches("input, textarea, select, [contenteditable='true']")) {
        return;
      }
      if (event.key === "Escape") {
        setSelectedItemId(null);
        return;
      }
      const tier = tiers.find((candidate) => candidate.key.toLowerCase() === event.key.toLowerCase());
      if (tier) {
        event.preventDefault();
        moveItem(selectedItemId, tier.key);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [editable, moveItem, selectedItemId, tiers]);

  const handleDragStart = (e, itemId) => {
    if (!editable || isTouchPointer) return;
    setDraggedItemId(itemId);
    e.dataTransfer.setData("text/plain", itemId);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e) => {
    if (!editable || isTouchPointer) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  };

  const handleDrop = (e, targetTierKey) => {
    if (!editable || isTouchPointer) return;
    e.preventDefault();
    const itemId = e.dataTransfer.getData("text/plain") || draggedItemId;
    if (!itemId) return;

    moveItem(itemId, targetTierKey);
    setDraggedItemId(null);
  };

  const handleImageError = (itemId) => {
    setBrokenImages((prev) => {
      const next = new Set(prev);
      next.add(String(itemId));
      return next;
    });
  };

  const renderItemCard = (item, isCarouselCard = false) => {
    const itemIdStr = String(item._id);
    const isEntity = item.type === "entity";
    const isWord = item.type === "word";
    const title = isWord ? item.word : item.name;
    const rawThumbnail = isEntity
      ? item.image
      : isWord && (item.wordData?.startsWith("data:image") || item.wordData?.startsWith("http"))
      ? item.wordData
      : null;
    const isImageBroken = brokenImages.has(itemIdStr);
    const thumbnail = !isImageBroken ? rawThumbnail : null;
    const initialLetter = (title || "?").charAt(0).toUpperCase();

    const isSelected = selectedItemId === itemIdStr;

    return (
      <div
        key={itemIdStr}
        draggable={editable && !isTouchPointer}
        onDragStart={(e) => handleDragStart(e, itemIdStr)}
        onClick={(e) => {
          e.stopPropagation();
          if (editable) {
            setSelectedItemId((prev) => (prev === itemIdStr ? null : itemIdStr));
            setIsTrayCollapsed(false);
          } else {
            const foundIdx = items.findIndex((it) => String(it._id) === itemIdStr);
            if (foundIdx !== -1) {
              setLightboxIndex(foundIdx);
            }
          }
        }}
        className={`relative group/card flex-shrink-0 ${isCarouselCard ? "w-[80px] md:w-[96px] snap-start" : "w-[72px] sm:w-[104px] md:w-[112px]"} aspect-[3/4] rounded-xl overflow-hidden bg-card border shadow-xs transition-all select-none touch-manipulation ${
          isSelected
            ? "ring-2 ring-white border-white scale-95 z-20 shadow-md"
            : "border-border/80 hover:border-primary/50"
        } ${editable ? "cursor-pointer sm:cursor-grab active:cursor-grabbing" : "cursor-pointer"}`}
      >
        {thumbnail ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={thumbnail}
            alt={title}
            onError={() => handleImageError(itemIdStr)}
            className="w-full h-full object-cover object-[50%_20%] group-hover/card:scale-105 transition-transform duration-300 pointer-events-none"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-muted via-muted/60 to-muted/30 p-2 font-black text-xl text-muted-foreground uppercase text-center">
            <span>{initialLetter}</span>
            <span className="text-[9px] font-semibold tracking-wider text-muted-foreground/60 line-clamp-1 mt-1">
              {title}
            </span>
          </div>
        )}

        {/* Selected badge cue */}
        {isSelected && (
          <div className="absolute top-1 left-1 px-1.5 py-0.5 rounded-sm bg-primary text-primary-foreground text-[8px] font-black uppercase tracking-wider z-20 shadow-xs animate-in fade-in zoom-in-90 duration-150">
            Selected
          </div>
        )}

        {/* Caption Gradient */}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent p-1.5 pt-4 pointer-events-none">
          <p className={`text-white text-[10px] sm:text-xs font-bold leading-tight ${isCarouselCard ? "line-clamp-1" : "line-clamp-2"} text-center`}>
            {title}
          </p>
        </div>

      </div>
    );
  };

  return (
    <div className={`space-y-2 ${dockPaddingClass}`}>
      {/* Tier Board Matrix */}
      <div className="rounded-2xl border border-border/80 overflow-hidden shadow-sm bg-card/60">
        {tiers.map((tier, idx) => {
          const rowItems = tieredItems[tier.key] || [];

          return (
            <div
              key={tier.key}
              onDragOver={handleDragOver}
              onDrop={(e) => handleDrop(e, tier.key)}
              onClick={() => {
                if (selectedItemId && editable) {
                  moveItem(selectedItemId, tier.key);
                }
              }}
              className={`flex min-h-[48px] sm:min-h-[56px] border-b border-border/60 last:border-b-0 ${
                draggedItemId ? "hover:bg-primary/[0.03]" : ""
              }`}
            >
              {/* Left Header Tag */}
              <div
                className="w-12 sm:w-24 md:w-28 flex-shrink-0 flex flex-col items-center justify-center p-0.5 sm:p-1 text-white font-black text-xs sm:text-2xl text-center select-none shadow-inner"
                style={{ backgroundColor: tier.color }}
              >
                <span className="drop-shadow-sm">{tier.label}</span>

                {/* Quick Pick this Tier */}
                {rowItems.length > 0 && onSpinTier && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSpinTier(rowItems, `${list.name} (${tier.label} Tier)`);
                    }}
                    className="hidden sm:inline-flex mt-1 h-7 w-7 items-center justify-center rounded-full bg-black/40 text-white shadow-xs transition-colors hover:bg-black/60"
                    title={`Quick Pick from ${tier.label} tier`}
                    aria-label={`Quick Pick from ${tier.label} tier`}
                  >
                    <Zap size={13} className="fill-current" />
                  </button>
                )}
              </div>

              {/* Items Container for this Tier */}
              <div
                className={`flex-1 p-1 sm:p-1.5 flex flex-wrap gap-1.5 items-center min-h-[48px] sm:min-h-[56px] transition-colors ${
                  selectedItemId
                    ? "bg-primary/[0.04] cursor-pointer ring-1 ring-inset ring-primary/20 hover:bg-primary/[0.08]"
                    : "bg-muted/10"
                }`}
              >
                {rowItems.length > 0 ? (
                  rowItems.map((item) => renderItemCard(item))
                ) : (
                  <div className="w-full py-1 text-center text-xs text-muted-foreground/40 italic select-none">
                    {selectedItemId
                      ? `👉 Tap here to place selected item in ${tier.label}`
                      : editable
                      ? "Drag items here or tap an item to place in this tier"
                      : "No items in this tier yet"}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Unranked / Pool Tray */}
      <div
        onDragOver={handleDragOver}
        onDrop={(e) => handleDrop(e, null)}
        onClick={() => {
          if (selectedItemId && editable) {
            moveItem(selectedItemId, null);
          }
        }}
        className={`${editable ? "hidden " : ""}rounded-xl border border-dashed p-2 transition-colors ${
          selectedItemId
            ? "border-primary/40 bg-primary/[0.02] cursor-pointer hover:bg-primary/[0.05]"
            : "border-border bg-muted/20"
        }`}
      >
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-4 bg-muted-foreground/50 rounded-full" />
            <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-muted-foreground">
              Unranked Items Pool ({unrankedItems.length})
            </h3>
          </div>
          <span className="text-[11px] text-muted-foreground/60">
            {selectedItemId
              ? "Tap here to move selected item to Unranked"
              : editable
              ? "Drag or tap an item, then tap any tier to place"
              : ""}
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5 items-center min-h-[60px]">
          {unrankedItems.length > 0 ? (
            unrankedItems.map((item) => renderItemCard(item))
          ) : (
            <p className="text-xs text-muted-foreground/50 italic py-2">
              All items have been tiered!
            </p>
          )}
        </div>
      </div>
      {isDockVisible && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(3rem+env(safe-area-inset-bottom))] z-40 md:bottom-0">
          <div className="pointer-events-auto mx-auto w-full md:max-w-4xl">
            <div className="border-t border-border bg-card/95 shadow-[0_-8px_24px_rgba(0,0,0,0.12)] backdrop-blur-md md:rounded-t-2xl md:border">
              <div className="flex h-11 items-center justify-between gap-2 px-3">
                {selectedItem ? (
                  <>
                    <span className="shrink-0 text-xs font-semibold text-muted-foreground">Move to:</span>
                    <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5">
                      {tiers.map((tier) => (
                        <button
                          key={tier.key}
                          type="button"
                          onClick={() => moveItem(selectedItem._id, tier.key)}
                          aria-label={`Move ${selectedItem.word || selectedItem.name} to Tier ${tier.label}`}
                          title={`Move to Tier ${tier.label}`}
                          style={{ backgroundColor: tier.color }}
                          className="h-8 min-w-8 shrink-0 rounded-lg px-2 text-xs font-bold text-white active:scale-95"
                        >
                          {tier.label}
                        </button>
                      ))}
                      {selectedItem.tier && tiers.some((tier) => tier.key === selectedItem.tier) && (
                        <button
                          type="button"
                          onClick={() => moveItem(selectedItem._id, null)}
                          aria-label="Move to Unranked"
                          title="Move to Unranked"
                          className="flex h-8 min-w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground active:scale-95"
                        >
                          <X size={15} />
                        </button>
                      )}
                    </div>
                  </>
                ) : isDirty ? (
                  <>
                    <span className="truncate text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                      Unranked ({unrankedItems.length})
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={onReset}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-background px-2 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <RotateCcw size={13} />
                        <span>Reset</span>
                      </button>
                      <button
                        type="button"
                        onClick={onPost}
                        disabled={isPosting}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-2.5 text-xs font-bold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isPosting ? <Loader2 size={13} className="animate-spin" /> : <Share2 size={13} />}
                        <span>Post My Ranking</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                      Unranked ({unrankedItems.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsTrayCollapsed((collapsed) => !collapsed)}
                      aria-expanded={!isTrayCollapsed}
                      className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      {isTrayCollapsed ? "Show" : "Hide"}
                      {isTrayCollapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                  </>
                )}
              </div>

              {showCarousel && (
                <div className="flex items-center">
                  <button
                    type="button"
                    onClick={() => carouselRef.current?.scrollBy({ left: -300, behavior: "smooth" })}
                    aria-label="Scroll unranked items left"
                    className="hidden h-10 w-9 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:flex"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <div
                    ref={carouselRef}
                    className="scrollbar-hide flex min-w-0 flex-1 snap-x snap-mandatory gap-1.5 overflow-x-auto px-2 py-2"
                    style={{ scrollbarWidth: "none" }}
                  >
                    {unrankedItems.map((item) => renderItemCard(item, true))}
                  </div>
                  <button
                    type="button"
                    onClick={() => carouselRef.current?.scrollBy({ left: 300, behavior: "smooth" })}
                    aria-label="Scroll unranked items right"
                    className="hidden h-10 w-9 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:flex"
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {lightboxIndex !== null && (
        <EntityListLightbox
          items={items}
          initialIndex={lightboxIndex}
          onIndexChange={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </div>
  );
}
