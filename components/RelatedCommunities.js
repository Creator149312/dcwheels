import Link from "next/link";
import { Users, ChevronRight } from "lucide-react";
import { getActiveCommunitiesForSubject } from "@lib/communitySubjects";

export default async function RelatedCommunities({ topicPageId }) {
  const communities = await getActiveCommunitiesForSubject(topicPageId);
  if (communities.length === 0) return null;

  const [primary, ...secondary] = communities;

  return (
    <div aria-label="Related communities" className="flex flex-wrap items-center gap-1.5">
      <Link
        href={`/c/${primary.slug}`}
        className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-muted/40 px-3 py-1 text-xs font-semibold text-muted-foreground hover:border-foreground/25 hover:text-foreground transition-colors"
      >
        <Users className="w-3.5 h-3.5 shrink-0" />
        <span className="whitespace-nowrap">{primary.name} Community</span>
        <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" />
      </Link>
      {secondary.map((community) => (
        <Link
          key={String(community._id)}
          href={`/c/${community.slug}`}
          className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-muted/30 px-2.5 py-1 text-xs font-medium text-muted-foreground hover:border-foreground/25 hover:text-foreground transition-colors"
        >
          <Users className="w-3 h-3 shrink-0" />
          <span className="whitespace-nowrap">{community.name}</span>
        </Link>
      ))}
    </div>
  );
}
