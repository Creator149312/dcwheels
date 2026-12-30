"use client";

import { useState, useEffect, useRef, useCallback, Suspense } from "react";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import { ChevronDown, ChevronUp, User as UserIcon } from "lucide-react";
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
  mobileCollapsible = false,
  className = "px-1 md:px-4",
}) {
  const openLoginPrompt = useLoginPrompt();
  const { data: session } = useSession();
  const [localCount, setLocalCount] = useState(initialCount ?? 0);
  const [hasIntersected, setHasIntersected] = useState(false);
  const [autoFocusComposer, setAutoFocusComposer] = useState(false);
  const [mobileExpanded, setMobileExpanded] = useState(!mobileCollapsible);
  const sectionRef = useRef(null);

  useEffect(() => {
    if (initialCount !== undefined) setLocalCount(initialCount);
  }, [initialCount]);

  const focusCommentForm = useCallback(() => {
    setMobileExpanded(true);
    setHasIntersected(true);
    setAutoFocusComposer(true);
  }, []);

  // Auto-expand when user clicks the comment icon in the Wheel/List action bar
  useEffect(() => {
    if (!visible) return;
    window.addEventListener("comment-form:focus", focusCommentForm);
    return () => window.removeEventListener("comment-form:focus", focusCommentForm);
  }, [visible, focusCommentForm]);

  // If arriving from an explicit feed Comment click, hydrate immediately and
  // focus the composer. On post detail pages without an explicit comment click,
  // hydrate comments immediately WITHOUT auto-focusing the textarea (focusing
  // an off-screen textarea scrolls mobile browsers down to the bottom).
  useEffect(() => {
    if (!visible) return;

    let shouldFocus = false;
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

    if (entityType === "post") {
      setMobileExpanded(true);
      setHasIntersected(true);
      return;
    }

    // On mobile with mobileCollapsible, defer hydrating CommentsPanel until user taps the card
    if (
      mobileCollapsible &&
      !mobileExpanded &&
      typeof window !== "undefined" &&
      !window.matchMedia("(min-width: 768px)").matches
    ) {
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
  }, [entityId, entityType, hasIntersected, visible, focusCommentForm, mobileCollapsible, mobileExpanded]);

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

  const isCollapsedOnMobile = mobileCollapsible && !mobileExpanded;
  const userAvatar = session?.user?.image || session?.user?.avatar || null;
  const userInitial = (session?.user?.name || session?.user?.username || "")
    .trim()
    .charAt(0)
    .toUpperCase();

  return (
    <section
      id="comments-section"
      ref={sectionRef}
      className={`w-full scroll-mt-16 text-left ${
        isCollapsedOnMobile
          ? "py-0 md:pt-1 md:pb-4 md:border-t md:border-border/15 md:bg-muted/5"
          : "pt-1 pb-4 border-t border-border/15 bg-muted/5"
      }`}
    >
      {/* Focus the composer when arriving from a comment action. */}
      <Suspense fallback={null}>
        <CommentAutoOpener onFocus={focusCommentForm} />
      </Suspense>

      {/* YouTube-style compact Comments preview card on mobile */}
      {isCollapsedOnMobile && (
        <div className={`md:hidden ${className}`}>
          <button
            type="button"
            onClick={focusCommentForm}
            aria-expanded={false}
            className="w-full rounded-xl border border-border/40 bg-muted/35 hover:bg-muted/60 px-3 py-2 text-left transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0 text-sm">
                <span className="font-bold text-foreground">Comments</span>
                <span aria-hidden="true" className="text-muted-foreground/50">·</span>
                <span className="font-semibold text-muted-foreground">
                  {localCount.toLocaleString()}
                </span>
              </div>
              <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <div className="w-6 h-6 rounded-full overflow-hidden bg-muted border border-border/50 flex items-center justify-center shrink-0">
                {userAvatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={userAvatar}
                    alt=""
                    width={24}
                    height={24}
                    className="w-full h-full object-cover"
                  />
                ) : userInitial ? (
                  <span className="text-[11px] font-bold text-foreground/80">
                    {userInitial}
                  </span>
                ) : (
                  <UserIcon className="w-3.5 h-3.5 text-muted-foreground" />
                )}
              </div>
              <span className="flex-1 truncate rounded-full bg-background/60 border border-border/40 px-3 py-1 text-sm text-muted-foreground">
                Add a comment...
              </span>
            </div>
          </button>
        </div>
      )}

      {/* Full Comments section (always visible on md+, or when expanded on mobile) */}
      <div className={isCollapsedOnMobile ? "hidden md:block" : "block"}>
        <div className={`flex items-center justify-between gap-4 py-2 md:py-2.5 ${className}`}>
          <h3 className="text-sm md:text-base font-black text-foreground uppercase tracking-tight">
            {localCount.toLocaleString()} {localCount === 1 ? "Comment" : "Comments"}
          </h3>
          {mobileCollapsible && mobileExpanded && (
            <button
              type="button"
              onClick={() => setMobileExpanded(false)}
              className="md:hidden inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
            >
              <span>Collapse</span>
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
          )}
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
      </div>
    </section>
  );
}

