import { connectMongoDB } from "@lib/mongodb";
import Community from "@models/community";

const BASE_URL = "https://www.spinpapa.com";

export const revalidate = 3600;

export default async function sitemap() {
  await connectMongoDB();

  const communities = await Community.find({
    status: "active",
  })
    .select("_id slug updatedAt")
    .lean();

  if (!communities.length) return [];

  return communities
    .map((community) => ({
      url: `${BASE_URL}/c/${community.slug}`,
      lastModified: community.updatedAt ? new Date(community.updatedAt) : new Date(),
    }));
}
