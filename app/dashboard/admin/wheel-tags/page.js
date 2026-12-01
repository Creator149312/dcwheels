"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";

const PAGE_SIZE = 100;

// ── Wheel preview canvas helpers ─────────────────────────────────────────────
const FALLBACK_COLORS = [
  "#ef4444", "#f97316", "#eab308", "#22c55e",
  "#06b6d4", "#3b82f6", "#8b5cf6", "#ec4899",
];

function getSegmentText(segment) {
  if (typeof segment === "string") return segment;
  if (segment && typeof segment === "object") {
    if (typeof segment.text === "string") return segment.text;
    if (typeof segment.option === "string") return segment.option;
  }
  return "Option";
}

function getSegmentColor(segment, index, segColors) {
  if (segment && typeof segment === "object") {
    if (typeof segment.color === "string") return segment.color;
    if (segment.style?.backgroundColor) return segment.style.backgroundColor;
  }
  if (segColors?.length > 0) return segColors[index % segColors.length];
  return FALLBACK_COLORS[index % FALLBACK_COLORS.length];
}


function drawWheelPreview(canvas, wheel) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable");

  // Disable smoothing — not needed for vector/canvas drawing
  ctx.imageSmoothingEnabled = false;

  const size = canvas.width;
  const center = size / 2;
  const radius = size * 0.45;
  const rawSegments = Array.isArray(wheel?.data) && wheel.data.length > 0 ? wheel.data : ["Option"];
  const segments = rawSegments.slice(0, 24);
  const arcSize = (Math.PI * 2) / segments.length;
  const wheelData = wheel?.wheelData || {};
  const segColors = wheelData.segColors || [];

  // Clear and fill background
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, size, size);

  // Draw wheel segments
  for (let i = 0; i < segments.length; i++) {
    const start = -Math.PI / 2 + i * arcSize;
    const end = start + arcSize;
    ctx.beginPath();
    ctx.moveTo(center, center);
    ctx.arc(center, center, radius, start, end);
    ctx.closePath();
    ctx.fillStyle = getSegmentColor(segments[i], i, segColors);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Draw segment text
    const label = getSegmentText(segments[i]).replace(/<[^>]+>/g, "").trim() || "Option";
    const angle = start + arcSize / 2;
    const textRadius = radius * ((wheelData.textDistance || 80) / 100) * 0.85;
    const tx = center + Math.cos(angle) * textRadius;
    const ty = center + Math.sin(angle) * textRadius;
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(angle);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#111827";
    ctx.font = `bold 24px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
    const short = label.length > 12 ? `${label.slice(0, 10)}..` : label;
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.fillText(short, 0, 0);
    ctx.restore();
  }

  // Draw inner circle or center dot
  const innerPct = wheelData.innerRadius || 0;
  if (innerPct > 0) {
    const innerPx = radius * (Math.min(innerPct, 60) / 100);
    ctx.beginPath();
    ctx.arc(center, center, innerPx, 0, Math.PI * 2);
    ctx.fillStyle = "#f8fafc";
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(center, center, radius * 0.15, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // Draw center text if provided
  if (wheelData.centerText) {
    ctx.fillStyle = "#0f172a";
    ctx.font = `bold 32px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.fillText(wheelData.centerText, center, center);
  }

  // Draw branding at bottom
  ctx.fillStyle = "#334155";
  ctx.font = `600 18px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillText("spinpapa.com", center, size - 10);
}

async function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Blob creation failed"))),
      "image/webp",
      0.92
    );
  });
}

// ── Individual wheel row ──────────────────────────────────────────────────────
function WheelRow({ doc, onGeneratePreview }) {
  const localTags = Array.isArray(doc.tags) ? doc.tags : [];
  const [localPreview, setLocalPreview] = useState(doc.wheelPreview || null);
  const [previewStatus, setPreviewStatus] = useState("idle"); // idle | generating | done | error
  const [errorMsg, setErrorMsg] = useState("");
  const isSparse = localTags.length < 4;

  const generatePreview = async () => {
    setPreviewStatus("generating");
    try {
      const url = await onGeneratePreview(doc);
      setLocalPreview(url);
      setPreviewStatus("done");
    } catch (err) {
      setPreviewStatus("error");
      setErrorMsg(err.message);
    }
  };

  // Detect malformed tags (no hyphens, long concatenated words)
  const hasMalformed = localTags.some((t) => t.length > 12 && !t.includes("-"));

  return (
    <div
      className={`border rounded-xl p-4 transition-colors ${
        isSparse
          ? "border-orange-200 dark:border-orange-800/50 bg-orange-50/30 dark:bg-orange-900/10"
          : "border-border bg-card"
      }`}
    >
      {/* Header row */}
      <div className="flex items-start gap-3">
      {/* Thumbnail / Preview */}
        {localPreview ? (
          // Existing preview — show thumbnail with a hover re-generate overlay
          <div className="relative w-12 h-12 flex-shrink-0 group">
            <img
              src={localPreview}
              alt=""
              className="w-12 h-12 object-cover rounded-lg"
            />
            <button
              onClick={generatePreview}
              disabled={previewStatus === "generating"}
              title="Re-generate preview (640×640 base + 300×300 thumb)"
              className="absolute inset-0 rounded-lg flex flex-col items-center justify-center bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity text-white text-[9px] font-semibold leading-tight disabled:cursor-wait"
            >
              {previewStatus === "generating" ? (
                <span>…</span>
              ) : previewStatus === "error" ? (
                <span className="text-red-300">✗</span>
              ) : (
                <><span className="text-sm">↻</span><span>Re-gen</span></>
              )}
            </button>
          </div>
        ) : (
          <button
            onClick={generatePreview}
            disabled={previewStatus === "generating"}
            title="Generate wheel preview image (640×640 base + 300×300 thumb)"
            className={`w-12 h-12 rounded-lg flex-shrink-0 border-2 border-dashed flex flex-col items-center justify-center text-center transition-colors ${
              previewStatus === "generating"
                ? "border-indigo-300 bg-indigo-50 dark:bg-indigo-900/20 text-indigo-400"
                : previewStatus === "error"
                ? "border-red-300 bg-red-50 dark:bg-red-900/20 text-red-400"
                : "border-border bg-muted text-muted-foreground hover:border-primary/50 hover:text-primary"
            }`}
          >
            {previewStatus === "generating" ? (
              <span className="text-[10px] leading-tight">…</span>
            ) : previewStatus === "error" ? (
              <span className="text-[10px] leading-tight">✗</span>
            ) : (
              <>
                <span className="text-base leading-none">◎</span>
                <span className="text-[8px] leading-tight mt-0.5">Gen</span>
              </>
            )}
          </button>
        )}

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-sm text-foreground truncate">
              {doc.title}
            </span>
            {isSparse && (
              <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300">
                {localTags.length === 0 ? "No tags" : `${localTags.length} tag${localTags.length === 1 ? "" : "s"}`}
              </span>
            )}
            {hasMalformed && (
              <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-300">
                Old format
              </span>
            )}
            {doc.relatedTopics?.length > 0 && (
              <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300">
                {[...new Set(doc.relatedTopics.map((t) => t.type))].join(", ")}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5 truncate">
            {doc.description ? doc.description.slice(0, 80) : "No description"}
          </p>
        </div>

      </div>

      {/* Tags preview (always visible, compact) */}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {localTags.length > 0 ? (
          localTags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center text-xs rounded-full px-2.5 py-0.5 bg-muted text-muted-foreground"
            >
              {tag}
            </span>
          ))
        ) : (
          <span className="text-xs text-muted-foreground italic">No tags yet</span>
        )}
      </div>

      {previewStatus === "error" && (
        <p className="mt-2 text-xs text-red-500">{errorMsg}</p>
      )}
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function WheelTagManagerPage() {
  const { status, data: session } = useSession();
  const isAdmin = session?.user?.role === "admin";

  const [docs, setDocs] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("all"); // "all" | "sparse"
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [loading, setLoading] = useState(false);

  // Preview generation
  const hiddenCanvasRef = useRef(null);
  const [previewBatchRunning, setPreviewBatchRunning] = useState(false);
  const [previewBatchSize, setPreviewBatchSize] = useState(10);
  const [previewBatchDone, setPreviewBatchDone] = useState(0);
  const [previewBatchTotal, setPreviewBatchTotal] = useState(0);
  const [previewBatchLog, setPreviewBatchLog] = useState([]); // { title, status: 'ok'|'error', msg? }[]

  // ── Fetch wheels ─────────────────────────────────────────────────────────────
  const fetchDocs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
        filter,
        ...(search ? { q: search } : {}),
      });
      const res = await fetch(`/api/admin/wheel-tags?${params}`, { cache: "no-store" });
      const data = await res.json();
      setDocs(data.docs || []);
      setTotal(data.total || 0);
    } finally {
      setLoading(false);
    }
  }, [page, filter, search]);

  useEffect(() => {
    if (isAdmin) fetchDocs();
  }, [fetchDocs, isAdmin]);

  // ── Preview generation ───────────────────────────────────────────────────────
  // Returns the uploaded preview URL, throws on failure.
  const generatePreview = useCallback(async (wheel) => {
    if (!hiddenCanvasRef.current) throw new Error("Canvas not ready");
    drawWheelPreview(hiddenCanvasRef.current, wheel);
    const blob = await canvasToBlob(hiddenCanvasRef.current);
    const form = new FormData();
    form.append("wheelId", wheel._id);
    form.append("file", new File([blob], `${wheel._id}.webp`, { type: "image/webp" }));
    const res = await fetch("/api/admin/wheel-preview", { method: "POST", body: form });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || "Upload failed");
    // Update local docs so the row shows the new preview immediately
    setDocs((prev) =>
      prev.map((d) => String(d._id) === String(wheel._id) ? { ...d, wheelPreview: data.wheelPreview } : d)
    );
    return data.wheelPreview;
  }, []);

  // Core helper: run image generation for a list of wheels with progress tracking
  const runPreviewBatch = useCallback(async (queue) => {
    if (previewBatchRunning) return;
    const batch = queue.slice(0, previewBatchSize);
    if (batch.length === 0) return;
    setPreviewBatchRunning(true);
    setPreviewBatchDone(0);
    setPreviewBatchTotal(batch.length);
    setPreviewBatchLog([]);
    for (let i = 0; i < batch.length; i++) {
      const wheel = batch[i];
      try {
        await generatePreview(wheel);
        setPreviewBatchDone(i + 1);
        setPreviewBatchLog((prev) => [...prev, { title: wheel.title, status: "ok" }]);
      } catch (err) {
        setPreviewBatchDone(i + 1);
        setPreviewBatchLog((prev) => [...prev, { title: wheel.title, status: "error", msg: err.message }]);
      }
      if (i < batch.length - 1) await new Promise((r) => setTimeout(r, 300));
    }
    setPreviewBatchRunning(false);
  }, [previewBatchRunning, previewBatchSize, generatePreview]);

  // Generate previews for wheels missing one (up to previewBatchSize)
  const generateAllPreviews = useCallback(() => {
    const missing = docs.filter((d) => !d.wheelPreview);
    return runPreviewBatch(missing);
  }, [docs, runPreviewBatch]);

  // Re-generate ALL previews on current page (including existing ones).
  // Use this for migrating old 320×320 images → 640×640 base + 300×300 thumb.
  const regenAllPreviews = useCallback(() => {
    return runPreviewBatch(docs);
  }, [docs, runPreviewBatch]);

  const handleSearch = (e) => {
    e.preventDefault();
    setSearch(searchInput);
    setPage(1);
  };

  const totalPages = Math.ceil(total / PAGE_SIZE);
  const sparseCount = docs.filter((d) => !d.tags || d.tags.length < 4).length;

  // ── Auth guard ───────────────────────────────────────────────────────────────
  if (status === "loading") {
    return (
      <div className="min-h-screen flex items-center justify-center text-muted-foreground">
        Loading…
      </div>
    );
  }
  if (!isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center text-muted-foreground">
        Access denied.
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Hidden canvas used for off-screen wheel rendering */}
      <canvas ref={hiddenCanvasRef} width={640} height={640} className="hidden" aria-hidden="true" />

      <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">

        {/* ── Header ──────────────────────────────────────────────────────── */}
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold">Wheel Tag Manager</h1>
            <p className="text-sm text-muted-foreground mt-1">
              {total} system wheels · tags are read-only during the taxonomy migration
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {/* Image batch size selector */}
            <div className="flex items-center gap-1 bg-muted rounded-lg p-1">
              <span className="text-[11px] text-muted-foreground font-medium px-1">Img:</span>
              {[10, 15, 25, 50, 100].map((n) => (
                <button
                  key={n}
                  onClick={() => setPreviewBatchSize(n)}
                  disabled={previewBatchRunning}
                  className={`px-2.5 py-1 rounded text-xs font-semibold transition-colors ${
                    previewBatchSize === n
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            {/* Generate missing previews for current page */}
            {docs.some((d) => !d.wheelPreview) && (
              <button
                onClick={generateAllPreviews}
                disabled={previewBatchRunning}
                title={`Generate up to ${previewBatchSize} missing previews`}
                className="px-3 py-2 rounded-xl border border-border hover:bg-muted disabled:opacity-50 text-sm font-medium transition-colors"
              >
                {previewBatchRunning ? `Generating… ${previewBatchDone}/${previewBatchTotal}` : `◎ Gen Missing (${previewBatchSize})`}
              </button>
            )}
            {/* Re-generate ALL on current page — use this to migrate old 320px images */}
            <button
              onClick={regenAllPreviews}
              disabled={previewBatchRunning}
              title={`Re-generate 640×640 base + 300×300 thumb for up to ${previewBatchSize} wheels (migration)`}
              className="px-3 py-2 rounded-xl border border-orange-300 dark:border-orange-700 hover:bg-orange-50 dark:hover:bg-orange-900/20 disabled:opacity-50 text-sm font-medium text-orange-700 dark:text-orange-300 transition-colors"
            >
              {previewBatchRunning ? `Regenerating… ${previewBatchDone}/${previewBatchTotal}` : `↻ Regen (${previewBatchSize})`}
            </button>
          </div>
        </div>

        {/* ── Image generation progress ────────────────────────────────────── */}
        {(previewBatchRunning || previewBatchLog.length > 0) && (
          <div className="border border-emerald-200 dark:border-emerald-800 rounded-xl p-4 bg-emerald-50/50 dark:bg-emerald-900/20 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                {previewBatchRunning
                  ? `Generating images… ${previewBatchDone} / ${previewBatchTotal}`
                  : `Done — ${previewBatchLog.filter((e) => e.status === "ok").length} generated, ${previewBatchLog.filter((e) => e.status === "error").length} errors`}
              </p>
              {!previewBatchRunning && (
                <button
                  onClick={() => setPreviewBatchLog([])}
                  className="text-xs px-2 py-1 rounded text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-800/40 transition-colors"
                >
                  Clear
                </button>
              )}
            </div>
            {previewBatchTotal > 0 && (
              <div className="w-full h-2 bg-emerald-100 dark:bg-emerald-900/40 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-[width] duration-300 rounded-full"
                  style={{ width: `${Math.round((previewBatchDone / previewBatchTotal) * 100)}%` }}
                />
              </div>
            )}
            <div className="h-28 overflow-y-auto space-y-0.5 font-mono text-[11px]">
              {previewBatchLog.map((entry, i) => (
                <div
                  key={i}
                  className={entry.status === "error" ? "text-red-500" : "text-muted-foreground"}
                >
                  {entry.status === "error"
                    ? `✗ ${entry.title}: ${entry.msg}`
                    : `✓ ${entry.title}`}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── Filters & search ─────────────────────────────────────────────── */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex rounded-lg border border-border overflow-hidden text-sm">
            {[
              { key: "all", label: "All Wheels" },
              { key: "sparse", label: "< 4 Tags" },
            ].map(({ key, label }) => (
              <button
                key={key}
                onClick={() => { setFilter(key); setPage(1); }}
                className={`px-4 py-2 font-medium transition-colors ${
                  filter === key
                    ? "bg-indigo-600 text-white"
                    : "bg-background text-muted-foreground hover:bg-muted"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <form onSubmit={handleSearch} className="flex gap-2 flex-1 min-w-0">
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by wheel title…"
              className="flex-1 text-sm px-3 py-2 rounded-lg border border-border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-muted hover:bg-accent text-sm font-medium transition-colors"
            >
              Search
            </button>
            {search && (
              <button
                type="button"
                onClick={() => { setSearch(""); setSearchInput(""); setPage(1); }}
                className="px-3 py-2 rounded-lg text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                ✕
              </button>
            )}
          </form>
        </div>

        {/* ── Stats bar ───────────────────────────────────────────────────── */}
        {filter === "all" && docs.length > 0 && sparseCount > 0 && (
          <p className="text-xs text-orange-600 dark:text-orange-400">
            ⚠ {sparseCount} wheels on this page have fewer than 4 tags
          </p>
        )}

        {/* ── List ────────────────────────────────────────────────────────── */}
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="h-20 rounded-xl bg-muted animate-pulse"
              />
            ))}
          </div>
        ) : docs.length === 0 ? (
          <div className="text-center py-16 text-muted-foreground">
            <p className="text-lg">No wheels found</p>
          </div>
        ) : (
          <div className="space-y-3">
            {docs.map((doc) => (
              <WheelRow key={doc._id} doc={doc} onGeneratePreview={generatePreview} />
            ))}
          </div>
        )}

        {/* ── Pagination ──────────────────────────────────────────────────── */}
        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-2 pt-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="px-4 py-2 rounded-lg border border-border text-sm disabled:opacity-40 hover:bg-muted transition-colors"
            >
              ← Prev
            </button>
            <span className="text-sm text-muted-foreground">
              Page {page} of {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              className="px-4 py-2 rounded-lg border border-border text-sm disabled:opacity-40 hover:bg-muted transition-colors"
            >
              Next →
            </button>
          </div>
        )}

      </div>
    </div>
  );
}
