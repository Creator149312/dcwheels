"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { Check, Copy, Download, Loader2, Share2, X } from "lucide-react";
import { generateWheelResultCard } from "@utils/wheelResultCardGenerator";

function stripMarkup(value) {
  if (!value) return "";
  if (typeof window !== "undefined") {
    const element = document.createElement("div");
    element.innerHTML = value;
    return element.textContent?.trim() || "";
  }
  return String(value).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export default function ShareableResultCard({
  resultLabel,
  resultImageUrl = "",
  wheelTitle,
  contextLabel = "",
  sliceColor = "",
  sliceCount = 0,
  wheelUrl = "",
  onClose,
}) {
  const [format, setFormat] = useState("story");
  const [imageBlob, setImageBlob] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [isGenerating, setIsGenerating] = useState(true);
  const [copiedImage, setCopiedImage] = useState(false);
  const previewUrlRef = useRef("");
  const generationIdRef = useRef(0);

  const cleanResult = useMemo(() => stripMarkup(resultLabel) || "Wheel result", [resultLabel]);
  const cleanTitle = useMemo(() => stripMarkup(wheelTitle) || "Your wheel", [wheelTitle]);
  const canonicalWheelUrl = useMemo(() => {
    if (typeof window === "undefined") return "https://spinpapa.com";
    try {
      return wheelUrl
        ? new URL(wheelUrl, window.location.origin).toString()
        : window.location.origin;
    } catch {
      return window.location.origin;
    }
  }, [wheelUrl]);
  const shareText = cleanResult === "Image result"
    ? `I landed on a result on ${cleanTitle} — spin yours!`
    : `I landed on ${cleanResult} on ${cleanTitle} — spin yours!`;

  const generate = useCallback(async () => {
    const generationId = ++generationIdRef.current;
    setIsGenerating(true);
    setImageBlob(null);
    setPreviewUrl("");
    try {
      const result = await generateWheelResultCard({
        resultLabel: cleanResult,
        resultImageUrl,
        wheelTitle: cleanTitle,
        contextLabel,
        sliceColor,
        sliceCount,
        format,
      });
      if (generationId !== generationIdRef.current) return;
      if (!result) throw new Error("Could not generate the wheel result image.");
      const url = URL.createObjectURL(result.blob);
      previewUrlRef.current = url;
      setImageBlob(result.blob);
      setPreviewUrl(url);
    } catch (error) {
      if (generationId === generationIdRef.current) {
        console.error("Wheel result card generation failed:", error);
        toast.error("Could not generate the share image.");
      }
    } finally {
      if (generationId === generationIdRef.current) setIsGenerating(false);
    }
  }, [cleanResult, cleanTitle, resultImageUrl, contextLabel, sliceColor, sliceCount, format]);

  useEffect(() => {
    generate();
    return () => {
      generationIdRef.current += 1;
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = "";
      }
    };
  }, [generate]);

  const handleDownload = () => {
    if (!previewUrl) return;
    const anchor = document.createElement("a");
    anchor.href = previewUrl;
    anchor.download = `spinpapa-spin-result-${format}.png`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    toast.success("Image saved.");
  };

  const handleNativeShare = async () => {
    if (!imageBlob) return;
    const file = new File([imageBlob], `spinpapa-spin-result-${format}.png`, {
      type: "image/png",
    });
    const shareData = {
      title: "Share your spin",
      text: shareText,
      url: canonicalWheelUrl,
    };

    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ ...shareData, files: [file] });
      } else if (navigator.share) {
        await navigator.share(shareData);
      } else {
        handleDownload();
        return;
      }
      toast.success("Shared successfully.");
    } catch (error) {
      if (error?.name !== "AbortError") {
        toast.error("Could not share the result.");
      }
    }
  };

  const handleCopyImage = async () => {
    if (!imageBlob) return;
    try {
      if (!navigator.clipboard || !window.ClipboardItem) {
        handleDownload();
        return;
      }
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": imageBlob }),
      ]);
      setCopiedImage(true);
      toast.success("Image copied.");
      setTimeout(() => setCopiedImage(false), 2500);
    } catch {
      handleDownload();
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(canonicalWheelUrl);
      toast.success("Wheel link copied.");
    } catch {
      toast.error("Could not copy the wheel link.");
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative flex max-h-[92vh] w-full max-w-lg flex-col overflow-y-auto rounded-2xl border border-border/60 bg-card p-4 text-card-foreground shadow-2xl sm:p-5">
        <div className="flex items-center justify-between border-b border-border/40 pb-3">
          <h3 className="text-base font-bold leading-tight">Share your spin</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
            aria-label="Close share dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="my-3 flex items-center justify-center gap-1 rounded-xl bg-muted/60 p-1">
          <button
            type="button"
            onClick={() => setFormat("story")}
            className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
              format === "story"
                ? "bg-foreground text-background shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Story (9:16)
          </button>
          <button
            type="button"
            onClick={() => setFormat("square")}
            className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
              format === "square"
                ? "bg-foreground text-background shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Post (1:1)
          </button>
        </div>

        <div className="my-1 flex min-h-[220px] items-center justify-center overflow-hidden rounded-xl bg-muted/20">
          {isGenerating ? (
            <div className="flex flex-col items-center gap-2 text-muted-foreground">
              <Loader2 className="h-7 w-7 animate-spin" />
              <span className="text-xs font-medium">Creating your share card…</span>
            </div>
          ) : previewUrl ? (
            <img
              src={previewUrl}
              alt={`${format === "story" ? "Story" : "Square"} card: ${cleanResult}`}
              className="max-h-[52vh] max-w-full object-contain"
            />
          ) : (
            <p className="px-5 text-center text-sm text-muted-foreground">
              The share image could not be generated.
            </p>
          )}
        </div>

        <div className="mt-3 space-y-2 border-t border-border/40 pt-3">
          <div className="flex gap-2 md:hidden">
            <button
              type="button"
              onClick={handleNativeShare}
              disabled={isGenerating || !imageBlob}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-foreground py-2.5 text-sm font-semibold text-background transition hover:opacity-90 disabled:opacity-50"
            >
              <Share2 className="h-4 w-4" />
              Share
            </button>
            <button
              type="button"
              onClick={handleDownload}
              disabled={isGenerating || !previewUrl}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-semibold transition hover:bg-muted disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              Save
            </button>
          </div>

          <div className="hidden gap-2 md:flex">
            <button
              type="button"
              onClick={handleCopyImage}
              disabled={isGenerating || !imageBlob}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-foreground py-2.5 text-sm font-semibold text-background transition hover:opacity-90 disabled:opacity-50"
            >
              {copiedImage ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copiedImage ? "Copied!" : "Copy Image"}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              disabled={isGenerating || !previewUrl}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-semibold transition hover:bg-muted disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              Download
            </button>
          </div>

          <div className="hidden justify-center md:flex">
            <button
              type="button"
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
