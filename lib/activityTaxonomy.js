import mongoose from "mongoose";
import Community from "../models/community.js";
import CommunitySubject from "../models/communitySubject.js";
import TopicPage from "../models/topicpage.js";

export const UMBRELLA_COMMUNITY_SLUGS = {
  anime: "anime",
  movie: "movies",
  game: "gaming",
};

export const CHARACTER_SOURCE_TO_COMMUNITY_SLUG = {
  Anilist: "anime",
  TMDB: "movies",
  RAWG: "gaming",
};

const communitySlugCache = new Map();
const COMMUNITY_CACHE_TTL_MS = 60_000;

export function invalidateTaxonomyCommunityCache() {
  communitySlugCache.clear();
}

export function getFallbackCommunitySlugForTopic(topicDoc = {}) {
  if (!topicDoc) return null;
  const { type, source } = topicDoc;
  if (type === "character") {
    return CHARACTER_SOURCE_TO_COMMUNITY_SLUG[source] || null;
  }
  return UMBRELLA_COMMUNITY_SLUGS[type] || null;
}

async function findTopicDoc(topicPageId) {
  if (mongoose.connection.readyState === 0 && TopicPage.findById === mongoose.Model.findById) {
    return null;
  }
  try {
    return await TopicPage.findById(topicPageId)
      .select("type source")
      .lean();
  } catch {
    return null;
  }
}

async function getActiveCommunityIdBySlug(slug) {
  if (!slug) return null;
  if (mongoose.connection.readyState === 0 && Community.findOne === mongoose.Model.findOne) {
    return null;
  }
  const now = Date.now();
  const cached = communitySlugCache.get(slug);
  if (cached && cached.expiresAt > now) {
    return cached.communityId;
  }

  const community = await Community.findOne({ slug, status: "active" })
    .select("_id")
    .lean();
  const communityId = community ? community._id : null;
  communitySlugCache.set(slug, {
    communityId,
    expiresAt: now + COMMUNITY_CACHE_TTL_MS,
  });
  return communityId;
}

function normalizeOptionalId(value) {
  if (value === undefined || value === null || value === "") return null;
  const id = String(value).trim();
  return mongoose.Types.ObjectId.isValid(id) && /^[a-f\d]{24}$/i.test(id)
    ? new mongoose.Types.ObjectId(id)
    : null;
}

export async function resolveActivityTaxonomy({ topicPageId, communityId } = {}) {
  const hasTopicPage = topicPageId !== undefined && topicPageId !== null && topicPageId !== "";
  const hasCommunity = communityId !== undefined && communityId !== null && communityId !== "";

  if (hasTopicPage && hasCommunity) {
    return { error: "Choose either a Topic Page or a Community, not both." };
  }

  const normalizedTopicPageId = normalizeOptionalId(topicPageId);
  if (hasTopicPage && !normalizedTopicPageId) {
    return { error: "Select a valid Topic Page." };
  }

  const normalizedCommunityId = normalizeOptionalId(communityId);
  if (hasCommunity && !normalizedCommunityId) {
    return { error: "Select a valid community." };
  }

  if (normalizedTopicPageId && !(await TopicPage.exists({ _id: normalizedTopicPageId }))) {
    return { error: "Topic Page not found." };
  }

  let resolvedCommunityId = normalizedCommunityId;
  if (normalizedCommunityId) {
    const isActive = await Community.exists({
      _id: normalizedCommunityId,
      status: "active",
    });
    if (!isActive) return { error: "Only active communities can be selected." };
  } else if (normalizedTopicPageId) {
    const primaryLink = await CommunitySubject.findOne({
      topicPageId: normalizedTopicPageId,
      isPrimary: true,
    })
      .select("communityId")
      .lean();

    if (primaryLink?.communityId) {
      const isActive = await Community.exists({
        _id: primaryLink.communityId,
        status: "active",
      });
      if (isActive) {
        resolvedCommunityId = primaryLink.communityId;
      }
    } else {
      const topicDoc = await findTopicDoc(normalizedTopicPageId);
      const fallbackSlug = getFallbackCommunitySlugForTopic(topicDoc);
      if (fallbackSlug) {
        resolvedCommunityId = await getActiveCommunityIdBySlug(fallbackSlug);
      }
    }
  }

  return {
    topicPageId: normalizedTopicPageId,
    communityId: resolvedCommunityId,
  };
}

export function getActivityTaxonomyUpdateSelection(body, existingDoc) {
  const hasTopicPageId = Object.prototype.hasOwnProperty.call(body, "topicPageId");
  const hasCommunityId = Object.prototype.hasOwnProperty.call(body, "communityId");

  if (!hasTopicPageId && !hasCommunityId) {
    return {
      topicPageId: existingDoc.topicPageId ?? null,
      communityId: existingDoc.communityId ?? null,
      skipResolve: true,
    };
  }

  return {
    topicPageId: hasTopicPageId ? body.topicPageId : null,
    communityId: hasCommunityId ? body.communityId : null,
    skipResolve: false,
  };
}

