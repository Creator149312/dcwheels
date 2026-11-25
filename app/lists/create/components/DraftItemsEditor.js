"use client";

import { useState, useMemo, useCallback, memo } from "react";
import {
  GripVertical,
  ChevronUp,
  ChevronDown,
  Trash2,
  Trophy,
  Layers,
  Sparkles,
  Film,
  Gamepad2,
  User,
  Zap,
  Tag,
  X,
  Check,
} from "lucide-react";

const TYPE_CONFIG = {
  anime: { label: "Anime", icon: Sparkles, color: "text-purple-600 bg-purple-500/10 border-purple-500/20" },
  movie: { label: "Movie", icon: Film, color: "text-blue-600 bg-blue-500/10 border-blue-500/20" },
  tv: { label: "TV", icon: Film, color: "text-sky-600 bg-sky-500/10 border-sky-500/20" },
  game: { label: "Game", icon: Gamepad2, color: "text-emerald-600 bg-emerald-500/10 border-emerald-500/20" },
  character: { label: "Character", icon: User, color: "text-amber-600 bg-amber-500/10 border-amber-500/20" },
  wheel: { label: "Wheel", icon: Zap, color: "text-rose-600 bg-rose-500/10 border-rose-500/20" },
};

const RankedItemRow = memo(function RankedItemRow({
  item,
  index,
  total,
  onMove,
  onRemove,
}) {
  const isEntity = item.type === "entity";
  const title = item.name || item.word;
  const thumbnail = item.image || item.wordData;
  const cfg = isEntity ? (TYPE_CONFIG[item.entityType] || { label: item.entityType, icon: Layers }) : null;
  const Icon = cfg?.icon;

  return (
    <div className="group flex items-center justify-between gap-3 bg-card hover:bg-muted/30 border border-border/80 rounded-2xl p-2.5 sm:p-3 transition-all shadow-2xs hover:shadow-xs">
      {/* Rank / Reorder Controls */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        <div className="flex flex-col gap-0.5">
          <button
            type="button"
            onClick={() => onMove(index, "up")}
            disabled={index === 0}
            className="p-1 rounded-md hover:bg-muted disabled:opacity-20 transition text-muted-foreground hover:text-foreground"
            title="Move up"
          >
            <ChevronUp size={14} />
          </button>
          <button
            type="button"
            onClick={() => onMove(index, "down")}
            disabled={index === total - 1}
            className="p-1 rounded-md hover:bg-muted disabled:opacity-20 transition text-muted-foreground hover:text-foreground"
            title="Move down"
          >
            <ChevronDown size={14} />
          </button>
        </div>

        <div
          className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center font-black text-xs sm:text-sm select-none shrink-0 ${
            index === 0
              ? "bg-gradient-to-br from-amber-400 to-amber-600 text-white shadow-xs"
              : index === 1
              ? "bg-gradient-to-br from-slate-300 to-slate-500 text-white shadow-xs"
              : index === 2
              ? "bg-gradient-to-br from-amber-700 to-amber-900 text-white shadow-xs"
              : "bg-muted text-foreground/80 border border-border/80"
          }`}
        >
          {index + 1}
        </div>
      </div>

      {/* Thumbnail + Title */}
      <div className="flex items-center gap-3 min-w-0 flex-1">
        {thumbnail ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={thumbnail}
            alt={title}
            className="w-10 h-12 object-cover rounded-xl border border-border shrink-0 bg-muted"
          />
        ) : (
          <div className="w-10 h-12 rounded-xl bg-muted border border-border flex items-center justify-center text-xs font-bold text-muted-foreground uppercase shrink-0">
            {(title || "?").charAt(0)}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <span className="font-bold text-sm text-foreground block truncate">
            {title}
          </span>
          {isEntity && cfg && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-muted-foreground mt-0.5">
              {Icon && <Icon size={10} />}
              {cfg.label}
            </span>
          )}
        </div>
      </div>

      {/* Delete button */}
      <div className="shrink-0 flex items-center gap-1">
        <button
          type="button"
          onClick={() => onRemove(item.draftId)}
          className="p-1.5 rounded-lg text-muted-foreground hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
          title="Remove item"
        >
          <Trash2 size={15} />
        </button>
      </div>
    </div>
  );
});

export default function DraftItemsEditor({
  items,
  format,
  tierConfig,
  onUpdateItems,
  onRemoveItem,
  adderSlot = null,
}) {
  const [draggedId, setDraggedId] = useState(null);
  const [mobilePickerItem, setMobilePickerItem] = useState(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [selectedUnrankedId, setSelectedUnrankedId] = useState(null);

  const openMobilePicker = (item) => {
    setMobilePickerItem(item);
    setRenameDraft(item?.name || item?.word || "");
  };

  const handleRenameItem = (itemId, nextTitle) => {
    const trimmed = nextTitle.trim();
    if (!trimmed) return;
    const updated = items.map((it) => {
      if (it.draftId !== itemId) return it;
      if (it.type === "entity") return it;
      return { ...it, word: trimmed };
    });
    onUpdateItems(updated);
  };

  const triggerHaptic = () => {
    try {
      if (typeof window !== "undefined" && "vibrate" in navigator) {
        navigator.vibrate(10);
      }
    } catch {
      // Ignore vibration error
    }
  };

  const handleMove = useCallback((index, direction) => {
    const targetIdx = direction === "up" ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= items.length) return;

    const copy = [...items];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);

    // Maintain 1-based order rank for reordering
    const updated = copy.map((it, idx) => ({
      ...it,
      rank: idx + 1,
    }));

    onUpdateItems(updated);
  }, [items, onUpdateItems]);

  // Single-pass grouping of items by tier for O(N) rendering even on large lists
  const { itemsByTier, unranked } = useMemo(() => {
    const grouped = new Map();
    const unrankedList = [];
    for (const it of items) {
      if (!it.tier) {
        unrankedList.push(it);
      } else {
        let bucket = grouped.get(it.tier);
        if (!bucket) {
          bucket = [];
          grouped.set(it.tier, bucket);
        }
        bucket.push(it);
      }
    }
    return { itemsByTier: grouped, unranked: unrankedList };
  }, [items]);

  const handleTierChange = (itemId, newTier) => {
    triggerHaptic();
    const updated = items.map((it) => {
      if (it.draftId === itemId) {
        return { ...it, tier: newTier || null };
      }
      return it;
    });
    onUpdateItems(updated);
  };

  // Drag and drop for tier assignments
  const handleDragStart = (e, draftId) => {
    setDraggedId(draftId);
    e.dataTransfer.setData("text/plain", draftId);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  };

  const handleDropToTier = (e, tierKey) => {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain") || draggedId;
    if (!id) return;
    handleTierChange(id, tierKey);
    setDraggedId(null);
  };

  if (items.length === 0 && format !== "tiered") {
    return (
      <div className="bg-card border border-dashed border-border rounded-2xl p-8 text-center flex flex-col items-center justify-center">
        <div className="w-12 h-12 rounded-2xl bg-muted/60 flex items-center justify-center text-muted-foreground mb-3">
          <Layers size={22} />
        </div>
        <h4 className="text-sm font-bold text-foreground">No items in your list yet</h4>
        <p className="text-xs text-muted-foreground mt-1 max-w-sm">
          Use the search bar above to look up movies, anime, games, or paste text in bulk to start assembling your list.
        </p>
      </div>
    );
  }

  // ── Tier Board View in Draft Builder ──
  if (format === "tiered") {
    const tiers = tierConfig || [
      { key: "S", label: "S", color: "#EF4444" },
      { key: "A", label: "A", color: "#F97316" },
      { key: "B", label: "B", color: "#EAB308" },
      { key: "C", label: "C", color: "#10B981" },
      { key: "D", label: "D", color: "#3B82F6" },
    ];

    const activeUnranked =
      unranked.find((it) => it.draftId === selectedUnrankedId) || unranked[0] || null;

    const assignActiveUnrankedToTier = (tierKey) => {
      if (!activeUnranked) return;
      const currentIdx = unranked.findIndex((it) => it.draftId === activeUnranked.draftId);
      const nextCandidate = unranked[currentIdx + 1] || unranked[currentIdx - 1] || null;
      handleTierChange(activeUnranked.draftId, tierKey);
      setSelectedUnrankedId(nextCandidate ? nextCandidate.draftId : null);
    };

    return (
      <div className="space-y-4">
        {/* Tier rows */}
        <div className="border border-border rounded-2xl overflow-hidden divide-y divide-border bg-card shadow-xs">
          {tiers.map((t) => {
            const tierItems = itemsByTier.get(t.key) || [];

            return (
              <div
                key={t.key}
                onDragOver={handleDragOver}
                onDrop={(e) => handleDropToTier(e, t.key)}
                onClick={() => {
                  // On mobile, tapping an empty area of a tier row drops the currently selected unranked item right into it
                  if (activeUnranked && typeof window !== "undefined" && window.innerWidth < 768) {
                    assignActiveUnrankedToTier(t.key);
                  }
                }}
                className="flex items-stretch min-h-[60px] sm:min-h-[72px] transition-colors"
              >
                {/* Tier Label Column */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (activeUnranked) {
                      assignActiveUnrankedToTier(t.key);
                    }
                  }}
                  style={{ backgroundColor: t.color }}
                  className="w-12 sm:w-20 shrink-0 flex items-center justify-center font-black text-white text-sm sm:text-lg select-none px-1.5 text-center active:brightness-90 transition"
                  title={
                    activeUnranked
                      ? `Place "${activeUnranked.name || activeUnranked.word}" in Tier ${t.label}`
                      : `Tier ${t.label}`
                  }
                >
                  {t.label}
                </button>

                {/* Drop Zone / Items in this Tier */}
                <div className="flex-1 p-1.5 sm:p-2 flex flex-wrap items-center gap-1.5 sm:gap-2 bg-muted/10 min-h-[60px] sm:min-h-[72px]">
                  {tierItems.map((item) => {
                    const label = item.name || item.word;
                    const thumb = item.image || item.wordData;

                    return (
                      <div key={item.draftId} className="contents">
                        {/* Mobile Compact Square Tile (fits 5-6 per row, tap to move/rename/delete) */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openMobilePicker(item);
                          }}
                          className="sm:hidden relative w-[52px] h-[52px] rounded-xl overflow-hidden border border-border/80 bg-background shadow-2xs active:scale-95 transition-transform shrink-0 flex flex-col items-center justify-center"
                          title={label}
                        >
                          {thumb ? (
                            <>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={thumb}
                                alt={label}
                                className="w-full h-full object-cover"
                              />
                              <span className="absolute inset-x-0 bottom-0 bg-black/65 text-white text-[9px] font-bold leading-tight px-1 py-0.5 truncate">
                                {label}
                              </span>
                            </>
                          ) : (
                            <span className="px-1 text-[10px] font-bold text-foreground line-clamp-2 leading-tight text-center">
                              {label}
                            </span>
                          )}
                        </button>

                        {/* Desktop Draggable Pill Card */}
                        <div
                          draggable
                          onDragStart={(e) => handleDragStart(e, item.draftId)}
                          onClick={(e) => e.stopPropagation()}
                          className="hidden sm:flex group relative items-center gap-2 bg-background border border-border/80 hover:border-violet-500/50 rounded-xl p-1.5 pr-2 shadow-2xs cursor-grab active:cursor-grabbing transition-all select-none"
                        >
                          {thumb ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={thumb}
                              alt={label}
                              className="w-8 h-10 object-cover rounded-lg shrink-0 bg-muted"
                            />
                          ) : (
                            <div className="w-8 h-10 rounded-lg bg-muted flex items-center justify-center text-[11px] font-bold text-muted-foreground uppercase shrink-0">
                              {(label || "?").charAt(0)}
                            </div>
                          )}

                          <div className="min-w-0 max-w-[140px]">
                            <p className="text-xs font-bold text-foreground truncate">
                              {label}
                            </p>
                            {item.type === "entity" && (
                              <span className="text-[10px] text-muted-foreground block truncate">
                                {item.entityType}
                              </span>
                            )}
                          </div>

                          <select
                            value={item.tier || ""}
                            onChange={(e) => handleTierChange(item.draftId, e.target.value)}
                            className="text-[10px] font-bold bg-muted/60 border border-border rounded px-1 py-0.5 cursor-pointer ml-1"
                            aria-label="Change Tier"
                          >
                            {tiers.map((ot) => (
                              <option key={ot.key} value={ot.key}>
                                {ot.label}
                              </option>
                            ))}
                            <option value="">Unranked</option>
                          </select>

                          <button
                            type="button"
                            onClick={() => onRemoveItem(item.draftId)}
                            className="text-muted-foreground hover:text-red-500 p-0.5 transition-colors"
                            title="Remove"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {tierItems.length === 0 && (
                    <span className="text-[11px] sm:text-xs text-muted-foreground/50 italic px-1.5">
                      {activeUnranked ? "Tap row to place item" : "Drop items here"}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Unified Add & Unranked Pool Card directly below the Tier Board */}
        <div className="bg-card border border-border rounded-2xl p-3 sm:p-4 shadow-xs space-y-3">
          {adderSlot}

          <div className="hidden md:block space-y-2.5">
            {unranked.length > 0 && (
              <div className="flex items-center justify-between pt-1">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Trophy size={13} className="text-violet-500" />
                  <span>Unranked Pool ({unranked.length})</span>
                </h4>
                <span className="text-[11px] text-muted-foreground">
                  Drag up to a tier or click a tier badge
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
              {unranked.map((item) => (
                <div
                  key={item.draftId}
                  draggable
                  onDragStart={(e) => handleDragStart(e, item.draftId)}
                  className="group flex flex-col gap-2 bg-muted/30 hover:bg-muted/60 border border-border rounded-xl p-2 cursor-grab active:cursor-grabbing transition-all select-none"
                >
                  <div className="flex items-center gap-2">
                    {item.image || item.wordData ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={item.image || item.wordData}
                        alt={item.name || item.word}
                        className="w-8 h-10 object-cover rounded-md shrink-0 bg-muted"
                      />
                    ) : (
                      <div className="w-8 h-10 rounded-md bg-muted flex items-center justify-center text-[10px] font-bold text-muted-foreground uppercase shrink-0">
                        {(item.name || item.word || "?").charAt(0)}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-foreground truncate">
                        {item.name || item.word}
                      </p>
                      {item.type === "entity" && (
                        <span className="text-[10px] text-muted-foreground block truncate">
                          {item.entityType}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.draftId)}
                      className="text-muted-foreground hover:text-red-500 p-1 transition-colors shrink-0"
                      title="Remove"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>

                  {/* Inline Fast Touch Pill Picker for Unranked */}
                  <div className="flex items-center gap-1 overflow-x-auto pt-1 border-t border-border/50">
                    <span className="text-[10px] font-bold text-muted-foreground uppercase mr-0.5">Tier:</span>
                    {tiers.map((t) => (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() => handleTierChange(item.draftId, t.key)}
                        style={{ backgroundColor: t.color }}
                        className="w-6 h-6 rounded-md text-white font-extrabold text-[10px] shadow-2xs hover:scale-105 active:scale-95 transition-transform flex items-center justify-center shrink-0"
                        title={`Assign to Tier ${t.label}`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}

              {unranked.length === 0 && items.length > 0 && (
                <span className="text-xs text-muted-foreground/70 italic py-1 col-span-full">
                  All {items.length} items are placed on the board. Add more above anytime!
                </span>
              )}
            </div>
          </div>

          {unranked.length === 0 && items.length === 0 && (
            <p className="text-[11px] text-muted-foreground text-center pb-0.5">
              Search catalog, upload photos, or paste a list — items appear here ready to place on the board.
            </p>
          )}
        </div>

        {/* Mobile Sticky Rapid-Fire Unranked Dock (eliminates scrolling back and forth) */}
        {unranked.length > 0 && activeUnranked && (
          <div
            className="md:hidden fixed left-0 right-0 z-40 bg-card/95 backdrop-blur-md border-t border-border shadow-[0_-8px_24px_rgba(0,0,0,0.12)] px-3 pt-2.5 pb-2.5"
            style={{ bottom: "calc(3rem + env(safe-area-inset-bottom))" }}
          >
            <div className="max-w-lg mx-auto space-y-2">
              {/* Active item header + 1-tap tier assignment row */}
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex items-center gap-1.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-600 dark:text-violet-400 shrink-0">
                    {unranked.length} left
                  </span>
                  <span className="text-xs font-bold text-foreground truncate">
                    {activeUnranked.name || activeUnranked.word}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const currentIdx = unranked.findIndex((it) => it.draftId === activeUnranked.draftId);
                    const nextCandidate = unranked[currentIdx + 1] || unranked[currentIdx - 1] || null;
                    onRemoveItem(activeUnranked.draftId);
                    setSelectedUnrankedId(nextCandidate ? nextCandidate.draftId : null);
                  }}
                  className="text-muted-foreground hover:text-red-500 p-1 rounded-lg shrink-0"
                  title="Remove item"
                  aria-label="Remove selected unranked item"
                >
                  <Trash2 size={14} />
                </button>
              </div>

              {/* 1-tap colored tier buttons */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {tiers.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => assignActiveUnrankedToTier(t.key)}
                    style={{ backgroundColor: t.color }}
                    className="flex-1 min-w-[40px] h-9 rounded-xl text-white font-black text-xs shadow-xs active:scale-95 transition-transform flex items-center justify-center"
                    title={`Place in Tier ${t.label}`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Horizontal scrollable unranked thumbnail tray */}
              {unranked.length > 1 && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
                  {unranked.map((item) => {
                    const isSelected = item.draftId === activeUnranked.draftId;
                    const label = item.name || item.word;
                    const thumb = item.image || item.wordData;
                    return (
                      <button
                        key={item.draftId}
                        type="button"
                        onClick={() => setSelectedUnrankedId(item.draftId)}
                        className={`relative w-11 h-11 rounded-xl overflow-hidden shrink-0 border-2 transition-all flex items-center justify-center bg-muted/60 ${
                          isSelected
                            ? "border-violet-600 ring-2 ring-violet-500/30 scale-105"
                            : "border-border/80 opacity-75 hover:opacity-100"
                        }`}
                        title={label}
                      >
                        {thumb ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img src={thumb} alt={label} className="w-full h-full object-cover" />
                        ) : (
                          <span className="px-1 text-[9px] font-bold text-foreground line-clamp-2 leading-tight text-center">
                            {label}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Mobile Quick Bottom Sheet Picker for Placed Tile (Move / Rename / Delete) */}
        {mobilePickerItem && (
          <div
            className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-xs flex items-end justify-center p-0 sm:p-4 animate-in fade-in duration-150"
            onClick={() => setMobilePickerItem(null)}
          >
            <div
              className="w-full max-w-md bg-card border-t sm:border border-border rounded-t-3xl sm:rounded-2xl p-5 shadow-2xl animate-in slide-in-from-bottom duration-200"
              style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-3 border-b border-border/70 mb-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {mobilePickerItem.image || mobilePickerItem.wordData ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={mobilePickerItem.image || mobilePickerItem.wordData}
                      alt={mobilePickerItem.name || mobilePickerItem.word}
                      className="w-10 h-10 object-cover rounded-lg shrink-0 bg-muted"
                    />
                  ) : null}
                  <div className="min-w-0">
                    <h5 className="text-[11px] text-muted-foreground font-semibold">Edit / Move Item</h5>
                    <p className="text-sm font-bold text-foreground truncate">
                      {mobilePickerItem.name || mobilePickerItem.word}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobilePickerItem(null)}
                  className="p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Inline Rename for custom/photo items */}
              {mobilePickerItem.type !== "entity" && (
                <div className="flex items-center gap-2 mb-3">
                  <input
                    type="text"
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    placeholder="Rename item..."
                    className="flex-1 px-3 py-2 rounded-xl border border-border bg-background text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-violet-500/30"
                  />
                  <button
                    type="button"
                    disabled={!renameDraft.trim() || renameDraft.trim() === (mobilePickerItem.word || "")}
                    onClick={() => {
                      handleRenameItem(mobilePickerItem.draftId, renameDraft);
                      setMobilePickerItem((prev) =>
                        prev ? { ...prev, word: renameDraft.trim() } : null
                      );
                    }}
                    className="px-3 py-2 rounded-xl bg-violet-600 text-white text-xs font-bold disabled:opacity-40"
                  >
                    Save
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 my-3">
                {tiers.map((t) => {
                  const isCurrent = mobilePickerItem.tier === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => {
                        handleTierChange(mobilePickerItem.draftId, t.key);
                        setMobilePickerItem(null);
                      }}
                      className="flex items-center gap-3 p-2.5 rounded-xl border border-border/80 hover:border-violet-500/50 bg-muted/20 hover:bg-muted/50 active:scale-95 transition-all text-left"
                    >
                      <div
                        style={{ backgroundColor: t.color }}
                        className="w-8 h-8 rounded-lg text-white font-black text-sm flex items-center justify-center shrink-0 shadow-2xs"
                      >
                        {t.label}
                      </div>
                      <div className="flex-1 min-w-0">
                        <span className="text-xs font-bold text-foreground block">Tier {t.label}</span>
                        {isCurrent && (
                          <span className="text-[10px] text-violet-600 font-semibold flex items-center gap-0.5">
                            <Check size={10} /> Current
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => {
                    handleTierChange(mobilePickerItem.draftId, null);
                    setMobilePickerItem(null);
                  }}
                  className="flex-1 py-2.5 rounded-xl border border-border/70 text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors"
                >
                  Move to Unranked
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onRemoveItem(mobilePickerItem.draftId);
                    setMobilePickerItem(null);
                  }}
                  className="px-4 py-2.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs font-bold text-red-600 dark:text-red-400 active:scale-95 transition-transform"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Standard & Ranked List Items (Cards with Reordering) ──
  return (
    <div className="space-y-2">
      {items.map((item, index) => (
        <RankedItemRow
          key={item.draftId}
          item={item}
          index={index}
          total={items.length}
          onMove={handleMove}
          onRemove={onRemoveItem}
        />
      ))}
    </div>
  );
}