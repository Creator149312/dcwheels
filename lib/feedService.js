import { connectMongoDB } from "@/lib/mongodb";
import Post from "@/models/post";
import Wheel from "@/models/wheel";
import User from "@/models/user";
import UnifiedList from "@/models/unifiedlist";
import TopicPage from "@/models/topicpage";
import Community from "@/models/community";
import CommunitySubject from "@/models/communitySubject";
import { pickTopicForFeedPage } from "@/lib/topicFeedPool";
import { resolveCommunityFeedScope } from "@/lib/communityFeedScope";
import { LIST_SHELF_PREVIEW_LIMIT } from "@/lib/feedConstants";
import mongoose from "mongoose";

const DEFAULT_FEED_TIER_KEYS = ["S", "A", "B", "C", "D"].map((key) => ({ key }));
const FEED_LIST_PREVIEW_PROJECTION = {
  items: {
    $let: {
      vars: {
        sourceItems: { $ifNull: ["$items", []] },
        configuredTiers: {
          $cond: [
            { $gt: [{ $size: { $ifNull: ["$tierConfig", []] } }, 0] },
            "$tierConfig",
            DEFAULT_FEED_TIER_KEYS,
          ],
        },
      },
      in: {
        $slice: [
          {
            $cond: [
              { $eq: ["$format", "tiered"] },
              {
                $concatArrays: [
                  {
                    $reduce: {
                      input: "$$configuredTiers",
                      initialValue: [],
                      in: {
                        $concatArrays: [
                          "$$value",
                          {
                            $filter: {
                              input: "$$sourceItems",
                              as: "item",
                              cond: { $eq: ["$$item.tier", "$$this.key"] },
                            },
                          },
                        ],
                      },
                    },
                  },
                  {
                    $filter: {
                      input: "$$sourceItems",
                      as: "item",
                      cond: {
                        $not: [
                          {
                            $in: [
                              "$$item.tier",
                              {
                                $map: {
                                  input: "$$configuredTiers",
                                  as: "tier",
                                  in: "$$tier.key",
                                },
                              },
                            ],
                          },
                        ],
                      },
                    },
                  },
                ],
              },
              "$$sourceItems",
            ],
          },
          LIST_SHELF_PREVIEW_LIMIT,
        ],
      },
    },
  },
  itemCount: { $size: { $ifNull: ["$items", []] } },
};

/**
 * Shared mapping function for aggregated items
 */
async function mapFeedResults(
  items,
  users,
  creatorsByEmail,
  communities = [],
  liveQuotedIds = new Set(),
  liveListIds = null
) {
  const nameById = new Map(users.map((u) => [String(u._id), u.name || "Community"]));
  const handleById = new Map(users.map((u) => [String(u._id), u.username || null]));
  const nameByEmail = new Map(creatorsByEmail.map((u) => [u.email, u.name || "Community"]));
  const handleByEmail = new Map(creatorsByEmail.map((u) => [u.email, u.username || null]));
  const communityById = new Map(
    communities.map((c) => [String(c._id), { id: String(c._id), name: c.name, slug: c.slug }])
  );

  return items.map((r) => {
    const docType = r._docType || "post";
    const fallbackHotScore = Math.floor(
      (r.createdAt instanceof Date ? r.createdAt.getTime() : new Date(r.createdAt || Date.now()).getTime()) / 1000
    );
    const communityObj = r.communityId ? communityById.get(String(r.communityId)) || null : null;
    const base = {
      id: String(r._id),
      _id: String(r._id),
      docType,
      title: r.title || r.name || null,
      hasTruncation: r.hasTruncation || false,
      createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
      hotScore: Number(r.hotScore) || fallbackHotScore,
      tags: r.tags || [],
      communityId: r.communityId ? String(r.communityId) : null,
      community: communityObj,
      ...(r._feedStage ? { _feedStage: r._feedStage } : {}),
    };

    if (docType === "post") {
      const annotateEntity = (entity) => {
        if (!entity || entity.type !== "list" || !liveListIds) return entity;
        const listIdStr = String(entity.externalId || entity.id || "");
        if (mongoose.Types.ObjectId.isValid(listIdStr) && !liveListIds.has(listIdStr)) {
          return { ...entity, unavailable: true };
        }
        return entity;
      };
      const resolvedContentRef = r.contentRef ? annotateEntity(r.contentRef) : null;
      const resolvedEntities =
        Array.isArray(r.entities) && r.entities.length > 0
          ? r.entities.map(annotateEntity)
          : resolvedContentRef
          ? [resolvedContentRef]
          : [];

      return {
        ...base,
        userId: r.userId ? String(r.userId) : null,
        content: r.content || "",
        authorName: r.authorName || nameById.get(String(r.userId)) || "Community",
        authorHandle: r.authorHandle || handleById.get(String(r.userId)) || null,
        authorImage: r.authorImage || null,
        hasPoll: r.hasPoll || false,
        pollOptions: (r.pollOptions || []).map((o) => ({
          _id: String(o._id),
          text: o.text,
          image: o.image || null,
          imageVariants: o.imageVariants
            ? {
                sm: o.imageVariants.sm || null,
                md: o.imageVariants.md || null,
              }
            : null,
          voteCount: o.voteCount || 0,
        })),
        likeCount: r.likeCount || 0,
        commentCount: r.commentCount || 0,
        quoteCount: r.quoteCount || 0,
        shareCount: r.shareCount || 0,
        image: r.image || null,
        imageVariants: r.imageVariants
          ? {
              sm: r.imageVariants.sm || null,
              md: r.imageVariants.md || null,
              lg: r.imageVariants.lg || null,
            }
          : null,
        images: (Array.isArray(r.images) ? r.images : [])
          .filter((image) => image?.image)
          .map((image) => ({
            image: image.image,
            imageVariants: image.imageVariants
              ? {
                  sm: image.imageVariants.sm || null,
                  md: image.imageVariants.md || null,
                  lg: image.imageVariants.lg || null,
                }
              : null,
          })),
        contentRef: resolvedContentRef,
        entities: resolvedEntities,
        ogMeta: r.ogMeta || null,
        quotedPost: r.quotedPost?.postId
          ? liveQuotedIds.has(String(r.quotedPost.postId))
            ? {
                postId: String(r.quotedPost.postId),
                slug: r.quotedPost.slug || null,
                authorName: r.quotedPost.authorName || "Someone",
                authorHandle: r.quotedPost.authorHandle || null,
                content: r.quotedPost.content || "",
                image: r.quotedPost.image || null,
                hasPoll: !!r.quotedPost.hasPoll,
                createdAt: r.quotedPost.createdAt
                  ? new Date(r.quotedPost.createdAt).toISOString()
                  : null,
              }
            : {
                postId: String(r.quotedPost.postId),
                unavailable: true,
              }
          : null,
        quotedContent: r.quotedContent?.contentId
          ? {
              contentType: r.quotedContent.contentType,
              contentId: String(r.quotedContent.contentId),
              slug: r.quotedContent.slug || null,
              title: r.quotedContent.title || "Untitled",
              authorName: r.quotedContent.authorName || null,
              authorHandle: r.quotedContent.authorHandle || null,
              description: r.quotedContent.description || "",
              image: r.quotedContent.image || null,
              createdAt: r.quotedContent.createdAt
                ? new Date(r.quotedContent.createdAt).toISOString()
                : null,
            }
          : null,
        category: r.category || null,
        isPublic: r.isPublic ?? true,
      };
    } else if (docType === "wheel") {
      // wheel
      let authorDisplayName = r.authorName || r.createdBy || "Community";
      let authorHandle = r.authorHandle || null;

      if (authorDisplayName && authorDisplayName.includes("@")) {
        const creatorEmail = authorDisplayName;
        authorDisplayName = nameByEmail.get(creatorEmail) || nameById.get(String(r.userId)) || "Community";
        authorHandle = authorHandle || handleByEmail.get(creatorEmail) || handleById.get(String(r.userId)) || null;
      } else if (!authorHandle && r.userId) {
        authorDisplayName = authorDisplayName || nameById.get(String(r.userId));
        authorHandle = handleById.get(String(r.userId));
      }

      return {
        ...base,
        description: r.description || r.content || "",
        authorName: authorDisplayName,
        authorHandle: authorHandle,
        authorImage: r.authorProfileImage || r.authorImage || null,
        wheelPreview: r.wheelPreview || null,
        likeCount: r.likeCount || 0,
        commentCount: r.commentCount || 0,
        quoteCount: r.quoteCount || 0,
        shareCount: r.shareCount || 0,
        isPublic: r.isPublic ?? true,
        slug: r.slug || null, // Pass through the slug for clean URLs in the feed
      };
    } else if (docType === "topic") {
      return {
        ...base,
        docType: "topic",
        type: r.topicType || r.type || "anime",
        topicType: r.topicType || r.type || "anime",
        relatedId: r.relatedId || String(r._id),
        name: r.name || r.title || "Untitled",
        title: r.title || r.name || "Untitled",
        slug: r.slug || "",
        cover: r.cover || null,
        description: r.description || "",
        releaseYear: r.releaseYear || null,
        studioOrDirector: r.studioOrDirector || null,
        episodes: r.episodes || null,
        runtime: r.runtime || null,
        tags: Array.isArray(r.tags) ? r.tags : [],
        rating: r.rating ?? null,
        ratingCount: r.ratingCount || 0,
        worthItPct: r.worthItPct ?? null,
        wheelsCount: r.wheelsCount || 0,
        isPublic: true,
      };
    } else {
      // list
      const rawItems = r.items || [];
      const itemCount = Number.isFinite(r.itemCount) ? r.itemCount : rawItems.length;
      return {
        ...base,
        name: r.name || r.title || "Untitled List", // List name is stored in "name" field
        title: r.name || r.title || "Untitled List",
        userId: String(r.userId),
        authorName: nameById.get(String(r.userId)) || "Community",
        authorHandle: handleById.get(String(r.userId)) || null,
        description: r.description || "",
        items: rawItems.map(item => ({
          ...item,
          _id: item._id ? String(item._id) : Math.random().toString(36).substring(7)
        })),
        itemCount,
        hasMoreItems: itemCount > LIST_SHELF_PREVIEW_LIMIT,
        likeCount: r.likeCount || 0,
        commentCount: r.commentCount || 0,
        quoteCount: r.quoteCount || 0,
        shareCount: r.shareCount || 0,
        isPublic: true,
        slug: r.slug || null,
        format: r.format || "standard",
        tierConfig: r.tierConfig || null,
      };
    }
  });
}

/**
 * Decode a feed cursor string into { hotScore, createdAt, _id, listOffset, stage }.
 * Supports both hotScore cursors ("1715000000|_id|listOffset") and legacy ISO cursors ("2026-04-12T...|_id|listOffset").
 * Stage cursors are prefixed with "comm|" or "cat|".
 */
function decodeFeedCursor(cursor) {
  if (!cursor || typeof cursor !== "string" || !cursor.includes("|")) return null;
  const parts = cursor.split("|");
  let stage = null;
  let cursorVal;
  let cursorId;
  let listOffsetStr;

  if (parts[0] === "cat" || parts[0] === "comm") {
    stage = parts[0];
    cursorVal = parts[1];
    cursorId = parts[2];
    listOffsetStr = parts[3];
  } else {
    cursorVal = parts[0];
    cursorId = parts[1];
    listOffsetStr = parts[2];
  }

  if (!cursorVal || !cursorId || !mongoose.Types.ObjectId.isValid(cursorId)) return null;
  const parsedListOffset = listOffsetStr ? parseInt(listOffsetStr, 10) : 0;

  let hotScore = null;
  let createdAt = null;
  if (/^\d+$/.test(cursorVal)) {
    hotScore = Number(cursorVal);
    createdAt = new Date(hotScore * 1000);
  } else {
    createdAt = new Date(cursorVal);
    if (!Number.isNaN(createdAt.getTime())) {
      hotScore = Math.floor(createdAt.getTime() / 1000);
    }
  }

  if (!hotScore || Number.isNaN(hotScore)) return null;

  return {
    stage,
    hotScore,
    createdAt,
    _id: new mongoose.Types.ObjectId(cursorId),
    listOffset: Number.isNaN(parsedListOffset) ? 0 : parsedListOffset,
  };
}

/**
 * Merge two sorted arrays into one descending-by-hotScore (or createdAt) stream.
 */
function mergeByHotScore(left, right) {
  const result = [];
  let i = 0;
  let j = 0;

  const getScore = (doc) => {
    if (typeof doc.hotScore === "number" && !Number.isNaN(doc.hotScore)) return doc.hotScore;
    const d = doc.createdAt instanceof Date ? doc.createdAt : new Date(doc.createdAt);
    return Math.floor(d.getTime() / 1000);
  };

  const compare = (a, b) => {
    const aScore = getScore(a);
    const bScore = getScore(b);
    if (aScore !== bScore) return bScore - aScore;
    const aId = String(a._id);
    const bId = String(b._id);
    return aId > bId ? -1 : aId < bId ? 1 : 0;
  };

  while (i < left.length && j < right.length) {
    if (compare(left[i], right[j]) <= 0) {
      result.push(left[i++]);
    } else {
      result.push(right[j++]);
    }
  }

  while (i < left.length) result.push(left[i++]);
  while (j < right.length) result.push(right[j++]);

  return result;
}

const WHEEL_QUOTA_PER_PAGE_CYCLE = [1, 1, 1, 1, 2];
const LISTS_PER_FEED_PAGE = 2;

function getWheelQuotaForPage(pageOffset = 0) {
  return WHEEL_QUOTA_PER_PAGE_CYCLE[
    Math.max(0, pageOffset) % WHEEL_QUOTA_PER_PAGE_CYCLE.length
  ];
}

/**
 * Interleave posts and wheels for a page that will also receive two List cards.
 * The five-page cycle yields 60% Posts, 25% Lists, and 15% Wheels when enough
 * content is available. Items remain sorted within their own type.
 */
function interleavePostsAndWheels(posts, wheels, limit, wheelQuota = 1) {
  if (!wheels || wheels.length === 0) return (posts || []).slice(0, limit);
  if (!posts || posts.length === 0) return (wheels || []).slice(0, limit);

  const targetWheels = Math.min(limit, Math.max(1, wheelQuota));
  const targetPosts = Math.max(0, limit - targetWheels);

  const selectedWheels = wheels.slice(0, targetWheels);
  const selectedPosts = posts.slice(0, targetPosts);

  // Backfill if either stream had fewer items than its quota
  if (selectedWheels.length < targetWheels) {
    const extraNeeded = targetWheels - selectedWheels.length;
    selectedPosts.push(...posts.slice(targetPosts, targetPosts + extraNeeded));
  } else if (selectedPosts.length < targetPosts) {
    const extraNeeded = targetPosts - selectedPosts.length;
    selectedWheels.push(...wheels.slice(targetWheels, targetWheels + extraNeeded));
  }

  // Keep the first six base slots at 5 Posts + 1 Wheel, or 4 Posts + 2 Wheels.
  const combined = [];
  let pIdx = 0;
  let wIdx = 0;
  const postsBeforeWheel = targetWheels > 1 ? 2 : 5;

  while (combined.length < limit && (pIdx < selectedPosts.length || wIdx < selectedWheels.length)) {
    for (let step = 0; step < postsBeforeWheel && pIdx < selectedPosts.length && combined.length < limit; step++) {
      combined.push(selectedPosts[pIdx++]);
    }
    if (wIdx < selectedWheels.length && combined.length < limit) {
      combined.push(selectedWheels[wIdx++]);
    }
  }

  return combined;
}

/**
 * Build a cursor-tied match clause for stable pagination.
 * Uses hotScore for discovery feeds, or createdAt for personal profile feeds.
 */
function buildCursorMatch(cursor, useCreatedAt = false) {
  const decoded = decodeFeedCursor(cursor);
  if (!decoded) return null;
  if (useCreatedAt) {
    return {
      $or: [
        { createdAt: { $lt: decoded.createdAt } },
        { createdAt: decoded.createdAt, _id: { $lte: decoded._id } },
      ],
    };
  }
  return {
    $or: [
      { hotScore: { $lt: decoded.hotScore } },
      { hotScore: decoded.hotScore, _id: { $lte: decoded._id } },
    ],
  };
}

function escapeSearchRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildSearchRegex(q) {
  const words = String(q || "")
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2)
    .slice(0, 5);
  if (words.length === 0) {
    return new RegExp(escapeSearchRegex(String(q || "").trim()), "i");
  }
  const lookaheads = words.map((w) => `(?=.*${escapeSearchRegex(w)})`).join("");
  return new RegExp(`${lookaheads}.*`, "i");
}

function extractSearchTags(q) {
  return String(q || "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/[^a-z0-9-]/g, ""))
    .filter((w) => w.length >= 2)
    .slice(0, 5);
}

function formatTopicForFeed(doc) {
  const rawTitle =
    doc.title?.default ||
    doc.title?.english ||
    doc.title?.romaji ||
    doc.title?.localized ||
    doc.title?.original ||
    doc.slug ||
    "Untitled";
  const avgRating =
    doc.rating?.count > 0
      ? Number((doc.rating.totalScore / doc.rating.count).toFixed(1))
      : null;
  const worthItTotal =
    (doc.worthIt?.yes || 0) +
    (doc.worthIt?.no || 0) +
    (doc.worthIt?.meh || 0);
  const worthItPct =
    worthItTotal > 0
      ? Math.round(((doc.worthIt?.yes || 0) / worthItTotal) * 100)
      : null;
  const cleanDesc = String(doc.description || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 650);

  return {
    _id: String(doc._id),
    id: String(doc._id),
    _docType: "topic",
    docType: "topic",
    type: doc.type || "anime",
    topicType: doc.type || "anime",
    relatedId: doc.relatedId ? String(doc.relatedId) : String(doc._id),
    name: rawTitle,
    title: rawTitle,
    slug: doc.slug || "",
    cover: doc.cover || null,
    description: cleanDesc,
    releaseYear: doc.details?.releaseYear || null,
    studioOrDirector:
      doc.details?.studio ||
      doc.details?.director ||
      doc.details?.developer ||
      doc.details?.platform ||
      null,
    episodes: doc.details?.episodes || null,
    runtime: doc.details?.runtime || null,
    tags: Array.isArray(doc.tags) ? doc.tags.slice(0, 8) : [],
    rating: avgRating,
    ratingCount: doc.rating?.count || 0,
    worthItPct,
    wheelsCount: Array.isArray(doc.wheels)
      ? doc.wheels.length
      : Number(doc.wheels) || 0,
    createdAt:
      doc.createdAt instanceof Date
        ? doc.createdAt.toISOString()
        : String(doc.createdAt || new Date().toISOString()),
  };
}

function appendAndClause(targetMatch, clause) {
  if (!clause) return;
  if (targetMatch.$and) {
    targetMatch.$and.push(clause);
  } else if (targetMatch.$or) {
    targetMatch.$and = [{ $or: targetMatch.$or }, clause];
    delete targetMatch.$or;
  } else {
    Object.assign(targetMatch, clause);
  }
}

/**
 * Unified feed fetcher for Global, Topic, Tag, Search, and User Profile pages.
 *
 * TODO: Centralize pagination. Callers currently duplicate the limit+1 / slice /
 * nextCursor dance in ~7 places. Refactor this function to return
 * { items, nextCursor, hasMore } so consumers only pass `limit`.
 */
export async function getFeedItems({ 
  type, 
  externalId, 
  tag, 
  userId, 
  docType: requestedDocType, 
  q = null,
  communityId = null,
  sort = null,
  forYou = false,
  followedUserIds = [],
  followedCommunityIds = [],
  limit = 8, 
  cursor = null,
  showPrivate = false
}) {
  await connectMongoDB();

  // Normalize type: "global" is a virtual feed type representing the general feed
  const effectiveType = type === "global" || type === "topics" || type === "all" ? null : type;
  const searchQuery = q ? String(q).trim() : "";

  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 8));
  const postMatch = { isDeleted: false };
  const wheelMatch = { isDeleted: { $ne: true } };
  const listMatch = {
    isSystem: { $ne: true },
    systemKey: { $exists: false },
    isDeleted: { $ne: true },
  }; // Strictly exclude system lists (e.g. "Saved", "SYS_SAVED", "My Library") from feed and search results

  const hasFollowTargets = followedUserIds.length > 0 || followedCommunityIds.length > 0;

  // For Global Feed Discovery: High-quality filtering (Entities only, min items)
  const isGlobalFeed = !communityId && !userId && !tag && !effectiveType && !externalId && !searchQuery;

  if (!showPrivate || communityId) {
    postMatch.isPublic = true;
    postMatch.shadowBanned = false;
    wheelMatch.isPublic = true;
    listMatch.isPublic = communityId ? true : { $ne: false }; // strictly public on community hubs; public unless explicitly private elsewhere

    // TIER 3 QUALITY GATES FOR DISCOVERY FEEDS:
    // When browsing public discovery feeds (not a personal profile user query):
    // 1. Wheels: Must have at least 4 segments (excludes broken drafts and 1-2 slice trivial tests)
    // 2. Lists: Must have at least 5 items and be Entity lists for discovery value
    // 3. Posts: Substantive content (length >= 15 chars, poll, or image)
    if (!userId && !searchQuery) {
      wheelMatch["data.3"] = { $exists: true };
      postMatch.$or = [
        { content: { $regex: /^.{15,}/s } },
        { hasPoll: true },
        { image: { $exists: true, $ne: null } },
      ];
    }

    listMatch["items.4"] = { $exists: true }; 
    listMatch["items.type"] = "entity";

    if (isGlobalFeed) {
      // Additional global-only filters can go here if needed in the future
    }
  }
  
  const useCreatedAtSort = Boolean(userId) || sort === "recent";
  const sortCriterion = useCreatedAtSort
    ? { createdAt: -1, _id: -1 }
    : { hotScore: -1, _id: -1 };
  const cursorMatch = buildCursorMatch(cursor, useCreatedAtSort);

  // Cascading Topic Page Feed: When querying a specific topic (effectiveType && externalId),
  // if topic-specific posts/wheels are exhausted or fewer than safeLimit, we gracefully
  // cascade into the broader category hub feed (e.g. general /anime content for /anime/[slug]),
  // excluding the current externalId to avoid duplicates.
  const isCascadingTopicFeed = Boolean(!communityId && effectiveType && externalId && !userId && !tag);
  const decodedCursor = decodeFeedCursor(cursor);
  const currentListOffset = decodedCursor?.listOffset || 0;
  const wheelQuota = getWheelQuotaForPage(currentListOffset);
  const isCategoryStageCursor = isCascadingTopicFeed && decodedCursor?.stage === "cat";
  const isCommunityStageCursor = isCascadingTopicFeed && decodedCursor?.stage === "comm";

  const categoryTagAliases = {
    movie: ["movie", "movies", "film", "films", "cinema"],
    anime: ["anime", "manga", "animanga"],
    game: ["game", "games", "gaming", "videogame", "videogames"],
    character: ["character", "characters"],
  };

  const idAsString = externalId ? String(externalId) : null;
  const idAsNumber = externalId ? Number(externalId) : null;
  const idMatcher = externalId
    ? (Number.isNaN(idAsNumber) ? idAsString : { $in: [idAsString, idAsNumber] })
    : null;
  const topicPage = isCascadingTopicFeed
    ? await TopicPage.findOne({
        type: effectiveType,
        relatedId: { $in: [idAsString, ...(Number.isNaN(idAsNumber) ? [] : [idAsNumber])] },
      }).select("_id").lean()
    : null;
  const primaryCommunityLink = topicPage
    ? await CommunitySubject.findOne({ topicPageId: topicPage._id, isPrimary: true })
        .populate({ path: "communityId", select: "_id name status" })
        .lean()
    : null;
  const primaryCommunity = primaryCommunityLink?.communityId?.status === "active"
    ? primaryCommunityLink.communityId
    : null;
  let topicCommunityScope = null;

  if (userId) {
    const uid = mongoose.Types.ObjectId.isValid(userId) ? new mongoose.Types.ObjectId(userId) : userId;
    postMatch.userId = uid;
    wheelMatch.userId = uid;
    listMatch.userId = uid;
  } else if (isCascadingTopicFeed && isCommunityStageCursor && primaryCommunity) {
    const communityScope = await resolveCommunityFeedScope(primaryCommunity._id);
    appendAndClause(postMatch, communityScope.postFilter);
    appendAndClause(wheelMatch, communityScope.wheelFilter);
    appendAndClause(postMatch, {
      $nor: [
        { "contentRef.type": effectiveType, "contentRef.externalId": idMatcher },
        { entities: { $elemMatch: { type: effectiveType, externalId: idMatcher } } },
      ],
    });
    appendAndClause(wheelMatch, {
      $nor: [{ relatedTopics: { $elemMatch: { type: effectiveType, id: idAsString } } }],
    });
  } else if (isCascadingTopicFeed && isCategoryStageCursor) {
    // Category items were previously exhausted; cursor points into the final fallback stage.
    const matchedTags = categoryTagAliases[effectiveType] || [effectiveType];
    postMatch.$or = [
      { "contentRef.type": effectiveType },
      { "entities.type": effectiveType },
      { tags: { $in: matchedTags } },
    ];
    postMatch["contentRef.externalId"] = { $ne: idAsString };
    postMatch["entities.externalId"] = { $ne: idAsString };

    wheelMatch.$or = [
      { "relatedTopics.type": effectiveType },
      { tags: { $in: matchedTags } },
    ];
    wheelMatch["relatedTopics.id"] = { $ne: idAsString };
    listMatch.$or = [
      { "items.entityType": effectiveType },
      { tags: { $in: matchedTags } },
    ];
    if (primaryCommunity) {
      const communityScope = await resolveCommunityFeedScope(primaryCommunity._id);
      appendAndClause(postMatch, { $nor: [communityScope.postFilter] });
      appendAndClause(wheelMatch, { $nor: [communityScope.wheelFilter] });
    }
  } else {
    // For global feed, lists don't really have tags or contentRef easily indexed for now
    // If tag is present, we might skip lists or filter them if possible
    if (effectiveType && externalId) {
      // Topic/entity feeds: externalId may be stored as a number or string
      // depending on the seed route. Query both forms for robustness.
      postMatch.$or = [
        { "contentRef.externalId": idMatcher, "contentRef.type": effectiveType },
        { "entities.externalId": idMatcher, "entities.type": effectiveType },
      ];
      wheelMatch["relatedTopics"] = { $elemMatch: { type: effectiveType, id: idMatcher } };
      listMatch.$or = [
        { relatedTopics: { $elemMatch: { type: effectiveType, id: idMatcher } } },
        { items: { $elemMatch: { entityType: effectiveType, entityId: idMatcher } } },
      ];
    } else if (effectiveType && !externalId) {
      // Category hub feed (e.g. /movie, /anime, /game, /character)
      // Match content referencing this category OR tagged with this category/aliases
      const matchedTags = categoryTagAliases[effectiveType] || [effectiveType];

      postMatch.$or = [
        { "contentRef.type": effectiveType },
        { "entities.type": effectiveType },
        { tags: { $in: matchedTags } },
      ];

      wheelMatch.$or = [
        { "relatedTopics.type": effectiveType },
        { tags: { $in: matchedTags } },
      ];

      listMatch.$or = [
        { "items.entityType": effectiveType },
        { tags: { $in: matchedTags } },
      ];
    } else if (tag) {
      // Tags are normalized to lowercase/hyphens on save, but incoming tag
      // slugs may differ slightly. Normalize and support comma-separated lists.
      const normalizeTag = (t) =>
        String(t)
          .toLowerCase()
          .trim()
          .replace(/\s+/g, "-")
          .replace(/[^a-z0-9-]/g, "")
          .replace(/^-+|-+$/g, "");

      const rawTags = tag.includes(",")
        ? tag.split(",").map((t) => t.trim()).filter(Boolean)
        : [tag];
      const normalizedTags = [...new Set(rawTags.map(normalizeTag).filter(Boolean))];

      postMatch.tags = normalizedTags.length > 1 ? { $in: normalizedTags } : normalizedTags[0];
      wheelMatch.tags = normalizedTags.length > 1 ? { $in: normalizedTags } : normalizedTags[0];
      listMatch.tags = normalizedTags.length > 1 ? { $in: normalizedTags } : normalizedTags[0];
    }
  }

  if (communityId) {
    const communityScope = await resolveCommunityFeedScope(communityId);
    if (communityScope.postFilter) {
      appendAndClause(postMatch, communityScope.postFilter);
      appendAndClause(wheelMatch, communityScope.wheelFilter);
      appendAndClause(listMatch, communityScope.listFilter);
    } else {
      const fallbackCommunityId = mongoose.Types.ObjectId.isValid(String(communityId))
        ? new mongoose.Types.ObjectId(String(communityId))
        : communityId;
      appendAndClause(postMatch, { communityId: fallbackCommunityId });
      appendAndClause(wheelMatch, { communityId: fallbackCommunityId });
      appendAndClause(listMatch, { communityId: fallbackCommunityId });
    }
  }

  if (forYou && hasFollowTargets) {
    const followedCommunityScope = followedCommunityIds.length > 0
      ? await resolveCommunityFeedScope(followedCommunityIds)
      : null;
    const userClause = followedUserIds.length > 0 ? [{ userId: { $in: followedUserIds } }] : [];

    const toFollowFilter = (communityClauses = []) => {
      const combined = [...userClause, ...communityClauses];
      if (!combined.length) return { _id: { $in: [] } };
      return combined.length === 1 ? combined[0] : { $or: combined };
    };

    appendAndClause(postMatch, toFollowFilter(followedCommunityScope?.postClauses));
    appendAndClause(wheelMatch, toFollowFilter(followedCommunityScope?.wheelClauses));
    appendAndClause(listMatch, toFollowFilter(followedCommunityScope?.listClauses));
  }

  // Safely merge search query constraints across all collections when `q` is present
  let searchTopicsMatched = [];
  if (searchQuery) {
    const qRegex = buildSearchRegex(searchQuery);
    const qTags = extractSearchTags(searchQuery);

    const topicSearchFilter = {
      $or: [
        { "title.default": qRegex },
        { "title.english": qRegex },
        { "title.romaji": qRegex },
        { "title.localized": qRegex },
        { "title.original": qRegex },
        { slug: qRegex },
        ...(qTags.length > 0 ? [{ tags: { $in: qTags } }] : []),
      ],
    };
    if (effectiveType) {
      topicSearchFilter.type = effectiveType;
    }

    // ── DEDICATED TOPIC FEED ──────────────────────────────────────────────
    // /search/[q]?type=topics requests a paginated stream of TopicPage cards.
    if (requestedDocType === "topic") {
      const topicCursorMatch = buildCursorMatch(cursor, true);
      if (topicCursorMatch) {
        appendAndClause(topicSearchFilter, topicCursorMatch);
      }

      const topicDocs = await TopicPage.find(topicSearchFilter)
        .sort({ createdAt: -1, _id: -1 })
        .limit(safeLimit)
        .select(
          "_id type relatedId title slug cover description details tags rating worthIt wheels createdAt"
        )
        .lean();

      const typedTopics = (topicDocs || []).map((doc) => formatTopicForFeed(doc));
      return mapFeedResults(typedTopics, [], []);
    }

    // Resolve matching TopicPage externalIds so posts/wheels/lists linked to the entity also surface
    try {
      searchTopicsMatched = await TopicPage.find(topicSearchFilter)
        .sort({ "rating.count": -1, createdAt: -1, _id: -1 })
        .limit(12)
        .select(
          "_id type relatedId title slug cover description details tags rating worthIt wheels createdAt"
        )
        .lean();
    } catch {
      searchTopicsMatched = [];
    }

    const matchedRelatedIds = searchTopicsMatched
      .map((t) => (t.relatedId ? String(t.relatedId) : null))
      .filter(Boolean);
    const matchedRelatedIdsNum = matchedRelatedIds
      .map((id) => Number(id))
      .filter((n) => !Number.isNaN(n));
    const allEntityIdVariants = [...new Set([...matchedRelatedIds, ...matchedRelatedIdsNum])];

    const postSearchOr = [
      { content: qRegex },
      { "contentRef.title": qRegex },
      { "entities.title": qRegex },
      ...(qTags.length > 0 ? [{ tags: { $in: qTags } }] : []),
      ...(allEntityIdVariants.length > 0
        ? [
            { "contentRef.externalId": { $in: allEntityIdVariants } },
            { "entities.externalId": { $in: allEntityIdVariants } },
          ]
        : []),
    ];
    appendAndClause(postMatch, { $or: postSearchOr });

    const wheelSearchOr = [
      { title: qRegex },
      { description: qRegex },
      ...(qTags.length > 0 ? [{ tags: { $in: qTags } }] : []),
      ...(allEntityIdVariants.length > 0
        ? [{ "relatedTopics.id": { $in: allEntityIdVariants } }]
        : []),
    ];
    appendAndClause(wheelMatch, { $or: wheelSearchOr });

    const listSearchOr = [
      { name: qRegex },
      { description: qRegex },
      { "items.text": qRegex },
      ...(qTags.length > 0 ? [{ tags: { $in: qTags } }] : []),
      ...(allEntityIdVariants.length > 0
        ? [{ "items.entityId": { $in: allEntityIdVariants } }]
        : []),
    ];
    appendAndClause(listMatch, { $or: listSearchOr });
  } else if (requestedDocType === "topic") {
    // Non-search dedicated topic feed fallback
    const topicFilter = effectiveType ? { type: effectiveType } : {};
    const topicCursorMatch = buildCursorMatch(cursor, true);
    if (topicCursorMatch) {
      appendAndClause(topicFilter, topicCursorMatch);
    }
    const topicDocs = await TopicPage.find(topicFilter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(safeLimit)
      .select(
        "_id type relatedId title slug cover description details tags rating worthIt wheels createdAt"
      )
      .lean();
    const typedTopics = (topicDocs || []).map((doc) => formatTopicForFeed(doc));
    return mapFeedResults(typedTopics, [], []);
  }

  // Safely merge cursor constraints without overwriting existing $or / $and filters
  if (cursorMatch) {
    appendAndClause(postMatch, cursorMatch);
    appendAndClause(wheelMatch, cursorMatch);
    if (requestedDocType === "list") {
      appendAndClause(listMatch, cursorMatch);
    }
  }

  const includePosts = !requestedDocType || requestedDocType.includes("post");
  const includeWheels = !requestedDocType || requestedDocType.includes("wheel");
  const includeLists = !requestedDocType || requestedDocType.includes("list");

  // NOTE: Projections are intentionally inlined in the .select() calls below.
  // Keeping them close to the queries makes index coverage obvious and avoids
  // stale $project objects when the feed mapper changes.

  // ── DEDICATED LIST FEED ──────────────────────────────────────────────────
  // /lists page requests a paginated stream of lists only. Skip the mixed
  // feed merge and author backfill runs the same path as other doc types.
  if (requestedDocType === "list") {
    const listDocs = await UnifiedList.find(listMatch)
      .sort(sortCriterion)
      .limit(safeLimit)
      .select({ name: 1, description: 1, userId: 1, communityId: 1, createdAt: 1, hotScore: 1, likeCount: 1, commentCount: 1, quoteCount: 1, shareCount: 1, ...FEED_LIST_PREVIEW_PROJECTION, slug: 1, isPublic: 1, format: 1, tierConfig: 1 })
      .lean();

    const typedLists = (listDocs || []).map((r) => ({
      ...r,
      _id: r._id.toString(),
      _docType: "list",
      createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
    }));

    const listUserIds = [...new Set(typedLists.filter((r) => r.userId).map((r) => String(r.userId)))];
    const listCommunityIds = [...new Set(typedLists.filter((r) => r.communityId).map((r) => String(r.communityId)))];
    const [users, listCommunities] = await Promise.all([
      listUserIds.length ? User.find({ _id: { $in: listUserIds } }).select("name username").lean() : [],
      listCommunityIds.length ? Community.find({ _id: { $in: listCommunityIds }, status: "active" }).select("name slug").lean() : [],
    ]);

    return mapFeedResults(typedLists, users, [], listCommunities);
  }

  // ── SCALABLE FEED ASSEMBLY (60/25/15 QUOTA + HOTSCORE) ───────────────────
  // Instead of a single $unionWith aggregation that sorts in-memory, we run
  // indexed queries per collection in parallel and interleave the results.
  let items = [];

  const fetchPosts = includePosts
    ? Post.find(postMatch)
        .sort(sortCriterion)
        .limit(safeLimit)
        .select("_id userId communityId content hasTruncation image imageVariants images tags contentRef entities hasPoll pollOptions likeCount commentCount quoteCount shareCount createdAt hotScore authorName authorHandle authorImage ogMeta quotedPost quotedContent isPublic sourceUrl expiresAt")
        .lean()
    : Promise.resolve([]);

  const fetchWheels = includeWheels
    ? Wheel.find(wheelMatch)
        .sort(sortCriterion)
        .limit(safeLimit)
        .select("_id communityId title description content createdBy authorName authorHandle authorProfileImage createdAt hotScore wheelPreview tags likeCount commentCount quoteCount shareCount isPublic slug")
        .lean()
    : Promise.resolve([]);

  const [postDocs, wheelDocs] = await Promise.all([fetchPosts, fetchWheels]);

  const typedPosts = (postDocs || []).map((r) => ({ ...r, _docType: "post" }));
  const typedWheels = (wheelDocs || []).map((r) => ({ ...r, _docType: "wheel", content: r.description }));

  // When both Posts and Wheels are requested in a discovery feed, use the 60/25
  // quota interleaver so active Wheels are guaranteed representation in every batch.
  if (sort === "recent") {
    items = [...typedPosts, ...typedWheels]
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      .slice(0, safeLimit);
  } else if (includePosts && includeWheels && !userId) {
    items = interleavePostsAndWheels(typedPosts, typedWheels, safeLimit, wheelQuota);
  } else {
    items = mergeByHotScore(typedPosts, typedWheels).slice(0, safeLimit);
  }

  // ── CASCADING BACKFILL FOR TOPIC PAGES ──────────────────────────────────
  // If this is a topic page (Stage 1) and topic-specific items are fewer than safeLimit,
  // backfill the remaining slots from the general category feed so users never hit an empty feed.
  // Items from fallback are tagged with _feedStage: "cat" so nextCursor can transition smoothly.
  if (isCascadingTopicFeed && !isCategoryStageCursor && !isCommunityStageCursor && items.length < safeLimit) {
    const cascadeStartMs = Date.now();
    let needed = safeLimit - items.length;
    const matchedTags = categoryTagAliases[effectiveType] || [effectiveType];
    const existingIds = new Set(items.map((it) => String(it._id)));

    if (primaryCommunity) {
      const communityScope = await resolveCommunityFeedScope(primaryCommunity._id);
      topicCommunityScope = communityScope;
      const communityPostMatch = {
        isDeleted: false,
        isPublic: true,
        shadowBanned: false,
      };
      const communityWheelMatch = {
        isDeleted: { $ne: true },
        isPublic: true,
        "data.3": { $exists: true },
      };
      appendAndClause(communityPostMatch, communityScope.postFilter);
      appendAndClause(communityWheelMatch, communityScope.wheelFilter);
      appendAndClause(communityPostMatch, {
        $nor: [
          { "contentRef.type": effectiveType, "contentRef.externalId": idMatcher },
          { entities: { $elemMatch: { type: effectiveType, externalId: idMatcher } } },
        ],
      });
      appendAndClause(communityWheelMatch, {
        $nor: [{ relatedTopics: { $elemMatch: { type: effectiveType, id: idAsString } } }],
      });
      const [communityPosts, communityWheels] = await Promise.all([
        includePosts ? Post.find(communityPostMatch).sort(sortCriterion).limit(needed + 5)
          .select("_id userId communityId content hasTruncation image imageVariants images tags contentRef entities hasPoll pollOptions likeCount commentCount quoteCount shareCount createdAt hotScore authorName authorHandle authorImage ogMeta quotedPost quotedContent isPublic sourceUrl expiresAt")
          .lean() : [],
        includeWheels ? Wheel.find(communityWheelMatch).sort(sortCriterion).limit(needed + 5)
          .select("_id communityId title description content createdBy authorName authorHandle authorProfileImage createdAt hotScore wheelPreview tags likeCount commentCount quoteCount shareCount isPublic slug")
          .lean() : [],
      ]);
      const communityItems = [
        ...communityPosts.filter((item) => !existingIds.has(String(item._id)))
          .map((item) => ({ ...item, _docType: "post", _feedStage: "community" })),
        ...communityWheels.filter((item) => !existingIds.has(String(item._id)))
          .map((item) => ({ ...item, _docType: "wheel", content: item.description, _feedStage: "community" })),
      ];
      const mergedCommunity = includePosts && includeWheels
        ? interleavePostsAndWheels(
            communityItems.filter((item) => item._docType === "post"),
            communityItems.filter((item) => item._docType === "wheel"),
            needed,
            wheelQuota
          )
        : mergeByHotScore(communityItems, []).slice(0, needed);
      items = [...items, ...mergedCommunity];
      mergedCommunity.forEach((item) => existingIds.add(String(item._id)));
      needed = safeLimit - items.length;
    }

    if (needed > 0) {

    const fallbackPostMatch = {
      isDeleted: false,
      isPublic: true,
      shadowBanned: false,
      $or: [
        { "contentRef.type": effectiveType },
        { "entities.type": effectiveType },
        { tags: { $in: matchedTags } },
      ],
      "contentRef.externalId": { $ne: idAsString },
      "entities.externalId": { $ne: idAsString },
      ...(topicCommunityScope ? { $nor: [topicCommunityScope.postFilter] } : {}),
    };

    const fallbackWheelMatch = {
      isDeleted: { $ne: true },
      isPublic: true,
      "data.3": { $exists: true },
      $or: [
        { "relatedTopics.type": effectiveType },
        { tags: { $in: matchedTags } },
      ],
      "relatedTopics.id": { $ne: idAsString },
      ...(topicCommunityScope ? { $nor: [topicCommunityScope.wheelFilter] } : {}),
    };

    const fetchFallbackPosts = includePosts
      ? Post.find(fallbackPostMatch)
          .sort(sortCriterion)
          .limit(needed + 5)
          .select("_id userId communityId content hasTruncation image imageVariants images tags contentRef entities hasPoll pollOptions likeCount commentCount quoteCount shareCount createdAt hotScore authorName authorHandle authorImage ogMeta quotedPost quotedContent isPublic sourceUrl expiresAt")
          .lean()
      : Promise.resolve([]);

    const fetchFallbackWheels = includeWheels
      ? Wheel.find(fallbackWheelMatch)
          .sort(sortCriterion)
          .limit(needed + 5)
          .select("_id communityId title description content createdBy authorName authorHandle authorProfileImage createdAt hotScore wheelPreview tags likeCount commentCount quoteCount shareCount isPublic slug")
          .lean()
      : Promise.resolve([]);

    const [fbPosts, fbWheels] = await Promise.all([fetchFallbackPosts, fetchFallbackWheels]);
    const typedFbPosts = (fbPosts || [])
      .filter((r) => !existingIds.has(String(r._id)))
      .map((r) => ({ ...r, _docType: "post", _feedStage: "cat" }));
    const typedFbWheels = (fbWheels || [])
      .filter((r) => !existingIds.has(String(r._id)))
      .map((r) => ({ ...r, _docType: "wheel", content: r.description, _feedStage: "cat" }));

    const mergedFallback = includePosts && includeWheels
      ? interleavePostsAndWheels(typedFbPosts, typedFbWheels, needed, wheelQuota)
      : mergeByHotScore(typedFbPosts, typedFbWheels).slice(0, needed);
    items = [...items, ...mergedFallback];
    }
    console.info(
      JSON.stringify({
        event: "topic_feed_cascade",
        type: effectiveType,
        hasPrimaryCommunity: Boolean(primaryCommunity),
        resultCount: items.length,
        durationMs: Date.now() - cascadeStartMs,
      })
    );
  } else if (isCommunityStageCursor && items.length < safeLimit) {
    // A final community page can be short; retain the labeled category discovery tail.
    const needed = safeLimit - items.length;
    const matchedTags = categoryTagAliases[effectiveType] || [effectiveType];
    const existingIds = new Set(items.map((item) => String(item._id)));
    topicCommunityScope = primaryCommunity
      ? await resolveCommunityFeedScope(primaryCommunity._id)
      : null;
    const fallbackPostMatch = {
      isDeleted: false,
      isPublic: true,
      shadowBanned: false,
      $or: [{ "contentRef.type": effectiveType }, { "entities.type": effectiveType }, { tags: { $in: matchedTags } }],
      "contentRef.externalId": { $ne: idAsString },
      "entities.externalId": { $ne: idAsString },
      ...(topicCommunityScope ? { $nor: [topicCommunityScope.postFilter] } : {}),
    };
    const fallbackWheelMatch = {
      isDeleted: { $ne: true },
      isPublic: true,
      "data.3": { $exists: true },
      $or: [{ "relatedTopics.type": effectiveType }, { tags: { $in: matchedTags } }],
      "relatedTopics.id": { $ne: idAsString },
      ...(topicCommunityScope ? { $nor: [topicCommunityScope.wheelFilter] } : {}),
    };
    const [fbPosts, fbWheels] = await Promise.all([
      includePosts ? Post.find(fallbackPostMatch).sort(sortCriterion).limit(needed + 5).select("_id userId communityId content hasTruncation image imageVariants images tags contentRef entities hasPoll pollOptions likeCount commentCount quoteCount shareCount createdAt hotScore authorName authorHandle authorImage ogMeta quotedPost quotedContent isPublic sourceUrl expiresAt").lean() : [],
      includeWheels ? Wheel.find(fallbackWheelMatch).sort(sortCriterion).limit(needed + 5).select("_id communityId title description content createdBy authorName authorHandle authorProfileImage createdAt hotScore wheelPreview tags likeCount commentCount quoteCount shareCount isPublic slug").lean() : [],
    ]);
    const typedFbPosts = fbPosts.filter((item) => !existingIds.has(String(item._id))).map((item) => ({ ...item, _docType: "post", _feedStage: "cat" }));
    const typedFbWheels = fbWheels.filter((item) => !existingIds.has(String(item._id))).map((item) => ({ ...item, _docType: "wheel", content: item.description, _feedStage: "cat" }));
    const mergedFallback = includePosts && includeWheels
      ? interleavePostsAndWheels(typedFbPosts, typedFbWheels, needed, wheelQuota)
      : mergeByHotScore(typedFbPosts, typedFbWheels).slice(0, needed);
    items = [...items, ...mergedFallback];
  } else if (isCategoryStageCursor) {
    // In Stage 2 (already cascading category feed), mark all items with stage "cat"
    items = items.map((it) => ({ ...it, _feedStage: "cat" }));
  } else if (isCommunityStageCursor) {
    items = items.map((it) => ({ ...it, _feedStage: "community" }));
  }

  // Inject two high-quality Lists (~25% of an 8-item page) into mixed feeds.
  if (includeLists && !userId && !forYou) {
    try {
      // Fetch candidate IDs first to avoid loading full documents just to select Lists.
      const candidateIds = await UnifiedList.find(listMatch)
        .select({ _id: 1 })
        .sort(sortCriterion)
        .limit(60)
        .lean();

      const listStartIndex = currentListOffset * LISTS_PER_FEED_PAGE;
      const selectedListIds = candidateIds
        .slice(listStartIndex, listStartIndex + LISTS_PER_FEED_PAGE)
        .map((candidate) => candidate._id);

      if (selectedListIds.length > 0) {
        const selectedLists = await UnifiedList.find({ _id: { $in: selectedListIds } })
          .select({ name: 1, description: 1, userId: 1, communityId: 1, createdAt: 1, hotScore: 1, likeCount: 1, commentCount: 1, quoteCount: 1, shareCount: 1, ...FEED_LIST_PREVIEW_PROJECTION, slug: 1, format: 1, tierConfig: 1 })
          .lean();
        const listsById = new Map(
          selectedLists.map((list) => [String(list._id), list])
        );
        const listsToInject = selectedListIds
          .map((id) => listsById.get(String(id)))
          .filter(Boolean);

        const listPositions = [2, 5];
        for (const [index, selectedList] of listsToInject.entries()) {
          const list = {
            ...selectedList,
            _id: selectedList._id.toString(),
            _docType: "list",
            createdAt: selectedList.createdAt instanceof Date
              ? selectedList.createdAt.toISOString()
              : String(selectedList.createdAt),
          };

          // Avoid showing a selected List twice if the aggregator already included it.
          items = items.filter(
            (item) => !(item._docType === "list" && String(item._id) === list._id)
          );

          // Do not inject into an empty later page; this prevents an infinite cursor loop.
          if (items.length > 0 || currentListOffset === 0) {
            items.splice(Math.min(listPositions[index], items.length), 0, list);
          }
        }
      }
    } catch (e) {
      console.error("Error blending top list:", e);
    }
  }

  // Inject curated TopicPage spotlight cards only on Search feeds (so Global Home stays purely Posts · Lists · Wheels).
  if (includePosts && !userId && !externalId && !communityId && !forYou && searchQuery) {
    try {
      if (searchQuery) {
        if (searchTopicsMatched.length > currentListOffset && (items.length > 0 || currentListOffset === 0)) {
          const topicCard = formatTopicForFeed(searchTopicsMatched[currentListOffset]);
          items = items.filter(
            (item) => !(item._docType === "topic" && String(item._id) === String(topicCard._id))
          );
          // For search Top feed, place the primary matching topic right near the top on page 1
          const insertAt = currentListOffset === 0 ? 0 : Math.min(4, items.length);
          items.splice(insertAt, 0, topicCard);
        }
      } else {
        const topicCard = await pickTopicForFeedPage({
          type: effectiveType,
          pageOffset: currentListOffset,
          tag,
        });

        if (topicCard && items.length >= 4) {
          items = items.filter(
            (item) => !(item._docType === "topic" && String(item._id) === String(topicCard._id))
          );
          // Insert around slot 6 (after ~5 posts/wheels)
          items.splice(Math.min(6, items.length), 0, topicCard);
        }
      }
    } catch (e) {
      console.error("Error blending topic card:", e);
    }
  }

  // Backfill authors, active communities, and live quoted-post availability with a single batched lookup
  const postUserIds = [...new Set(items.filter(r => (r._docType === "post" || r._docType === "list" || r._docType === "wheel") && r.userId && (!r.authorName || !r.authorHandle)).map(r => String(r.userId)))];
  const creatorEmails = [...new Set(items.filter(r => r._docType === "wheel" && r.authorName && (r.authorName.includes("@") || !r.authorHandle)).map(r => r.authorName))];
  const itemCommunityIds = [...new Set(items.filter(r => r.communityId).map(r => String(r.communityId)))];
  const quotedPostIds = [
    ...new Set(
      items
        .filter((r) => r._docType === "post" && r.quotedPost?.postId)
        .map((r) => String(r.quotedPost.postId))
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
    ),
  ];
  const referencedListIds = [
    ...new Set(
      items
        .filter((r) => r._docType === "post")
        .flatMap((r) => [
          ...(r.contentRef?.type === "list" ? [r.contentRef.externalId || r.contentRef.id] : []),
          ...(Array.isArray(r.entities)
            ? r.entities.filter((e) => e?.type === "list").map((e) => e.externalId || e.id)
            : []),
        ])
        .map((id) => String(id || ""))
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
    ),
  ];

  const [users, creatorsByEmail, communities, liveQuotedPosts, liveLists] = await Promise.all([
    postUserIds.length ? User.find({ _id: { $in: postUserIds } }).select("name username").lean() : [],
    creatorEmails.length ? User.find({ email: { $in: creatorEmails } }).select("email name username").lean() : [],
    itemCommunityIds.length ? Community.find({ _id: { $in: itemCommunityIds }, status: "active" }).select("name slug").lean() : [],
    quotedPostIds.length
      ? Post.find({
          _id: { $in: quotedPostIds },
          isDeleted: { $ne: true },
          shadowBanned: { $ne: true },
          isPublic: { $ne: false },
        })
          .select("_id")
          .lean()
      : [],
    referencedListIds.length
      ? UnifiedList.find({
          _id: { $in: referencedListIds },
          isDeleted: { $ne: true },
          isPublic: { $ne: false },
        })
          .select("_id")
          .lean()
      : [],
  ]);

  const liveQuotedIds = new Set(liveQuotedPosts.map((p) => String(p._id)));
  const liveListIds = new Set(liveLists.map((l) => String(l._id)));

  return mapFeedResults(items, users, creatorsByEmail, communities, liveQuotedIds, liveListIds);
}

/**
 * Safe wrapper around getFeedItems that degrades to an empty array on error.
 * Use in server page components and Suspense-bound async components so a feed
 * query failure does not crash the entire route.
 */
export async function getFeedItemsSafe(opts) {
  try {
    return await getFeedItems(opts);
  } catch (err) {
    console.error("[getFeedItemsSafe] feed fetch failed:", err);
    return [];
  }
}