import mongoose from "mongoose";
import Community from "@models/community";
import CommunitySubject from "@models/communitySubject";
import { buildCommunityActivityMatchers } from "@lib/communityUtils.mjs";

const SCOPE_TTL_MS = 30_000;
const scopeCache = new Map();

function buildCacheKey(ids) {
  return ids.map(String).sort().join(",");
}

export function invalidateCommunityScopeCache(communityId = null) {
  if (!communityId) {
    scopeCache.clear();
    return;
  }
  const target = String(communityId);
  for (const key of scopeCache.keys()) {
    if (key.split(",").includes(target)) {
      scopeCache.delete(key);
    }
  }
}

/**
 * Resolve Threads-style dynamic feed matchers for one or more Communities.
 * Includes activities routed to the Community or any Topic Page linked to it.
 * Legacy subject-reference matching remains temporarily available until migration.
 */
export async function resolveCommunityFeedScope(rawCommunityIds, { activeOnly = true } = {}) {
  const normalizedIds = [
    ...new Set(
      (Array.isArray(rawCommunityIds) ? rawCommunityIds : [rawCommunityIds])
        .filter((id) => id && mongoose.Types.ObjectId.isValid(String(id)))
        .map((id) => String(id))
    ),
  ];

  if (!normalizedIds.length) {
    return buildCommunityActivityMatchers();
  }

  const cacheKey = `${activeOnly ? "active" : "any"}:${buildCacheKey(normalizedIds)}`;
  const now = Date.now();
  const cached = scopeCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  const objectIds = normalizedIds.map((id) => new mongoose.Types.ObjectId(id));
  const communityQuery = { _id: { $in: objectIds } };
  if (activeOnly) communityQuery.status = "active";

  const [communities, subjectLinks] = await Promise.all([
    Community.find(communityQuery).select("_id status").lean(),
    CommunitySubject.find({ communityId: { $in: objectIds } })
      .populate({ path: "topicPageId", select: "_id type relatedId slug" })
      .lean(),
  ]);

  const allowedIds = new Set(communities.map((c) => String(c._id)));
  const effectiveObjectIds = activeOnly
    ? objectIds.filter((id) => allowedIds.has(String(id)))
    : objectIds;

  const subjectPages = subjectLinks
    .filter((link) => !activeOnly || allowedIds.has(String(link.communityId)))
    .map((link) => link.topicPageId)
    .filter(Boolean);

  const matchers = buildCommunityActivityMatchers({
    communityIds: effectiveObjectIds,
    subjectPages,
  });

  if (scopeCache.size > 200) {
    scopeCache.clear();
  }
  scopeCache.set(cacheKey, {
    value: matchers,
    expiresAt: now + SCOPE_TTL_MS,
  });

  return matchers;
}
