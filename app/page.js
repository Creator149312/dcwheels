import HomePageContent from "@components/HomePageContent";
import { connectMongoDB } from "@/lib/mongodb";
import { getFeedItemsSafe } from "@/lib/feedService";

// ISR: re-generate at most once per 60 s instead of on every request.
// All users within that window are served from the CDN cache - zero DB hits.
export const revalidate = 60;

const FEED_PAGE_SIZE = 8;

export default async function Home() {
  await connectMongoDB();
  const items = await getFeedItemsSafe({ limit: FEED_PAGE_SIZE });
  const initialNextCursor = items.nextCursor || null;

  return (
    <HomePageContent 
      initialGlobalFeed={JSON.parse(JSON.stringify(items))}
      initialGlobalCursor={initialNextCursor}
    />
  );
}