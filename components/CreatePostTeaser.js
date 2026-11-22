"use client";

import { useMemo, memo } from "react";
import { useSession } from "next-auth/react";
import { ImageIcon, BarChart2, User } from "lucide-react";
import { useLoginPrompt } from "@app/LoginPromptProvider";
import { usePostComposer } from "@app/PostComposerProvider";

// Contextual prompt suggestions based on active category/tag — universal and flicker-free
function getPromptText(tag) {
  const norm = (tag || "").toLowerCase().trim();

  if (norm.includes("anime") || norm.includes("manga") || norm.includes("character")) {
    return "Drop a hot take or compare two characters...";
  }
  if (norm.includes("travel") || norm.includes("dest") || norm.includes("city") || norm.includes("place")) {
    return "Ask for recommendations or compare destinations...";
  }
  if (norm.includes("book") || norm.includes("read") || norm.includes("author") || norm.includes("novel")) {
    return "Share a review or compare favorite reads...";
  }
  if (norm.includes("game") || norm.includes("gaming") || norm.includes("rpg")) {
    return "Debate builds, tier lists, or compare games...";
  }
  if (norm.includes("movie") || norm.includes("film") || norm.includes("tv")) {
    return "Compare movies, scenes, or actors...";
  }
  if (norm.includes("food") || norm.includes("recipe")) {
    return "Compare dishes, snacks, or restaurants...";
  }
  return "Ask a question, share a thought, or compare...";
}

function CreatePostTeaser({
  defaultTag = "",
  className = "",
  contentRef = null,
  communityId = undefined,
  communityName = "",
  communitySlug = "",
  flat = false,
}) {
  const { data: session } = useSession();
  const openLoginPrompt = useLoginPrompt();
  const openPostComposer = usePostComposer();

  const handleTriggerClick = (e, mode) => {
    e.preventDefault();
    if (!session) {
      openLoginPrompt();
      return;
    }
    openPostComposer({
      defaultTag,
      contentRef,
      communityId,
      communityName,
      communitySlug,
      initialMode: mode,
    });
  };

  const avatarInitial = session?.user?.name
    ? session.user.name.charAt(0).toUpperCase()
    : null;

  const placeholderText = useMemo(
    () =>
      communityName
        ? `Post about ${communityName}...`
        : contentRef?.title
        ? `Post about ${contentRef.title}...`
        : getPromptText(defaultTag),
    [defaultTag, communityName, contentRef?.title]
  );

  const wrapperChrome = flat
    ? "bg-transparent px-3 sm:px-4 py-2.5"
    : "bg-card p-2 sm:p-3 rounded-xl sm:rounded-2xl border border-border/50 shadow-xs";

  return (
    <div className={`${wrapperChrome} ${className}`}>
      <div className="flex items-center gap-2 sm:gap-3">
        {/* Avatar — Sleek User icon when unauthenticated or loading, user initial once authenticated */}
        <div className="flex flex-shrink-0 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-gradient-to-br from-primary/20 to-primary/5 border border-primary/20 items-center justify-center text-xs font-black text-primary">
          {avatarInitial ? (
            avatarInitial
          ) : (
            <User className="w-4 h-4 text-muted-foreground/80" strokeWidth={2.2} />
          )}
        </div>

        {/* Input Trigger — opens quick composer modal */}
        <button
          type="button"
          onClick={(e) => handleTriggerClick(e, "text")}
          className="flex-1 min-w-0 text-left"
        >
          <div className="group relative rounded-2xl px-4 py-2 sm:py-2.5 bg-background/80 hover:bg-background border border-border/60 hover:border-primary/40 transition-all duration-200 shadow-2xs">
            <span className="block text-xs sm:text-sm font-medium text-muted-foreground group-hover:text-foreground truncate">
              {placeholderText}
            </span>
          </div>
        </button>

        {/* Subtle Quick-Post Shortcuts (Photo & VS Poll) */}
        <div className="flex items-center gap-0.5 text-muted-foreground shrink-0">
          <button
            type="button"
            onClick={(e) => handleTriggerClick(e, "photo")}
            className="p-2 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted active:scale-95 transition-all flex items-center justify-center min-w-[36px] min-h-[36px] sm:min-w-[38px] sm:min-h-[38px]"
            title="Photo"
            aria-label="Photo"
          >
            <ImageIcon className="w-[19px] h-[19px]" strokeWidth={1.85} />
          </button>

          <button
            type="button"
            onClick={(e) => handleTriggerClick(e, "poll")}
            className="p-2 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted active:scale-95 transition-all flex items-center justify-center min-w-[36px] min-h-[36px] sm:min-w-[38px] sm:min-h-[38px]"
            title="Compare / VS Poll"
            aria-label="Compare / VS Poll"
          >
            <BarChart2 className="w-[19px] h-[19px]" strokeWidth={1.85} />
          </button>
        </div>
      </div>
    </div>
  );
}

// Memo prevents the teaser from re-rendering every time the parent feed updates.
// The only props that should invalidate it are the creation metadata.
export default memo(CreatePostTeaser);