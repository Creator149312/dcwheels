import mongoose from "mongoose";
import Community from "@models/community";
import CommunitySubject from "@models/communitySubject";
import TopicPage from "@models/topicpage";
import {
  COMMUNITY_CATEGORIES,
  getUnambiguousCommunityId,
  normalizeCommunitySlug,
  resolveInferredCommunityId,
} from "@lib/communityUtils.mjs";

export async function resolveActivityCommunityId(value, { currentId = null } = {}) {
  if (value === undefined) return { communityId: undefined };
  if (value === null || value === "") return { communityId: null };
  if (!/^[a-f\d]{24}$/i.test(String(value)) || !mongoose.Types.ObjectId.isValid(String(value))) {
    return { error: "Select a valid community." };
  }

  const communityId = new mongoose.Types.ObjectId(String(value));
  const isActive = await Community.exists({ _id: communityId, status: "active" });
  if (!isActive && String(currentId || "") !== String(communityId)) {
    return { error: "Only active communities can be selected." };
  }

  return { communityId };
}

async function resolveCommunityFromTopicPageIds(topicPageIds) {
  if (!topicPageIds.length) return null;

  const links = await CommunitySubject.find({
    topicPageId: { $in: topicPageIds },
  })
    .select("communityId topicPageId isPrimary")
    .lean();
  const linkedCommunityIds = [...new Set(links.map((link) => String(link.communityId)))];
  if (!linkedCommunityIds.length) return null;

  const activeCommunities = await Community.find({
    _id: { $in: linkedCommunityIds },
    status: "active",
  })
    .select("_id")
    .lean();

  return resolveInferredCommunityId(
    links,
    activeCommunities.map((community) => community._id)
  );
}

export async function inferActivityCommunityId(subjectReferences, { tags = [] } = {}) {
  const referencesByType = new Map();
  if (Array.isArray(subjectReferences)) {
    for (const reference of subjectReferences) {
      if (!reference || !COMMUNITY_CATEGORIES.includes(reference.type)) continue;

      let identities = referencesByType.get(reference.type);
      if (!identities) {
        identities = { slugs: new Set(), relatedIds: new Set() };
        referencesByType.set(reference.type, identities);
      }

      const slug = typeof reference.slug === "string" ? reference.slug.trim() : "";
      if (slug) identities.slugs.add(slug);

      const relatedId = reference.relatedId ?? reference.externalId ?? reference.id ?? reference.entityId;
      if (relatedId != null && String(relatedId).trim()) {
        const relatedIdString = String(relatedId).trim();
        identities.relatedIds.add(relatedIdString);
        if (/^\d+$/.test(relatedIdString)) {
          const numericId = Number(relatedIdString);
          if (Number.isSafeInteger(numericId)) identities.relatedIds.add(numericId);
        }
      }
    }
  }

  const subjectConditions = [];
  for (const [type, identities] of referencesByType) {
    if (identities.slugs.size) {
      subjectConditions.push({ type, slug: { $in: [...identities.slugs] } });
    }
    if (identities.relatedIds.size) {
      subjectConditions.push({ type, relatedId: { $in: [...identities.relatedIds] } });
    }
  }

  if (subjectConditions.length > 0) {
    const topicPages = await TopicPage.find({ $or: subjectConditions }).select("_id").lean();
    const inferredFromSubjects = await resolveCommunityFromTopicPageIds(
      topicPages.map((topicPage) => topicPage._id)
    );
    if (inferredFromSubjects) return inferredFromSubjects;
  }

  const normalizedTags = [
    ...new Set(
      (Array.isArray(tags) ? tags : [])
        .filter((tag) => typeof tag === "string")
        .map(normalizeCommunitySlug)
        .filter(Boolean)
    ),
  ];

  if (!normalizedTags.length) return null;

  // 1. Direct #tag match against an active community's canonical slug or aliases
  const directCommunities = await Community.find({
    status: "active",
    $or: [{ slug: { $in: normalizedTags } }, { aliases: { $in: normalizedTags } }],
  })
    .select("_id")
    .lean();
  const directCommunityId = getUnambiguousCommunityId(directCommunities.map((c) => c._id));
  if (directCommunityId) return directCommunityId;

  // 2. #tag match against a TopicPage subject slug -> its primary active community
  const taggedTopics = await TopicPage.find({
    type: { $in: COMMUNITY_CATEGORIES },
    slug: { $in: normalizedTags },
  })
    .select("_id")
    .lean();

  return resolveCommunityFromTopicPageIds(taggedTopics.map((topicPage) => topicPage._id));
}