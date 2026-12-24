"use client";

import { useState, useEffect, useRef, useCallback, Suspense } from "react";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import { useLoginPrompt } from "@app/LoginPromptProvider";

const CommentsPanel = dynamic(() => import("./comments/CommentsPanel"), { ssr: false });

// Small wrapper that uses useSearchParams. Wrapped in Suspense so parent
// pages can still be statically generated without a CSR bailout.
function CommentAutoOpener({ onFocus }) {
  const searchParams = useSearchParams();
  useEffect(() => {
    if (searchParams.get("openComments") === "true") {
      onFocus();
    }
  }, [searchParams, onFocus]);
  return null;
}

export default function UniversalCommentsSection({
  entityId,
  entityType = "wheel",
  visible = true,
  initialCount,
  onCountChange,
  className = "px-1 md:px-4",
}) {
  const openLoginPrompt = useLoginPrompt();
  const { data: session } = useSession();
  const [localCount, setLocalCount] = useState(initialCount ?? 0);
  const [hasIntersected, setHasIntersected] = useState(false);
  const [autoFocusComposer, setAutoFocusComposer] = useState(false);
  const sectionRef = useRef(null);

  useEffect(() => {
    if (initialCount !== undefined) setLocalCount(initialCount);
  }, [initialCount]);

  const focusCommentForm = useCallback(() => {
    setHasIntersected(true);
    setAutoFocusComposer(true);
  }, []);

  // If arriving from a feed Comment click (or on a post detail page),
  // hydrate immediately and place cursor in the composer without scrolling.
  useEffect(() => {
    if (!visible) return;

    let shouldFocus = entityType === "post";
    try {
      const pendingId = sessionStorage.getItem("sp_focus_comment");
      if (pendingId && pendingId === String(entityId)) {
        sessionStorage.removeItem("sp_focus_comment");
        shouldFocus = true;
      }
    } catch {}

    if (shouldFocus) {
      focusCommentForm();
      return;
    }

    if (hasIntersected) return;

    const el = sectionRef.current;
    if (!el || typeof window === "undefined" || !("IntersectionObserver" in window)) {
      setHasIntersected(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setHasIntersected(true);
          observer.disconnect();
        }
      },
      { rootMargin: "300px" }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [entityId, entityType, hasIntersected, visible, focusCommentForm]);

  // Initial count fetch — only when no initialCount is provided.
  // Posts/wheels/lists now carry a denormalized commentCount, so the feed
  // or parent page can pass it directly and avoid an extra API call.
  useEffect(() => {
    if (!entityId || initialCount !== undefined) return;
    fetch(`/api/comments/count?entityType=${entityType}&entityId=${entityId}`)
      .then((res) => res.json())
      .then((data) => {
        setLocalCount(data.count || 0);
      })
      .catch((err) => console.error("Failed to fetch comment count:", err));
  }, [entityId, entityType, initialCount]);

  // Sync with global count if provided
  const handleCountUpdate = (updater) => {
    const nextValue = typeof updater === "function" ? updater(localCount) : updater;
    setLocalCount(nextValue);
    onCountChange?.(updater);
    if (entityType === "wheel" || entityType === "uwheel") {
      window.dispatchEvent(new CustomEvent("wheel:comment-count-updated", {
        detail: { entityId: String(entityId), count: nextValue },
      }));
    } else if (entityType === "list") {
      window.dispatchEvent(new CustomEvent("list:comment-count-updated", {
        detail: { entityId: String(entityId), count: nextValue },
      }));
    }
  };

  useEffect(() => {
    if (entityType !== "wheel" && entityType !== "uwheel") return;
    const handleWheelCommentCount = (event) => {
      if (String(event.detail?.entityId) !== String(entityId)) return;
      setLocalCount(event.detail.count || 0);
    };
    const handleExternalCommentCreated = (event) => {
      const detail = event?.detail;
      if (!detail?.comment?._id || String(detail.entityId) !== String(entityId)) return;
      if (detail.entityType !== "wheel" && detail.entityType !== "uwheel") return;
      setLocalCount((prev) => {
        const next = prev + 1;
        onCountChange?.(() => next);
        window.dispatchEvent(new CustomEvent("wheel:comment-count-updated", {
          detail: { entityId: String(entityId), count: next },
        }));
        return next;
      });
    };
    window.addEventListener("wheel:comment-count-updated", handleWheelCommentCount);
    window.addEventListener("comment:created", handleExternalCommentCreated);
    return () => {
      window.removeEventListener("wheel:comment-count-updated", handleWheelCommentCount);
      window.removeEventListener("comment:created", handleExternalCommentCreated);
    };
  }, [entityId, entityType, onCountChange]);

  useEffect(() => {
    if (entityType !== "list") return;
    const handleListCommentCount = (event) => {
      if (String(event.detail?.entityId) !== String(entityId)) return;
      setLocalCount(event.detail.count || 0);
    };
    window.addEventListener("list:comment-count-updated", handleListCommentCount);
    return () => window.removeEventListener("list:comment-count-updated", handleListCommentCount);
  }, [entityId, entityType]);

  if (!visible) return null;

  return (
    <section
      id="comments-section"
      ref={sectionRef}
      className="w-full scroll-mt-16 text-left pt-1 pb-4 border-t border-border/15 bg-muted/5"
    >
      {/* Focus the composer when arriving from a comment action. */}
      <Suspense fallback={null}>
        <CommentAutoOpener onFocus={focusCommentForm} />
      </Suspense>

      <div className={`flex items-center gap-4 py-2 md:py-2.5 ${className}`}>
        <h3 className="text-sm md:text-base font-black text-foreground uppercase tracking-tight">
          {localCount.toLocaleString()} {localCount === 1 ? "Comment" : "Comments"}
        </h3>
      </div>

      <div className={className}>
        {hasIntersected ? (
          <CommentsPanel
            entityType={entityType}
            entityId={entityId}
            isLoggedIn={!!session}
            openLoginPrompt={openLoginPrompt}
            currentUser={session?.user}
            visible={true}
            autoFocusNoScroll={autoFocusComposer}
            onCountChange={handleCountUpdate}
          />
        ) : (
          <div className="py-6 flex items-center justify-center text-xs text-muted-foreground">
            <span className="animate-pulse">Loading comments...</span>
          </div>
        )}
      </div>
    </section>
  );
}

