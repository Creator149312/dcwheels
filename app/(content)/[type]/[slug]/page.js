/**
 * app/(content)/[type]/[slug]/page.js
 *
 * Generic content pages (Movie, TV, Anime, Game) — ISR, 7-day revalidation.
 * Uses shared TopicPageLayout and lib/feedService for cursor pagination.
 */

import { cache } from "react";
import { notFound } from "next/navigation";
import { connectMongoDB } from "@/lib/mongodb";
import { getFeedItemsSafe } from "@/lib/feedService";
import {
  extractId,
  resolveTitle,
  buildPageMetadata,
  getRelatedPages,
} from "@lib/topicPage";
import TopicPageContentWrapper from "@components/TopicPageContentWrapper";
import TopicPageLayout from "@app/(content)/_shared/TopicPageLayout";

// Topic metadata is stable — 30-day revalidation to reduce Vercel invocation costs.
// Dynamic sections (feed, votes, tracking status) are fetched fresh per request.
export const revalidate = 2592000;

/**
 * Shared Topic Fetcher (Cached)
 */
const getCachedTopicPage = cache(async (type, relatedId) => {
  await connectMongoDB();
  // Dynamic import to keep this bundle small and avoid circular deps
  const { getOrCreateTopicPage } = await import("@lib/topicPageLogic"); 
  return getOrCreateTopicPage(type, relatedId);
});

export async function generateMetadata({ params }) {
  const { type, slug } = await params;
  const relatedId = extractId(slug);
  if (!relatedId) return { title: "Not Found" };

  const pageDoc = await getCachedTopicPage(type, relatedId);
  if (!pageDoc) return { title: "Not Found" };

  return buildPageMetadata(type, slug, pageDoc);
}

export default async function GenericTopicPage({ params }) {
  const { type, slug } = await params;
  const relatedId = extractId(slug);
  if (!relatedId) notFound();

  const pageDoc = await getCachedTopicPage(type, relatedId);
  if (!pageDoc) notFound();

  const displayTitle = resolveTitle(pageDoc);

  const relatedPagesPromise = getRelatedPages(pageDoc.tags || [], pageDoc._id);
  const feedPromise = getFeedItemsSafe({ 
    type, 
    externalId: String(relatedId),
    topicPageId: String(pageDoc._id),
    limit: 9,
    docType: "post,wheel,list"
  });

  return (
    <TopicPageContentWrapper>
      <TopicPageLayout
        type={type}
        pageDoc={pageDoc}
        displayTitle={displayTitle}
        relatedId={relatedId}
        tag={displayTitle}
        relatedPagesPromise={relatedPagesPromise}
        feedPromise={feedPromise}
      />
    </TopicPageContentWrapper>
  );
}
