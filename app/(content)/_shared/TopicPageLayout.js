/**
 * app/(content)/_shared/TopicPageLayout.js
 *
 * Server component — shared JSX template used by all type-specific pages
 * (movie, anime, game, character). Receives fully-resolved data as props,
 * does no data-fetching of its own.
 *
 * Ads are dynamic({ ssr: false }) so empty <ins> elements are never included
 * in SSR HTML, preventing CLS when AdSense expands the slots on hydration.
 */

import { Suspense } from "react";
import ReactDOM from "react-dom";
import { EntityTrackingProvider } from "@components/EntityTrackingProvider";
import RelatedCommunities from "@components/RelatedCommunities";
import { TopicPageHeader } from "./TopicThreadsView";
import {
  SuspendedFeedStream,
  FeedSkeleton,
} from "./SuspendedSections";

function buildHeroTopicData(type, pageDoc, displayTitle) {
  const ratingAvg =
    pageDoc.rating?.count > 0
      ? Math.round((pageDoc.rating.totalScore / pageDoc.rating.count) * 10) / 10
      : null;

  const yesVotes = pageDoc.worthIt?.yes || 0;
  const noVotes = pageDoc.worthIt?.no || 0;
  const mehVotes = pageDoc.worthIt?.meh || 0;
  const totalWorthVotes = yesVotes + noVotes + mehVotes;
  const worthItPct =
    totalWorthVotes > 0 ? Math.round((yesVotes / totalWorthVotes) * 100) : null;

  return {
    _id: String(pageDoc._id),
    id: String(pageDoc._id),
    relatedId: String(pageDoc.relatedId || pageDoc._id),
    type,
    topicType: type,
    title: displayTitle,
    name: displayTitle,
    slug: pageDoc.slug,
    cover: pageDoc.cover || null,
    description: pageDoc.description || "",
    releaseYear: pageDoc.details?.releaseYear || null,
    studioOrDirector:
      pageDoc.details?.studio ||
      pageDoc.details?.director ||
      pageDoc.details?.platform ||
      null,
    episodes: pageDoc.details?.episodes || null,
    runtime: pageDoc.details?.runtime || null,
    tags: Array.isArray(pageDoc.tags) ? pageDoc.tags : [],
    rating: ratingAvg,
    ratingCount: pageDoc.rating?.count || 0,
    worthItPct,
    wheelsCount: pageDoc.wheels || 0,
  };
}

export default async function TopicPageLayout({
  type,
  pageDoc,
  relatedPages,
  displayTitle,
  relatedId,
  initialFeed = [],
  tag = null,
  relatedPagesPromise,
  feedPromise,
}) {
  const finalRelatedPagesPromise = relatedPagesPromise || Promise.resolve(relatedPages || []);
  const finalFeedPromise = feedPromise || Promise.resolve(initialFeed || []);
  const heroTopic = buildHeroTopicData(type, pageDoc, displayTitle);

  // ── LCP Optimization: Preconnect to external image CDNs per topic type ────
  if (type === "movie" || type === "tv") {
    ReactDOM.preconnect("https://image.tmdb.org", { crossOrigin: "anonymous" });
  } else if (type === "anime" || type === "character") {
    ReactDOM.preconnect("https://s4.anilist.co", { crossOrigin: "anonymous" });
  } else if (type === "game") {
    ReactDOM.preconnect("https://media.rawg.io", { crossOrigin: "anonymous" });
  }
  if (pageDoc?.cover && typeof pageDoc.cover === "string" && pageDoc.cover.startsWith("http")) {
    try {
      const coverOrigin = new URL(pageDoc.cover).origin;
      ReactDOM.preconnect(coverOrigin, { crossOrigin: "anonymous" });
    } catch {}
  }

  return (
    <EntityTrackingProvider entityId={String(pageDoc._id)}>
      <main className="mx-auto min-h-screen max-w-2xl px-0 py-5">
        {/* 1. Threads-style Header with H1, status button, (...) menu, and synopsis */}
        <div className="px-4 sm:px-0">
          <TopicPageHeader
            topic={heroTopic}
            communitySlot={
              <Suspense fallback={null}>
                <RelatedCommunities topicPageId={pageDoc._id} />
              </Suspense>
            }
          />
        </div>

        {/* 2. Rounded Feed Container with Top/Recent tabs + "Post about ..." + Stream */}
        <Suspense fallback={<FeedSkeleton />}>
          <SuspendedFeedStream
            feedPromise={finalFeedPromise}
            relatedPagesPromise={finalRelatedPagesPromise}
            type={type}
            relatedId={relatedId}
            topicPageId={pageDoc._id}
            tag={tag}
            displayTitle={displayTitle}
            slug={pageDoc.slug}
            cover={pageDoc.cover || null}
          />
        </Suspense>
      </main>
    </EntityTrackingProvider>
  );
}
