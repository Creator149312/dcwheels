import { Sparkles } from "lucide-react";
import { connectMongoDB } from "@lib/mongodb";
import Community from "@models/community";
import CommunitySubject from "@models/communitySubject";
import Follow from "@models/follow";
import CommunitiesDirectoryClient from "@components/communities/CommunitiesDirectoryClient";

export const revalidate = 3600;

export const metadata = {
  title: "Fan Communities | SpinPapa",
  description:
    "Explore fan communities on SpinPapa. Follow your favorite fandoms, build tier lists, spin decision wheels, and join the debate.",
  robots: { index: false, follow: true },
  alternates: { canonical: "https://www.spinpapa.com/communities" },
};

export default async function CommunitiesDirectoryPage() {
  await connectMongoDB();

  const communities = await Community.find({ status: "active" })
    .select("_id name slug description categories")
    .sort({ name: 1, _id: 1 })
    .lean();

  const communityIds = communities.map((c) => c._id);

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

  const followerMap = new Map(followerRows.map((r) => [String(r._id), r.count]));
  const subjectMap = new Map(subjectRows.map((r) => [String(r._id), r.count]));

  const enriched = communities
    .map((c) => ({
      id: String(c._id),
      name: c.name,
      slug: c.slug,
      description: c.description || "",
      categories: c.categories || [],
      followerCount: followerMap.get(String(c._id)) || 0,
      subjectCount: subjectMap.get(String(c._id)) || 0,
    }))
    .sort((a, b) => b.followerCount - a.followerCount || b.subjectCount - a.subjectCount || a.name.localeCompare(b.name));

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-4 py-8 sm:px-6">
      <header className="border-b border-border pb-6">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
          <Sparkles className="h-3.5 w-3.5" />
          <span>Fandom Hubs</span>
        </div>
        <h1 className="mt-3 text-3xl font-bold text-foreground">Communities</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Follow communities to bring their posts, wheels, and tier lists into your For You feed.
        </p>
      </header>

      <CommunitiesDirectoryClient communities={enriched} />
    </main>
  );
}
