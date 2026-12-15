import { connectMongoDB } from "@/lib/mongodb";
import Post from "@/models/post";
import Wheel from "@/models/wheel";
import { enrichWheelFeedRows } from "@/lib/wheelFeedData";
import User from "@/models/user";
import UnifiedList from "@/models/unifiedlist";
import TopicPage from "@/models/topicpage";
import Community from "@/models/community";
import CommunitySubject from "@/models/communitySubject";
import { resolveCommunityFeedScope } from "@/lib/communityFeedScope";
import { runTopicRegexSearch } from "@/lib/search/topicSearch";
import { runFeedAtlasSearch } from "@/lib/search/feedSearch";
import { LIST_SHELF_PREVIEW_LIMIT } from "@/lib/feedConstants";
import {
  encodeCursor,
  decodeCursor,
  buildKeysetFilter,
  calculateNextCursor,
} from "@/lib/feedCursor";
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
      ...(r._feedStageLabel ? { _feedStageLabel: r._feedStageLabel } : {}),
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
        wheelType: r.wheelType || "basic",
        optionCount: r.optionCount ?? 0,
        imageOptionCount: r.imageOptionCount ?? 0,
        previewMode: r.previewMode || "text",
        previewOptions: Array.isArray(r.previewOptions) ? r.previewOptions : [],
        spinCount: r.spinCount ?? 0,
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
 * Collation: Industrial 60% Posts / 25% Lists / 15% Wheels mix on Home Feed.
 * Automatically backfills thin/exhausted buckets in priority order (posts -> lists -> wheels).
 */
const FEED_MIX_PATTERN = [
  "post", "post", "list", "post", "post", "list", "post", "wheel",
  "post", "post", "list", "post", "wheel", "post", "list", "post",
  "post", "list", "post", "post", "list", "post", "wheel", "post",
  "post", "post", "list", "post", "post", "wheel", "list", "post",
  "post", "post", "list", "wheel", "post", "list", "wheel", "post",
];

function interleaveGlobalFeed(posts, lists, wheels, limit) {
  const result = [];
  let p = 0, l = 0, w = 0;
  const target = Math.min(limit, posts.length + lists.length + wheels.length);

  while (result.length < target && (p < posts.length || l < lists.length || w < wheels.length)) {
    const preferred = FEED_MIX_PATTERN[result.length % FEED_MIX_PATTERN.length];
    const fallback =
      preferred === "post"
        ? ["post", "list", "wheel"]
        : preferred === "list"
          ? ["list", "post", "wheel"]
          : ["wheel", "post", "list"];

    const chosen = fallback.find((type) =>
      type === "post" ? p < posts.length :
      type === "list" ? l < lists.length :
      w < wheels.length
    );

    if (chosen === "post") result.push(posts[p++]);
    else if (chosen === "list") result.push(lists[l++]);
    else if (chosen === "wheel") result.push(wheels[w++]);
    else break;
  }
  return result;
}

/**
 * Collation: Pure hotScore descending for filtered feeds (/c/[slug], /topic/[slug], tags, search).
 * Strict tie-breaker on _id ensures deterministic pagination.
 */
function mergePureHotScore(posts, lists, wheels, limit, useCreatedAt = false) {
  const combined = [...posts, ...lists, ...wheels];
  const compare = (a, b) => {
    const aScore = useCreatedAt
      ? new Date(a.createdAt || 0).getTime()
      : (typeof a.hotScore === "number" && !Number.isNaN(a.hotScore) ? a.hotScore : Math.floor(new Date(a.createdAt || Date.now()).getTime() / 1000));
    const bScore = useCreatedAt
      ? new Date(b.createdAt || 0).getTime()
      : (typeof b.hotScore === "number" && !Number.isNaN(b.hotScore) ? b.hotScore : Math.floor(new Date(b.createdAt || Date.now()).getTime() / 1000));
    if (aScore !== bScore) return bScore - aScore;
    const idA = String(a._id || a.id);
    const idB = String(b._id || b.id);
    return idA > idB ? -1 : idA < idB ? 1 : 0;
  };
  return combined.sort(compare).slice(0, limit);
}

/**
 * Split index-covered query for UnifiedList on Topic Pages.
 * Avoids MongoDB falling back to in-memory SORT when combining $or with compound keyset sort.
 */
async function fetchTopicListsSplit({
  topicPageId,
  effectiveType,
  idMatcher,
  keysetFilter,
  sortCriterion,
  limit,
}) {
  const baseFilter = {
    isDeleted: false,
    isPublic: true,
    isSystem: { $ne: true },
    systemKey: { $exists: false },
    isDiscoverable: true,
  };
  if (keysetFilter) {
    Object.assign(baseFilter, keysetFilter);
  }

  const bySubjectPromise = UnifiedList.find({
    ...baseFilter,
    topicPageId,
  })
    .sort(sortCriterion)
    .limit(limit + 1)
    .select({ name: 1, description: 1, userId: 1, communityId: 1, createdAt: 1, hotScore: 1, likeCount: 1, commentCount: 1, quoteCount: 1, shareCount: 1, ...FEED_LIST_PREVIEW_PROJECTION, slug: 1, isPublic: 1, format: 1, tierConfig: 1 })
    .lean();

  const itemMatch = {
    type: "entity",
    entityId: idMatcher,
  };
  if (effectiveType) {
    itemMatch.entityType = effectiveType;
  }
  const byItemFilter = {
    ...baseFilter,
    items: { $elemMatch: itemMatch },
  };
  const byItemPromise = UnifiedList.find(byItemFilter)
    .sort(sortCriterion)
    .limit(limit + 1)
    .select({ name: 1, description: 1, userId: 1, communityId: 1, createdAt: 1, hotScore: 1, likeCount: 1, commentCount: 1, quoteCount: 1, shareCount: 1, ...FEED_LIST_PREVIEW_PROJECTION, slug: 1, isPublic: 1, format: 1, tierConfig: 1 })
    .lean();

  const [bySubject, byItem] = await Promise.all([bySubjectPromise, byItemPromise]);
  const map = new Map();
  for (const doc of [...(bySubject || []), ...(byItem || [])]) {
    map.set(String(doc._id), doc);
  }

  return Array.from(map.values()).sort((a, b) => {
    const aScore = Number(a.hotScore) || 0;
    const bScore = Number(b.hotScore) || 0;
    if (aScore !== bScore) return bScore - aScore;
    return String(a._id) > String(b._id) ? -1 : 1;
  });
}

function decodeFeedCursor(cursor) {
  const decoded = decodeCursor(cursor);
  if (!decoded || Object.keys(decoded).length === 0) return null;
  return decoded;
}

function buildCursorMatch(cursor, useCreatedAt = false) {
  const decoded = decodeCursor(cursor);
  if (!decoded || Object.keys(decoded).length === 0) return null;
  const targetVal = decoded.p || decoded.l || decoded.w;
  return buildKeysetFilter(targetVal, null, useCreatedAt);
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

function addDiscoverabilityFilter(match) {
  match.isDiscoverable = true;
}

async function getScalarTopicPageFeedItems({ topicPageId, docType, sort, cursor, limit }) {
  const topicPage = await TopicPage.findById(topicPageId).select("_id type relatedId").lean();
  if (!topicPage) return [];

  const relatedId = String(topicPage.relatedId);
  const numericRelatedId = Number(relatedId);
  const relatedIdMatcher = Number.isNaN(numericRelatedId)
    ? relatedId
    : { $in: [relatedId, numericRelatedId] };
  const listItemReference = {
    items: {
      $elemMatch: {
        type: "entity",
        entityType: topicPage.type,
        entityId: relatedIdMatcher,
      },
    },
  };
  const useCreatedAtSort = sort === "recent";
  const sortCriterion = useCreatedAtSort
    ? { createdAt: -1, _id: -1 }
    : { hotScore: -1, _id: -1 };

  const decodedCursor = decodeCursor(cursor);
  const isCommunityStage = decodedCursor?.st === "comm";
  const postKeyset = buildKeysetFilter(decodedCursor.p, null, useCreatedAtSort);
  const wheelKeyset = buildKeysetFilter(decodedCursor.w, null, useCreatedAtSort);
  const listKeyset = buildKeysetFilter(decodedCursor.l, null, useCreatedAtSort);

  const requestedTypes = String(docType || "post,wheel,list").split(",");
  const includePosts = requestedTypes.includes("post");
  const includeWheels = requestedTypes.includes("wheel");
  const includeLists = requestedTypes.includes("list");

  const postMatch = {
    isDeleted: false,
    isPublic: true,
    shadowBanned: false,
  };
  const wheelMatch = {
    isDeleted: false,
    isPublic: true,
  };
  const listMatch = {
    isSystem: { $ne: true },
    systemKey: { $exists: false },
    isDeleted: false,
    isPublic: true,
  };
  addDiscoverabilityFilter(postMatch);
  addDiscoverabilityFilter(wheelMatch);
  addDiscoverabilityFilter(listMatch);

  const primaryLink = await CommunitySubject.findOne({
    topicPageId: topicPage._id,
    isPrimary: true,
  })
    .select("communityId")
    .lean();
  const primaryCommunity = primaryLink
    ? await Community.findOne({ _id: primaryLink.communityId, status: "active" })
        .select("_id name")
        .lean()
    : null;

  let communityName = null;
  if (isCommunityStage) {
    if (!primaryCommunity) {
      const empty = [];
      empty.nextCursor = null;
      empty.hasMore = false;
      return empty;
    }
    communityName = primaryCommunity.name;
    appendAndClause(postMatch, { communityId: primaryCommunity._id });
    appendAndClause(wheelMatch, { communityId: primaryCommunity._id });
    appendAndClause(listMatch, { communityId: primaryCommunity._id });

    appendAndClause(postMatch, { topicPageId: { $ne: topicPage._id } });
    appendAndClause(wheelMatch, { topicPageId: { $ne: topicPage._id } });
    appendAndClause(listMatch, {
      $and: [
        { topicPageId: { $ne: topicPage._id } },
        { $nor: [{ items: listItemReference.items }] },
      ],
    });
  } else {
    appendAndClause(postMatch, { topicPageId: topicPage._id });
    appendAndClause(wheelMatch, { topicPageId: topicPage._id });
    appendAndClause(listMatch, {
      $or: [
        { topicPageId: topicPage._id },
        listItemReference,
      ],
    });
  }

  const fetchPosts = includePosts && decodedCursor.p !== "END" && postKeyset !== null
    ? Post.find({ ...postMatch, ...postKeyset })
        .sort(sortCriterion)
        .limit(limit + 1)
        .select("_id userId communityId content hasTruncation image imageVariants images tags contentRef entities hasPoll pollOptions likeCount commentCount quoteCount shareCount createdAt hotScore authorName authorHandle authorImage ogMeta quotedPost quotedContent isPublic sourceUrl expiresAt")
        .lean()
    : Promise.resolve([]);

  const fetchWheels = includeWheels && decodedCursor.w !== "END" && wheelKeyset !== null
    ? Wheel.find({ ...wheelMatch, ...wheelKeyset })
        .sort(sortCriterion)
        .limit(limit + 1)
        .select("_id communityId title description content createdBy authorName authorHandle authorProfileImage createdAt hotScore wheelPreview tags likeCount commentCount quoteCount shareCount isPublic slug")
        .lean()
    : Promise.resolve([]);

  const fetchLists = includeLists && decodedCursor.l !== "END" && listKeyset !== null
    ? (!isCommunityStage
        ? fetchTopicListsSplit({
            topicPageId: topicPage._id,
            effectiveType: topicPage.type,
            idMatcher: relatedIdMatcher,
            keysetFilter: listKeyset,
            sortCriterion,
            limit,
          })
        : UnifiedList.find({ ...listMatch, ...listKeyset })
            .sort(sortCriterion)
            .limit(limit + 1)
            .select({ name: 1, description: 1, userId: 1, communityId: 1, createdAt: 1, hotScore: 1, likeCount: 1, commentCount: 1, quoteCount: 1, shareCount: 1, ...FEED_LIST_PREVIEW_PROJECTION, slug: 1, isPublic: 1, format: 1, tierConfig: 1 })
            .lean())
    : Promise.resolve([]);

  const [postRows, wheelRows, listRows] = await Promise.all([fetchPosts, fetchWheels, fetchLists]);

  const hasMorePosts = (postRows || []).length > limit;
  const hasMoreWheels = (wheelRows || []).length > limit;
  const hasMoreLists = (listRows || []).length > limit;

  const typedPosts = (postRows || []).slice(0, limit).map((d) => ({
    ...d,
    _docType: "post",
    ...(isCommunityStage ? { _feedStage: "community", _feedStageLabel: communityName } : {}),
  }));
  const wheelFeedRows = await enrichWheelFeedRows((wheelRows || []).slice(0, limit));
  const typedWheels = wheelFeedRows.map((d) => ({
    ...d,
    content: d.description,
    _docType: "wheel",
    ...(isCommunityStage ? { _feedStage: "community", _feedStageLabel: communityName } : {}),
  }));
  const typedLists = (listRows || []).slice(0, limit).map((d) => ({
    ...d,
    _docType: "list",
    ...(isCommunityStage ? { _feedStage: "community", _feedStageLabel: communityName } : {}),
  }));

  const items = mergePureHotScore(typedPosts, typedLists, typedWheels, limit, useCreatedAtSort);

  const nextCursor = calculateNextCursor({
    incomingCursor: decodedCursor,
    buckets: {
      posts: includePosts ? { docs: typedPosts, hasMore: hasMorePosts } : null,
      lists: includeLists ? { docs: typedLists, hasMore: hasMoreLists } : null,
      wheels: includeWheels ? { docs: typedWheels, hasMore: hasMoreWheels } : null,
    },
    sentItems: items,
    currentStage: isCommunityStage ? "comm" : null,
    canCascadeToCommunity: Boolean(!isCommunityStage && primaryCommunity),
  });

  const postUserIds = [...new Set(items.filter(r => (r._docType === "post" || r._docType === "list" || r._docType === "wheel") && r.userId && (!r.authorName || !r.authorHandle)).map(r => String(r.userId)))];
  const creatorEmails = [...new Set(items.filter(r => r._docType === "wheel" && r.authorName && (r.authorName.includes("@") || !r.authorHandle)).map(r => r.authorName))];
  const itemCommunityIds = [...new Set(items.filter(r => r.communityId).map(r => String(r.communityId)))];
  const [users, creatorsByEmail, communities] = await Promise.all([
    postUserIds.length ? User.find({ _id: { $in: postUserIds } }).select("name username").lean() : [],
    creatorEmails.length ? User.find({ email: { $in: creatorEmails } }).select("email name username").lean() : [],
    itemCommunityIds.length ? Community.find({ _id: { $in: itemCommunityIds }, status: "active" }).select("name slug").lean() : [],
  ]);

  const mapped = await mapFeedResults(items, users, creatorsByEmail, communities);
  mapped.nextCursor = nextCursor;
  mapped.hasMore = Boolean(nextCursor);
  return mapped;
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
  topicPageId = null,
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
  if (
    topicPageId &&
    mongoose.Types.ObjectId.isValid(String(topicPageId)) &&
    requestedDocType !== "topic" &&
    !communityId &&
    !userId &&
    !tag &&
    !searchQuery &&
    !forYou
  ) {
    return getScalarTopicPageFeedItems({
      topicPageId: String(topicPageId),
      docType: requestedDocType,
      sort,
      cursor,
      limit: safeLimit,
    });
  }
  const postMatch = { isDeleted: false };
  const wheelMatch = { isDeleted: false };
  const listMatch = {
    isSystem: { $ne: true },
    systemKey: { $exists: false },
    isDeleted: false,
  }; // Strictly exclude system lists (e.g. "Saved", "SYS_SAVED", "My Library") from feed and search results

  const hasFollowTargets = followedUserIds.length > 0 || followedCommunityIds.length > 0;

  // For Global Feed Discovery: High-quality filtering (Entities only, min items)
  const isGlobalFeed = !communityId && !userId && !tag && !effectiveType && !externalId && !searchQuery;

  if (!showPrivate || communityId) {
    postMatch.isPublic = true;
    postMatch.shadowBanned = false;
    wheelMatch.isPublic = true;
    listMatch.isPublic = true; // strictly public on discovery feeds and community hubs

    // Keep legacy documents visible using the previous read-time thresholds until backfill.
    if (!userId && !searchQuery) {
      addDiscoverabilityFilter(postMatch);
      addDiscoverabilityFilter(wheelMatch);
      addDiscoverabilityFilter(listMatch);
    }

    if (isGlobalFeed) {
      // Additional global-only filters can go here if needed in the future
    }
  }
  
  const useCreatedAtSort = Boolean(userId) || sort === "recent";
  const sortCriterion = useCreatedAtSort
    ? { createdAt: -1, _id: -1 }
    : { hotScore: -1, _id: -1 };

  let resolvedTopicPage = null;
  if (topicPageId && mongoose.Types.ObjectId.isValid(String(topicPageId))) {
    resolvedTopicPage = await TopicPage.findById(topicPageId).select("_id type relatedId").lean();
  } else if (effectiveType && externalId && !userId && !tag) {
    const numericId = Number(externalId);
    const idMatcher = Number.isNaN(numericId)
      ? String(externalId)
      : { $in: [String(externalId), numericId] };
    resolvedTopicPage = await TopicPage.findOne({
      type: effectiveType,
      relatedId: idMatcher,
    }).select("_id type relatedId").lean();
  }
  const isScalarTopicFeed = Boolean(resolvedTopicPage);
  const scalarTopicPageId = resolvedTopicPage?._id || null;
  const decodedCursor = decodeCursor(cursor);
  const atlasSearchTokens = decodedCursor.s || {};
  const currentListOffset = decodedCursor?.listOffset || 0;
  const isCommunityStageCursor = decodedCursor?.st === "comm" || decodedCursor?.stage === "comm";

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
  const primaryCommunityLink = scalarTopicPageId
    ? await CommunitySubject.findOne({ topicPageId: scalarTopicPageId, isPrimary: true })
        .populate({ path: "communityId", select: "_id name status" })
        .lean()
    : null;
  const primaryCommunity = primaryCommunityLink?.communityId?.status === "active"
    ? primaryCommunityLink.communityId
    : null;
  if (userId) {
    const uid = mongoose.Types.ObjectId.isValid(userId) ? new mongoose.Types.ObjectId(userId) : userId;
    postMatch.userId = uid;
    wheelMatch.userId = uid;
    listMatch.userId = uid;
  } else if (isCommunityStageCursor && primaryCommunity) {
    appendAndClause(postMatch, { communityId: primaryCommunity._id });
    appendAndClause(wheelMatch, { communityId: primaryCommunity._id });
    appendAndClause(listMatch, { communityId: primaryCommunity._id });
    if (scalarTopicPageId) {
      appendAndClause(postMatch, { topicPageId: { $ne: scalarTopicPageId } });
      appendAndClause(wheelMatch, { topicPageId: { $ne: scalarTopicPageId } });
      appendAndClause(listMatch, {
        $and: [
          { topicPageId: { $ne: scalarTopicPageId } },
        ],
      });
      if (resolvedTopicPage?.relatedId != null) {
        const relatedId = String(resolvedTopicPage.relatedId);
        const numericId = Number(relatedId);
        const itemIdMatcher = Number.isNaN(numericId)
          ? relatedId
          : { $in: [relatedId, numericId] };
        appendAndClause(listMatch, {
          $nor: [{
            items: {
              $elemMatch: {
                entityType: resolvedTopicPage.type,
                entityId: itemIdMatcher,
              },
            },
          }],
        });
      }
    }
  } else if (isScalarTopicFeed) {
    const scalarTopicObjectId = new mongoose.Types.ObjectId(String(scalarTopicPageId));
    const listItemReference = {
      items: {
        $elemMatch: { entityType: effectiveType, entityId: idMatcher },
      },
    };
    appendAndClause(postMatch, { topicPageId: scalarTopicObjectId });
    appendAndClause(wheelMatch, { topicPageId: scalarTopicObjectId });
    appendAndClause(listMatch, {
      $or: [
        { topicPageId: scalarTopicObjectId },
        listItemReference,
      ],
    });
  } else {
    if (effectiveType && !externalId) {
      // Category hub feed (e.g. /movie, /anime, /game, /character)
      // Match content referencing this category OR tagged with this category/aliases
      const matchedTags = categoryTagAliases[effectiveType] || [effectiveType];

      // Category browsing remains text/tag-based until scalar category routing exists.
      postMatch.tags = { $in: matchedTags };
      wheelMatch.tags = { $in: matchedTags };
      listMatch["items.entityType"] = effectiveType;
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
  let searchRegexFallback = null;
  if (searchQuery) {
    const qRegex = buildSearchRegex(searchQuery);
    const qTags = extractSearchTags(searchQuery);

    const topicSearchFilter = {};
    if (effectiveType) {
      topicSearchFilter.type = effectiveType;
    }

    // ── DEDICATED TOPIC FEED ──────────────────────────────────────────────
    // /search/[q]?type=topics requests a paginated stream of TopicPage cards.
    if (requestedDocType === "topic") {
      let topicDocs;
      let topicAtlasActive = true;
      searchRegexFallback = { qRegex, qTags };
      const fetchTopicRegexFallback = async () => {
        const topicCursorMatch = buildCursorMatch(cursor, true);
        const fallbackFilter = {
          $and: [
            topicSearchFilter,
            {
              $or: [
                { "title.default": qRegex },
                { "title.english": qRegex },
                { "title.romaji": qRegex },
                { "title.localized": qRegex },
                { "title.original": qRegex },
                { slug: qRegex },
                ...(qTags.length > 0 ? [{ tags: { $in: qTags } }] : []),
              ],
            },
            ...(topicCursorMatch ? [topicCursorMatch] : []),
          ],
        };
        return TopicPage.find(fallbackFilter)
          .sort({ createdAt: -1, _id: -1 })
          .limit(safeLimit + 1)
          .select("_id type relatedId slug title cover description details tags rating worthIt wheels createdAt")
          .lean();
      };

      try {
        topicDocs = await runFeedAtlasSearch(
          TopicPage,
          searchQuery,
          "topic",
          topicSearchFilter,
          decodedCursor.s?.t,
          safeLimit + 1,
          { type: 1, relatedId: 1, slug: 1, title: 1, cover: 1, description: 1, details: 1, tags: 1, rating: 1, worthIt: 1, wheels: 1, createdAt: 1 }
        );
        if (topicDocs.length === 0) {
          topicAtlasActive = false;
          topicDocs = await fetchTopicRegexFallback();
        }
      } catch (error) {
        topicAtlasActive = false;
        console.warn("Atlas topic search unavailable; using regex fallback:", error?.message || error);
        topicDocs = await fetchTopicRegexFallback();
      }

      const selectedTopics = (topicDocs || []).slice(0, safeLimit);
      const typedTopics = selectedTopics.map((doc) => ({
        ...formatTopicForFeed(doc),
        _docType: "topic",
        _searchSequenceToken: doc._searchSequenceToken,
      }));
      let nextCursor = null;
      if (topicDocs.length > safeLimit && typedTopics.length) {
        if (topicAtlasActive) {
          nextCursor = encodeCursor({ s: { t: typedTopics[typedTopics.length - 1]._searchSequenceToken } });
        } else {
          const last = typedTopics[typedTopics.length - 1];
          nextCursor = `${last.createdAt || new Date().toISOString()}|${last._id}`;
        }
      }
      typedTopics.nextCursor = nextCursor;
      typedTopics.hasMore = Boolean(nextCursor);
      return typedTopics;
    }

    searchRegexFallback = { qRegex, qTags };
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
    return typedTopics;
  }

  if (searchQuery) {
    appendAndClause(postMatch, {
      $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
    });
  }

  const includePosts = !requestedDocType || requestedDocType.includes("post");
  const includeWheels = !requestedDocType || requestedDocType.includes("wheel");
  const includeLists = !requestedDocType || requestedDocType.includes("list");

  // Keyset filters for each bucket
  const DISCOVERY_FLOOR_DAYS = 90;
  const minScoreEpoch = isGlobalFeed ? Math.floor((Date.now() - DISCOVERY_FLOOR_DAYS * 86400000) / 1000) : null;

  const postKeyset = buildKeysetFilter(decodedCursor.p, null, useCreatedAtSort);
  const wheelKeyset = buildKeysetFilter(decodedCursor.w, minScoreEpoch, useCreatedAtSort);
  const listKeyset = buildKeysetFilter(decodedCursor.l, minScoreEpoch, useCreatedAtSort);

  // Home feed 60/25/15 target quotas + spillover buffers
  const targetPosts = isGlobalFeed ? Math.max(1, Math.round(safeLimit * 0.6)) : safeLimit;
  const targetLists = isGlobalFeed ? Math.max(1, Math.round(safeLimit * 0.25)) : safeLimit;
  const targetWheels = isGlobalFeed ? Math.max(1, safeLimit - targetPosts - targetLists) : safeLimit;

  const postFetchLimit = isGlobalFeed ? targetPosts + 5 : safeLimit;
  const listFetchLimit = isGlobalFeed ? targetLists + 3 : safeLimit;
  const wheelFetchLimit = isGlobalFeed ? targetWheels + 2 : safeLimit;

  let postRows = [];
  let wheelRows = [];
  let listRows = [];
  let atlasSearchActive = false;

  if (searchQuery) {
    const searchTokens = atlasSearchTokens;
    const postProjection = {
      userId: 1, communityId: 1, content: 1, hasTruncation: 1, image: 1,
      imageVariants: 1, images: 1, tags: 1, contentRef: 1, entities: 1,
      hasPoll: 1, pollOptions: 1, likeCount: 1, commentCount: 1, quoteCount: 1,
      shareCount: 1, createdAt: 1, hotScore: 1, authorName: 1, authorHandle: 1,
      authorImage: 1, ogMeta: 1, quotedPost: 1, quotedContent: 1, isPublic: 1,
      sourceUrl: 1, expiresAt: 1,
    };
    const wheelProjection = {
      communityId: 1, title: 1, description: 1, content: 1, createdBy: 1,
      authorName: 1, authorHandle: 1, authorProfileImage: 1, createdAt: 1,
      hotScore: 1, wheelPreview: 1, tags: 1, likeCount: 1, commentCount: 1,
      quoteCount: 1, shareCount: 1, isPublic: 1, slug: 1,
    };
    const listProjection = {
      name: 1, description: 1, userId: 1, communityId: 1, createdAt: 1,
      hotScore: 1, likeCount: 1, commentCount: 1, quoteCount: 1, shareCount: 1,
      ...FEED_LIST_PREVIEW_PROJECTION, slug: 1, isPublic: 1, format: 1,
      tierConfig: 1, tags: 1,
    };

    try {
      [postRows, wheelRows, listRows] = await Promise.all([
        includePosts && searchTokens.p !== "END"
          ? runFeedAtlasSearch(Post, searchQuery, "post", postMatch, searchTokens.p, safeLimit + 1, postProjection, sort === "recent")
          : [],
        includeWheels && searchTokens.w !== "END"
          ? runFeedAtlasSearch(Wheel, searchQuery, "wheel", wheelMatch, searchTokens.w, safeLimit + 1, wheelProjection, sort === "recent")
          : [],
        includeLists && searchTokens.l !== "END"
          ? runFeedAtlasSearch(UnifiedList, searchQuery, "list", listMatch, searchTokens.l, safeLimit + 1, listProjection, sort === "recent")
          : [],
      ]);
      atlasSearchActive = true;
    } catch (error) {
      console.warn("Atlas feed search unavailable; using regex fallback:", error?.message || error);
      const { qRegex, qTags } = searchRegexFallback || {};
      const postFallback = {
        $or: [
          { content: qRegex },
          { "contentRef.title": qRegex },
          { "entities.title": qRegex },
          { "pollOptions.text": qRegex },
          ...(qTags?.length ? [{ tags: { $in: qTags } }] : []),
        ],
      };
      const wheelFallback = {
        $or: [
          { title: qRegex },
          { description: qRegex },
          { "data.text": qRegex },
          { "data.option": qRegex },
          { "data.label": qRegex },
          ...(qTags?.length ? [{ tags: { $in: qTags } }] : []),
        ],
      };
      const listFallback = {
        $or: [
          { name: qRegex },
          { description: qRegex },
          { "items.name": qRegex },
          { "items.word": qRegex },
          ...(qTags?.length ? [{ tags: { $in: qTags } }] : []),
        ],
      };
      const withFallback = (...filters) => ({
        $and: filters.filter((filter) => filter && Object.keys(filter).length > 0),
      });

      [postRows, wheelRows, listRows] = await Promise.all([
        includePosts && postKeyset !== null
          ? Post.find(withFallback(postMatch, postKeyset, postFallback))
              .sort(sortCriterion).limit(postFetchLimit + 1)
              .select("_id userId communityId content hasTruncation image imageVariants images tags contentRef entities hasPoll pollOptions likeCount commentCount quoteCount shareCount createdAt hotScore authorName authorHandle authorImage ogMeta quotedPost quotedContent isPublic sourceUrl expiresAt").lean()
          : [],
        includeWheels && wheelKeyset !== null
          ? Wheel.find(withFallback(wheelMatch, wheelKeyset, wheelFallback))
              .sort(sortCriterion).limit(wheelFetchLimit + 1)
              .select("_id communityId title description content createdBy authorName authorHandle authorProfileImage createdAt hotScore wheelPreview tags likeCount commentCount quoteCount shareCount isPublic slug").lean()
          : [],
        includeLists && listKeyset !== null
          ? UnifiedList.find(withFallback(listMatch, listKeyset, listFallback))
              .sort(sortCriterion).limit(listFetchLimit + 1)
              .select({ name: 1, description: 1, userId: 1, communityId: 1, createdAt: 1, hotScore: 1, likeCount: 1, commentCount: 1, quoteCount: 1, shareCount: 1, ...FEED_LIST_PREVIEW_PROJECTION, slug: 1, isPublic: 1, format: 1, tierConfig: 1 })
              .lean()
          : [],
      ]);
    }
  } else {
    const fetchPosts = includePosts && decodedCursor.p !== "END" && postKeyset !== null
      ? Post.find({ ...postMatch, ...postKeyset })
          .sort(sortCriterion).limit(postFetchLimit + 1)
          .select("_id userId communityId content hasTruncation image imageVariants images tags contentRef entities hasPoll pollOptions likeCount commentCount quoteCount shareCount createdAt hotScore authorName authorHandle authorImage ogMeta quotedPost quotedContent isPublic sourceUrl expiresAt").lean()
      : Promise.resolve([]);
    const fetchWheels = includeWheels && decodedCursor.w !== "END" && wheelKeyset !== null
      ? Wheel.find({ ...wheelMatch, ...wheelKeyset })
          .sort(sortCriterion).limit(wheelFetchLimit + 1)
          .select("_id communityId title description content createdBy authorName authorHandle authorProfileImage createdAt hotScore wheelPreview tags likeCount commentCount quoteCount shareCount isPublic slug").lean()
      : Promise.resolve([]);
    const fetchLists = includeLists && decodedCursor.l !== "END" && listKeyset !== null
      ? (isCommunityStageCursor
          ? UnifiedList.find({ ...listMatch, ...listKeyset })
              .sort(sortCriterion).limit(listFetchLimit + 1)
              .select({ name: 1, description: 1, userId: 1, communityId: 1, createdAt: 1, hotScore: 1, likeCount: 1, commentCount: 1, quoteCount: 1, shareCount: 1, ...FEED_LIST_PREVIEW_PROJECTION, slug: 1, isPublic: 1, format: 1, tierConfig: 1 }).lean()
          : isScalarTopicFeed
            ? fetchTopicListsSplit({ topicPageId: new mongoose.Types.ObjectId(String(scalarTopicPageId)), effectiveType, idMatcher, keysetFilter: listKeyset, sortCriterion, limit: listFetchLimit })
            : UnifiedList.find({ ...listMatch, ...listKeyset })
                .sort(sortCriterion).limit(listFetchLimit + 1)
                .select({ name: 1, description: 1, userId: 1, communityId: 1, createdAt: 1, hotScore: 1, likeCount: 1, commentCount: 1, quoteCount: 1, shareCount: 1, ...FEED_LIST_PREVIEW_PROJECTION, slug: 1, isPublic: 1, format: 1, tierConfig: 1 }).lean())
      : Promise.resolve([]);
    [postRows, wheelRows, listRows] = await Promise.all([fetchPosts, fetchWheels, fetchLists]);
  }

  const hasMorePosts = (postRows || []).length > postFetchLimit;
  const hasMoreWheels = (wheelRows || []).length > wheelFetchLimit;
  const hasMoreLists = (listRows || []).length > listFetchLimit;

  const typedPosts = (postRows || []).slice(0, postFetchLimit).map((r) => ({ ...r, _docType: "post" }));
  const wheelFeedRows = await enrichWheelFeedRows(
    (wheelRows || []).slice(0, wheelFetchLimit)
  );
  const typedWheels = wheelFeedRows.map((r) => ({ ...r, _docType: "wheel", content: r.description }));
  const typedLists = (listRows || []).slice(0, listFetchLimit).map((r) => ({
    ...r,
    _id: String(r._id),
    _docType: "list",
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
  }));

  let items = [];
  if (atlasSearchActive) {
    items = [...typedPosts, ...typedWheels, ...typedLists]
      .sort((a, b) => {
        if (sort === "recent") {
          const dateDifference = new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
          if (dateDifference) return dateDifference;
        }
        const scoreDifference = (Number(b._searchScore) || 0) - (Number(a._searchScore) || 0);
        if (scoreDifference) return scoreDifference;
        const typeDifference = String(a._docType).localeCompare(String(b._docType));
        if (typeDifference) return typeDifference;
        return String(a._id).localeCompare(String(b._id));
      })
      .slice(0, safeLimit);
  } else if (sort === "recent") {
    items = [...typedPosts, ...typedWheels, ...typedLists]
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      .slice(0, safeLimit);
  } else if (isGlobalFeed && includePosts && includeLists && includeWheels) {
    items = interleaveGlobalFeed(typedPosts, typedLists, typedWheels, safeLimit);
  } else {
    items = mergePureHotScore(typedPosts, typedLists, typedWheels, safeLimit, useCreatedAtSort);
  }

  if (isCommunityStageCursor) {
    items = items.map((it) => ({
      ...it,
      _feedStage: "community",
      _feedStageLabel: primaryCommunity?.name || "the linked Community",
    }));
  }

  let nextCursor = calculateNextCursor({
    incomingCursor: decodedCursor,
    buckets: {
      posts: includePosts ? { docs: typedPosts, hasMore: hasMorePosts } : null,
      lists: includeLists ? { docs: typedLists, hasMore: hasMoreLists } : null,
      wheels: includeWheels ? { docs: typedWheels, hasMore: hasMoreWheels } : null,
    },
    sentItems: items,
    currentStage: isCommunityStageCursor ? "comm" : null,
    canCascadeToCommunity: Boolean(isScalarTopicFeed && primaryCommunity),
  });
  if (atlasSearchActive) {
    const searchState = {};
    const buckets = [
      { key: "p", type: "post", docs: postRows, enabled: includePosts },
      { key: "l", type: "list", docs: listRows, enabled: includeLists },
      { key: "w", type: "wheel", docs: wheelRows, enabled: includeWheels },
    ];

    for (const bucket of buckets) {
      if (!bucket.enabled || bucket.docs.length === 0) {
        searchState[bucket.key] = "END";
        continue;
      }

      const sent = items.filter((item) => item._docType === bucket.type);
      if (sent.length === bucket.docs.length && bucket.docs.length <= safeLimit) {
        searchState[bucket.key] = "END";
      } else if (sent.length > 0) {
        searchState[bucket.key] = sent[sent.length - 1]._searchSequenceToken;
      } else if (atlasSearchTokens[bucket.key]) {
        searchState[bucket.key] = atlasSearchTokens[bucket.key];
      }
    }

    nextCursor = Object.values(searchState).every((token) => token === "END")
      ? null
      : encodeCursor({ s: searchState });
  }
  let relatedTail = null;

  // On a Community's first page, EOF plus fewer than 15 direct items means
  // the Community is sparse. Attach a labeled TopicPage search tail without
  // an extra countDocuments call.
  if (
    communityId &&
    !cursor &&
    !nextCursor &&
    items.length < 15 &&
    !showPrivate
  ) {
    try {
      const community = await Community.findById(communityId)
        .select("_id name aliases")
        .lean();
      if (community) {
        const queries = [
          community.name,
          ...(Array.isArray(community.aliases) ? community.aliases : []),
        ]
          .map((value) => String(value || "").trim())
          .filter(Boolean);

        const seenTopicIds = new Set(
          items
            .filter((item) => item._docType === "topic")
            .map((item) => String(item._id || item.id))
        );
        const relatedTopics = [];

        for (const query of queries) {
          if (relatedTopics.length >= 6) break;
          const docs = await runTopicRegexSearch(TopicPage, query, 6);

          for (const doc of docs) {
            const topicId = String(doc._id || doc.id || "");
            if (!topicId || seenTopicIds.has(topicId)) continue;
            seenTopicIds.add(topicId);
            relatedTopics.push({
              ...formatTopicForFeed(doc),
              _feedStage: "related",
              _feedStageLabel: "Related across Spinpapa",
            });
            if (relatedTopics.length >= 6) break;
          }
        }

        if (relatedTopics.length > 0) {
          relatedTail = {
            label: "Related across Spinpapa",
            items: relatedTopics,
          };
        }
      }
    } catch (error) {
      console.warn("Sparse community related-search tail failed:", error?.message || error);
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
          isDeleted: false,
          isPublic: { $ne: false },
        })
          .select("_id")
          .lean()
      : [],
  ]);

  const liveQuotedIds = new Set(liveQuotedPosts.map((p) => String(p._id)));
  const liveListIds = new Set(liveLists.map((l) => String(l._id)));

  const mapped = await mapFeedResults(items, users, creatorsByEmail, communities, liveQuotedIds, liveListIds);
  mapped.nextCursor = nextCursor;
  mapped.hasMore = Boolean(nextCursor);
  if (relatedTail) mapped.relatedTail = relatedTail;
  return mapped;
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
    const empty = [];
    empty.nextCursor = null;
    empty.hasMore = false;
    return empty;
  }
}