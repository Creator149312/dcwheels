import { connectMongoDB } from "@/lib/mongodb";
import { getFeedItemsSafe } from "@/lib/feedService";
import InfiniteFeedStream from "@components/feed/InfiniteFeedStream";
import SearchDiscovery from "@components/search/SearchDiscovery";
import SearchResultsHeader from "@components/search/SearchResultsHeader";
import SearchTabs from "@components/search/SearchTabs";

const TOPIC_TYPES = new Set(["topics", "anime", "movie", "game", "character"]);

const FEED_PAGE_SIZE = 8;

export async function generateMetadata({ searchParams }) {
  const resolvedSearchParams = await searchParams;
  const rawQuery = resolvedSearchParams?.q;
  const query = typeof rawQuery === "string" ? rawQuery.trim() : "";

  return {
    title: query ? `Search "${query}" – Spinpapa` : "Find Spin Wheels",
    description: "Discover live VS polls, tier lists, and decision wheels on Spinpapa.",
    robots: { index: false, follow: true },
  };
}

export default async function Page({ searchParams }) {
  const resolvedSearchParams = (await searchParams) || {};
  const rawQuery = resolvedSearchParams?.q;
  const searchtitle = typeof rawQuery === "string" ? rawQuery.trim() : "";

  if (!searchtitle) {
    return (
      <div className="min-h-screen bg-background">
        <SearchDiscovery />
      </div>
    );
  }

  await connectMongoDB();

  const rawType =
    (typeof resolvedSearchParams.type === "string" && resolvedSearchParams.type) ||
    (typeof resolvedSearchParams.tab === "string" && resolvedSearchParams.tab) ||
    "top";
  const isTopicSearch = TOPIC_TYPES.has(rawType);
  const activeType = isTopicSearch ? "topics" : "top";
  const docType = isTopicSearch ? "topic" : "post,wheel,list";

  const allItems = await getFeedItemsSafe({
    q: searchtitle,
    docType,
    limit: FEED_PAGE_SIZE,
  });

  const items = allItems.slice(0, FEED_PAGE_SIZE);
  const initialNextCursor = allItems.nextCursor || null;

  const emptyMessage = isTopicSearch
    ? "No topics found matching this search."
    : "No results found. Try another search term or check back later!";

  return (
    <main className="mx-auto max-w-2xl px-0 py-2 sm:py-6">
      <div className="px-4 sm:px-0">
        <SearchResultsHeader searchtitle={searchtitle} />
        <SearchTabs q={searchtitle} activeType={activeType} />
      </div>

      <InfiniteFeedStream
        key={`${activeType}-${searchtitle}`}
        initialItems={JSON.parse(JSON.stringify(items))}
        initialNextCursor={initialNextCursor}
        q={searchtitle}
        docType={docType}
        emptyMessage={emptyMessage}
      />
    </main>
  );
}
