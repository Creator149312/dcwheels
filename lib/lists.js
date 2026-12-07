import { cache } from "react";
import { unstable_cache } from "next/cache";
import mongoose from "mongoose";
import { connectMongoDB } from "@lib/mongodb";
import UnifiedList from "@models/unifiedlist";
import User from "@models/user";

/**
 * Projection used for the public "browse all lists" feed.
 *
 * Returns a lightweight shape for each list:
 *  - itemCount via $size (no need to ship the whole items array)
 *  - firstItem (only what the grid needs to render a cover)
 *
 * This replaces the pattern of shipping the full items[] (with embedded
 * base64 wordData) just so the client could compute `.length` and pick [0].
 */
const PUBLIC_LIST_PROJECTION = {
  name: 1,
  slug: 1,
  description: 1,
  createdAt: 1,
  updatedAt: 1,
  userId: 1,
  format: 1,
  itemCount: { $size: { $cond: [{ $isArray: "$items" }, "$items", []] } },
  previewItems: { $slice: [{ $cond: [{ $isArray: "$items" }, "$items", []] }, 3] },
  firstItem: {
    $let: {
      vars: { first: { $arrayElemAt: ["$items", 0] } },
      in: {
        type: "$$first.type",
        image: "$$first.image",
        wordData: "$$first.wordData",
        word: "$$first.word",
        name: "$$first.name",
      },
    },
  },
};

function formatPublicList(list) {
  return {
    id: list._id.toString(),
    name: list.name,
    slug: list.slug || "",
    description: list.description,
    createdAt: list.createdAt,
    updatedAt: list.updatedAt,
    userId: list.userId?.toString(),
    format: list.format || "standard",
    itemCount: list.itemCount ?? 0,
    previewItems: (list.previewItems || []).map((item) => ({
      type: item.type,
      image: item.image,
      wordData: typeof item.wordData === "string" && /^https?:\/\//i.test(item.wordData) ? item.wordData : "",
      word: item.word,
      name: item.name,
    })),
    // Keep the grid's existing `list.items[0]` access path working with a
    // single-element array. `items.length` callers should migrate to
    // `itemCount`, which is always authoritative.
    items: list.firstItem ? [{
      ...list.firstItem,
      wordData: typeof list.firstItem.wordData === "string" && /^https?:\/\//i.test(list.firstItem.wordData)
        ? list.firstItem.wordData : "",
    }] : [],
  };
}

/**
 * Decode a cursor string into { createdAt, _id } for cursor-based pagination.
 * Cursor format: "createdAtISO|_id"
 */
function decodeListCursor(cursor) {
  if (!cursor || typeof cursor !== "string" || !cursor.includes("|")) return null;
  const [cursorDate, cursorId] = cursor.split("|");
  if (!cursorDate || !cursorId || !mongoose.Types.ObjectId.isValid(cursorId)) return null;
  return { createdAt: new Date(cursorDate), _id: new mongoose.Types.ObjectId(cursorId) };
}

/**
 * Public paginated feed of lists using cursor-based pagination.
 * Excludes system lists (like "Saved") and private lists.
 * Only returns public, user-created custom lists.
 */
export const getPublicLists = cache(async ({ limit = 20, cursor = null } = {}) => {
  await connectMongoDB();

  const safeLimit = Math.max(1, Math.min(50, Number(limit)));
  const match = {
    isSystem: { $ne: true },
    isPublic: { $ne: false },
    isDeleted: { $ne: true },
    // Quality floor: require at least 4 items so 1-item/empty test lists don't pollute /lists
    "items.3": { $exists: true },
  };

  const decoded = decodeListCursor(cursor);
  if (decoded) {
    match.$or = [
      { createdAt: { $lt: decoded.createdAt } },
      { createdAt: decoded.createdAt, _id: { $lt: decoded._id } },
    ];
  }

  const lists = await UnifiedList.aggregate([
    { $match: match },
    { $sort: { createdAt: -1, _id: -1 } },
    { $limit: safeLimit + 1 },
    { $project: PUBLIC_LIST_PROJECTION },
  ]);

  const hasMore = lists.length > safeLimit;
  const pageLists = hasMore ? lists.slice(0, safeLimit) : lists;
  const posts = pageLists.map(formatPublicList);
  const last = pageLists[pageLists.length - 1];
  const nextCursor = hasMore && last
    ? `${last.createdAt.toISOString()}|${String(last._id)}`
    : null;

  return { lists: posts, nextCursor, hasMore };
});

/**
 * Single list by id — returns the full document (items included).
 * Used by both generateMetadata() and the page body; React.cache() ensures
 * only one DB round-trip per request.
 */
export const getListByIdOrSlug = cache(async (identifier) => {
  if (!identifier) return null;
  await connectMongoDB();

  let query;
  if (mongoose.Types.ObjectId.isValid(identifier)) {
    query = { $or: [{ _id: identifier }, { slug: identifier }] };
  } else {
    query = { slug: identifier.toLowerCase() };
  }

  const list = await UnifiedList.findOne(query).lean();
  
  if (!list || list.isDeleted) return null;

  // Resolve attribution live so renames/deletes of the source are reflected.
  let forkedFrom = null;
  const [owner, src, srcOwner] = await Promise.all([
    list.userId ? User.findById(list.userId).select("username").lean() : null,
    list.forkedFrom?.listId
      ? UnifiedList.findOne({ _id: list.forkedFrom.listId }).select("_id name slug isPublic isDeleted").lean()
      : null,
    list.forkedFrom?.userId
      ? User.findById(list.forkedFrom.userId).select("username name").lean()
      : null,
  ]);
  if (list.forkedFrom?.listId) {
    const srcVisible = src && !src.isDeleted && src.isPublic !== false;
    forkedFrom = {
      listId: srcVisible ? src._id.toString() : null,
      name: srcVisible ? src.name : null,
      slug: srcVisible ? src.slug || "" : null,
      username: srcOwner?.username || null,
      displayName: srcOwner?.name || null,
    };
  }

  return {
    id: list._id.toString(),
    name: list.name,
    slug: list.slug || "",
    userId: list.userId?.toString(),
    ownerUsername: owner?.username || null,
    description: list.description,
    tags: Array.isArray(list.tags) ? list.tags : [],
    isPublic: list.isPublic ?? true,
    isSystem: list.isSystem || false,
    systemKey: list.systemKey || null,
    indexed: list.indexed ?? false,
    likeCount: list.likeCount || 0,
    commentCount: list.commentCount || 0,
    shareCount: list.shareCount || 0,
    forkCount: list.forkCount || 0,
    forkedFrom,
    createdAt: list.createdAt,
    updatedAt: list.updatedAt,
    format: list.format || "standard",
    tierConfig: list.tierConfig?.length
      ? list.tierConfig
      : [
          { key: "S", label: "S", color: "#EF4444" },
          { key: "A", label: "A", color: "#F97316" },
          { key: "B", label: "B", color: "#EAB308" },
          { key: "C", label: "C", color: "#10B981" },
          { key: "D", label: "D", color: "#3B82F6" },
        ],
    items: (list.items || []).map((item) => ({
      _id: item._id?.toString(),
      type: item.type,
      word: item.word,
      wordData: item.wordData,
      entityType: item.entityType,
      entityId: item.entityId?.toString?.() ?? item.entityId,
      name: item.name,
      slug: item.slug,
      image: item.image,
      status: item.status ?? "want",
      tier: item.tier || null,
      rank: item.rank ?? null,
      addedAt: item.addedAt,
    })),
  };
});

/**
 * Single list by id — returns the full document (items included).
 * Retained for backwards compatibility.
 */
export const getListById = getListByIdOrSlug;

/**
 * Cross-request cached version of getListByIdOrSlug.
 * Tags the cache with the canonical `list-${canonicalId}` so that mutations
 * busting `list-${id}` always invalidate the cache regardless of whether the
 * page was requested by slug or by ID.
 */
export const getListByIdCached = (identifier) => {
  if (!identifier) return Promise.resolve(null);

  return unstable_cache(
    async () => {
      const list = await getListByIdOrSlug(identifier);
      return list;
    },
    [`list-detail-${identifier}`],
    {
      revalidate: 604800,
      tags: [`list-${identifier}`],
    }
  )();
};

/**
 * Fetches only the ID of the specific "Saved" system list for a given username.
 * Used for routing and cache-key resolution.
 */
export const getSavedListIdByUsername = cache(async (username) => {
  if (!username) return null;
  await connectMongoDB();
  
  const user = await User.findOne({ username: username.toLowerCase() }).select("_id").lean();
  if (!user) return null;

  // Lazy-create / auto-migrate "Saved" list if missing for this user
  const { ensureSavedListExists } = await import("./savedList.js");
  const savedList = await ensureSavedListExists(user._id);

  return savedList?._id?.toString() || null;
});

/**
 * Fetches the specific "Saved" system list for a given username.
 * Reuses getListByIdCached for efficient tag-based revalidation.
 */
export async function getSavedListCached(username) {
  const listId = await getSavedListIdByUsername(username);
  if (!listId) return null;
  
  return getListByIdCached(listId);
}
