import Link from "next/link";
import { Users, ChevronRight } from "lucide-react";
import { getActiveCommunitiesForSubject } from "@lib/communitySubjects";
import Follow from "@models/follow";
import FollowButton from "@components/FollowButton";

export default async function RelatedCommunities({ topicPageId }) {
  const communities = await getActiveCommunitiesForSubject(topicPageId);
  if (communities.length === 0) return null;

  const [primary, ...secondary] = communities;
  const primaryFollowerCount = await Follow.countDocuments({
    entityType: "community",
    entityId: primary._id,
  });

  return (
    <div aria-label="Related communities" className="my-2.5 flex flex-wrap items-center gap-2">
      <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/25 bg-indigo-500/10 py-1 pl-3 pr-1.5">
        <Link
          href={`/communities/${primary.slug}`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:underline"
        >
          <Users className="w-3.5 h-3.5 shrink-0" />
          <span>{primary.name} Community</span>
          <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-75" />
        </Link>
        <FollowButton
          entityType="community"
          entityId={String(primary._id)}
          initialCount={primaryFollowerCount}
          className="px-2.5 py-0.5 text-[11px]"
        />
      </div>
      {secondary.map((community) => (
        <Link
          key={String(community._id)}
          href={`/communities/${community.slug}`}
          className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2.5 py-1 text-xs font-medium text-muted-foreground hover:border-primary/40 hover:text-foreground transition"
        >
          <Users className="w-3 h-3 shrink-0" />
          <span>{community.name}</span>
        </Link>
      ))}
    </div>
  );
}
