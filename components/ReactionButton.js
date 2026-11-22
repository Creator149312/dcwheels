"use client";
import { useEffect, useState } from "react";
import { ThumbsUp } from "lucide-react";

function formatCount(n) {
  if (!n || n === 0) return "0";
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(1).replace(/\.0$/, "") + "K";
  return String(n);
}

export default function ReactionButton({
  entityType,
  entityId,
  reactionType = "like",
  initialCount = 0,
  reactedByCurrentUser = false,
  isLoggedIn,
  openLoginPrompt,
  variant = "pill",
  tone = "default",
}) {
  const [count, setCount] = useState(initialCount);
  const [reacted, setReacted] = useState(reactedByCurrentUser);
  const [loading, setLoading] = useState(false);

  // Keep local state aligned when parent props update after hydration
  // (e.g. session-aware refetch on cached pages).
  useEffect(() => {
    setCount(initialCount || 0);
    setReacted(!!reactedByCurrentUser);
  }, [entityType, entityId, reactionType, initialCount, reactedByCurrentUser]);

  const toggleReaction = async () => {
    if (!isLoggedIn) return openLoginPrompt?.();
    if (loading) return;

    // Optimistic update
    const wasReacted = reacted;
    const prevCount = count;
    setReacted(!wasReacted);
    setCount(wasReacted ? prevCount - 1 : prevCount + 1);

    setLoading(true);
    try {
      const res = await fetch("/api/reactiontest/toggle", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityType,
          entityId: String(entityId),
          reactionType,
        }),
      });

      if (!res.ok) throw new Error("Failed to toggle reaction");

      const data = await res.json();
      setCount(data.count);
      setReacted(data.reactedByCurrentUser);
    } catch (err) {
      // Revert on failure
      setReacted(wasReacted);
      setCount(prevCount);
      console.error("Reaction error:", err);
    } finally {
      setLoading(false);
    }
  };

  const isFlat = variant === "flat";
  const buttonClasses = isFlat
    ? `relative inline-flex items-center justify-center gap-1.5 min-h-[40px] min-w-[40px] px-2.5 rounded-full text-sm font-medium transition leading-none active:scale-95 touch-manipulation ${
        reacted
          ? tone === "dark"
            ? "text-blue-400 hover:bg-white/10"
            : "text-blue-600 dark:text-blue-400 hover:bg-blue-500/10"
          : tone === "dark"
            ? "text-white/80 hover:text-white hover:bg-white/10"
            : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
      }`
    : `relative flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full border text-sm font-medium transition leading-none shadow-xs min-h-[34px] sm:min-h-[36px] md:h-9 active:scale-95 touch-manipulation ${
        reacted
          ? "border-blue-400 bg-blue-50 text-blue-600 dark:border-blue-600 dark:bg-blue-900/30 dark:text-blue-300"
          : "border-border bg-muted/60 text-foreground hover:bg-muted"
      }`;

  return (
    <button
      onClick={toggleReaction}
      disabled={loading}
      aria-pressed={reacted}
      aria-label={reacted ? "Unlike" : "Like"}
      className={`${buttonClasses} ${loading ? "opacity-60 cursor-not-allowed" : ""}`}
    >
      <ThumbsUp
        size={isFlat ? 20 : 15}
        strokeWidth={isFlat ? 1.8 : 2}
        className={`${reacted ? "fill-current" : ""} ${loading ? "animate-pulse" : ""}`}
      />
      {count > 0 && (
        <span className={`${isFlat ? "text-[13px]" : "text-xs sm:text-sm"} font-semibold tabular-nums`}>
          {formatCount(count)}
        </span>
      )}
    </button>
  );
}
