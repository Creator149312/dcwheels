import Post from "../models/post.js";
import Wheel from "../models/wheel.js";
import UnifiedList from "../models/unifiedlist.js";
import { resolveActivityTaxonomy } from "./activityTaxonomy.js";

export async function syncTopicPageCommunityId(topicPageId) {
  const taxonomy = await resolveActivityTaxonomy({ topicPageId });
  if (taxonomy.error) {
    throw new Error(taxonomy.error);
  }

  const filter = { topicPageId: taxonomy.topicPageId };
  const update = { $set: { communityId: taxonomy.communityId } };
  const [posts, wheels, lists] = await Promise.all([
    Post.updateMany(filter, update),
    Wheel.updateMany(filter, update),
    UnifiedList.updateMany(filter, update),
  ]);

  return {
    communityId: taxonomy.communityId,
    updated: {
      posts: posts.modifiedCount,
      wheels: wheels.modifiedCount,
      lists: lists.modifiedCount,
    },
  };
}

export async function syncTopicPageCommunityIds(topicPageIds) {
  const ids = [...new Set(topicPageIds.map(String))];
  const results = [];
  const batchSize = 10;

  for (let start = 0; start < ids.length; start += batchSize) {
    const batch = await Promise.all(
      ids.slice(start, start + batchSize).map(syncTopicPageCommunityId)
    );
    results.push(...batch);
  }

  return results;
}
