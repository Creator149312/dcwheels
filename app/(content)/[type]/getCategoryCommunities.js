import { unstable_cache } from "next/cache";
import { connectMongoDB } from "@lib/mongodb";
import Community from "@models/community";
import Follow from "@models/follow";

async function fetchCategoryCommunities(type) {
  await connectMongoDB();
  const communities = await Community.find({ status: "active", categories: type })
    .select("name slug description categories")
    .sort({ name: 1, _id: 1 })
    .limit(16)
    .lean();

  if (!communities.length) return [];

  const followerCounts = await Follow.aggregate([
    {
      $match: {
        entityType: "community",
        entityId: { $in: communities.map((community) => community._id) },
      },
    },
    { $group: { _id: "$entityId", count: { $sum: 1 } } },
  ]);
  const countById = new Map(followerCounts.map((entry) => [String(entry._id), entry.count]));

  return communities
    .map((community) => ({
      id: String(community._id),
      name: community.name,
      slug: community.slug,
      description: community.description || "",
      categories: community.categories || [],
      followerCount: countById.get(String(community._id)) || 0,
    }))
    .sort((a, b) => b.followerCount - a.followerCount || a.name.localeCompare(b.name));
}

export const getCachedCategoryCommunities = unstable_cache(
  fetchCategoryCommunities,
  ["category-active-communities-v1"],
  { revalidate: 300, tags: ["community-recommendations"] }
);