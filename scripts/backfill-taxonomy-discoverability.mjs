/**
 * Idempotent scalar taxonomy and discoverability backfill.
 *
 * Usage:
 *   node scripts/backfill-taxonomy-discoverability.mjs --posts
 *   node scripts/backfill-taxonomy-discoverability.mjs --wheels
 *   node scripts/backfill-taxonomy-discoverability.mjs --lists
 *   node scripts/backfill-taxonomy-discoverability.mjs --posts --apply
 */

import "dotenv/config";
import mongoose from "mongoose";
import { matchCommunityFromText } from "../lib/communityUtils.mjs";
import {
  isListDiscoverable,
  isPostDiscoverable,
  isWheelDiscoverable,
} from "../lib/discoverability.js";

const APPLY = process.argv.includes("--apply");
const BATCH_SIZE = 500;
const args = process.argv.slice(2).filter((arg) => arg !== "--apply");
const selectedStages = new Set(
  args
    .map((arg) => arg.replace(/^--/, "").toLowerCase())
    .filter((arg) => ["posts", "wheels", "lists"].includes(arg))
);
if (args.some((arg) => !arg.startsWith("--"))) {
  throw new Error("Use --posts, --wheels, or --lists as stage flags.");
}
if (args.some((arg) => !["--apply", "--posts", "--wheels", "--lists"].includes(arg))) {
  throw new Error("Unknown argument. Use --apply, --posts, --wheels, or --lists.");
}
const stagesToRun = selectedStages.size ? selectedStages : new Set(["posts", "wheels", "lists"]);

function snapshotFilter(document, fields) {
  const filter = { _id: document._id };
  for (const field of fields) {
    filter[field] = document[field] === undefined
      ? { $exists: false }
      : document[field];
  }
  return filter;
}

function normalizeExternalId(value) {
  if (value == null) return null;
  const text = String(value).trim();
  return text || null;
}

function refKey(type, externalId) {
  const normalizedType = String(type || "").trim().toLowerCase();
  const normalizedId = normalizeExternalId(externalId);
  return normalizedType && normalizedId ? `${normalizedType}:${normalizedId}` : null;
}

async function backfillCollection({
  collectionName,
  evaluateDiscoverable,
  resolveTopicPageId,
  resolveCommunityId,
  projection,
  collectionFilter = {},
}) {
  const collection = mongoose.connection.db.collection(collectionName);
  const operations = [];
  let scanned = 0;
  let changed = 0;
  let unmappedTopics = 0;
  let unmappedCommunities = 0;
  let skipped = 0;
  const eligibleCount = await collection.countDocuments(collectionFilter);

  const flush = async () => {
    if (!operations.length) return;
    if (APPLY) {
      const result = await collection.bulkWrite(operations, { ordered: false });
      changed += result.modifiedCount;
    } else {
      changed += operations.length;
    }
    operations.length = 0;
  };

  const cursor = collection.find(collectionFilter, { projection });
  for await (const document of cursor) {
    scanned += 1;

    const topicPageId = await resolveTopicPageId(document);
    if (!document.topicPageId && !topicPageId) unmappedTopics += 1;

    let communityId = document.communityId || null;
    if (!communityId) {
      communityId = topicPageId
        ? await resolveCommunityId(document, topicPageId)
        : await resolveCommunityId(document, null);
    }
    if (!communityId) unmappedCommunities += 1;

    const isDiscoverable = evaluateDiscoverable(document);
    const update = {};
    if (topicPageId && String(document.topicPageId || "") !== String(topicPageId)) {
      update.topicPageId = topicPageId;
    }
    if (communityId && String(document.communityId || "") !== String(communityId)) {
      update.communityId = communityId;
    }
    if (document.isDiscoverable !== isDiscoverable) {
      update.isDiscoverable = isDiscoverable;
    }

    if (!Object.keys(update).length) continue;

    operations.push({
      updateOne: {
        filter: snapshotFilter(document, Object.keys(update)),
        update: { $set: update },
      },
    });

    if (operations.length >= BATCH_SIZE) await flush();
  }

  await flush();
  return { scanned, changed, eligibleCount, unmappedTopics, unmappedCommunities };
}

async function run() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is not set.");
  }

  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`Connected to MongoDB (${APPLY ? "APPLY MODE" : "DRY RUN"})`);

  const db = mongoose.connection.db;
  const communities = await db.collection("communities").find(
    { status: "active" },
    { projection: { _id: 1, name: 1, slug: 1, aliases: 1 } }
  ).toArray();

  const topicPages = await db.collection("topicpages").find(
    {},
    { projection: { _id: 1, type: 1, relatedId: 1, title: 1, tags: 1 } }
  ).toArray();

  const primaryLinks = await db.collection("communitysubjects").find(
    { isPrimary: true },
    { projection: { communityId: 1, topicPageId: 1 } }
  ).toArray();

  const topicById = new Map(topicPages.map((topic) => [String(topic._id), topic]));
  const topicByRef = new Map();
  for (const topic of topicPages) {
    const keys = [
      refKey(topic.type, topic.relatedId),
      refKey(topic.type, String(topic.relatedId)),
    ];
    for (const key of keys) {
      if (key) topicByRef.set(key, topic);
    }
  }

  const primaryCommunityByTopic = new Map();
  const activeCommunityIds = new Set(communities.map((community) => String(community._id)));
  for (const link of primaryLinks) {
    const communityId = link.communityId ? String(link.communityId) : null;
    if (communityId && activeCommunityIds.has(communityId)) {
      primaryCommunityByTopic.set(String(link.topicPageId), link.communityId);
    }
  }

  function resolveTopicFromRef(ref) {
    if (!ref) return null;
    if (typeof ref === "string") {
      return topicById.get(ref) || null;
    }
    if (ref._id) return topicById.get(String(ref._id)) || null;
    if (ref.topicPageId) return topicById.get(String(ref.topicPageId)) || null;
    if (ref.type && ref.externalId != null) {
      return topicByRef.get(refKey(ref.type, ref.externalId)) ||
        topicByRef.get(refKey(ref.type, String(ref.externalId))) ||
        null;
    }
    if (ref.type && ref.id != null) {
      return topicById.get(String(ref.id)) ||
        topicByRef.get(refKey(ref.type, ref.id)) ||
        topicByRef.get(refKey(ref.type, String(ref.id))) ||
        null;
    }
    return null;
  }

  const resolvePostTopic = async (post) => {
    const refs = [
      post.contentRef,
      ...(Array.isArray(post.entities) ? post.entities : []),
    ];
    for (const ref of refs) {
      const topic = resolveTopicFromRef(ref);
      if (topic) return topic._id;
    }
    return null;
  };

  const resolveWheelTopic = async (wheel) => {
    const related = Array.isArray(wheel.relatedTopics) ? wheel.relatedTopics[0] : null;
    const topic = resolveTopicFromRef(related);
    return topic ? topic._id : null;
  };

  const resolveListTopic = async (list) => {
    const related = Array.isArray(list.relatedTopics) ? list.relatedTopics[0] : null;
    let topic = resolveTopicFromRef(related);
    if (!topic && Array.isArray(list.items)) {
      for (const entityItem of list.items) {
        if (entityItem?.type !== "entity") continue;
        topic = resolveTopicFromRef({
          type: entityItem.entityType,
          id: entityItem.entityId,
        });
        if (topic) break;
      }
    }
    return topic ? topic._id : null;
  };

  const resolveCommunity = (document, topicPageId) => {
    if (topicPageId) {
      return primaryCommunityByTopic.get(String(topicPageId)) || null;
    }

    if (document.communityId) {
      const explicitId = String(document.communityId);
      if (activeCommunityIds.has(explicitId)) return document.communityId;
    }

    const textParts = [
      document.name,
      document.title,
      document.description,
      document.contentRef?.title,
      ...(Array.isArray(document.entities) ? document.entities.map((entity) => entity?.title) : []),
      ...(Array.isArray(document.items) ? document.items.map((item) => item?.name) : []),
    ].filter((value) => typeof value === "string" && value.trim());

    return matchCommunityFromText(textParts.join(" "), communities)?._id || null;
  };

  const summaries = {};
  if (stagesToRun.has("posts")) {
    summaries.posts = await backfillCollection({
      collectionName: "posts",
      evaluateDiscoverable: isPostDiscoverable,
      resolveTopicPageId: resolvePostTopic,
      resolveCommunityId: resolveCommunity,
      projection: {
        _id: 1,
        communityId: 1,
        topicPageId: 1,
        isDiscoverable: 1,
        content: 1,
        hasPoll: 1,
        image: 1,
        images: 1,
        contentRef: 1,
        entities: 1,
        tags: 1,
      },
    });
  }
  if (stagesToRun.has("wheels")) {
    summaries.wheels = await backfillCollection({
      collectionName: "wheels",
      evaluateDiscoverable: isWheelDiscoverable,
      resolveTopicPageId: resolveWheelTopic,
      resolveCommunityId: resolveCommunity,
      projection: {
        _id: 1,
        communityId: 1,
        topicPageId: 1,
        isDiscoverable: 1,
        title: 1,
        description: 1,
        data: 1,
        relatedTopics: 1,
        tags: 1,
      },
    });
  }
  if (stagesToRun.has("lists")) {
    summaries.lists = await backfillCollection({
      collectionName: "unifiedlists",
      collectionFilter: {
        isSystem: { $ne: true },
        systemKey: { $exists: false },
      },
      evaluateDiscoverable: isListDiscoverable,
      resolveTopicPageId: resolveListTopic,
      resolveCommunityId: resolveCommunity,
      projection: {
        _id: 1,
        communityId: 1,
        topicPageId: 1,
        isDiscoverable: 1,
        name: 1,
        description: 1,
        relatedTopics: 1,
        items: 1,
        tags: 1,
        isSystem: 1,
        systemKey: 1,
      },
    });
    summaries.lists.skippedSystemLists = await db.collection("unifiedlists").countDocuments({
      $or: [
        { isSystem: true },
        { systemKey: { $exists: true } },
      ],
    });
  }

  console.table(summaries);
  console.log(APPLY
    ? "Step 1 applied. Legacy read fallbacks remain enabled."
    : "Dry run complete. Re-run with --apply when the mapping report is acceptable.");
}

try {
  await run();
} catch (error) {
  console.error("Scalar taxonomy/discoverability backfill failed:", error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
