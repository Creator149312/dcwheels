"use client";

import { memo, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useLoginPrompt } from "@app/LoginPromptProvider";
import { timeAgo } from "@utils/HelperFunctions";
import {
  Check,
  ChevronRight,
  Disc3,
  ExternalLink,
  Loader2,
  MessageCircle,
  Play,
  Send,
  Users,
} from "lucide-react";
import toast from "react-hot-toast";
import WheelMenu from "./WheelMenu";
import { getWheelUrl } from "@utils/UrlHandler";
import ReactionButton from "@components/ReactionButton";
import SharePopup from "@components/SharePopup";
import QuoteRemixMenu from "@components/QuoteRemixMenu";
import { IMAGE_ONLY_RESULT_LABEL } from "@lib/wheelResult";
import { MAX_COMMENT_LENGTH } from "@lib/commentText";

const WHEEL_RING_BACKGROUND =
  "conic-gradient(#f4f4f5 0deg 24deg, #71717a 24deg 36deg, #d4d4d8 36deg 60deg, #52525b 60deg 72deg, #f4f4f5 72deg 96deg, #71717a 96deg 108deg, #d4d4d8 108deg 132deg, #52525b 132deg 144deg, #f4f4f5 144deg 168deg, #71717a 168deg 180deg, #d4d4d8 180deg 204deg, #52525b 204deg 216deg, #f4f4f5 216deg 240deg, #71717a 240deg 252deg, #d4d4d8 252deg 276deg, #52525b 276deg 288deg, #f4f4f5 288deg 312deg, #71717a 312deg 324deg, #d4d4d8 324deg 348deg, #52525b 348deg 360deg)";

function formatCount(value) {
  return new Intl.NumberFormat().format(Math.max(0, Number(value) || 0));
}

/**
 * WheelFeedCard — renders a full-width social feed card for a wheel.
 * Mimics the look of PostCard to sit interchangeably in the same stream.
 */
function WheelFeedCard({ wheel, currentCommunityId = null }) {
  const router = useRouter();
  const { data: session } = useSession();
  const openLoginPrompt = useLoginPrompt();
  const [isHidden, setIsHidden] = useState(false);
  const [spinResult, setSpinResult] = useState(null);
  const [isSpinning, setIsSpinning] = useState(false);
  const [tickerIndex, setTickerIndex] = useState(0);
  const [spinCount, setSpinCount] = useState(Number(wheel.spinCount) || 0);
  const [commentCount, setCommentCount] = useState(Number(wheel.commentCount) || 0);
  const [showCommentInput, setShowCommentInput] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [isCommenting, setIsCommenting] = useState(false);
  const [commentError, setCommentError] = useState("");
  const [commentPosted, setCommentPosted] = useState(false);
  const [brokenImageUrls, setBrokenImageUrls] = useState([]);
  const tickerRef = useRef(null);
  const spinLockRef = useRef(false);
  const abortControllerRef = useRef(null);
  const commentInputRef = useRef(null);

  useEffect(() => {
    setSpinResult(null);
    setIsSpinning(false);
    spinLockRef.current = false;
    setSpinCount(Number(wheel.spinCount) || 0);
    setCommentCount(Number(wheel.commentCount) || 0);
    setShowCommentInput(false);
    setCommentText("");
    setCommentError("");
    setCommentPosted(false);
    setBrokenImageUrls([]);
  }, [wheel._id, wheel.spinCount, wheel.commentCount]);

  useEffect(() => {
    if (showCommentInput && commentInputRef.current) {
      const input = commentInputRef.current;
      input.focus();
      const len = input.value.length;
      input.setSelectionRange(len, len);
    }
  }, [showCommentInput]);

  useEffect(() => () => {
    if (tickerRef.current) clearInterval(tickerRef.current);
    abortControllerRef.current?.abort();
  }, []);
  
  // UNIFIED ROUTING: Prefer slug (official/indexed) -> fallback to ID (user/fresh).
  const wheelUrl = getWheelUrl(wheel);
  
  // Sanitize display name (hide email)
  const authorNameRaw = wheel.authorName || "Community";
  const authorHandle = wheel.authorHandle || authorNameRaw;
  const authorName = authorHandle === authorNameRaw && authorNameRaw.includes("@") 
    ? authorNameRaw.split("@")[0] 
    : authorNameRaw;

  const isOwner = session?.user?.username === authorHandle || session?.user?.name === authorNameRaw;
  const showCommunityBadge = Boolean(
    wheel.community?.slug &&
      wheel.community?.name &&
      String(wheel.community.id || wheel.communityId || "") !== String(currentCommunityId || "")
  );
  const firstLetter = authorName.charAt(0).toUpperCase();
  const previewOptions = Array.isArray(wheel.previewOptions)
    ? wheel.previewOptions
    : [];
  const optionCount = Number(wheel.optionCount) || previewOptions.length;
  const isQuizPreview = wheel.wheelType === "quiz";
  const isQuizImagePreview = wheel.previewMode === "quizImages";
  const isImagePreview =
    wheel.previewMode === "images" ||
    wheel.previewMode === "mixedImages" ||
    isQuizImagePreview;
  const isMixedImagePreview = wheel.previewMode === "mixedImages";
  const isLongTextPreview = wheel.previewMode === "longText";
  const customDescription = String(wheel.description || "").trim();
  const showDescription =
    customDescription &&
    !/^A custom wheel with \d+ options ready to spin\.$/i.test(customDescription);
  const wheelId = String(wheel._id || wheel.id || "");
  const canLinkWheel = wheel.isPublic !== false;
  const moreTextOptions = Math.max(0, optionCount - previewOptions.length);
  const moreImageOptions = Math.max(
    0,
    (Number(wheel.imageOptionCount) || previewOptions.length) - previewOptions.length
  );

  const spinInline = async () => {
    if (spinLockRef.current) return;
    if (!wheelId) {
      toast.error("This wheel is unavailable.");
      return;
    }

    spinLockRef.current = true;
    setSpinResult(null);
    setShowCommentInput(false);
    setCommentText("");
    setCommentError("");
    setCommentPosted(false);
    setTickerIndex(0);
    setIsSpinning(true);
    const controller = new AbortController();
    abortControllerRef.current = controller;
    tickerRef.current = setInterval(() => {
      setTickerIndex((index) => (index + 1) % Math.max(1, previewOptions.length));
    }, 85);

    try {
      const request = fetch(`/api/wheel/${encodeURIComponent(wheelId)}/spin`, {
        method: "POST",
        signal: controller.signal,
      }).then(async (response) => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(payload.error || "Could not spin this wheel.");
        }
        return payload;
      });
      const delay = new Promise((resolve) => setTimeout(resolve, 1200));
      const [payload] = await Promise.all([request, delay]);
      setSpinResult(payload.wheelResult);
      setSpinCount(
        Number.isFinite(Number(payload.spinCount))
          ? Number(payload.spinCount)
          : (count) => count + 1
      );
    } catch (error) {
      if (error?.name !== "AbortError") {
        toast.error(error?.message || "Could not spin this wheel.");
      }
    } finally {
      if (tickerRef.current) {
        clearInterval(tickerRef.current);
        tickerRef.current = null;
      }
      abortControllerRef.current = null;
      spinLockRef.current = false;
      setIsSpinning(false);
    }
  };

  const handleOpenComment = () => {
    if (!spinResult || !canLinkWheel) return;
    if (!session) {
      openLoginPrompt?.();
      return;
    }
    setCommentError("");
    const label =
      spinResult.resultLabel && spinResult.resultLabel !== IMAGE_ONLY_RESULT_LABEL
        ? String(spinResult.resultLabel).trim()
        : "";
    setCommentText(label ? `I got ${label}` : "");
    setShowCommentInput(true);
  };

  const handleQuickCommentSubmit = async (e) => {
    e.preventDefault();
    const trimmed = commentText.trim();
    if (!trimmed || isCommenting || !canLinkWheel || !wheelId) return;

    if (!session) {
      openLoginPrompt?.();
      return;
    }

    try {
      setIsCommenting(true);
      setCommentError("");

      const res = await fetch("/api/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityType: "wheel",
          entityId: wheelId,
          text: trimmed,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCommentError(data?.error || "Could not post comment. Try again.");
        return;
      }

      setCommentCount((prev) => prev + 1);
      setCommentText("");
      setShowCommentInput(false);
      setCommentPosted(true);
    } catch {
      setCommentError("Network error. Please try again.");
    } finally {
      setIsCommenting(false);
    }
  };

  const markImageFailed = (url) => {
    setBrokenImageUrls((current) =>
      current.includes(url) ? current : [...current, url]
    );
  };

  const handleRemixWheel = () => {
    router.push(`/wheels/create?remix=${encodeURIComponent(wheelId)}`);
  };

  // If the card is hidden (e.g. deleted by owner), don't render it at all.
  // We don't show an "Undo" button here because deletion requires multiple
  // confirmations and also triggers asset cleanup in the background.
  if (isHidden) return null;

  return (
    <article className="w-full border-b border-border/40 bg-card/60 dark:bg-muted/20 sm:shadow-2xs py-4 sm:border sm:border-border/60 sm:px-5 sm:py-5 transition-all duration-200 hover:bg-card hover:shadow-xs dark:hover:bg-muted/30 sm:mb-0">
      {/* Header: Author + Time + Menu */}
      <div className="flex items-center justify-between gap-2 mb-2.5 px-4 sm:px-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex-shrink-0 h-8 w-8 rounded-full bg-gradient-to-tr from-primary/10 to-primary/5 border border-primary/10 flex items-center justify-center text-xs font-bold text-primary">
            {firstLetter}
          </div>
          <div className="leading-tight min-w-0">
            <div className="flex items-center gap-1 text-[16px] md:text-[15px] min-w-0">
              <Link
                href={`/u/${encodeURIComponent(authorHandle.toLowerCase())}`}
                className="font-bold text-foreground hover:underline truncate max-w-[140px] sm:max-w-[200px]"
                title={authorName}
              >
                {authorName}
              </Link>
              {showCommunityBadge && (
                <>
                  <ChevronRight size={14} className="text-muted-foreground/50 shrink-0 -mx-0.5" />
                  <Link
                    href={`/c/${wheel.community.slug}`}
                    className="inline-flex items-center gap-1 rounded-full bg-muted/50 border border-border/70 px-2 py-0.5 text-[14px] md:text-[13px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground transition truncate max-w-[140px] sm:max-w-[180px]"
                    title={`In ${wheel.community.name}`}
                  >
                    <Users size={12} className="shrink-0" />
                    <span className="truncate">{wheel.community.name}</span>
                  </Link>
                </>
              )}
              <span className="text-[14px] md:text-[13px] text-muted-foreground/40 shrink-0 px-0.5">•</span>
              <span className="text-[14px] md:text-[13px] font-medium text-muted-foreground/70 whitespace-nowrap shrink-0">
                {timeAgo(wheel.createdAt)}
              </span>
              {isOwner && !wheel.isPublic && (
                <span className="inline-flex items-center gap-0.5 text-xs bg-amber-50 text-amber-600 border border-amber-200 px-2 py-0.5 rounded-full font-bold dark:bg-amber-950/20 dark:text-amber-400 dark:border-amber-900/50">
                  Private
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Action Menu */}
        <WheelMenu
          wheel={wheel}
          wheelId={wheel._id || wheel.id}
          isPublic={wheel.isPublic}
          authorHandle={authorHandle}
          userId={wheel.userId || null}
          onDeleted={() => setIsHidden(true)}
        />
      </div>

      {/* Wheel Title & Description */}
      <div className="mb-2.5 px-4 sm:px-0">
        <Link href={wheelUrl} className="block">
          <h2 className="font-bold text-foreground text-[17px] md:text-base leading-snug hover:text-primary">
            {wheel.title}
          </h2>
        </Link>
        {showDescription && (
          <p className="text-[16px] md:text-[15px] text-muted-foreground leading-[1.45] mt-1 line-clamp-2">
            {customDescription}
          </p>
        )}
      </div>

      <div className="px-4 sm:px-0">
        <section className="relative isolate overflow-hidden rounded-xl border border-white/10 bg-[#141417]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-7 -top-10 h-40 w-40 rounded-full opacity-[0.18] sm:opacity-[0.1]"
            style={{ background: WHEEL_RING_BACKGROUND }}
          >
            <div className="absolute inset-[34%] rounded-full border border-black/40 bg-[#141417]/90" />
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 z-[1] w-32 bg-gradient-to-l from-[#141417] via-[#141417]/75 to-transparent"
          />

          <div className="relative z-10 p-3.5 sm:p-4">
            {isImagePreview ? (
              <div className="flex items-start gap-2">
                {previewOptions.slice(0, 4).map((option, index) => (
                  <div
                    key={`${option.imageUrl}-${index}`}
                    className="w-16 shrink-0 sm:w-[76px]"
                  >
                    <div
                      className={`relative aspect-square overflow-hidden rounded-lg border bg-[#1C1C21] ${
                        isSpinning && tickerIndex === index
                          ? "border-white/80 ring-1 ring-white/60"
                          : "border-white/10"
                      }`}
                    >
                      {brokenImageUrls.includes(option.imageUrl) ? (
                        <div className="flex h-full items-center justify-center text-white/50">
                          <Disc3 size={22} />
                        </div>
                      ) : (
                        <Image
                          src={option.imageUrl}
                          alt={
                            isQuizImagePreview
                              ? "Mystery quiz image"
                              : option.label || wheel.title || "Wheel option"
                          }
                          fill
                          sizes="(max-width: 480px) 64px, 76px"
                          unoptimized
                          onError={() => markImageFailed(option.imageUrl)}
                          className="object-cover object-[50%_20%]"
                        />
                      )}
                      {isQuizImagePreview && (
                        <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/75 text-xs font-black text-white">
                          ?
                        </span>
                      )}
                      {index === 3 && moreImageOptions > 0 && (
                        <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-sm font-bold text-white">
                          +{formatCount(moreImageOptions)}
                        </span>
                      )}
                    </div>
                    {isMixedImagePreview && option.label && (
                      <p className="mt-1 truncate text-center text-[11px] font-medium text-foreground/80">
                        {option.label}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            ) : isLongTextPreview ? (
              <div className="space-y-1.5">
                {previewOptions.slice(0, 2).map((option, index) => (
                  <div
                    key={`${option.label}-${index}`}
                    className="flex min-w-0 items-start gap-2 text-sm leading-5 text-foreground/90"
                  >
                    <span className="mt-[0.45em] h-1.5 w-1.5 shrink-0 rounded-full bg-white/45" />
                    <p
                      title={option.label}
                      className="min-w-0 break-words line-clamp-2 sm:line-clamp-1"
                    >
                      {option.label}
                    </p>
                  </div>
                ))}
                {moreTextOptions > 0 && (
                  <p className="pl-3.5 text-xs font-medium text-muted-foreground">
                    +{formatCount(moreTextOptions)} more prompts
                  </p>
                )}
              </div>
            ) : isQuizPreview ? (
              <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2.5">
                {previewOptions[0] ? (
                  <p
                    title={previewOptions[0].label}
                    className="text-[15px] font-semibold leading-[1.4] text-foreground/95 line-clamp-2"
                  >
                    {previewOptions[0].label}
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Open the wheel to start the quiz.
                  </p>
                )}
                {moreTextOptions > 0 && (
                  <p className="mt-1.5 text-xs font-medium text-muted-foreground">
                    +{formatCount(moreTextOptions)} more questions
                  </p>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap">
                {previewOptions.map((option, index) => (
                  <span
                    key={`${option.label}-${index}`}
                    className={`max-w-[140px] truncate rounded-full border px-3 py-1.5 text-sm font-medium text-foreground/90 ${
                      isSpinning && tickerIndex === index
                        ? "border-white/70 bg-white/15"
                        : "border-white/10 bg-white/[0.04]"
                    }`}
                    title={option.label}
                  >
                    {option.label}
                  </span>
                ))}
                {moreTextOptions > 0 && (
                  <span className="max-w-[140px] truncate rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-sm font-semibold text-muted-foreground">
                    +{formatCount(moreTextOptions)} more
                  </span>
                )}
                {previewOptions.length === 0 && (
                  <span className="text-sm text-muted-foreground">
                    No preview options available
                  </span>
                )}
              </div>
            )}

            {isSpinning && previewOptions[tickerIndex]?.label && (
              <p className="mt-2 text-sm font-semibold text-foreground" aria-live="polite">
                Spinning: {previewOptions[tickerIndex].label}
              </p>
            )}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
              <p className="text-[13px] font-medium text-muted-foreground">
                {isQuizPreview && (
                  <span className="mr-1.5 rounded-full border border-white/10 bg-white/[0.06] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-foreground/80">
                    Quiz
                  </span>
                )}
                {formatCount(optionCount)}{" "}
                {isQuizPreview
                  ? optionCount === 1
                    ? "question"
                    : "questions"
                  : isLongTextPreview
                    ? optionCount === 1
                      ? "prompt"
                      : "prompts"
                    : optionCount === 1
                      ? "option"
                      : "options"}
                <span className="mx-1.5">·</span>
                {formatCount(spinCount)} {spinCount === 1 ? "spin" : "spins"}
              </p>
              {isQuizPreview ? (
                <Link
                  href={wheelUrl}
                  className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full bg-white px-4 text-sm font-bold text-[#09090B] transition hover:bg-zinc-200"
                >
                  <Play className="h-3.5 w-3.5" fill="currentColor" />
                  Play
                </Link>
              ) : !spinResult ? (
                <button
                  type="button"
                  onClick={spinInline}
                  disabled={isSpinning || optionCount < 1}
                  className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full bg-white px-4 text-sm font-bold text-[#09090B] transition hover:bg-zinc-200 disabled:cursor-wait disabled:opacity-60"
                >
                  {isSpinning ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" fill="currentColor" />
                  )}
                  {isSpinning ? "Spinning…" : "Spin"}
                </button>
              ) : null}
            </div>
          </div>

          {spinResult && (
            <div className="relative z-10 border-t border-white/10 bg-white/[0.035] px-3.5 py-3 sm:px-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  {spinResult.resultImageUrl && (
                    <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#1C1C21]">
                      <Image
                        src={spinResult.resultImageUrl}
                        alt=""
                        fill
                        unoptimized
                        className="object-cover object-[50%_20%]"
                      />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                      Landed on
                    </p>
                    <p className="break-words text-sm font-extrabold text-foreground">
                      {spinResult.resultLabel === IMAGE_ONLY_RESULT_LABEL
                        ? "Image result"
                        : spinResult.resultLabel}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 text-[11px] font-medium text-muted-foreground">
                  1 of {formatCount(spinResult.sliceCount || optionCount)}
                </span>
              </div>
              {canLinkWheel && showCommentInput && (
                <form onSubmit={handleQuickCommentSubmit} className="mt-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-black/25 p-1 focus-within:border-white/40">
                    <input
                      ref={commentInputRef}
                      type="text"
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      maxLength={MAX_COMMENT_LENGTH}
                      disabled={isCommenting}
                      placeholder="Share what you got..."
                      className="min-w-0 flex-1 bg-transparent px-2.5 py-1.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!commentText.trim() || isCommenting}
                      className="flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-lg bg-white px-3 text-xs font-bold text-[#09090B] transition hover:bg-zinc-200 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                      aria-label="Send comment"
                    >
                      <Send size={13} />
                      <span>{isCommenting ? "..." : "Send"}</span>
                    </button>
                  </div>
                  {commentError && (
                    <p className="px-1 text-xs text-destructive">{commentError}</p>
                  )}
                </form>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Link
                  href={wheelUrl}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-white/15 px-3 text-[13px] font-semibold text-foreground transition hover:bg-white/10"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open wheel
                </Link>
                {canLinkWheel && (
                  commentPosted ? (
                    <Link
                      href={wheelUrl}
                      onClick={() => {
                        try {
                          sessionStorage.setItem("sp_focus_comment", String(wheel._id || wheel.id));
                        } catch {}
                      }}
                      className="ml-auto inline-flex min-h-9 items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3.5 text-[13px] font-semibold text-foreground transition hover:bg-white/15"
                    >
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                      Commented · View
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={handleOpenComment}
                      className="ml-auto inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full bg-white px-3.5 text-[13px] font-bold text-[#09090B] transition hover:bg-zinc-200 active:scale-95"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Comment
                    </button>
                  )
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Unified Flat Action Bar: Like -> Comment -> Remix -> Share */}
      <div className="flex items-center justify-between gap-2 pt-2.5 mt-1.5 px-4 sm:px-0">
        <div className="flex items-center gap-1.5 sm:gap-3 -ml-2.5">
          <ReactionButton
            entityType="uwheel"
            entityId={wheel._id || wheel.id}
            reactionType="like"
            initialCount={wheel.likeCount || 0}
            reactedByCurrentUser={false}
            isLoggedIn={!!session}
            openLoginPrompt={openLoginPrompt}
            variant="flat"
          />

          <Link
            href={wheelUrl}
            onClick={() => {
              try {
                sessionStorage.setItem("sp_focus_comment", String(wheel._id || wheel.id));
              } catch {}
            }}
            aria-label={commentCount > 0 ? `${commentCount} comments` : "Comment"}
            title="Comment"
            className="relative inline-flex items-center justify-center gap-1.5 min-h-[40px] min-w-[40px] px-2.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60 text-sm font-medium transition leading-none active:scale-95 touch-manipulation"
          >
            <MessageCircle size={20} strokeWidth={1.8} />
            {commentCount > 0 && (
              <span className="text-[13px] font-semibold tabular-nums">
                {commentCount}
              </span>
            )}
          </Link>

          <QuoteRemixMenu
            content={{
              type: "wheel",
              id: String(wheel._id || wheel.id),
              title: wheel.title || "Untitled Wheel",
              slug: wheel.slug || null,
              authorName,
              authorHandle,
              description: wheel.description || "",
              image: wheel.wheelPreview || null,
            }}
            quoteCount={wheel.quoteCount || 0}
            onRemix={handleRemixWheel}
          />

          <SharePopup
            variant="flat"
            url={wheelUrl}
            title={wheel.title ? `Spin: ${wheel.title}` : "Spin this wheel on Spinpapa"}
            activityType="wheel"
            activityId={wheel._id || wheel.id}
            initialShareCount={wheel.shareCount || 0}
          />
        </div>
      </div>
    </article>
  );
}

// Memo prevents unnecessary re-renders when InfiniteFeedStream's parent state
// changes (e.g., scroll/load-more). Ads are rendered outside this component,
// so they are unaffected. Internal hooks/state still work normally.
export default memo(WheelFeedCard);
