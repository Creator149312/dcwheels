import mongoose from "mongoose";
import { validateContentSafety } from "./contentSafety.js";
import { normalizeTag, slugify } from "./slug.js";

const DEFAULT_EXPIRY_DAYS = 30;
const MAX_SOURCE_KEY_LENGTH = 240;

function normalizeSourceUrl(value) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error("Automated posts require a source URL");
  }

  const sourceUrl = value.trim();
  if (sourceUrl.startsWith("/") && !sourceUrl.startsWith("//")) return sourceUrl;

  const parsedUrl = new URL(sourceUrl);
  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    throw new Error("Source URL must use HTTP or HTTPS");
  }
  return parsedUrl.toString();
}

function preparePost(input) {
  const content = typeof input.content === "string" ? input.content.trim() : "";
  if (!content || content.length > 600) {
    throw new Error("Automated post content must be between 1 and 600 characters");
  }

  const sourceKey = String(input.sourceKey || "").trim();
  const automationKey = String(input.automationKey || sourceKey).trim();
  if (!sourceKey || !automationKey || automationKey.length > MAX_SOURCE_KEY_LENGTH) {
    throw new Error("Automated posts require a valid source key");
  }

  if (!mongoose.Types.ObjectId.isValid(input.userId)) {
    throw new Error("Automated post author must have a valid user ID");
  }

  const pollOptions = Array.isArray(input.pollOptions)
    ? input.pollOptions.map((option) => ({
        _id: new mongoose.Types.ObjectId(),
        text: String(typeof option === "string" ? option : option?.text || "").trim(),
        image: null,
        voteCount: 0,
      }))
    : [];
  const hasPoll = pollOptions.length > 0;
  if (hasPoll && (pollOptions.length < 2 || pollOptions.length > 6 || pollOptions.some((option) => !option.text || option.text.length > 65))) {
    throw new Error("Automated polls require 2-6 options of at most 65 characters");
  }

  const now = new Date();
  const createdAt = input.createdAt ? new Date(input.createdAt) : now;
  const expiresAt = input.expiresAt
    ? new Date(input.expiresAt)
    : new Date(now.getTime() + DEFAULT_EXPIRY_DAYS * 24 * 60 * 60 * 1000);
  if (!Number.isFinite(expiresAt.getTime()) || expiresAt <= now) {
    throw new Error("Automated post expiry must be in the future");
  }

  const tags = Array.isArray(input.tags)
    ? [...new Set(input.tags.map(normalizeTag).filter(Boolean))]
    : [];
  const safetyCheck = validateContentSafety([
    content,
    ...tags,
    ...pollOptions.map((option) => option.text),
  ]);
  if (!safetyCheck.isSafe) throw new Error(safetyCheck.error);

  const contentRef = input.contentRef
    ? {
        type: input.contentRef.type || "",
        externalId: input.contentRef.externalId ? String(input.contentRef.externalId) : "",
        slug: input.contentRef.slug || "",
        title: input.contentRef.title || "",
        image: input.contentRef.image || null,
        segmentCount: Number(input.contentRef.segmentCount) || 0,
      }
    : null;

  return {
    _id: new mongoose.Types.ObjectId(),
    userId: new mongoose.Types.ObjectId(input.userId),
    authorName: input.authorName || "Spinpapa",
    authorHandle: input.authorHandle || null,
    authorImage: input.authorImage || null,
    content,
    hasTruncation: content.length > 180,
    slug: slugify(content).slice(0, 100),
    sourceUrl: normalizeSourceUrl(input.sourceUrl),
    sourceKey,
    automationKey,
    expiresAt,
    image: null,
    imageVariants: { sm: null, md: null, lg: null },
    contentRef,
    entities: contentRef ? [contentRef] : [],
    hasPoll,
    pollOptions,
    tags,
    likeCount: 0,
    commentCount: 0,
    isPublic: true,
    isDeleted: false,
    shadowBanned: false,
    reportCount: 0,
    indexed: false,
    hotScore: calculateHotScore({ createdAt }),
    createdAt,
    updatedAt: now,
  };
}

export async function publishAutomatedPosts(db, inputs, { dryRun = true } = {}) {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    return { dryRun, insertedCount: 0, duplicates: 0, posts: [] };
  }

  const posts = inputs.map(preparePost);
  const collection = db.collection("posts");
  const existing = await collection
    .find({ automationKey: { $in: posts.map((post) => post.automationKey) } })
    .project({ automationKey: 1 })
    .toArray();
  const existingKeys = new Set(existing.map((post) => post.automationKey));
  const newPosts = posts.filter((post) => !existingKeys.has(post.automationKey));

  if (dryRun || newPosts.length === 0) {
    return {
      dryRun,
      insertedCount: 0,
      duplicates: posts.length - newPosts.length,
      posts: posts.map((post) => ({
        automationKey: post.automationKey,
        content: post.content,
        sourceUrl: post.sourceUrl,
        expiresAt: post.expiresAt,
        status: existingKeys.has(post.automationKey) ? "duplicate" : "preview",
      })),
    };
  }

  await collection.createIndex(
    { automationKey: 1 },
    {
      unique: true,
      partialFilterExpression: { automationKey: { $type: "string" } },
    }
  );

  const operations = newPosts.map((post) => ({
    updateOne: {
      filter: { automationKey: post.automationKey },
      update: { $setOnInsert: post },
      upsert: true,
    },
  }));
  const result = await collection.bulkWrite(operations, { ordered: false });

  const insertedIndexes = Object.keys(result.upsertedIds || {}).map(Number);
  const insertedPosts = insertedIndexes.map((index) => newPosts[index]).filter(Boolean);
  const tagOperations = insertedPosts.flatMap((post) =>
    post.tags.map((tag) => ({
      updateOne: {
        filter: { slug: tag },
        update: {
          $inc: { askCount: 1 },
          $setOnInsert: {
            displayName: tag.replace(/-/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()),
            isPublic: true,
            aliases: [],
          },
        },
        upsert: true,
      },
    }))
  );
  if (tagOperations.length > 0) {
    await db.collection("tags").bulkWrite(tagOperations, { ordered: false });
  }

  return {
    dryRun: false,
    insertedCount: result.upsertedCount,
    duplicates: posts.length - result.upsertedCount,
    posts: posts.map((post) => ({
      automationKey: post.automationKey,
      content: post.content,
      sourceUrl: post.sourceUrl,
      expiresAt: post.expiresAt,
      status: "published",
    })),
  };
}
import { calculateHotScore } from "./hotScore.js";
