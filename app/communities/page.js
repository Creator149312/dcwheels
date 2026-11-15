import Link from "next/link";
import { Users, ArrowRight, Sparkles } from "lucide-react";
import { connectMongoDB } from "@lib/mongodb";
import Community from "@models/community";
import CommunitySubject from "@models/communitySubject";
import Follow from "@models/follow";
import FollowButton from "@components/FollowButton";

export const revalidate = 3600;

export const metadata = {
  title: "Fan Communities | SpinPapa",
  description:
    "Explore fan communities on SpinPapa. Follow your favorite fandoms, build tier lists, spin decision wheels, and join the debate.",
  alternates: { canonical: "https://www.spinpapa.com/communities" },
};

const CATEGORY_LABELS = {
  anime: "Anime",
  movie: "Movies",
  game: "Games",
  character: "Characters",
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

      {enriched.length === 0 ? (
        <div className="py-16 text-center">
          <p className="text-sm text-muted-foreground">No active communities yet.</p>
        </div>
      ) : (
        <section className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Active communities">
          {enriched.map((community) => (
            <article
              key={community.id}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-5 transition-colors hover:border-primary/40"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <Link href={`/communities/${community.slug}`} className="group flex items-center gap-3 min-w-0">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <Users size={18} aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <h2 className="truncate text-base font-bold text-foreground group-hover:text-primary">
                        {community.name}
                      </h2>
                      <span className="text-xs text-muted-foreground">
                        {community.subjectCount} {community.subjectCount === 1 ? "subject" : "subjects"}
                      </span>
                    </span>
                  </Link>
                  <FollowButton
                    entityType="community"
                    entityId={community.id}
                    initialCount={community.followerCount}
                    className="px-3 py-1 text-xs shrink-0"
                  />
                </div>

                {community.description && (
                  <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                    {community.description}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-3">
                <div className="flex flex-wrap gap-1.5">
                  {community.categories.map((cat) => (
                    <Link
                      key={cat}
                      href={`/${cat}`}
                      className="rounded border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:text-primary"
                    >
                      {CATEGORY_LABELS[cat] || cat}
                    </Link>
                  ))}
                </div>
                <Link
                  href={`/communities/${community.slug}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline shrink-0"
                >
                  <span>Explore</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </article>
          ))}
        </section>
      )}
    </main>
  );
}
