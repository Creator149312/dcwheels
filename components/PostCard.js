"use client";

import { memo, useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import { useLoginPrompt } from "@app/LoginPromptProvider";
import { usePostComposer } from "@app/PostComposerProvider";
import { timeAgo } from "@utils/HelperFunctions";
import { getListUrl, getWheelUrl, getPostUrl } from "@utils/UrlHandler";
import { formatTopicTagLabel } from "@lib/slug";
import { MoreHorizontal, ChevronLeft, ChevronRight, Disc3, Film, Gamepad2, Tv, User, Layers, Hash, Users, Trophy } from "lucide-react";
import PostActionBar from "@components/PostActionBar";
import DilemmaViewer from "@components/DilemmaViewer";
import { observePostImpression } from "@components/postImpressionTracker";

const ENTITY_TYPE_ICONS = {
  wheel: Disc3,
  anime: Tv,
  movie: Film,
  game: Gamepad2,
  character: User,
  list: Layers,
};

function getEntityHref(entity) {
  if (!entity) return "#";
  if (entity.type === "wheel") {
    return getWheelUrl({ _id: entity.externalId || entity.id, slug: entity.slug });
  }
  if (entity.type === "list") {
    return getListUrl({ id: entity.externalId || entity.id, slug: entity.slug });
  }
  return `/${entity.type}/${entity.slug || encodeURIComponent(entity.externalId || entity.id || "")}`;
}

/**
 * Helper to render post text with clickable hashtags (Threads/Facebook style)
 */
function renderContent(text) {
  if (!text) return null;

  // Split by whitespace to process tokens
  const tokens = text.split(/(\s+)/);

  return tokens.map((token, i) => {
    if (token.startsWith("#") && token.length > 1) {
      const tagName = token.slice(1).replace(/[.,!?;:]+$/, ""); // Trim punctuation
      const trailingPunc = token.slice(tagName.length + 1);

      return (
        <span key={i}>
          <Link
            href={`/tags/${tagName.toLowerCase()}`}
            className="text-primary font-semibold hover:underline"
            onClick={(e) => e.stopPropagation()}
          >
            #{tagName}
          </Link>
          {trailingPunc}
        </span>
      );
    }
    return token;
  });
}

// PostMenu is downloaded only when the user first clicks ⋯
const PostMenu = dynamic(() => import("@components/PostMenu"), { ssr: false });

// Lazy load UniversalCommentsSection — proactive & shared component
const UniversalCommentsSection = dynamic(() => import("@components/UniversalCommentsSection"), {
  ssr: false,
});

const PostMediaLightbox = dynamic(() => import("@components/feed/PostMediaLightbox"), {
  ssr: false,
});

const EntityQuickViewSheet = dynamic(() => import("@components/feed/EntityQuickViewSheet"), {
  ssr: false,
});

const PREVIEWABLE_ENTITY_TYPES = new Set(["anime", "movie", "game", "character"]);

/**
 * PostCard — renders a single post from the feed
 * Handles both statement posts and polls
 */
function PostCard({ post, defaultOpenComments = false, currentContextId = null, currentCommunityId = null }) {
  const articleRef = useRef(null);
  const entityScrollerRef = useRef(null);
  const { data: session, status: sessionStatus } = useSession();
  const openLoginPrompt = useLoginPrompt();
  const openPostComposer = usePostComposer();
  const [showComments, setShowComments] = useState(defaultOpenComments);
  const [commentCount, setCommentCount] = useState(post.commentCount || 0);
  const [defendPrompt, setDefendPrompt] = useState(null);
  const [isExpired, setIsExpired] = useState(false);

  // Top-right post menu
  const [menuOpen, setMenuOpen] = useState(false);
  const [isHidden, setIsHidden] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [previewEntity, setPreviewEntity] = useState(null);

  // Preferred Name: Use authorName for display.
  // authorHandle is reserved for the unique URL slug/handle.
  const displayName = post.authorName || "Someone";

  const postId = String(post._id || post.id);

  // Multi-tier ownership check:
  // 1. Database ID match (robust - used for Posts)
  // 2. Author Name match (fallback - used for Wheels or legacy data)
  const isOwnPost =
    (session?.user?.id && post.userId && String(session.user.id) === String(post.userId)) ||
    (session?.user?.name && post.authorName && session.user.name === post.authorName);
  const isSignedInAuthor =
    session?.user?.id && post.userId && String(session.user.id) === String(post.userId);

  useEffect(() => {
    if (!post.expiresAt) return;
    const delay = new Date(post.expiresAt).getTime() - Date.now();
    if (delay <= 0) {
      setIsExpired(true);
      return;
    }
    const timer = setTimeout(() => setIsExpired(true), delay);
    return () => clearTimeout(timer);
  }, [post.expiresAt]);

  useEffect(() => {
    if (
      sessionStatus === "loading" ||
      isHidden ||
      isExpired ||
      isSignedInAuthor ||
      post.isPublic === false ||
      post.isDeleted ||
      post.shadowBanned
    ) {
      return;
    }

    return observePostImpression(articleRef.current, postId);
  }, [isExpired, isHidden, isSignedInAuthor, post.isDeleted, post.isPublic, post.shadowBanned, postId, sessionStatus]);

  // If the post is hidden (deleted by owner or hidden by user), don't render it
  if (isHidden || (isExpired && !isOwnPost)) return null;

  const rawEntities =
    Array.isArray(post.entities) && post.entities.length > 0
      ? post.entities
      : post.contentRef && (post.contentRef.title || post.contentRef.slug || post.contentRef.id || post.contentRef.externalId)
      ? [post.contentRef]
      : [];

  const visibleEntities = currentContextId
    ? rawEntities.filter(
        (e) =>
          String(e.externalId || e.id) !== String(currentContextId) &&
          (!e.slug || String(e.slug) !== String(currentContextId))
      )
    : rawEntities;

  // Threads-style inline header anchor strictly for TopicPages (keep long List/Wheel titles out of the author line)
  const headerEntity =
    visibleEntities.length === 1 &&
    visibleEntities[0]?.type !== "list" &&
    visibleEntities[0]?.type !== "wheel"
      ? visibleEntities[0]
      : null;
  const HeaderEntityIcon = headerEntity ? ENTITY_TYPE_ICONS[headerEntity.type] || Hash : null;

  // Live linked list (used for subtle source attribution + single bottom-right "Rank this yourself" CTA)
  const rawLinkedList =
    post.contentRef?.type === "list"
      ? post.contentRef
      : (post.entities || []).find((e) => e?.type === "list") || null;
  const liveLinkedList =
    rawLinkedList &&
    !rawLinkedList.unavailable &&
    (rawLinkedList.externalId || rawLinkedList.id || rawLinkedList.slug)
      ? rawLinkedList
      : null;
  const liveLinkedListUrl = liveLinkedList
    ? getListUrl({
        id: liveLinkedList.externalId || liveLinkedList.id,
        slug: liveLinkedList.slug,
      })
    : null;

  // Live linked wheel (used for single right-side contextual "Spin this" CTA)
  const rawLinkedWheel =
    post.contentRef?.type === "wheel"
      ? post.contentRef
      : (post.entities || []).find((e) => e?.type === "wheel") || null;
  const liveLinkedWheel =
    !liveLinkedList &&
    rawLinkedWheel &&
    !rawLinkedWheel.unavailable &&
    (rawLinkedWheel.externalId || rawLinkedWheel.id || rawLinkedWheel.slug)
      ? rawLinkedWheel
      : null;
  const liveLinkedWheelUrl = liveLinkedWheel
    ? getWheelUrl({
        _id: liveLinkedWheel.externalId || liveLinkedWheel.id,
        slug: liveLinkedWheel.slug,
      })
    : null;
  const showCommunityBadge = Boolean(
    post.community?.slug &&
      post.community?.name &&
      String(post.community.id || post.communityId || "") !== String(currentCommunityId || "")
  );

  // Single primary custom topic for the Threads-style header slot when no Entity or Community anchors the post
  const primaryHeaderTag =
    !headerEntity && !showCommunityBadge
      ? (post.tags || []).find((tag) => {
          if (!tag) return false;
          const clean = String(tag).trim();
          return clean.length >= 2 && !/^\d+[-_]/.test(clean);
        }) || null
      : null;

  return (
    <article
      ref={articleRef}
      className={`border-b border-border/40 bg-card/60 dark:bg-muted/20 sm:shadow-2xs py-4 sm:border sm:border-border/60 sm:rounded-2xl sm:px-5 sm:py-5 transition-all duration-200 hover:bg-card hover:shadow-xs dark:hover:bg-muted/30 sm:mb-0 ${
        post.isOptimistic ? "opacity-75 pointer-events-none" : ""
      }`}
    >
      {/* Header: Author + Time */}
      <div className="flex items-center justify-between gap-2 mb-2.5 px-4 sm:px-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex-shrink-0 w-8 h-8 rounded-full bg-gradient-to-tr from-primary/10 to-primary/5 border border-primary/10 flex items-center justify-center text-xs font-bold text-primary">
            {displayName.charAt(0).toUpperCase()}
          </div>
          <div className="leading-tight min-w-0">
            <div className="flex items-center gap-1 text-[15px] min-w-0">
              <Link
                href={`/u/${encodeURIComponent((post.authorHandle || post.authorName || "someone").toLowerCase())}`}
                className="font-bold text-foreground hover:underline transition truncate shrink-0 max-w-[140px] sm:max-w-[200px]"
                title={displayName}
              >
                {displayName}
              </Link>

              {/* Threads-style inline Topic / Wheel breadcrumb: author > Clash Royale */}
              {headerEntity && (
                <>
                  <ChevronRight
                    size={14}
                    className="text-muted-foreground/50 shrink-0 -mx-0.5"
                  />
                  <Link
                    href={getEntityHref(headerEntity)}
                    className="inline-flex items-center gap-1 font-bold text-foreground hover:text-primary hover:underline transition min-w-0 truncate max-w-[155px] sm:max-w-[260px]"
                    title={headerEntity.title || "View topic"}
                  >
                    {HeaderEntityIcon && (
                      <HeaderEntityIcon
                        size={14}
                        className="text-primary shrink-0"
                      />
                    )}
                    <span className="truncate">
                      {headerEntity.title || "Untitled"}
                    </span>
                  </Link>
                </>
              )}

              {/* Threads-style Community badge when outside that community */}
              {showCommunityBadge && (
                <>
                  <ChevronRight
                    size={14}
                    className="text-muted-foreground/50 shrink-0 -mx-0.5"
                  />
                  <Link
                    href={`/communities/${post.community.slug}`}
                    className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 border border-indigo-500/20 px-2 py-0.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/15 transition truncate max-w-[140px] sm:max-w-[180px]"
                    title={`In ${post.community.name}`}
                  >
                    <Users size={12} className="shrink-0" />
                    <span className="truncate">{post.community.name}</span>
                  </Link>
                </>
              )}

              {/* Threads-style Custom Topic fallback when no Entity or Community is attached */}
              {primaryHeaderTag && (
                <>
                  <ChevronRight
                    size={14}
                    className="text-muted-foreground/50 shrink-0 -mx-0.5"
                  />
                  <Link
                    href={`/tags/${encodeURIComponent(primaryHeaderTag)}`}
                    className="font-bold text-foreground/85 hover:text-primary hover:underline transition truncate max-w-[155px] sm:max-w-[220px]"
                    title={formatTopicTagLabel(primaryHeaderTag)}
                  >
                    {formatTopicTagLabel(primaryHeaderTag)}
                  </Link>
                </>
              )}

              <span className="text-[13px] text-muted-foreground/40 shrink-0 px-0.5">•</span>
              <Link
                href={getPostUrl(post)}
                className="text-[13px] font-medium text-muted-foreground/70 hover:text-foreground hover:underline transition whitespace-nowrap shrink-0"
                title="View post"
              >
                {timeAgo(post.createdAt)}
              </Link>
              {isOwnPost && !post.isPublic && (
                <span className="inline-flex items-center gap-0.5 text-xs bg-amber-50 text-amber-600 border border-amber-200 px-2 py-0.5 rounded-full font-bold dark:bg-amber-950/20 dark:text-amber-400 dark:border-amber-900/50 shrink-0">
                  Private
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Top-right actions */}
        <div className="flex items-center gap-1 flex-shrink-0">
          {/* ⋯ Post menu */}
          <div className="relative">
            <button
              onClick={() => setMenuOpen((v) => !v)}
              className="p-1.5 rounded-full hover:bg-muted text-muted-foreground transition"
              aria-label="Post options"
            >
              <MoreHorizontal size={18} />
            </button>

            {menuOpen && (
              <>
                {/* Backdrop */}
                <div className="fixed inset-0 z-[80]" onClick={() => setMenuOpen(false)} />

                {/* Dropdown — chunk downloaded on first open */}
                <PostMenu
                  postId={postId}
                  isOwnPost={isOwnPost}
                  isLoggedIn={!!session}
                  onHide={() => setIsHidden(true)}
                  onClose={() => setMenuOpen(false)}
                  openLoginPrompt={openLoginPrompt}
                />
              </>
            )}
          </div>
        </div>
      </div>

      {/* Post Text content (Threads-style 15px scale) */}
      <div className="mb-2.5 px-4 sm:px-0">
        <p className={`text-[15px] leading-[1.45] text-foreground whitespace-pre-wrap ${post.hasTruncation && !isExpanded ? "line-clamp-4" : ""}`}>
          {renderContent(post.content)}
        </p>

        {post.hasTruncation && !isExpanded && (
          <button
            onClick={() => setIsExpanded(true)}
            className="text-muted-foreground hover:text-foreground text-[14px] font-medium hover:underline mt-1 inline-block"
          >
            See more
          </button>
        )}
      </div>

      {/* Image Uploaded to Post (Threads-style natural aspect ratio, height-capped without cropping) */}
      {post.image && (
        <div className="mb-3 px-4 sm:px-0">
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            className="inline-block max-w-full rounded-2xl overflow-hidden border border-border/40 bg-muted/20 cursor-zoom-in focus:outline-none"
            aria-label="Open image viewer"
          >
            <img
              src={post.imageVariants?.md || post.imageVariants?.sm || post.image}
              srcSet={
                post.imageVariants
                  ? `${post.imageVariants.sm} 480w, ${post.imageVariants.md} 780w, ${post.imageVariants.lg} 1080w`
                  : undefined
              }
              sizes="(max-width: 480px) 480px, (max-width: 780px) 780px, 1080px"
              alt="Post attachment"
              className="block w-auto max-w-full h-auto max-h-[380px] sm:max-h-[460px] object-contain"
              loading="lazy"
              decoding="async"
            />
          </button>
        </div>
      )}

      {/* Subtle List Source Attribution (only when linked list is still live) */}
      {liveLinkedList && liveLinkedListUrl && (
        <div className="mb-3 px-4 sm:px-0">
          <Link
            href={liveLinkedListUrl}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-primary transition-colors max-w-full"
            title={liveLinkedList.title || "View list"}
          >
            <Layers size={13} className="shrink-0 text-primary/80" />
            <span className="truncate">
              From list: <span className="text-foreground/90 hover:underline">{liveLinkedList.title || "Untitled List"}</span>
            </span>
          </Link>
        </div>
      )}

      {/* Dilemma Viewer (for polls) */}
      {post.hasPoll && post.pollOptions?.length > 0 && (
        <div className="mb-5 px-4 sm:px-0">
          <DilemmaViewer
            post={post}
            postId={post._id || post.id}
            initialVotedOptionId={post.userVotedOptionId || null}
            onVoteSuccess={(optionText) => {
              setDefendPrompt(optionText || "your pick");
              setShowComments(true);
            }}
          />

          {/* Defend Your Take viral prompt */}
          {defendPrompt && (
            <div className="mt-3 flex items-center justify-between rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs sm:text-sm animate-in fade-in slide-in-from-top-1">
              <span className="font-medium text-foreground">
                Voted for <span className="font-bold text-primary">&ldquo;{defendPrompt}&rdquo;</span>? Defend your take in the comments!
              </span>
              <button
                onClick={() => {
                  setShowComments(true);
                  setTimeout(() => {
                    window.dispatchEvent(new CustomEvent("comment-form:focus"));
                  }, 150);
                }}
                className="shrink-0 font-bold text-primary hover:underline ml-2"
              >
                Comment &rarr;
              </button>
            </div>
          )}
        </div>
      )}

      {/* Multi-Entity Threads-style Horizontal Carousel (up to 20 items; single entities render in header) */}
      {visibleEntities.length > 1 && (
        <div className="relative group/carousel mb-3">
          {visibleEntities.length > 3 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  entityScrollerRef.current?.scrollBy({ left: -420, behavior: "smooth" });
                }}
                aria-label="Scroll left"
                className="hidden sm:flex items-center justify-center absolute left-2 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-background/90 border border-border/80 text-foreground shadow-md opacity-0 group-hover/carousel:opacity-100 transition-opacity hover:bg-background"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  entityScrollerRef.current?.scrollBy({ left: 420, behavior: "smooth" });
                }}
                aria-label="Scroll right"
                className="hidden sm:flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-background/90 border border-border/80 text-foreground shadow-md opacity-0 group-hover/carousel:opacity-100 transition-opacity hover:bg-background"
              >
                <ChevronRight size={16} />
              </button>
            </>
          )}
          <div
            ref={entityScrollerRef}
            className="flex items-stretch gap-2.5 overflow-x-auto pb-2 snap-x snap-mandatory px-4 sm:px-0 scrollbar-hide"
            style={{ scrollbarWidth: "none", WebkitOverflowScrolling: "touch" }}
          >
            {visibleEntities.slice(0, 20).map((entity, idx) => {
              const EntityIcon = ENTITY_TYPE_ICONS[entity.type] || Hash;
              const entityHref = getEntityHref(entity);
              const entityTitle = entity.title || "Untitled";
              const canPreview = PREVIEWABLE_ENTITY_TYPES.has(String(entity.type || "").toLowerCase());
              return (
                <Link
                  key={`${entity.type}-${entity.externalId || entity.slug || idx}`}
                  href={entityHref}
                  title={entityTitle}
                  aria-label={entityTitle}
                  className="w-[142px] sm:w-[160px] aspect-[2/3] flex-shrink-0 snap-start bg-muted border border-border/50 rounded-xl overflow-hidden transition-all duration-200 group shadow-2xs select-none"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!canPreview) return;
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    e.preventDefault();
                    setPreviewEntity({
                      type: entity.type,
                      slug: entity.slug,
                      entityId: entity.externalId || entity.id,
                      title: entity.title,
                      image: entity.image,
                      href: entityHref,
                    });
                  }}
                >
                  {entity.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={entity.image}
                      alt={entityTitle}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-3 text-muted-foreground/70">
                      <EntityIcon className="w-6 h-6 mb-1.5" />
                      <span className="text-xs font-bold text-center line-clamp-3 break-words">
                        {entityTitle}
                      </span>
                    </div>
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* OG Link Preview Card */}
      {!post.image && !post.hasPoll && !post.contentRef && (!post.entities || post.entities.length === 0) && post.ogMeta && (
        <div className="px-4 sm:px-0 mb-4">
          <Link 
            href={post.ogMeta.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex flex-col sm:flex-row group rounded-2xl border border-border/80 bg-muted/20 overflow-hidden transition-all hover:bg-muted/40 hover:border-primary/20 no-underline"
            onClick={(e) => e.stopPropagation()}
          >
            {post.ogMeta.image && (
              <div className="relative w-full sm:w-1/3 aspect-video sm:aspect-square bg-muted flex-shrink-0">
                <img 
                  src={post.ogMeta.image} 
                  alt={post.ogMeta.title} 
                  className="absolute inset-0 w-full h-full object-cover transition-transform group-hover:scale-105"
                  loading="lazy"
                />
              </div>
            )}
            <div className="p-3 sm:p-4 flex flex-col justify-center min-w-0">
              <h4 className="font-bold text-sm sm:text-base text-foreground leading-tight line-clamp-2 transition-colors group-hover:text-primary">
                {post.ogMeta.title}
              </h4>
              {post.ogMeta.description && (
                <p className="text-xs sm:text-sm text-muted-foreground line-clamp-2 mt-1.5 leading-relaxed">
                  {post.ogMeta.description}
                </p>
              )}
              <div className="flex items-center gap-1.5 mt-3 text-xs text-muted-foreground/80 uppercase tracking-wider font-bold">
                <span className="truncate">{new URL(post.ogMeta.url).hostname.replace('www.', '')}</span>
                <span className="opacity-40">/</span>
                <span className="text-primary italic">External Link</span>
              </div>
            </div>
          </Link>
        </div>
      )}

      {post.sourceUrl && (
        <div className="mb-3 px-4 text-xs text-muted-foreground sm:px-0">
          <Link
            href={post.sourceUrl}
            target={post.sourceUrl.startsWith("/") ? undefined : "_blank"}
            rel={post.sourceUrl.startsWith("/") ? undefined : "noopener noreferrer"}
            className="font-semibold text-primary hover:underline"
            onClick={(event) => event.stopPropagation()}
          >
            Source
          </Link>
        </div>
      )}

      {/* Quoted / Remixed Post Card */}
      {post.quotedPost?.postId && (
        <div className="mb-3 px-4 sm:px-0">
          {post.quotedPost.unavailable ? (
            <div className="rounded-2xl border border-border/60 bg-muted/20 px-3.5 py-2.5 text-xs text-muted-foreground">
              This quoted post is no longer available.
            </div>
          ) : (
            <Link
              href={getPostUrl({ _id: post.quotedPost.postId, slug: post.quotedPost.slug })}
              onClick={(e) => e.stopPropagation()}
              className="flex items-start justify-between gap-3 rounded-2xl border border-border/70 bg-muted/20 hover:bg-muted/35 p-3 transition-colors"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs mb-1">
                  <span className="w-5 h-5 rounded-full bg-primary/10 text-primary text-[10px] font-bold flex items-center justify-center shrink-0">
                    {(post.quotedPost.authorName || "S").charAt(0).toUpperCase()}
                  </span>
                  <span className="font-bold text-foreground truncate">
                    {post.quotedPost.authorName || "Someone"}
                  </span>
                  {post.quotedPost.createdAt && (
                    <>
                      <span className="text-muted-foreground/40">•</span>
                      <span className="text-muted-foreground/70 font-medium whitespace-nowrap">
                        {timeAgo(post.quotedPost.createdAt)}
                      </span>
                    </>
                  )}
                </div>
                {post.quotedPost.content && (
                  <p className="text-xs sm:text-sm text-foreground/85 line-clamp-3 leading-relaxed whitespace-pre-wrap">
                    {post.quotedPost.content}
                  </p>
                )}
              </div>
              {post.quotedPost.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={post.quotedPost.image}
                  alt="Quoted post attachment"
                  loading="lazy"
                  className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl object-cover shrink-0 border border-border/50 bg-muted"
                />
              )}
            </Link>
          )}
        </div>
      )}

      {/* Footer: Threads-style flat action bar + single contextual right CTA */}
      <PostActionBar
        postId={postId}
        session={session}
        likeCount={post.likeCount || 0}
        commentCount={commentCount}
        quoteCount={post.quoteCount || 0}
        shareCount={post.shareCount || 0}
        shareUrl={`/posts/${postId}`}
        className="pt-2 sm:pt-2.5 px-4 sm:px-0"
        onCommentClick={() => {
          const isMobile = typeof window !== "undefined" && window.innerWidth < 768;
          if (isMobile) {
            window.dispatchEvent(new CustomEvent("comments:open-drawer", {
              detail: { entityId: String(postId) },
            }));
            return;
          }
          setShowComments((prev) => !prev);
        }}
        onQuoteClick={() => {
          if (!session) {
            openLoginPrompt();
            return;
          }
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
        rightSlot={
          liveLinkedList && liveLinkedListUrl ? (
            <Link
              href={`${liveLinkedListUrl}?view=tiered&mode=remix`}
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary/10 hover:bg-primary/15 text-primary border border-primary/20 text-xs font-bold transition-colors active:scale-95"
              title="Rank this list in your own order"
            >
              <Trophy size={13} />
              <span>Rank this</span>
            </Link>
          ) : liveLinkedWheel && liveLinkedWheelUrl ? (
            <Link
              href={liveLinkedWheelUrl}
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary/10 hover:bg-primary/15 text-primary border border-primary/20 text-xs font-bold transition-colors active:scale-95"
              title="Spin this wheel"
            >
              <Disc3 size={13} />
              <span>Spin this</span>
            </Link>
          ) : null
        }
      />

      {/* Universal Comments Section — togglable in feed, proactive in single view */}
      <UniversalCommentsSection
        entityType="post"
        entityId={postId}
        visible={showComments}
        showTitle={false}
        initialCount={post.commentCount || 0}
        onCountChange={setCommentCount}
        className=""
        isInFeed={!defaultOpenComments}
      />

      {lightboxOpen && post.image && (
        <PostMediaLightbox
          post={post}
          imageUrl={post.imageVariants?.lg || post.imageVariants?.md || post.image}
          srcSet={
            post.imageVariants
              ? `${post.imageVariants.sm} 480w, ${post.imageVariants.md} 780w, ${post.imageVariants.lg} 1080w`
              : undefined
          }
          commentCount={commentCount}
          onCommentCountChange={setCommentCount}
          onClose={() => setLightboxOpen(false)}
        />
      )}

      {previewEntity && (
        <EntityQuickViewSheet
          entity={previewEntity}
          onClose={() => setPreviewEntity(null)}
        />
      )}
    </article>
  );
}

// Memo prevents unnecessary re-renders when InfiniteFeedStream's parent state
// changes (e.g., scroll/load-more). Ads are rendered outside this component,
// so they are unaffected. Internal hooks/state still work normally.
export default memo(PostCard);
