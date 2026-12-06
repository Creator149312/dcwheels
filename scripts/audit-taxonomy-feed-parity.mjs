/**
 * Read-only Step 2 parity audit.
 *
 * Usage:
 *   node scripts/audit-taxonomy-feed-parity.mjs
 */

import "dotenv/config";
import mongoose from "mongoose";
import Community from "../models/community.js";
import CommunitySubject from "../models/communitySubject.js";
import TopicPage from "../models/topicpage.js";
import Post from "../models/post.js";
import Wheel from "../models/wheel.js";
import UnifiedList from "../models/unifiedlist.js";

function mergeFilter(filter, extra) {
  return Object.keys(filter).length
    ? { $and: [filter, extra] }
    : extra;
}

async function compareDocuments(Model, legacyFilter, scalarFilter) {
  const [legacyIds, scalarIds] = await Promise.all([
    Model.distinct("_id", legacyFilter),
    Model.distinct("_id", scalarFilter),
  ]);
  const legacy = new Set(legacyIds.map(String));
  const scalar = new Set(scalarIds.map(String));
  const missing = [...legacy].filter((id) => !scalar.has(id));
  const added = [...scalar].filter((id) => !legacy.has(id));

  return {
    legacyCount: legacy.size,
    scalarCount: scalar.size,
    missing,
    added,
    matches: missing.length === 0 && added.length === 0,
  };
}

async function runCommunityAudit() {
  const communities = await Community.find({ status: "active" })
    .select("_id name slug")
    .lean();

  const communityIds = communities.map((community) => community._id);
  const links = communityIds.length
    ? await CommunitySubject.find({ communityId: { $in: communityIds } })
        .populate({ path: "topicPageId", select: "_id type relatedId slug" })
        .lean()
    : [];

  const linksByCommunity = new Map();
  for (const link of links) {
    const communityId = String(link.communityId);
    if (!linksByCommunity.has(communityId)) linksByCommunity.set(communityId, []);
    if (link.topicPageId) linksByCommunity.get(communityId).push(link.topicPageId);
  }

  const rows = [];
  for (const community of communities) {
    const communityId = community._id;
    const linkedTopics = linksByCommunity.get(String(communityId)) || [];
    const topicPageIds = linkedTopics.map((topic) => topic._id);

    const legacyPostFilter = {
      isPublic: true,
      isDeleted: false,
      shadowBanned: false,
      isDiscoverable: true,
      $nor: [{ excludedFromCommunityIds: communityId }],
      $or: [
        { communityId },
        ...(topicPageIds.length ? [{ topicPageId: { $in: topicPageIds } }] : []),
      ],
    };
    const legacyWheelFilter = {
      isPublic: true,
      isDeleted: { $ne: true },
      isDiscoverable: true,
      $nor: [{ excludedFromCommunityIds: communityId }],
      $or: [
        { communityId },
        ...(topicPageIds.length ? [{ topicPageId: { $in: topicPageIds } }] : []),
      ],
    };
    const legacyListFilter = {
      isPublic: true,
      isDeleted: { $ne: true },
      isSystem: { $ne: true },
      systemKey: { $exists: false },
      isDiscoverable: true,
      $nor: [{ excludedFromCommunityIds: communityId }],
      $or: [
        { communityId },
        ...(topicPageIds.length ? [{ topicPageId: { $in: topicPageIds } }] : []),
      ],
    };

    const scalarPostFilter = {
      communityId,
      isPublic: true,
      isDeleted: false,
      shadowBanned: false,
      isDiscoverable: true,
      $nor: [{ excludedFromCommunityIds: communityId }],
    };
    const scalarWheelFilter = {
      communityId,
      isPublic: true,
      isDeleted: { $ne: true },
      isDiscoverable: true,
      $nor: [{ excludedFromCommunityIds: communityId }],
    };
    const scalarListFilter = {
      communityId,
      isPublic: true,
      isDeleted: { $ne: true },
      isSystem: { $ne: true },
      systemKey: { $exists: false },
      isDiscoverable: true,
      $nor: [{ excludedFromCommunityIds: communityId }],
    };

    const [posts, wheels, lists] = await Promise.all([
      compareDocuments(Post, legacyPostFilter, scalarPostFilter),
      compareDocuments(Wheel, legacyWheelFilter, scalarWheelFilter),
      compareDocuments(UnifiedList, legacyListFilter, scalarListFilter),
    ]);

    rows.push({
      type: "community",
      name: community.name,
      slug: community.slug,
      posts: `${posts.legacyCount}->${posts.scalarCount}`,
      wheels: `${wheels.legacyCount}->${wheels.scalarCount}`,
      lists: `${lists.legacyCount}->${lists.scalarCount}`,
      missingIds: posts.missing.length + wheels.missing.length + lists.missing.length,
      addedIds: posts.added.length + wheels.added.length + lists.added.length,
      matches: posts.matches && wheels.matches && lists.matches,
      differences: { posts, wheels, lists },
    });
  }

  return rows;
}

async function runTopicAudit() {
  const topicPages = await TopicPage.find({})
    .sort({ wheels: -1, "rating.count": -1, createdAt: -1, _id: -1 })
    .limit(50)
    .select("_id type relatedId title.slug title.default")
    .lean();

  const rows = [];
  for (const topic of topicPages) {
    const relatedId = topic.relatedId == null ? null : String(topic.relatedId);
    const numericId = Number(relatedId);
    const idVariants = relatedId
      ? [...new Set([relatedId, ...(!Number.isNaN(numericId) ? [numericId] : [])])]
      : [];

    const legacyGuard = {
      communityId: null,
      topicPageId: { $exists: false },
    };
    const legacyPostFilter = {
      isPublic: true,
      isDeleted: false,
      shadowBanned: false,
      isDiscoverable: true,
      $or: [
        { topicPageId: topic._id },
        mergeFilter(legacyGuard, {
          $or: [
            ...(idVariants.length
              ? [{
                  "contentRef.type": topic.type,
                  "contentRef.externalId": idVariants.length === 1 ? idVariants[0] : { $in: idVariants },
                }]
              : []),
            ...(idVariants.length
              ? [{
                  entities: {
                    $elemMatch: {
                      type: topic.type,
                      externalId: idVariants.length === 1 ? idVariants[0] : { $in: idVariants },
                    },
                  },
                }]
              : []),
          ],
        }),
      ],
    };

    const legacyWheelFilter = {
      isPublic: true,
      isDeleted: { $ne: true },
      isDiscoverable: true,
      $or: [
        { topicPageId: topic._id },
        mergeFilter(legacyGuard, {
          relatedTopics: {
            $elemMatch: {
              type: topic.type,
              id: idVariants.length === 1 ? idVariants[0] : { $in: idVariants.map(String) },
            },
          },
        }),
      ],
    };

    const legacyListFilter = {
      isPublic: true,
      isDeleted: { $ne: true },
      isSystem: { $ne: true },
      systemKey: { $exists: false },
      isDiscoverable: true,
      $or: [
        { topicPageId: topic._id },
        mergeFilter(legacyGuard, {
          $or: [
            {
              relatedTopics: {
                $elemMatch: {
                  type: topic.type,
                  id: idVariants.length === 1 ? idVariants[0] : { $in: idVariants.map(String) },
                },
              },
            },
            {
              items: {
                $elemMatch: {
                  entityType: topic.type,
                  entityId: idVariants.length === 1 ? idVariants[0] : { $in: idVariants },
                },
              },
            },
          ],
        }),
      ],
    };

    const scalarPostFilter = {
      topicPageId: topic._id,
      isPublic: true,
      isDeleted: false,
      shadowBanned: false,
      isDiscoverable: true,
    };
    const scalarWheelFilter = {
      topicPageId: topic._id,
      isPublic: true,
      isDeleted: { $ne: true },
      isDiscoverable: true,
    };
    const scalarListFilter = {
      isPublic: true,
      isDeleted: { $ne: true },
      isSystem: { $ne: true },
      systemKey: { $exists: false },
      isDiscoverable: true,
      $or: [
        { topicPageId: topic._id },
        {
          items: {
            $elemMatch: {
              type: "entity",
              entityType: topic.type,
              entityId: idVariants.length === 1 ? idVariants[0] : { $in: idVariants },
            },
          },
        },
      ],
    };

    const [posts, wheels, lists] = await Promise.all([
      compareDocuments(Post, legacyPostFilter, scalarPostFilter),
      compareDocuments(Wheel, legacyWheelFilter, scalarWheelFilter),
      compareDocuments(UnifiedList, legacyListFilter, scalarListFilter),
    ]);

    rows.push({
      type: "topic",
      name: topic.title?.default || topic.slug || String(topic._id),
      slug: topic.slug || null,
      posts: `${posts.legacyCount}->${posts.scalarCount}`,
      wheels: `${wheels.legacyCount}->${wheels.scalarCount}`,
      lists: `${lists.legacyCount}->${lists.scalarCount}`,
      missingIds: posts.missing.length + wheels.missing.length + lists.missing.length,
      addedIds: posts.added.length + wheels.added.length + lists.added.length,
      matches: posts.matches && wheels.matches && lists.matches,
      differences: { posts, wheels, lists },
    });

  }

  return rows;
}

async function run() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not set.");
  await mongoose.connect(process.env.MONGODB_URI);

  try {
    const [communities, topics] = await Promise.all([
      runCommunityAudit(),
      runTopicAudit(),
    ]);
    const rows = [...communities, ...topics];
    const mismatches = rows.filter((row) => !row.matches);
    const missingIds = rows.reduce((total, row) => total + row.missingIds, 0);
    const addedIds = rows.reduce((total, row) => total + row.addedIds, 0);
    const summaryRows = rows.map(({ differences, ...row }) => row);
    console.log(JSON.stringify({
      scanned: rows.length,
      communities: communities.length,
      topics: topics.length,
      topicSelection: "Top 50 by wheels, then rating count, then recency",
      documentSetMismatches: mismatches.length,
      legacyOnlyDocumentIds: missingIds,
      scalarOnlyDocumentIds: addedIds,
    }, null, 2));

    console.table(summaryRows);
    if (mismatches.length) {
      console.log("Document ID differences by feed type:");
      for (const row of mismatches) {
        for (const [feedType, comparison] of Object.entries(row.differences)) {
          if (!comparison.matches) {
            console.log(`${row.type} ${row.name} ${feedType}`);
            console.log(JSON.stringify({
              legacyOnly: comparison.missing,
              scalarOnly: comparison.added,
            }));
          }
        }
      }
    }
  } finally {
    await mongoose.disconnect();
  }
}

try {
  await run();
} catch (error) {
  console.error("Taxonomy feed parity audit failed:", error);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}
