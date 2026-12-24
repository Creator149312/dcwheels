import mongoose from "mongoose";
import { connectMongoDB } from "@lib/mongodb";
import "@models/community";
import CommunitySubject from "@models/communitySubject";
import TopicPage from "@models/topicpage";
import Post from "@models/post";
import Wheel from "@models/wheel";
import UnifiedList from "@models/unifiedlist";

export async function getActiveCommunitiesForSubject(topicPageId) {
  if (!mongoose.Types.ObjectId.isValid(String(topicPageId || ""))) return [];

  await connectMongoDB();
  const links = await CommunitySubject.find({ topicPageId })
    .populate({
      path: "communityId",
      match: { status: "active" },
      select: "name slug icon categories",
    })
    .sort({ isPrimary: -1, createdAt: 1, _id: 1 })
    .lean();

  return links.map((link) => link.communityId).filter(Boolean);
}

export async function getSubjectsForCommunity(communityId) {
  if (!mongoose.Types.ObjectId.isValid(String(communityId || ""))) return [];

  await connectMongoDB();
  const links = await CommunitySubject.find({ communityId })
    .populate({
      path: "topicPageId",
      select: "type slug title cover details",
    })
    .sort({ createdAt: 1, _id: 1 })
    .lean();

  return links.map((link) => link.topicPageId).filter(Boolean);
}

/**
 * Activity-first Top N subjects for a Community page.
 * Ranks subjects by summed hotScore across recent hot posts, wheels, and lists
 * in the community (O(1) bounded queries), then pads with linked CommunitySubject
 * entries if fewer than `limit` subjects have activity yet.
 *
 * When `allowedCategories` is provided (e.g. `community.categories`), keeps
 * vertical communities pure by only allowing TopicPages whose `type` is in
 * `allowedCategories`, or `type: "custom"` subjects explicitly linked to this
 * community via CommunitySubject (future-proofing Music, Books, Sports, etc.).
 */
export async function getTopSubjectsForCommunity(
  communityId,
  limit = 10,
  allowedCategories = null
) {
  if (!mongoose.Types.ObjectId.isValid(String(communityId || ""))) return [];

  const safeLimit = Math.max(1, Math.min(20, Number(limit) || 10));
  const communityObjectId = new mongoose.Types.ObjectId(String(communityId));
  const allowedSet =
    Array.isArray(allowedCategories) && allowedCategories.length > 0
      ? new Set(allowedCategories.map((c) => String(c || "").trim()).filter(Boolean))
      : null;

  await connectMongoDB();

  const SAMPLE_PER_TYPE = 100;
  const [hotPosts, hotWheels, hotLists] = await Promise.all([
    Post.find({
      communityId: communityObjectId,
      topicPageId: { $ne: null },
      isDeleted: false,
      isPublic: true,
      shadowBanned: false,
    })
      .select("topicPageId hotScore")
      .sort({ hotScore: -1, createdAt: -1 })
      .limit(SAMPLE_PER_TYPE)
      .lean(),
    Wheel.find({
      communityId: communityObjectId,
      topicPageId: { $ne: null },
      isDeleted: { $ne: true },
      isPublic: { $ne: false },
    })
      .select("topicPageId hotScore")
      .sort({ hotScore: -1, createdAt: -1 })
      .limit(SAMPLE_PER_TYPE)
      .lean(),
    UnifiedList.find({
      communityId: communityObjectId,
      topicPageId: { $ne: null },
      isDeleted: false,
      isPublic: true,
      isSystem: { $ne: true },
    })
      .select("topicPageId hotScore")
      .sort({ hotScore: -1, createdAt: -1 })
      .limit(SAMPLE_PER_TYPE)
      .lean(),
  ]);

  const scoreByTopicId = new Map();
  for (const item of [...hotPosts, ...hotWheels, ...hotLists]) {
    const id = item?.topicPageId ? String(item.topicPageId) : "";
    if (!id || !mongoose.Types.ObjectId.isValid(id)) continue;
    const contribution = Math.max(0, Number(item.hotScore) || 0) + 1;
    scoreByTopicId.set(id, (scoreByTopicId.get(id) || 0) + contribution);
  }

  const rankedIds = [...scoreByTopicId.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, safeLimit * 2)
    .map(([id]) => id);

  const results = [];
  const seenIds = new Set();

  if (rankedIds.length > 0) {
    const topicFilter = {
      _id: { $in: rankedIds.map((id) => new mongoose.Types.ObjectId(id)) },
      ...(allowedSet ? { type: { $in: [...allowedSet, "custom"] } } : {}),
    };
    const topicDocs = await TopicPage.find(topicFilter)
      .select("type slug title cover details")
      .lean();

    let linkedCustomIds = null;
    if (allowedSet && !allowedSet.has("custom")) {
      const customDocs = topicDocs.filter((doc) => doc.type === "custom");
      if (customDocs.length > 0) {
        const customLinks = await CommunitySubject.find({
          communityId: communityObjectId,
          topicPageId: { $in: customDocs.map((doc) => doc._id) },
        })
          .select("topicPageId")
          .lean();
        linkedCustomIds = new Set(customLinks.map((l) => String(l.topicPageId)));
      }
    }

    const byId = new Map();
    for (const doc of topicDocs) {
      const id = String(doc._id);
      if (
        allowedSet &&
        doc.type === "custom" &&
        !allowedSet.has("custom") &&
        !linkedCustomIds?.has(id)
      ) {
        continue;
      }
      byId.set(id, doc);
    }

    for (const id of rankedIds) {
      if (results.length >= safeLimit) break;
      const doc = byId.get(id);
      if (doc && !seenIds.has(id)) {
        seenIds.add(id);
        results.push(doc);
      }
    }
  }

  // Cold-start padding: fill remaining slots with linked subjects if < safeLimit
  if (results.length < safeLimit) {
    const remaining = safeLimit - results.length;
    const excludeObjectIds = [...seenIds].map((id) => new mongoose.Types.ObjectId(id));
    const fallbackLinks = await CommunitySubject.find({
      communityId: communityObjectId,
      ...(excludeObjectIds.length > 0 ? { topicPageId: { $nin: excludeObjectIds } } : {}),
    })
      .populate({
        path: "topicPageId",
        select: "type slug title cover details",
      })
      .sort({ createdAt: 1, _id: 1 })
      .limit(remaining * 2)
      .lean();

    for (const link of fallbackLinks) {
      if (results.length >= safeLimit) break;
      const doc = link.topicPageId;
      if (!doc) continue;
      if (allowedSet && !allowedSet.has(doc.type) && doc.type !== "custom") {
        continue;
      }
      const id = String(doc._id);
      if (!seenIds.has(id)) {
        seenIds.add(id);
        results.push(doc);
      }
    }
  }

  return results;
}