import HomePageContent from "@components/HomePageContent";
import { connectMongoDB } from "@/lib/mongodb";
import { getFeedItemsSafe } from "@/lib/feedService";
import Community from "@models/community";
import Follow from "@models/follow";

// ISR: re-generate at most once per 60 s instead of on every request.
// All users within that window are served from the CDN cache - zero DB hits.
export const revalidate = 60;

const FEED_PAGE_SIZE = 8;

async function getTopCommunities(limit = 10) {
  try {
    const communities = await Community.find({ status: "active" })
      .select("_id name slug")
      .sort({ name: 1, _id: 1 })
      .lean();

    if (!communities.length) return [];

    const ids = communities.map((c) => c._id);
    const followerRows = await Follow.aggregate([
      { $match: { entityType: "community", entityId: { $in: ids } } },
      { $group: { _id: "$entityId", count: { $sum: 1 } } },
    ]);
    const followerMap = new Map(followerRows.map((r) => [String(r._id), r.count]));

    return communities
      .map((c) => ({
        id: String(c._id),
        name: c.name,
        slug: c.slug,
        followerCount: followerMap.get(String(c._id)) || 0,
      }))
      .sort((a, b) => b.followerCount - a.followerCount || a.name.localeCompare(b.name))
      .slice(0, limit);
  } catch (err) {
    console.error("Homepage getTopCommunities error:", err);
    return [];
  }
}

export default async function Home() {
  await connectMongoDB();
  // Fetch initial global feed + top active communities in parallel for SSR hydration
  const [allItems, topCommunities] = await Promise.all([
    getFeedItemsSafe({ limit: FEED_PAGE_SIZE + 1 }),
    getTopCommunities(10),
  ]);
  const items = allItems.slice(0, FEED_PAGE_SIZE);
  const nextItem =
    allItems.slice(FEED_PAGE_SIZE).find((i) => {
      const dt = i._docType || i.docType;
      return dt !== "list" && dt !== "topic";
    }) || null;
  const hasInjectedSlot = items.some((i) => {
    const dt = i.docType || i._docType;
    return dt === "list" || dt === "topic";
  });
  const initialNextCursor = nextItem
    ? `${nextItem.hotScore ?? nextItem.createdAt}|${nextItem._id || nextItem.id}|${hasInjectedSlot ? 1 : 0}`
    : null;

  return (
    <HomePageContent 
      initialGlobalFeed={JSON.parse(JSON.stringify(items))}
      initialGlobalCursor={initialNextCursor}
      topCommunities={topCommunities}
    />
  );
}