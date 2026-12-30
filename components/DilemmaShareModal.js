"use client";

import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import toast from "react-hot-toast";
import { Download, Copy, Share2, Check, Loader2, X } from "lucide-react";
import { generateDilemmaCard } from "@utils/dilemmaCardGenerator";

export default function DilemmaShareModal({
  isOpen,
  onClose,
  postId,
  postTitle,
  options = [],
  voteCounts = {},
  selectedOptionId = null,
}) {
  const [format, setFormat] = useState("square"); // "square" (1:1) or "story" (9:16)
  const [imageBlob, setImageBlob] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [isGenerating, setIsGenerating] = useState(true);
  const [copiedImage, setCopiedImage] = useState(false);
  const previewUrlRef = useRef("");

  const canonicalPostUrl = useMemo(() => {
    if (typeof window === "undefined") return "https://spinpapa.com";
    return postId ? `${window.location.origin}/posts/${postId}` : window.location.href;
  }, [postId]);
  const pickedName = options
    .find((option) => String(option._id ?? option.id) === String(selectedOptionId))
    ?.text?.replace(/<[^>]*>/g, "")
    .split("(")[0]
    .trim() || "my side";
  const shareText = `I picked ${pickedName} — who wins?`;

  const generate = useCallback(async () => {
    if (!isOpen) return;
    setIsGenerating(true);
    try {
      const result = await generateDilemmaCard({
        postTitle,
        options,
        voteCounts,
        selectedOptionId,
        format,
      });

      if (result) {
        setImageBlob(result.blob);
        const url = URL.createObjectURL(result.blob);
        previewUrlRef.current = url;
        setPreviewUrl(url);
      }
    } catch (err) {
      console.warn("Failed to generate dilemma card:", err);
      toast.error("Could not generate card");
    } finally {
      setIsGenerating(false);
    }
  }, [isOpen, postTitle, options, voteCounts, selectedOptionId, format]);

  useEffect(() => {
    generate();
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = "";
      }
    };
  }, [generate]);

  if (!isOpen) return null;

  // 1-Click Native Share (with image file attached on Mobile / Instagram Stories / WhatsApp)
  const handleNativeShare = async () => {
    if (!imageBlob) return;
    const filename = `spinpapa-verdict-${format}.png`;
    const file = new File([imageBlob], filename, { type: "image/png" });

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: "Share your pick",
          text: shareText,
          url: canonicalPostUrl,
        });
        toast.success("Shared successfully!");
      } catch (err) {
        if (err.name !== "AbortError") {
          toast.error("Sharing cancelled.");
        }
      }
    } else if (navigator.share) {
      try {
        await navigator.share({
          title: "Share your pick",
          text: shareText,
          url: canonicalPostUrl,
        });
      } catch {}
    } else {
      handleDownload();
    }
  };

  const handleDownload = () => {
    if (!previewUrl) return;
    const a = document.createElement("a");
    a.href = previewUrl;
    a.download = `spinpapa-verdict-${format}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast.success("Image saved!");
  };

  const handleCopyImage = async () => {
    if (!imageBlob) return;
    try {
      if (navigator.clipboard && window.ClipboardItem) {
        const item = new ClipboardItem({ "image/png": imageBlob });
        await navigator.clipboard.write([item]);
        setCopiedImage(true);
        toast.success("Image copied to clipboard.");
        setTimeout(() => setCopiedImage(false), 2500);
      } else {
        handleDownload();
      }
    } catch {
      handleDownload();
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(canonicalPostUrl);
      toast.success("Link copied.");
    } catch {
      toast.error("Could not copy the link.");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="relative w-full max-w-lg bg-card text-card-foreground border border-border/60 rounded-2xl shadow-2xl p-4 sm:p-5 flex flex-col max-h-[92vh] overflow-y-auto">
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border/40">
          <h3 className="font-bold text-base leading-tight">Share your pick</h3>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Format Selector */}
        <div className="flex items-center justify-center gap-2 my-3 p-1 bg-muted/60 rounded-xl">
          <button
            onClick={() => setFormat("square")}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition ${
              format === "square"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Post (1:1)
          </button>
          <button
            onClick={() => setFormat("story")}
            className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition ${
              format === "story"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Story (9:16)
          </button>
        </div>

        {/* Card Preview */}
        <div className="relative w-full overflow-hidden rounded-xl bg-muted/20 flex items-center justify-center min-h-[260px] max-h-[380px] my-1">
          {isGenerating ? (
            <div className="flex flex-col items-center gap-2 text-muted-foreground">
              <Loader2 className="w-7 h-7 animate-spin text-primary" />
              <span className="text-xs font-medium">Generating social verdict card...</span>
            </div>
          ) : previewUrl ? (
            <img
              src={previewUrl}
              alt="Dilemma Verdict Card"
              className="max-h-[360px] w-auto object-contain"
            />
          ) : null}
        </div>

        {/* Action Controls */}
        <div className="mt-3 space-y-2 border-t border-border/40 pt-3">
          <div className="flex gap-2 md:hidden">
            <button
              onClick={handleNativeShare}
              disabled={isGenerating}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-50"
            >
              <Share2 className="w-4 h-4" />
              Share
            </button>
            <button
              onClick={handleDownload}
              disabled={isGenerating}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-semibold transition hover:bg-muted disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              Save
            </button>
          </div>

          <div className="hidden gap-2 md:flex">
            <button
              onClick={handleCopyImage}
              disabled={isGenerating}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:opacity-50"
            >
              {copiedImage ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copiedImage ? "Copied!" : "Copy Image"}
            </button>
            <button
              onClick={handleDownload}
              disabled={isGenerating}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-semibold text-foreground transition hover:bg-muted disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              Download
            </button>
          </div>

          <div className="hidden justify-center md:flex">
            <button
              onClick={handleCopyLink}
              className="text-xs font-medium text-muted-foreground transition hover:text-foreground"
            >
              Copy link
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
