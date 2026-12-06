"use client";

import { Pencil, Trash2, Image as ImageIcon } from "lucide-react";
import { getWheelUrl } from "@utils/UrlHandler";

const PREVIEWABLE_ENTITY_TYPES = new Set(["anime", "movie", "game", "character"]);

export default function GridItems({
  items,
  isOwner,
  editingItemId,
  editingItemValue,
  editingImgPreview,
  editingSaving,
  editInputRef,
  editingImgFileRef,
  startEdit,
  saveItemEdit,
  cancelEdit,
  deleteItem,
  handleEditImageSelect,
  setEditingItemValue,
  onItemClick,
}) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4 pb-10">
      {items.map((item, index) => {
        const isEntity = item.type === "entity";
        const isWord = item.type === "word";
        const safeId = item._id || `missing-id-${index}`;
        const isEditing = editingItemId === safeId;

        const thumbnail = isEntity
          ? item.image
          : isWord && (item.wordData?.startsWith("data:image") || item.wordData?.startsWith("http"))
          ? item.wordData
          : null;

        const href = isEntity
          ? (item.entityType === "wheel" || item.entityType === "uwheel")
            ? getWheelUrl({ _id: item.entityId, slug: item.slug })
            : `/${item.entityType}/${item.slug}`
          : null;

        const initialLetter = ((isWord ? item.word : item.name) || "?").charAt(0).toUpperCase();

        const renderPosterContent = (imgSrc, altText) => {
          if (!imgSrc) {
            return (
              <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-muted to-muted/50">
                <span className="text-muted-foreground text-2xl font-black uppercase select-none">
                  {initialLetter}
                </span>
              </div>
            );
          }

          return (
            <img
              src={imgSrc}
              alt={altText}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              loading="lazy"
              onError={(e) => {
                // If remote image 404s or fails to load, replace with clean monogram fallback frame
                const parent = e.currentTarget.parentElement;
                if (parent) {
                  e.currentTarget.remove();
                  const fallbackDiv = document.createElement("div");
                  fallbackDiv.className =
                    "w-full h-full flex items-center justify-center bg-gradient-to-br from-muted to-muted/50";
                  fallbackDiv.innerHTML = `<span class="text-muted-foreground text-2xl font-black uppercase select-none">${initialLetter}</span>`;
                  parent.appendChild(fallbackDiv);
                }
              }}
            />
          );
        };

        // ── Editing mode card ─────────────
        if (isEditing) {
          return (
            <div
              key={safeId}
              className="border border-primary/40 ring-2 ring-primary/20 bg-muted/40 rounded-xl p-3 flex flex-col justify-between shadow-sm col-span-2 sm:col-span-1"
            >
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => editingImgFileRef.current?.click()}
                  className="relative w-full aspect-[3/4] rounded-lg overflow-hidden border-2 border-dashed border-primary/40 hover:border-primary group/imgpick transition-colors"
                  title="Change image"
                >
                  {editingImgPreview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={editingImgPreview} alt="preview" className="w-full h-full object-cover" />
                  ) : (
                    <span className="w-full h-full flex items-center justify-center bg-muted text-2xl font-black uppercase text-muted-foreground select-none">
                      {editingItemValue.charAt(0) || "?"}
                    </span>
                  )}
                  <span className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 group-hover/imgpick:opacity-100 transition-opacity">
                    <ImageIcon size={18} className="text-white" />
                  </span>
                </button>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  ref={editingImgFileRef}
                  onChange={handleEditImageSelect}
                />

                <input
                  ref={editInputRef}
                  value={editingItemValue}
                  onChange={(e) => setEditingItemValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") saveItemEdit(safeId);
                    if (e.key === "Escape") cancelEdit();
                  }}
                  disabled={editingSaving}
                  placeholder="Item name"
                  className="w-full bg-background border border-primary/50 rounded-lg px-2 py-1.5 text-xs font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>

              <div className="flex justify-end gap-1.5 mt-2.5">
                <button
                  onClick={cancelEdit}
                  disabled={editingSaving}
                  className="px-2.5 py-1 rounded-md border border-border text-xs text-muted-foreground hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  onClick={() => saveItemEdit(safeId)}
                  disabled={editingSaving || !editingItemValue.trim()}
                  className="px-2.5 py-1 rounded-md bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold disabled:opacity-40"
                >
                  {editingSaving ? "…" : "Save"}
                </button>
              </div>
            </div>
          );
        }

        const canPreview = Boolean(
          onItemClick &&
          ((isEntity && PREVIEWABLE_ENTITY_TYPES.has(String(item.entityType).toLowerCase())) || thumbnail)
        );

        // ── Grid Poster Card ──────────────────────────────────────
        return (
          <div
            key={safeId}
            className="group relative flex flex-col bg-card border border-border/40 hover:border-border/80 shadow-xs hover:shadow-md rounded-xl overflow-hidden transition-all duration-200 hover:scale-[1.02]"
          >
            {/* Poster Aspect Ratio 3:4 (standard movie/anime card ratio across app) */}
            {href ? (
              <a
                href={href}
                onClick={(e) => {
                  if (!canPreview) return;
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  onItemClick(index);
                }}
                className="relative w-full aspect-[3/4] bg-muted overflow-hidden block cursor-pointer"
              >
                {renderPosterContent(thumbnail, isWord ? item.word : item.name)}

                {/* Rank badge on poster card (Merged ranking into Standard collection) */}
                <span className="absolute top-2 left-2 text-xs font-black px-2 py-0.5 rounded-md bg-black/75 text-white backdrop-blur-xs tracking-tight shadow-xs border border-white/10">
                  #{index + 1}
                </span>

                {/* Media Type Badge */}
                {isEntity && item.entityType && (
                  <span className="absolute top-2 right-2 text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded-md bg-black/60 text-white backdrop-blur-xs tracking-wider">
                    {item.entityType}
                  </span>
                )}
              </a>
            ) : (
              <div
                onClick={(e) => {
                  if (!canPreview) return;
                  e.preventDefault();
                  onItemClick(index);
                }}
                className={`relative w-full aspect-[3/4] bg-muted overflow-hidden ${canPreview ? "cursor-pointer" : ""}`}
              >
                {renderPosterContent(thumbnail, isWord ? item.word : item.name)}

                {/* Rank badge on poster card */}
                <span className="absolute top-2 left-2 text-xs font-black px-2 py-0.5 rounded-md bg-black/75 text-white backdrop-blur-xs tracking-tight shadow-xs border border-white/10">
                  #{index + 1}
                </span>

                {/* Media Type Badge */}
                {isEntity && item.entityType && (
                  <span className="absolute top-2 right-2 text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded-md bg-black/60 text-white backdrop-blur-xs tracking-wider">
                    {item.entityType}
                  </span>
                )}
              </div>
            )}

            {/* Owner hover actions */}
            {isOwner && (
              <div className="absolute bottom-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity duration-200 z-10">
                {isWord && (
                  <button
                    onClick={() => startEdit(item)}
                    className="p-1.5 rounded-md bg-black/70 hover:bg-black text-white backdrop-blur-xs transition-colors"
                    title="Edit"
                  >
                    <Pencil size={12} />
                  </button>
                )}
                <button
                  onClick={() => deleteItem(item._id)}
                  className="p-1.5 rounded-md bg-red-600/80 hover:bg-red-600 text-white backdrop-blur-xs transition-colors"
                  title="Remove"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            )}

            {/* Title & info area */}
            <div className="p-2 sm:p-2.5 flex-1 flex flex-col justify-between min-w-0">
              {href ? (
                <a
                  href={href}
                  onClick={(e) => {
                    if (!canPreview) return;
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    e.preventDefault();
                    onItemClick(index);
                  }}
                  className="font-bold text-sm sm:text-base text-foreground hover:text-primary line-clamp-2 transition-colors leading-tight"
                >
                  {item.name}
                </a>
              ) : (
                <p
                  onClick={() => canPreview && onItemClick(index)}
                  className={`font-bold text-sm sm:text-base text-foreground line-clamp-2 leading-tight ${canPreview ? "cursor-pointer hover:text-primary" : ""}`}
                >
                  {item.word}
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );

}
