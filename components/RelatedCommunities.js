import Link from "next/link";
import { Users, ChevronRight } from "lucide-react";
import { getActiveCommunitiesForSubject } from "@lib/communitySubjects";

export default async function RelatedCommunities({ topicPageId }) {
  const communities = await getActiveCommunitiesForSubject(topicPageId);
  if (communities.length === 0) return null;

  const [primary, ...secondary] = communities;

  return (
    <div aria-label="Related communities" className="my-2 flex flex-wrap items-center gap-1.5">
      <Link
        href={`/communities/${primary.slug}`}
        className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/10 border border-indigo-500/25 px-3 py-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/15 transition"
      >
        <Users className="w-3.5 h-3.5 shrink-0" />
        <span>Part of {primary.name} Community</span>
        <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-75" />
      </Link>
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
