import mongoose from "mongoose";
import Community from "../models/community.js";
import CommunitySubject from "../models/communitySubject.js";
import TopicPage from "../models/topicpage.js";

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

    if (
      primaryLink?.communityId &&
      await Community.exists({
        _id: primaryLink.communityId,
        status: "active",
      })
    ) {
      resolvedCommunityId = primaryLink.communityId;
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

