/**
 * app/(content)/movie/[slug]/page.js
 *
 * Movie content pages — ISR, 1-day revalidation.
 *
 * Only TMDB imports live here. @spkrbox/anilist and RAWG fetchers are
 * absent from this bundle entirely — they only exist in anime/ and game/.
 */

import { cache } from "react";
import { notFound } from "next/navigation";
import { connectMongoDB } from "@/lib/mongodb";
import TopicPage from "@/models/topicpage";
import { slugify } from "@utils/HelperFunctions";
import { getFeedItemsSafe } from "@/lib/feedService";
import {
  extractId,
  resolveTitle,
  optimizeTitle,
  buildPageMetadata,
  buildAffiliateLinks,
  getRelatedPages,
  rewriteAndPersist,
  fetchMovieExtras,
} from "@lib/topicPage";
import TopicPageContentWrapper from "@components/TopicPageContentWrapper";
import TopicPageLayout from "@app/(content)/_shared/TopicPageLayout";

// Topic metadata is stable — 30-day revalidation to reduce Vercel invocation costs.
// Dynamic sections (feed, votes, tracking status) are fetched fresh per request.
export const revalidate = 2592000;

// React.cache() deduplicates between generateMetadata and the page body.
const getCachedMoviePage = cache(async (relatedId) => {
  await connectMongoDB();
  const { getOrCreateTopicPage } = await import("@lib/topicPageLogic");
  return getOrCreateTopicPage("movie", relatedId);
});

// ---------------------------------------------------------------------------
// Next.js exports
// ---------------------------------------------------------------------------

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const relatedId = extractId(slug);
  if (!relatedId) return { title: "Not Found", description: "Content not found." };

  const pageDoc = await getCachedMoviePage(relatedId);
  if (!pageDoc) return { title: "Not Found", description: "Content not found." };

  return buildPageMetadata("movie", slug, pageDoc);
}

export default async function MoviePage({ params }) {
  const { slug } = await params;
  const relatedId = extractId(slug);
  if (!relatedId) notFound();

  const pageDoc = await getCachedMoviePage(relatedId);
  if (!pageDoc) notFound();

  const displayTitle = resolveTitle(pageDoc);

  // Slow external and DB fetches are kicked off as Promises (no await)
  const extrasPromise = fetchMovieExtras(relatedId);
  const relatedPagesPromise = getRelatedPages(pageDoc.tags || [], pageDoc._id);
  const feedPromise = getFeedItemsSafe({ 
    type: "movie", 
    externalId: String(relatedId),
    topicPageId: String(pageDoc._id),
    limit: 9,
    docType: "post,wheel,list"
  });

  return (
    <TopicPageContentWrapper>
      <TopicPageLayout
        type="movie"
        pageDoc={pageDoc}
        displayTitle={displayTitle}
        affiliateLinks={buildAffiliateLinks("movie", displayTitle)}
        relatedId={relatedId}
        tag={displayTitle}
        extrasPromise={extrasPromise}
        relatedPagesPromise={relatedPagesPromise}
        charactersPromise={Promise.resolve([])} // Cast carousel disabled for movies for now
        feedPromise={feedPromise}
      />
    </TopicPageContentWrapper>
  );
}
