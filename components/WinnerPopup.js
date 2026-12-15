"use client";
import { useEffect, useState, useContext } from "react";
import { createPortal } from "react-dom";
import { useSession } from "next-auth/react";
import { SegmentsContext } from "@app/SegmentsContext";
import { useLoginPrompt } from "@app/LoginPromptProvider";
import { usePostComposer } from "@app/PostComposerProvider";
import { segmentsToHTMLTxt } from "@utils/HelperFunctions";
import MCQQuestion from "@components/MCQQuestion";
import ShareableResultCard from "./ShareableResultCard";
import AddToListButton from "./AddToListButton";
import { getWheelUrl } from "@utils/UrlHandler";
import { IMAGE_ONLY_RESULT_LABEL } from "@lib/wheelResult";
import { Share2, PenSquare, ExternalLink, X } from "lucide-react";

// Map entity type → action-specific CTA label so the button reads naturally
// for the content category the wheel is about.
function getEntityUrl(entityType, slug, wheelId) {
  if (entityType === "wheel" || entityType === "uwheel") {
    return getWheelUrl({ _id: wheelId, slug: slug });
  }
  return `/${entityType}/${slug}`;
}

const WinnerPopup = ({
  winner,
  prizeNumber,
  wheelTitle: wheelTitleProp = "",
  setWinner,
  segData,
  setSegData,
  setShowCelebration,
  mustSpin,
  onSpinAgain,
  wheelId,
  wheelSlug: wheelSlugProp,
  wheelPreview,
  wheelTopicPage = null,
  wheelCommunityId = null,
  wheelCommunityName = "",
  wheelCommunitySlug = "",
  wheelIsPublic = true,
  containerEl = null,
}) => {
  let [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const { html, wheelData, wheelTitle: contextWheelTitle } = useContext(SegmentsContext);
  const { status } = useSession();
  const openLoginPrompt = useLoginPrompt();
  const openPostComposer = usePostComposer();
  const [showShareCard, setShowShareCard] = useState(false);
  const [isPosting, setIsPosting] = useState(false);
  const [winnerImageFailed, setWinnerImageFailed] = useState(false);
  const effectiveWheelId = wheelId || wheelData?._id || "";
  const effectiveWheelSlug = wheelSlugProp || wheelData?.slug || "";
  const resolvedWheelTitle =
    wheelTitleProp || contextWheelTitle || wheelData?.title || "My wheel";
  const totalVisibleSegments =
    segData?.filter((segment) => segment?.visible !== false)?.length || 0;
  const topicPageTitle =
    typeof wheelTopicPage?.title === "string"
      ? wheelTopicPage.title
      : wheelTopicPage?.title?.english ||
        wheelTopicPage?.title?.romaji ||
        wheelTopicPage?.title?.original ||
        wheelTopicPage?.title?.localized ||
        wheelTopicPage?.title?.default ||
        wheelTopicPage?.slug ||
        "";

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setWinnerImageFailed(false);
  }, [winner?.image]);

  // Get the winning segment's color for visual sync
  const segmentColor =
    winner?.color ||
    segData[prizeNumber]?.color ||
    wheelData?.segColors?.[prizeNumber % (wheelData?.segColors?.length || 1)] ||
    "#A1A1AA";
  const winnerColor = /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(segmentColor)
    ? segmentColor
    : "#A1A1AA";

  const closePopup = () => {
    setOpen(false);
    setShowCelebration(false);
    setShowShareCard(false);
    
    // Auto Remove Winner logic executed on popup close instead of immediately
    if (winner && winner !== "" && wheelData?.removeWinnerAfterSpin) {
      removeWinner(false);
    }
  };

  useEffect(() => {
    if (mustSpin) return;

    const timeoutId = setTimeout(() => {
      const hasWinner = winner && winner !== "";

      setOpen(hasWinner);
      setShowCelebration(hasWinner);
      setShowShareCard(false);
    }, 200);

    return () => clearTimeout(timeoutId);
  }, [winner, mustSpin, setShowCelebration]);

  // Post a structured result embed; generated artwork is reserved for external sharing.
  const shareAsPost = async () => {
    if (status !== "authenticated") {
      openLoginPrompt?.();
      return;
    }

    try {
      setIsPosting(true);

      const winnerText = winner?.text || String(winner);
      const winnerImage = winner?.image || "";
      const entityType = winner?.entityType || winner?.payload?.entityType || "";
      const entityId =
        winner?.entityId != null
          ? String(winner.entityId)
          : winner?.payload?.entityId != null
          ? String(winner.payload.entityId)
          : "";
      const entitySlug = winner?.slug || winner?.payload?.slug || "";

      const canLinkWheel = Boolean(effectiveWheelId) && wheelIsPublic !== false;
      const primaryContentRef = canLinkWheel
        ? {
            type: "wheel",
            externalId: String(effectiveWheelId),
            slug: effectiveWheelSlug || "",
            title: resolvedWheelTitle || winnerText,
            image: wheelPreview || wheelData?.wheelPreview || winnerImage || "",
          }
        : entityType && entityId
        ? {
            type: entityType,
            externalId: entityId,
            slug: entitySlug,
            title: winnerText,
            image: winnerImage,
          }
        : null;

      const topicPageId =
        wheelTopicPage?._id || wheelTopicPage?.id || wheelTopicPage?.topicPageId;
      const initialEntities = topicPageId
        ? [{
            type: wheelTopicPage.type || "",
            topicPageId: String(topicPageId),
            externalId: String(wheelTopicPage.relatedId || topicPageId),
            slug: wheelTopicPage.slug || "",
            title: topicPageTitle || wheelTopicPage.slug || "Topic",
            image: wheelTopicPage.cover || null,
          }]
        : [];
      const wheelResult = {
        resultLabel: formatWinnerText(winner) || IMAGE_ONLY_RESULT_LABEL,
        resultImageUrl: winnerImage || null,
        sliceColor: winnerColor,
        sliceCount: totalVisibleSegments || null,
        ...(!canLinkWheel && resolvedWheelTitle
          ? { wheelTitle: resolvedWheelTitle }
          : {}),
      };

      closePopup();
      openPostComposer({
        initialText: "",
        contentRef: primaryContentRef,
        wheelResult,
        initialEntities,
        communityId: initialEntities.length ? undefined : wheelCommunityId || undefined,
        communityName: initialEntities.length ? "" : wheelCommunityName,
        communitySlug: initialEntities.length ? "" : wheelCommunitySlug,
      });
    } finally {
      setIsPosting(false);
    }
  };

  const removeWinner = (removeAll = false) => {
    let removedOne = false;
    const updatedSegData = segData.filter((element) => {
      if (removeAll) return element.text !== winner?.text;
      if (!removedOne && (element.id === winner?.id || element.text === winner?.text)) {
        removedOne = true;
        return false;
      }
      return true;
    });

    setSegData(updatedSegData);
    html.current = segmentsToHTMLTxt(updatedSegData);
    setOpen(false);
    setShowCelebration(false);
    if (setWinner) setWinner(null);
  };

  const MAX_POPUP_TEXT_LEN = 100;
  const MAX_MESSAGE_LEN = 60;

  function formatWinnerText(winner) {
    if (!winner) return "";
    const raw = typeof winner === "string" ? winner : winner.text || "";
    const text = raw.replace(/<[^>]+>/g, "").trim();
    if (text.length <= MAX_POPUP_TEXT_LEN) return text;
    return text.slice(0, MAX_POPUP_TEXT_LEN - 1).trimEnd() + "…";
  }

  function formatMessage(message) {
    if (!message) return "Landed on";
    const text = String(message).trim();
    if (text.length <= MAX_MESSAGE_LEN) return text;
    return text.slice(0, MAX_MESSAGE_LEN - 1).trimEnd() + "…";
  }

  const duplicateCount = winner
    ? segData.filter((item) => item.text === winner.text && item?.visible !== false).length
    : 0;
  const hasDuplicates = duplicateCount > 1;
  const segmentsAfterSpinAgain = (() => {
    if (!wheelData?.removeWinnerAfterSpin) return segData;
    let removed = false;
    return segData.filter((segment) => {
      if (
        !removed &&
        (segment?.id === winner?.id || segment?.text === winner?.text)
      ) {
        removed = true;
        return false;
      }
      return true;
    });
  })();
  const canSpinAgain =
    typeof onSpinAgain === "function" &&
    segmentsAfterSpinAgain.some((segment) => segment?.visible !== false);

  const handleSpinAgain = () => {
    if (!canSpinAgain) return;
    setShowShareCard(false);
    if (wheelData?.removeWinnerAfterSpin) {
      removeWinner(false);
    } else {
      setOpen(false);
      setShowCelebration(false);
      if (setWinner) setWinner(null);
    }
    setTimeout(() => onSpinAgain(), 150);
  };

  const isEntityWinner =
    winner?.type === "entity" &&
    Boolean(
      winner?.payload?.entityId ||
      winner?.payload?.slug ||
      winner?.entityId ||
      winner?.slug
    );

  const entityType = winner?.payload?.entityType || winner?.entityType || "";
  const entityId = winner?.payload?.entityId || winner?.entityId;
  const entitySlug = winner?.payload?.slug || winner?.slug || "";
  const entityWheelId = winner?.payload?.wheelId || winner?.wheelId || "";

  if (!open || !mounted) return null;

  const fullscreenEl =
    typeof document !== "undefined"
      ? document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.mozFullScreenElement ||
        document.msFullscreenElement
      : null;

  // In native fullscreen, portal into the fullscreen element so browser doesn't hide it behind the top layer.
  // In normal mode, portal into document.body for clean, full-screen viewport centering.
  const targetContainer = containerEl || fullscreenEl || (typeof document !== "undefined" ? document.body : null);

  const modalContent = (
    <>
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      {/* Backdrop — click to close */}
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-sm"
        onClick={closePopup}
      />

      {/* Modal Content */}
      <div
        className="relative z-10 w-full max-w-md my-auto mx-auto rounded-3xl shadow-2xl overflow-hidden border border-border/80 bg-background text-foreground animate-in fade-in zoom-in-95 duration-200"
      >
        <div className="p-5 sm:p-6 max-h-[90vh] overflow-y-auto">
          {/* Close button */}
          <button
            onClick={closePopup}
            className="absolute top-3 right-3 z-20 p-2 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X size={18} />
          </button>

          {/* Main Stage Container: Dynamic natural height — expands smoothly only when needed */}
          <div className="mb-5 flex min-w-0 flex-col justify-center">
            <div className="w-full min-w-0 py-3 text-center animate-in fade-in duration-200 sm:py-4">
              <p
                className="mb-2 flex items-center justify-center gap-2 truncate px-1 text-[11px] font-bold uppercase tracking-[0.2em] text-muted-foreground sm:mb-3"
                title={wheelData?.customPopupDisplayMessage || "Landed on"}
              >
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: winnerColor }} />
                {formatMessage(wheelData?.customPopupDisplayMessage || "Landed on")}
              </p>

              {winner?.type === "quiz" ? (
                <MCQQuestion
                  questionData={{
                    title: winner.question || winner.text || "",
                    options: winner.options || winner.payload?.options || [],
                    answer:
                      (winner.options || winner.payload?.options || [])[
                        winner.correctIndex ?? winner.payload?.correctIndex ?? 0
                      ] || "",
                  }}
                />
              ) : (
                <div className="flex min-w-0 flex-col items-center justify-center gap-3 px-2 py-1">
                  {winner?.image && !winnerImageFailed && (
                    <div className="relative w-fit max-w-full">
                      <img
                        src={winner.image}
                        alt={formatWinnerText(winner) || "Wheel result"}
                        onError={() => setWinnerImageFailed(true)}
                        className={`rounded-2xl border border-white/10 bg-[#1C1C21] object-cover object-[50%_20%] shadow-xl ${
                          formatWinnerText(winner)
                            ? "h-24 w-24 sm:h-24 sm:w-24"
                            : "h-[140px] w-[140px]"
                        }`}
                      />
                    </div>
                  )}
                  {(formatWinnerText(winner) || winnerImageFailed) && (
                    <h2 className="w-full break-words text-2xl font-black leading-tight tracking-tight text-foreground drop-shadow-xs sm:text-3xl">
                      {formatWinnerText(winner) || IMAGE_ONLY_RESULT_LABEL}
                    </h2>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Action Area */}
          {winner?.type !== "quiz" && (
            <div className="space-y-2 pt-1">
              {/* Primary actions */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={shareAsPost}
                  disabled={isPosting}
                  className="flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-foreground px-3 text-xs font-semibold text-background shadow-xs transition-all active:scale-95 disabled:cursor-wait disabled:opacity-60"
                  title="Post result to the feed"
                >
                  <PenSquare size={14} />
                  <span className="truncate">{isPosting ? "Posting..." : "Post"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowShareCard(true)}
                  className="flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border/80 bg-muted/40 px-3 text-xs font-semibold text-foreground shadow-xs transition-all hover:bg-muted active:scale-95"
                  title="Share the result"
                >
                  <Share2 size={14} />
                  <span className="truncate">Share</span>
                </button>
              </div>

              {/* Row 2: Optional Entity Hub Extras (Save to List & Explore) */}
              {isEntityWinner && (entityId || entitySlug) && (
                <div className="grid grid-cols-2 gap-2">
                  {entityId && (
                    <div className="w-full">
                      <AddToListButton
                        type={entityType}
                        entityId={entityId}
                        name={winner.text}
                        slug={entitySlug}
                        image={winner.image}
                        rounded="rounded-xl"
                        size="compact"
                        className="h-10"
                      />
                    </div>
                  )}
                  {entitySlug && (
                    <a
                      href={getEntityUrl(entityType, entitySlug, entityWheelId)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-10 px-3 rounded-xl border border-border/80 bg-muted/40 hover:bg-muted text-foreground text-xs font-semibold transition-all flex items-center justify-center gap-1.5 active:scale-95 shadow-xs"
                    >
                      <ExternalLink size={13} className="text-muted-foreground" />
                      <span>Explore</span>
                    </a>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2">
                {canSpinAgain ? (
                  <button
                    type="button"
                    onClick={handleSpinAgain}
                    className="rounded-lg px-2 py-1.5 text-xs font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  >
                    Spin again
                  </button>
                ) : <span />}
                {!wheelData.removeWinnerAfterSpin && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => removeWinner(false)}
                      className="rounded-lg px-2 py-1.5 text-xs font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground"
                      title="Remove one slice from the wheel"
                    >
                      Remove slice
                    </button>
                    {hasDuplicates && (
                      <button
                        type="button"
                        onClick={() => removeWinner(true)}
                        className="rounded-lg px-2 py-1.5 text-xs font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground"
                        title={`Remove all ${duplicateCount} matching slices`}
                      >
                        Remove all ({duplicateCount})
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
    {showShareCard && winner?.type !== "quiz" && (
      <ShareableResultCard
        resultLabel={formatWinnerText(winner) || IMAGE_ONLY_RESULT_LABEL}
        resultImageUrl={winner?.image || ""}
        wheelTitle={resolvedWheelTitle}
        contextLabel={topicPageTitle || wheelCommunityName}
        sliceColor={winnerColor}
        sliceCount={totalVisibleSegments}
        wheelUrl={
          effectiveWheelId && wheelIsPublic !== false
            ? getWheelUrl({ _id: effectiveWheelId, slug: effectiveWheelSlug })
            : ""
        }
        onClose={() => setShowShareCard(false)}
      />
    )}
    </>
  );

  return targetContainer ? createPortal(modalContent, targetContainer) : null;
};

export default WinnerPopup;
