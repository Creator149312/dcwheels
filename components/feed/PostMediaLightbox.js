"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import { useLoginPrompt } from "@app/LoginPromptProvider";
import { usePostComposer } from "@app/PostComposerProvider";
import { X, MessageCircle, ChevronLeft, ChevronRight } from "lucide-react";
import { timeAgo } from "@utils/HelperFunctions";
import { getPostUrl } from "@utils/UrlHandler";
import PostActionBar from "@components/PostActionBar";

const CommentsPanel = dynamic(() => import("@components/comments/CommentsPanel"), {
  ssr: false,
});

export default function PostMediaLightbox({
  post,
  images = [],
  initialImageIndex = 0,
  onImageIndexChange,
  imageUrl,
  srcSet,
  commentCount,
  onCommentCountChange,
  onClose,
}) {
  const { data: session } = useSession();
  const openLoginPrompt = useLoginPrompt();
  const { openPostComposer } = usePostComposer();
  const [mobileCommentsOpen, setMobileCommentsOpen] = useState(false);
  const [activeImageIndex, setActiveImageIndex] = useState(initialImageIndex);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(min-width: 768px)").matches : true
  );
  const pushedHistoryRef = useRef(false);
  const closedByPopStateRef = useRef(false);
  const dismissingRef = useRef(false);
  const mobileCommentsOpenRef = useRef(mobileCommentsOpen);
  mobileCommentsOpenRef.current = mobileCommentsOpen;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onImageIndexChangeRef = useRef(onImageIndexChange);
  onImageIndexChangeRef.current = onImageIndexChange;
  const touchStartXRef = useRef(null);
  const didSwipeRef = useRef(false);
  const galleryImages = images.length > 0 ? images : [{ image: imageUrl }];
  const galleryLengthRef = useRef(galleryImages.length);
  galleryLengthRef.current = galleryImages.length;
  const activeImage = galleryImages[activeImageIndex] || galleryImages[0];
  const activeImageUrl =
    activeImage?.imageVariants?.lg ||
    activeImage?.imageVariants?.md ||
    activeImage?.image ||
    imageUrl;
  const activeSrcSet = activeImage?.imageVariants
    ? `${activeImage.imageVariants.sm} 480w, ${activeImage.imageVariants.md} 780w, ${activeImage.imageVariants.lg} 1080w`
    : srcSet;

  const postId = String(post._id || post.id);
  const displayName = post.authorName || "Someone";

  const dismiss = () => {
    if (dismissingRef.current) return;
    if (pushedHistoryRef.current && !closedByPopStateRef.current) {
      dismissingRef.current = true;
      window.history.back();
      return;
    }
    onCloseRef.current?.();
  };

  const navigateImage = (direction) => {
    setActiveImageIndex((currentIndex) => {
      const nextIndex = Math.max(
        0,
        Math.min(currentIndex + direction, galleryLengthRef.current - 1)
      );
      if (nextIndex !== currentIndex) {
        onImageIndexChangeRef.current?.(nextIndex);
      }
      return nextIndex;
    });
  };
  const navigateImageRef = useRef(navigateImage);
  navigateImageRef.current = navigateImage;

  useEffect(() => {
    const mql = window.matchMedia("(min-width: 768px)");
    const onChange = (e) => setIsDesktop(e.matches);
    setIsDesktop(mql.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    if (!pushedHistoryRef.current) {
      window.history.pushState({ __spinpapaOverlay: "media-lightbox" }, "");
      pushedHistoryRef.current = true;
      closedByPopStateRef.current = false;
      dismissingRef.current = false;
    }

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        if (mobileCommentsOpenRef.current) {
          setMobileCommentsOpen(false);
        } else {
          dismiss();
        }
      } else if (e.key === "ArrowRight" && galleryLengthRef.current > 1) {
        e.preventDefault();
        navigateImageRef.current(1);
      } else if (e.key === "ArrowLeft" && galleryLengthRef.current > 1) {
        e.preventDefault();
        navigateImageRef.current(-1);
      }
    };

    const handlePopState = () => {
      if (pushedHistoryRef.current) {
        closedByPopStateRef.current = true;
        pushedHistoryRef.current = false;
        dismissingRef.current = false;
        onCloseRef.current?.();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("popstate", handlePopState);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-[110] bg-black/95 flex flex-col md:flex-row h-[100dvh] w-screen animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label="Image viewer"
    >
      {/* Left / Main Image Canvas */}
      <div
        className="relative flex-1 flex items-center justify-center min-w-0 min-h-0 p-2 sm:p-6"
        onClick={() => {
          if (didSwipeRef.current) {
            didSwipeRef.current = false;
            return;
          }
          dismiss();
        }}
        onTouchStart={(event) => {
          touchStartXRef.current = event.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(event) => {
          const startX = touchStartXRef.current;
          const endX = event.changedTouches[0]?.clientX;
          touchStartXRef.current = null;
          if (startX == null || endX == null || galleryImages.length < 2) return;
          const deltaX = startX - endX;
          if (Math.abs(deltaX) < 48) return;
          didSwipeRef.current = true;
          window.setTimeout(() => {
            didSwipeRef.current = false;
          }, 300);
          navigateImage(deltaX > 0 ? 1 : -1);
        }}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            dismiss();
          }}
          aria-label="Close image viewer"
          className="absolute top-3 right-3 md:top-4 md:left-4 md:right-auto z-20 min-w-[44px] min-h-[44px] rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/15 flex items-center justify-center transition"
        >
          <X size={20} />
        </button>

        {galleryImages.length > 1 && (
          <>
            <div
              className="absolute left-3 top-3 md:left-auto md:right-4 z-20 rounded-full bg-black/60 px-2.5 py-1 text-xs font-semibold tabular-nums text-white"
              aria-live="polite"
              aria-label={`Image ${activeImageIndex + 1} of ${galleryImages.length}`}
            >
              {activeImageIndex + 1} / {galleryImages.length}
            </div>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                navigateImage(-1);
              }}
              disabled={activeImageIndex === 0}
              aria-label="Previous image"
              className="absolute left-3 top-1/2 z-20 hidden min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white transition hover:bg-black/80 disabled:pointer-events-none disabled:opacity-0 md:flex"
            >
              <ChevronLeft size={22} />
            </button>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                navigateImage(1);
              }}
              disabled={activeImageIndex >= galleryImages.length - 1}
              aria-label="Next image"
              className="absolute right-3 top-1/2 z-20 hidden min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white transition hover:bg-black/80 disabled:pointer-events-none disabled:opacity-0 md:flex"
            >
              <ChevronRight size={22} />
            </button>
          </>
        )}

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={activeImageUrl}
          srcSet={activeSrcSet}
          sizes="100vw"
          alt={`Post attachment ${activeImageIndex + 1}`}
          onClick={(e) => e.stopPropagation()}
          draggable="false"
          className="max-h-[calc(100dvh-9rem)] md:max-h-[92vh] max-w-full w-auto h-auto object-contain select-none rounded-md"
        />
      </div>

      {/* Desktop Right Sidebar: Post Context + Comments (Threads-style) */}
      <aside
        className="hidden md:flex w-[380px] lg:w-[420px] shrink-0 bg-card border-l border-border flex-col h-full"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-border/60 shrink-0 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-xs font-bold text-primary shrink-0">
                {displayName.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <Link
                  href={`/u/${encodeURIComponent((post.authorHandle || displayName).toLowerCase())}`}
                  className="text-sm font-bold text-foreground hover:underline truncate block"
                >
                  {displayName}
                </Link>
                <Link
                  href={getPostUrl(post)}
                  className="text-xs text-muted-foreground hover:underline"
                >
                  {timeAgo(post.createdAt)}
                </Link>
              </div>
            </div>
          </div>

          {post.content && (
            <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap line-clamp-5">
              {post.content}
            </p>
          )}

          <div className="pt-1">
            <PostActionBar
              postId={postId}
              session={session}
              likeCount={post.likeCount || 0}
              commentCount={commentCount}
              quoteCount={post.quoteCount || 0}
              shareCount={post.shareCount || 0}
              shareUrl={`/posts/${postId}`}
              onCommentClick={() => {
                window.dispatchEvent(new CustomEvent("comment-form:focus"));
              }}
              onQuoteClick={() => {
                if (!session) {
                  openLoginPrompt();
                  return;
                }
                dismiss();
                openPostComposer({
                  quotedPost: {
                    _id: postId,
                    authorName: displayName,
                    authorHandle: post.authorHandle || null,
                    content: post.content || "",
                    image: post.imageVariants?.sm || post.image || null,
                  },
                });
              }}
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain p-4">
          {isDesktop && (
            <CommentsPanel
              entityType="post"
              entityId={postId}
              isLoggedIn={!!session}
              openLoginPrompt={openLoginPrompt}
              currentUser={session?.user}
              visible={true}
              onCountChange={onCommentCountChange}
            />
          )}
        </div>
      </aside>

      {/* Mobile Sticky Bottom Action Bar */}
      <div
        className="md:hidden shrink-0 border-t border-white/10 bg-black/85 backdrop-blur-md px-4 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <PostActionBar
          postId={postId}
          session={session}
          likeCount={post.likeCount || 0}
          commentCount={commentCount}
          quoteCount={post.quoteCount || 0}
          shareCount={post.shareCount || 0}
          shareUrl={`/posts/${postId}`}
          tone="dark"
          onCommentClick={() => setMobileCommentsOpen(true)}
          onQuoteClick={() => {
            if (!session) {
              openLoginPrompt();
              return;
            }
            dismiss();
            openPostComposer({
              quotedPost: {
                _id: postId,
                authorName: displayName,
                authorHandle: post.authorHandle || null,
                content: post.content || "",
                image: post.imageVariants?.sm || post.image || null,
              },
            });
          }}
        />
      </div>

      {/* Mobile Comments Drawer inside Lightbox */}
      {!isDesktop && mobileCommentsOpen && (
        <div
          className="md:hidden fixed inset-0 z-[120] bg-black/50 flex items-end"
          onClick={() => setMobileCommentsOpen(false)}
        >
          <div
            className="w-full h-[75dvh] bg-background rounded-t-3xl border-t border-border flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center pt-2.5 pb-1 shrink-0">
              <div className="w-10 h-1 rounded-full bg-muted-foreground/25" />
            </div>
            <div className="flex items-center justify-between px-4 py-2 border-b border-border/50 shrink-0">
              <div className="flex items-center gap-2 font-black text-sm uppercase tracking-tight text-foreground">
                <MessageCircle size={16} />
                <span>
                  {commentCount} {commentCount === 1 ? "Comment" : "Comments"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileCommentsOpen(false)}
                aria-label="Close comments"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full hover:bg-muted text-muted-foreground"
              >
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
              <CommentsPanel
                entityType="post"
                entityId={postId}
                isLoggedIn={!!session}
                openLoginPrompt={openLoginPrompt}
                currentUser={session?.user}
                visible={true}
                onCountChange={onCommentCountChange}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
