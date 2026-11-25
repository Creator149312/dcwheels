import { connectMongoDB } from "@lib/mongodb";
import Post from "@models/post";
import User from "@models/user";
import mongoose from "mongoose";

/**
 * Fetch paginated public posts for the feed using cursor-based pagination.
 *
 * @param {Object} opts
 * @param {number} opts.limit - page size (1-50)
 * @param {string|null} opts.cursor - `_id:createdAt` tuple from previous page
 * @param {string|null} opts.tag - filter by normalized tag
 * @param {boolean} opts.hasPoll - filter to poll posts only
 * @returns {{posts: Array, nextCursor: string|null, hasMore: boolean}}
 */
export async function getPublicPosts({ limit = 20, cursor = null, tag, hasPoll = false } = {}) {
  await connectMongoDB();

  const safeLimit = Math.max(1, Math.min(50, Number(limit)));

  const query = {
    isPublic: true,
    isDeleted: false,
    shadowBanned: false,
  };
  if (tag && typeof tag === "string") {
    query.tags = tag.toLowerCase().trim();
  }
  if (hasPoll) {
    query.hasPoll = true;
  }

  // Decode cursor: "createdAtISO|_id"
  if (cursor && typeof cursor === "string" && cursor.includes("|")) {
    const [cursorDate, cursorId] = cursor.split("|");
    if (cursorDate && cursorId && mongoose.Types.ObjectId.isValid(cursorId)) {
      query.$or = [
        { createdAt: { $lt: new Date(cursorDate) } },
        { createdAt: new Date(cursorDate), _id: { $lt: new mongoose.Types.ObjectId(cursorId) } },
      ];
    }
  }

  // Fetch one extra row to determine if there are more pages.
  const rows = await Post.find(query)
    .sort({ createdAt: -1, _id: -1 })
    .limit(safeLimit + 1)
    .lean();

  const hasMore = rows.length > safeLimit;
  const pageRows = hasMore ? rows.slice(0, safeLimit) : rows;

  if (pageRows.length === 0) {
    return { posts: [], nextCursor: null, hasMore: false };
  }

  // Only query User collection if any post is missing denormalized authorName
  const missingUserIds = [
    ...new Set(
      pageRows
        .filter((r) => !r.authorName && r.userId)
        .map((r) => r.userId)
    ),
  ];
  const users = missingUserIds.length
    ? await User.find({ _id: { $in: missingUserIds } }).select("name username").lean()
    : [];

  const nameById = new Map(users.map((u) => [String(u._id), u.name || "Anonymous"]));
  const handleById = new Map(users.map((u) => [String(u._id), u.username || null]));

  const posts = pageRows.map((r) => serializePost(r, nameById, handleById));
  const last = pageRows[pageRows.length - 1];
  const nextCursor = hasMore
    ? `${last.createdAt.toISOString()}|${String(last._id)}`
    : null;

  return { posts, nextCursor, hasMore };
}

/**
 * Fetch all posts by a specific user
 */
export async function getPostsForUser(userId, limit = 20, includePrivate = false) {
  if (!userId) return [];
  await connectMongoDB();

  const safeLimit = Math.max(1, Math.min(50, Number(limit)));

  const query = { userId: String(userId), isDeleted: false };
  if (!includePrivate) {
    query.isPublic = true;
  }

  const rows = await Post.find(query)
    .sort({ createdAt: -1 })
    .limit(safeLimit)
    .lean();

  const user = rows.some((r) => !r.authorName)
    ? await User.findById(userId).select("name username").lean()
    : null;
  const nameById = new Map([[String(userId), user?.name || "Anonymous"]]);
  const handleById = new Map([[String(userId), user?.username || null]]);

  return rows.map((r) => serializePost(r, nameById, handleById));
}

/**
 * Fetch a single post by ID. Private/deleted/shadow-banned posts are
 * returned only when the requesting user is the author.
 */
export async function getPostById(id, requestingUserId = null) {
  await connectMongoDB();

  const row = await Post.findById(id).setOptions({ includeExpired: true }).lean();
  if (!row) return null;

  const isExpired = row.expiresAt && new Date(row.expiresAt) <= new Date();
  const isRestricted = row.isDeleted || row.shadowBanned || row.isPublic === false || isExpired;
  if (isRestricted) {
    const isOwner =
      requestingUserId && String(requestingUserId) === String(row.userId);
    if (!isOwner) return null;
  }

  const user = !row.authorName && row.userId
    ? await User.findById(row.userId).select("name username").lean()
    : null;
  const nameById = new Map([[String(row.userId), user?.name || "Anonymous"]]);
  const handleById = new Map([[String(row.userId), user?.username || null]]);

  return serializePost(row, nameById, handleById);
}

/**
 * Fetch posts related to a specific content entity
 * Used on content pages like /anime/[slug], /movie/[slug]
 */
export async function getPostsForEntity(type, externalId, limit = 10) {
  await connectMongoDB();

  const safeLimit = Math.max(1, Math.min(50, Number(limit)));

  const rows = await Post.find({
    isPublic: true,
    "contentRef.type": type,
    "contentRef.externalId": String(externalId),
  })
    .sort({ createdAt: -1 })
    .limit(safeLimit)
    .lean();

  if (rows.length === 0) return [];

  // Only query User collection if any post is missing denormalized authorName
  const missingUserIds = [
    ...new Set(
      rows
        .filter((r) => !r.authorName && r.userId)
        .map((r) => r.userId)
    ),
  ];
  const users = missingUserIds.length
    ? await User.find({ _id: { $in: missingUserIds } }).select("name username").lean()
    : [];

  const nameById = new Map(users.map((u) => [String(u._id), u.name || "Anonymous"]));
  const handleById = new Map(users.map((u) => [String(u._id), u.username || null]));

  return rows.map((r) => serializePost(r, nameById, handleById));
}

/**
 * Serialize a post document for API response
 */
function serializePost(row, nameById, handleById) {
  return {
    _id: String(row._id),
    id: String(row._id),
    userId: String(row.userId),
    title: row.title,
    content: row.content || "",
    image: row.image || null,
    images: (Array.isArray(row.images) ? row.images : [])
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
    authorName: row.authorName || nameById.get(String(row.userId)) || "Anonymous",
    authorHandle: row.authorHandle || handleById.get(String(row.userId)) || null,
    contentRef: row.contentRef
      ? {
          type: row.contentRef.type,
          externalId: row.contentRef.externalId,
          slug: row.contentRef.slug || null,
          title: row.contentRef.title,
          image: row.contentRef.image,
        }
      : null,
    tags: row.tags || [],
    hasPoll: !!row.hasPoll,
    pollOptions: (row.pollOptions || []).map((opt) => ({
      _id: String(opt._id),
      id: String(opt._id),
      text: opt.text,
      voteCount: opt.voteCount || 0,
    })),
    likeCount: row.likeCount || 0,
    commentCount: row.commentCount || 0,
    isPublic: !!row.isPublic,
    ogMeta: row.ogMeta || null,
    sourceUrl: row.sourceUrl || null,
    expiresAt: row.expiresAt ? new Date(row.expiresAt).toISOString() : null,
    createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
    updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
  };
}
