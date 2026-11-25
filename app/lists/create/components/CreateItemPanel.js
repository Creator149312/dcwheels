"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { useSession } from "next-auth/react";
import imageCompression from "browser-image-compression";
import toast from "react-hot-toast";
import { useLoginPrompt } from "@app/LoginPromptProvider";
import {
  Search,
  FileText,
  Image as ImageIcon,
  Plus,
  Loader2,
  ArrowRight,
  Layers,
  Sparkles,
  Film,
  Gamepad2,
  User,
  Zap,
  X,
  Check,
  AlertCircle,
  ChevronDown,
} from "lucide-react";

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_RAW_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB pre-compression safety cap
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // Matches /api/upload-segment-image 2 MB limit
const MAX_BATCH_IMAGES = 15;
const IMAGE_UPLOAD_CONCURRENCY = 3;

// Bounded client-side LRU cache for /api/wheel/suggest so backspacing or re-typing is instant
const SUGGEST_CACHE_MAX = 40;
const SUGGEST_CACHE_TTL_MS = 5 * 60 * 1000;
const suggestCache = new Map();

function getCachedSuggestions(key) {
  const entry = suggestCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > SUGGEST_CACHE_TTL_MS) {
    suggestCache.delete(key);
    return null;
  }
  // Refresh LRU recency
  suggestCache.delete(key);
  suggestCache.set(key, entry);
  return entry.data;
}

function setCachedSuggestions(key, data) {
  if (suggestCache.has(key)) suggestCache.delete(key);
  suggestCache.set(key, { data, ts: Date.now() });
  if (suggestCache.size > SUGGEST_CACHE_MAX) {
    const oldestKey = suggestCache.keys().next().value;
    if (oldestKey !== undefined) suggestCache.delete(oldestKey);
  }
}

function cleanFilenameToLabel(filename, fallbackIndex) {
  const base = String(filename || "")
    .replace(/\.[^/.]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (base && /[a-z0-9]/i.test(base)) {
    return base.slice(0, 80);
  }
  return `Image ${fallbackIndex}`;
}

const TYPE_CONFIG = {
  anime: { label: "Anime", icon: Sparkles, color: "text-purple-600 bg-purple-500/10 border-purple-500/20" },
  movie: { label: "Movie", icon: Film, color: "text-blue-600 bg-blue-500/10 border-blue-500/20" },
  tv: { label: "TV", icon: Film, color: "text-sky-600 bg-sky-500/10 border-sky-500/20" },
  game: { label: "Game", icon: Gamepad2, color: "text-emerald-600 bg-emerald-500/10 border-emerald-500/20" },
  character: { label: "Character", icon: User, color: "text-amber-600 bg-amber-500/10 border-amber-500/20" },
  wheel: { label: "Wheel", icon: Zap, color: "text-rose-600 bg-rose-500/10 border-rose-500/20" },
};

const CATEGORY_CHIPS = [
  { id: "all", label: "All", placeholder: "Add item or search catalog..." },
  { id: "anime", label: "Anime", icon: Sparkles, placeholder: "Search anime or type a custom item..." },
  { id: "game", label: "Games", icon: Gamepad2, placeholder: "Search games or type a custom item..." },
  { id: "movie", label: "Movies", icon: Film, placeholder: "Search movies or type a custom item..." },
  { id: "character", label: "Characters", icon: User, placeholder: "Search characters or type a custom item..." },
];

export default function CreateItemPanel({
  onAddItem,
  onAddBulkItems,
  onBusyChange,
  existingItems = [],
  selectedType: controlledType,
  onSelectedTypeChange,
}) {
  const { data: session } = useSession();
  const openLoginPrompt = useLoginPrompt();
  const [internalType, setInternalType] = useState("all");
  const selectedType = controlledType ?? internalType;
  const setSelectedType = (nextType) => {
    if (onSelectedTypeChange) {
      onSelectedTypeChange(nextType);
    } else {
      setInternalType(nextType);
    }
  };

  const [activeMode, setActiveMode] = useState("search"); // "search" | "bulk" | "image"
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(-1);
  const [adding, setAdding] = useState(false);
  const inputRef = useRef(null);
  const containerRef = useRef(null);

  // Bulk state
  const [bulkText, setBulkText] = useState("");

  // Image state (supports single & multi-image batch upload)
  const [imgWord, setImgWord] = useState("");
  const [imgPreview, setImgPreview] = useState("");
  const [imgUploading, setImgUploading] = useState(false);
  const [imgCompressing, setImgCompressing] = useState(false);
  const [batchProgress, setBatchProgress] = useState(null); // { done, total }
  const [imgError, setImgError] = useState("");
  const imgFileRef = useRef(null);

  useEffect(() => {
    onBusyChange?.(adding || imgUploading || imgCompressing);
  }, [adding, imgUploading, imgCompressing, onBusyChange]);

  // Track already-added catalog entities so double-taps don't silently duplicate
  const existingEntityKeys = useMemo(() => {
    const keys = new Set();
    for (const it of existingItems) {
      if (it?.type === "entity" && it.entityType && it.entityId != null) {
        keys.add(`${it.entityType}:${String(it.entityId)}`);
      }
    }
    return keys;
  }, [existingItems]);

  // Close autocomplete dropdown on outside click/tap
  useEffect(() => {
    function handleOutside(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside, { passive: true });
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
    };
  }, []);

  // Debounced catalog search with LRU cache + AbortController cancellation
  useEffect(() => {
    if (activeMode !== "search") return;
    const trimmed = query ? query.trim() : "";
    if (trimmed.length < 2) {
      setSuggestions([]);
      setHasSearched(false);
      setDropdownOpen(false);
      setSearchLoading(false);
      setSelectedIdx(-1);
      return;
    }

    const cacheKey = `${selectedType || "all"}:${trimmed.toLowerCase()}`;
    const cached = getCachedSuggestions(cacheKey);
    if (cached) {
      setSuggestions(cached);
      setHasSearched(true);
      setDropdownOpen(true);
      setSearchLoading(false);
      setSelectedIdx(-1);
      return;
    }

    const controller = new AbortController();
    setSearchLoading(true);
    setHasSearched(false);

    const timeout = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ query: trimmed });
        if (selectedType && selectedType !== "all") {
          params.set("type", selectedType);
        }
        const res = await fetch(`/api/wheel/suggest?${params.toString()}`, {
          signal: controller.signal,
          headers: { "cache-control": "max-age=600" },
        });
        if (res.ok) {
          const data = await res.json();
          const list = data.suggestions || [];
          setCachedSuggestions(cacheKey, list);
          setSuggestions(list);
          setHasSearched(true);
          setDropdownOpen(true);
          setSelectedIdx(-1);
        }
      } catch (err) {
        if (err.name !== "AbortError") {
          console.error("Catalog search error:", err);
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearchLoading(false);
        }
      }
    }, 200);

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [query, activeMode, selectedType]);

  function triggerHaptic() {
    try {
      if (typeof window !== "undefined" && "vibrate" in navigator) {
        navigator.vibrate(10);
      }
    } catch {
      // Ignore vibration error on unsupported platforms
    }
  }

  async function handleSelectEntity(item) {
    const key = `${item.type}:${String(item.id || item._id)}`;
    if (adding || existingEntityKeys.has(key)) return;
    triggerHaptic();
    setAdding(true);
    let added;
    try {
      added = await onAddItem({
      type: "entity",
      entityType: item.type,
      entityId: item.id || item._id,
      name: item.title,
      slug: item.slug,
      image: item.cover || null,
      status: "want",
      tier: null,
      });
    } catch (error) {
      console.error("Failed to add item:", error);
      toast.error("Couldn't add item. Please try again.");
      return;
    } finally {
      setAdding(false);
    }
    if (added === false) return;
    setQuery("");
    setSuggestions([]);
    setDropdownOpen(false);
    setHasSearched(false);
    setSelectedIdx(-1);
    // Keep focus so user can immediately type the next item without extra taps
    setTimeout(() => {
      inputRef.current?.focus();
    }, 10);
  }

  async function handleAddWordItem(text) {
    const trimmed = text?.trim();
    if (!trimmed || adding) return;
    triggerHaptic();
    setAdding(true);
    let added;
    try {
      added = await onAddItem({
      type: "word",
      word: trimmed,
      wordData: "",
      tier: null,
      });
    } catch (error) {
      console.error("Failed to add item:", error);
      toast.error("Couldn't add item. Please try again.");
      return;
    } finally {
      setAdding(false);
    }
    if (added === false) return;
    setQuery("");
    setSuggestions([]);
    setDropdownOpen(false);
    setHasSearched(false);
    setSelectedIdx(-1);
    setTimeout(() => {
      inputRef.current?.focus();
    }, 10);
  }

  function handleKeyDown(e) {
    if (e.key === "Escape") {
      setDropdownOpen(false);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((prev) => (prev < suggestions.length - 1 ? prev + 1 : prev));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((prev) => (prev > -1 ? prev - 1 : -1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (selectedIdx >= 0 && suggestions[selectedIdx]) {
        handleSelectEntity(suggestions[selectedIdx]);
      } else if (query.trim()) {
        handleAddWordItem(query);
      }
    }
  }

  async function handleBulkSubmit(e) {
    e.preventDefault();
    if (!bulkText.trim() || adding) return;

    const words = bulkText
      .split(/\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (words.length === 0) return;

    setAdding(true);
    let added;
    try {
      added = await onAddBulkItems(words);
    } catch (error) {
      console.error("Failed to add items:", error);
      toast.error("Couldn't add items. Please try again.");
      return;
    } finally {
      setAdding(false);
    }
    if (added === false) return;
    setBulkText("");
  }

  async function compressAndReadFile(file) {
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      throw new Error(`"${file.name}" is not a JPG, PNG, WebP, or GIF image.`);
    }
    if (file.size > MAX_RAW_IMAGE_BYTES) {
      throw new Error(`"${file.name}" exceeds the 10 MB limit.`);
    }

    let processedFile = file;
    // Compress non-GIF images client-side so uploads stay fast and under the 2 MB API cap
    if (file.type !== "image/gif" && file.size > 350 * 1024) {
      processedFile = await imageCompression(file, {
        maxSizeMB: 0.45,
        maxWidthOrHeight: 800,
        useWebWorker: true,
      });
    }

    if (processedFile.size > MAX_UPLOAD_BYTES) {
      throw new Error(`"${file.name}" is still over 2 MB after compression.`);
    }

    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => reject(new Error(`Could not read "${file.name}".`));
      reader.readAsDataURL(processedFile);
    });
    return String(dataUrl || "");
  }

  async function uploadImageDataUrl(dataUrl) {
    const res = await fetch("/api/upload-segment-image", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataUrl }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.url) {
      const err = new Error(data?.error || "Image upload failed.");
      err.status = res.status;
      throw err;
    }
    return data.url;
  }

  async function handleImageSelect(e) {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setImgError("");

    // Multi-image batch upload (compress + upload directly into list/dock)
    if (files.length > 1) {
      if (!session?.user) {
        setImgError("Sign in to upload custom images.");
        openLoginPrompt?.();
        if (imgFileRef.current) imgFileRef.current.value = "";
        return;
      }

      const batch = files.slice(0, MAX_BATCH_IMAGES);
      const skippedOverflow = files.length - batch.length;
      setImgUploading(true);
      setBatchProgress({ done: 0, total: batch.length });

      let completed = 0;
      let failedCount = 0;
      const failedFiles = [];
      let authFailed = false;
      const baseIndex = existingItems.length + 1;

      const processOne = async (file, idx) => {
        try {
          const dataUrl = await compressAndReadFile(file);
          const url = await uploadImageDataUrl(dataUrl);
          const added = await onAddItem({
            type: "word",
            word: cleanFilenameToLabel(file.name, baseIndex + idx),
            wordData: url,
            tier: null,
          });
          if (added === false) throw new Error(`Could not add "${file.name}" to the list.`);
        } catch (err) {
          console.error("Failed to upload or add image:", err);
          failedCount += 1;
          failedFiles.push(file.name);
          if (err?.status === 401) authFailed = true;
        } finally {
          completed += 1;
          setBatchProgress({ done: completed, total: batch.length });
        }
      };

      // Bounded concurrency so mobile browsers don't choke on 15 parallel compressions
      let cursor = 0;
      const workers = Array.from(
        { length: Math.min(IMAGE_UPLOAD_CONCURRENCY, batch.length) },
        async () => {
          while (cursor < batch.length) {
            const nextIdx = cursor++;
            await processOne(batch[nextIdx], nextIdx);
          }
        }
      );
      await Promise.all(workers);

      setImgUploading(false);
      setBatchProgress(null);
      if (imgFileRef.current) imgFileRef.current.value = "";

      if (authFailed) {
        openLoginPrompt?.();
        setImgError("Sign in to upload custom images.");
      } else if (failedCount > 0 || skippedOverflow > 0) {
        const parts = [];
        if (failedCount > 0) parts.push(`could not add: ${failedFiles.join(", ")}`);
        if (skippedOverflow > 0) parts.push(`max ${MAX_BATCH_IMAGES} images per batch`);
        setImgError(`Uploaded ${batch.length - failedCount}/${batch.length}: ${parts.join(", ")}.`);
      } else {
        triggerHaptic();
        setActiveMode("search");
      }
      return;
    }

    // Single image selection: preview + optional label
    const file = files[0];
    setImgCompressing(true);
    try {
      const dataUrl = await compressAndReadFile(file);
      setImgPreview(dataUrl);
      if (!imgWord.trim()) {
        setImgWord(cleanFilenameToLabel(file.name, existingItems.length + 1));
      }
    } catch (err) {
      setImgError(err?.message || "Could not process that image. Please try another.");
      if (imgFileRef.current) imgFileRef.current.value = "";
    } finally {
      setImgCompressing(false);
    }
  }

  async function handleImageSubmit(e) {
    e.preventDefault();
    if (!imgPreview || imgUploading || imgCompressing) return;
    setImgError("");

    if (!session?.user) {
      setImgError("Sign in to upload custom image items.");
      openLoginPrompt?.();
      return;
    }

    const label = imgWord.trim() || `Image ${existingItems.length + 1}`;
    setImgUploading(true);
    try {
      const url = await uploadImageDataUrl(imgPreview);

      const added = await onAddItem({
        type: "word",
        word: label,
        wordData: url,
        tier: null,
      });
      if (added === false) return;

      triggerHaptic();
      setImgWord("");
      setImgPreview("");
      setImgError("");
      if (imgFileRef.current) imgFileRef.current.value = "";
      setActiveMode("search");
    } catch (err) {
      if (err?.status === 401) {
        openLoginPrompt?.();
      }
      setImgError(err?.message || "Image upload failed. Please try again.");
    } finally {
      setImgUploading(false);
    }
  }

  const activeChip = CATEGORY_CHIPS.find((c) => c.id === selectedType) || CATEGORY_CHIPS[0];

  return (
    <div ref={containerRef} className="space-y-2">
      {/* ── Single Compact Omnibar: [Category ▾ | Search/Add | Photos | Bulk] ── */}
      <div className="relative flex items-center bg-background border border-border/80 focus-within:border-violet-500/60 focus-within:ring-2 focus-within:ring-violet-500/20 rounded-2xl shadow-2xs transition-all">
        {/* Compact inline category filter */}
        <div className="relative flex items-center pl-2 shrink-0">
          <select
            aria-label="Filter catalog category"
            disabled={adding || imgUploading || imgCompressing}
            value={selectedType}
            onChange={(e) => {
              setSelectedType(e.target.value);
              if (activeMode !== "search") setActiveMode("search");
              inputRef.current?.focus();
            }}
            className="appearance-none bg-muted/60 hover:bg-muted text-foreground text-xs font-semibold rounded-xl pl-2.5 pr-6 py-1.5 border border-border/60 cursor-pointer focus:outline-none focus:ring-1 focus:ring-violet-500/40 transition-colors"
          >
            {CATEGORY_CHIPS.map((chip) => (
              <option key={chip.id} value={chip.id}>
                {chip.label}
              </option>
            ))}
          </select>
          <ChevronDown
            size={12}
            className="pointer-events-none absolute right-2 text-muted-foreground"
          />
        </div>

        <div className="pl-2.5 pr-1.5 flex items-center pointer-events-none text-muted-foreground shrink-0">
          {searchLoading ? (
            <Loader2 size={15} className="animate-spin text-violet-600" />
          ) : (
            <Search size={15} />
          )}
        </div>

        <input
          ref={inputRef}
          type="text"
          disabled={adding || imgUploading || imgCompressing}
          value={query}
          onFocus={() => {
            if (query.trim().length >= 2 && (suggestions.length > 0 || hasSearched)) {
              setDropdownOpen(true);
            }
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            if (activeMode !== "search") setActiveMode("search");
          }}
          onKeyDown={handleKeyDown}
          placeholder={activeChip.placeholder}
          className="w-full min-w-0 py-2.5 bg-transparent text-sm focus:outline-none font-medium placeholder:text-muted-foreground/60"
        />

        {/* Action buttons on the right side of the bar */}
        <div className="flex items-center gap-1 pr-2 shrink-0">
          {query.trim() ? (
            <button
              type="button"
              onClick={() => handleAddWordItem(query)}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold rounded-xl shadow-xs transition-all active:scale-95"
            >
              <span>Add</span>
              <ArrowRight size={12} />
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={adding || imgUploading || imgCompressing}
                onClick={() => setActiveMode(activeMode === "image" ? "search" : "image")}
                title="Upload one or more images"
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-xl transition-colors ${
                  activeMode === "image"
                    ? "bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300"
                    : "text-muted-foreground hover:text-foreground bg-muted/50 hover:bg-muted"
                }`}
              >
                <ImageIcon size={14} />
                <span className="hidden xs:inline sm:inline">Photos</span>
              </button>

              <button
                type="button"
                disabled={adding || imgUploading || imgCompressing}
                onClick={() => setActiveMode(activeMode === "bulk" ? "search" : "bulk")}
                title="Paste items in bulk"
                className={`inline-flex items-center gap-1 p-1.5 sm:px-2.5 text-xs font-semibold rounded-xl transition-colors ${
                  activeMode === "bulk"
                    ? "bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                }`}
              >
                <FileText size={14} />
                <span className="hidden sm:inline">Bulk</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Catalog Search Autocomplete Dropdown */}
      {activeMode === "search" && dropdownOpen && (suggestions.length > 0 || (hasSearched && !searchLoading && query.trim().length >= 2)) && (
        <div className="border border-border rounded-xl bg-card divide-y divide-border/60 max-h-64 overflow-y-auto shadow-lg z-20">
          {suggestions.length > 0 && (
            <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/40">
              Catalog Matches
            </div>
          )}
          {suggestions.map((item, idx) => {
            const cfg = TYPE_CONFIG[item.type] || {
              label: item.type,
              icon: Layers,
              color: "text-muted-foreground bg-muted border-border",
            };
            const Icon = cfg.icon;
            const isSelected = idx === selectedIdx;
            const entityKey = `${item.type}:${String(item.id || item._id)}`;
            const alreadyAdded = existingEntityKeys.has(entityKey);

            return (
              <button
                key={`${entityKey}-${idx}`}
                type="button"
                disabled={alreadyAdded}
                onClick={() => handleSelectEntity(item)}
                onMouseEnter={() => setSelectedIdx(idx)}
                className={`w-full flex items-center gap-3 px-3 py-2 text-left transition-colors ${
                  alreadyAdded
                    ? "opacity-60 cursor-default bg-muted/20 text-muted-foreground"
                    : isSelected
                    ? "bg-violet-50 dark:bg-violet-950/40 text-violet-600 dark:text-violet-400"
                    : "hover:bg-muted/60 text-foreground"
                }`}
              >
                {item.cover ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={item.cover}
                    alt={item.title}
                    className="w-8 h-10 rounded object-cover border border-border shrink-0 bg-muted"
                  />
                ) : (
                  <div className="w-8 h-10 rounded bg-muted/80 border border-border flex items-center justify-center shrink-0 text-muted-foreground">
                    <Icon size={14} />
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold truncate">{item.title}</div>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[10px] font-semibold border ${cfg.color}`}
                    >
                      <Icon size={10} />
                      {cfg.label}
                    </span>
                  </div>
                </div>

                {alreadyAdded ? (
                  <div className="shrink-0 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                    <Check size={13} />
                    <span>Added</span>
                  </div>
                ) : (
                  <div className="shrink-0 text-xs font-bold text-violet-600 dark:text-violet-400 flex items-center gap-1">
                    <Plus size={14} />
                    <span className="hidden sm:inline">Add</span>
                  </div>
                )}
              </button>
            );
          })}

          {hasSearched && !searchLoading && suggestions.length === 0 && query.trim().length >= 2 && (
            <button
              type="button"
              onClick={() => handleAddWordItem(query)}
              className="w-full flex items-center justify-between gap-3 px-3.5 py-3 text-left hover:bg-muted/60 transition-colors"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-foreground truncate">
                  Add &ldquo;{query.trim()}&rdquo; as custom item
                </p>
                <p className="text-[11px] text-muted-foreground">
                  No catalog match{selectedType !== "all" ? ` in ${activeChip.label}` : ""}
                </p>
              </div>
              <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-600 text-white text-xs font-bold">
                <Plus size={13} />
                Add
              </span>
            </button>
          )}
        </div>
      )}

      {/* ── Inline Bulk Drawer ── */}
      {activeMode === "bulk" && (
        <form
          onSubmit={handleBulkSubmit}
          className="bg-card border border-border/80 rounded-2xl p-3.5 space-y-3 shadow-xs animate-in fade-in slide-in-from-top-1 duration-150"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <FileText size={14} className="text-violet-600" />
              <span>Bulk Paste (one item per line)</span>
            </span>
            <button
              type="button"
              disabled={adding}
              onClick={() => setActiveMode("search")}
              className="text-muted-foreground hover:text-foreground p-1 rounded-md"
              title="Close"
            >
              <X size={14} />
            </button>
          </div>

          <textarea
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            rows={4}
            placeholder={"Spider-Man\nIron Man\nCaptain America\nThor\nBlack Panther"}
            className="w-full bg-background border border-border rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500/30 resize-none font-medium"
            autoFocus
          />

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={adding}
              onClick={() => setActiveMode("search")}
              className="px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!bulkText.trim() || adding}
              className="px-3.5 py-1.5 bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg active:scale-95 transition-transform flex items-center gap-1.5 shadow-xs"
            >
              <Plus size={13} />
              <span>Add Items</span>
            </button>
          </div>
        </form>
      )}

      {/* ── Inline Image Drawer (Single or Multi-Photo Batch Upload) ── */}
      {activeMode === "image" && (
        <form
          onSubmit={handleImageSubmit}
          className="bg-card border border-border/80 rounded-2xl p-3.5 space-y-3 shadow-xs animate-in fade-in slide-in-from-top-1 duration-150"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <ImageIcon size={14} className="text-violet-600" />
              <span>Upload Photos (1 or up to {MAX_BATCH_IMAGES} at once)</span>
            </span>
            <button
              type="button"
              disabled={imgUploading || imgCompressing}
              onClick={() => setActiveMode("search")}
              className="text-muted-foreground hover:text-foreground p-1 rounded-md"
              title="Close"
            >
              <X size={14} />
            </button>
          </div>

          {imgError && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 dark:border-red-800/50 bg-red-50 dark:bg-red-900/20 px-3 py-2 text-xs text-red-600 dark:text-red-400">
              <AlertCircle size={14} className="shrink-0" />
              <span className="flex-1">{imgError}</span>
            </div>
          )}

          {imgPreview ? (
            <>
              <div className="relative w-full h-28 rounded-xl overflow-hidden border border-border bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imgPreview} alt="Preview" className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() => {
                    setImgPreview("");
                    setImgError("");
                    if (imgFileRef.current) imgFileRef.current.value = "";
                  }}
                  aria-label="Remove image"
                  className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/75 hover:bg-black/90 px-2.5 py-1 text-[11px] font-bold text-white shadow-md transition-colors"
                >
                  <X size={12} />
                  <span>Remove</span>
                </button>
              </div>
              <input
                type="text"
                placeholder="Label (optional — auto-filled from filename)..."
                value={imgWord}
                onChange={(e) => setImgWord(e.target.value)}
                disabled={imgUploading}
                className="w-full bg-background border border-border rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500/30 font-medium"
              />
            </>
          ) : (
            <button
              type="button"
              onClick={() => imgFileRef.current?.click()}
              disabled={imgCompressing || imgUploading}
              className="w-full py-4 px-3 rounded-xl border-2 border-dashed border-border hover:border-violet-500/50 hover:bg-muted/40 cursor-pointer flex flex-col items-center justify-center gap-1 text-muted-foreground transition-colors disabled:opacity-60"
            >
              {batchProgress ? (
                <div className="flex items-center gap-2">
                  <Loader2 size={16} className="animate-spin text-violet-600" />
                  <span className="text-xs font-bold text-foreground">
                    Uploading {batchProgress.done}/{batchProgress.total}...
                  </span>
                </div>
              ) : imgCompressing ? (
                <div className="flex items-center gap-2">
                  <Loader2 size={16} className="animate-spin text-violet-600" />
                  <span className="text-xs font-medium">Optimizing image...</span>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-1.5 text-foreground font-semibold text-xs">
                    <ImageIcon size={16} className="text-violet-600" />
                    <span>Tap to pick photo(s) from gallery</span>
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    Select multiple photos to add them all straight to your board
                  </span>
                </>
              )}
            </button>
          )}

          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="hidden"
            ref={imgFileRef}
            onChange={handleImageSelect}
          />

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setImgError("");
                setActiveMode("search");
              }}
              className="px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              Close
            </button>
            {imgPreview && (
              <button
                type="submit"
                disabled={!imgPreview || imgUploading || imgCompressing}
                className="px-3.5 py-1.5 bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg active:scale-95 transition-transform flex items-center gap-1.5 shadow-xs"
              >
                {imgUploading && <Loader2 size={13} className="animate-spin" />}
                <span>{imgUploading ? "Uploading..." : "Add Photo"}</span>
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}