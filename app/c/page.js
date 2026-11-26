import { connectMongoDB } from "@lib/mongodb";
import Community from "@models/community";
import CommunitySubject from "@models/communitySubject";
import Follow from "@models/follow";
import CommunitiesDirectoryClient from "@components/communities/CommunitiesDirectoryClient";

export const revalidate = 3600;

export const metadata = {
  title: "Explore Communities | SpinPapa",
  description: "Explore and join fan communities on SpinPapa.",
  robots: { index: false, follow: true },
  alternates: { canonical: "https://www.spinpapa.com/c" },
};

export default async function CommunitiesDirectoryPage() {
  await connectMongoDB();

  const communities = await Community.find({ status: "active" })
    .select("_id name slug categories")
    .sort({ name: 1, _id: 1 })
    .lean();

  const communityIds = communities.map((community) => community._id);
  const [followerRows, subjectRows] = communityIds.length
    ? await Promise.all([
        Follow.aggregate([
          { $match: { entityType: "community", entityId: { $in: communityIds } } },
          { $group: { _id: "$entityId", count: { $sum: 1 } } },
        ]),
        CommunitySubject.aggregate([
          { $match: { communityId: { $in: communityIds } } },
          { $group: { _id: "$communityId", count: { $sum: 1 } } },
        ]),
      ])
    : [[], []];

  const followerMap = new Map(followerRows.map((row) => [String(row._id), row.count]));
  const subjectMap = new Map(subjectRows.map((row) => [String(row._id), row.count]));
  const enriched = communities
    .map((community) => ({
      id: String(community._id),
      name: community.name,
      slug: community.slug,
      categories: community.categories || [],
      followerCount: followerMap.get(String(community._id)) || 0,
      subjectCount: subjectMap.get(String(community._id)) || 0,
    }))
    .sort(
      (a, b) =>
        b.followerCount - a.followerCount ||
        b.subjectCount - a.subjectCount ||
        a.name.localeCompare(b.name)
    );

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-4 py-8 sm:px-6">
      <h1 className="mb-6 text-xl font-bold text-foreground">Explore communities</h1>
      <CommunitiesDirectoryClient communities={enriched} />
    </main>
  );
}
