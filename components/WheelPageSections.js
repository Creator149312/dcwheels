import { cache } from "react";
import dynamic from "next/dynamic";
import mongoose from "mongoose";
import { getWheelMeta } from "@components/actions/actions";
import { getFeedItemsSafe } from "@/lib/feedService";
import { connectMongoDB } from "@/lib/mongodb";
import Wheel from "@models/wheel";
import WheelAnalytics from "@models/wheelAnalytics";
import { getWheelUrl } from "@utils/UrlHandler";
import WheelInfoActions from "@components/WheelInfoActions";
import WheelRightSidebar from "@components/WheelRightSidebar";

// Lazy-load the heavy infinite stream module so it does not block main-thread
// execution, wheel canvas initialization, or TBT on first paint.
const InfiniteFeedStream = dynamic(
  () => import("@components/feed/InfiniteFeedStream"),
  { ssr: false }
);

// Cache getWheelMeta so SuspendedInfoActions resolves from a single DB round-trip per render.
export const getCachedWheelMeta = cache(async (wheelId) => {
  return getWheelMeta(wheelId, null);
});

// ---------------------------------------------------------------------------
// Skeletons / Fallbacks
// ---------------------------------------------------------------------------

export function InfoActionsSkeleton() {
  return (
    <div className="h-14 mt-1 mx-4 rounded-lg bg-muted animate-pulse w-full text-left" />
  );
}

export function HubFeedSkeleton() {
  return (
    <div className="w-full max-w-3xl mx-auto px-4 space-y-6 mt-12 pb-20">
      <div className="flex items-center gap-2 mb-6">
        <div className="w-1.5 h-6 bg-primary rounded-full" />
        <div className="h-6 w-48 bg-muted animate-pulse rounded" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {[...Array(6)].map((_, i) => (
          <div key={i} className="h-72 bg-muted/40 rounded-2xl animate-pulse" />
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Async Server Components
// ---------------------------------------------------------------------------

export async function SuspendedInfoActions({ wheelId, wheelTitle, wheelEntityType, wheelSlug, authorHandle }) {
  const initialMeta = await getCachedWheelMeta(wheelId);
  return (
    <WheelInfoActions
      wheelId={wheelId}
      wheelTitle={wheelTitle}
      wheelEntityType={wheelEntityType}
      wheelSlug={wheelSlug}
      authorHandle={authorHandle}
      initialMeta={initialMeta}
    />
  );
}

export function RelatedWheelsSidebarSkeleton() {
  return (
    <div className="space-y-3 p-1">
      <div className="h-14 rounded-xl bg-muted/60 animate-pulse" />
      <div className="h-3 w-20 rounded bg-muted/50 animate-pulse mt-3" />
      {[1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="flex items-center gap-2.5 p-1.5 animate-pulse">
          <div className="w-11 h-11 rounded-lg bg-muted/60 flex-shrink-0" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3 bg-muted/60 rounded w-4/5" />
            <div className="h-2.5 bg-muted/40 rounded w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * SuspendedRelatedWheelsSidebar — desktop right rail next to the wheel.
 * Shows 1 contextual Topic/Community hub anchor + up to 6 "Spin Next" wheels
 * scoped by topicPageId -> communityId -> tags -> global hot fallback.
 */
export async function SuspendedRelatedWheelsSidebar({
  currentWheelId = null,
  topicPage = null,
  communityId = null,
  communityName = "",
  communitySlug = "",
  tags = [],
}) {
  const MAX_WHEELS = 6;
  const hub =
    topicPage?.type && topicPage?.slug && topicPage?.title
      ? {
          href: `/${topicPage.type}/${topicPage.slug}`,
          title: topicPage.title,
          label: topicPage.type ? `${topicPage.type} hub` : "Topic hub",
          image: topicPage.cover || null,
        }
      : communitySlug && communityName
        ? {
            href: `/c/${communitySlug}`,
            title: communityName,
            label: "Community",
            image: null,
          }
        : null;

  let relatedWheels = [];

  try {
    await connectMongoDB();

    const baseFilter = {
      isPublic: { $ne: false },
      isDeleted: { $ne: true },
    };

    const excludeIds = [];
    if (currentWheelId && mongoose.Types.ObjectId.isValid(String(currentWheelId))) {
      excludeIds.push(new mongoose.Types.ObjectId(String(currentWheelId)));
    }

    const projection = "_id title slug wheelPreview indexed";
    const sort = { hotScore: -1, createdAt: -1 };

    const fetchBucket = async (extraFilter) => {
      const remaining = MAX_WHEELS - relatedWheels.length;
      if (remaining <= 0) return;

      const filter = {
        ...baseFilter,
        ...extraFilter,
        ...(excludeIds.length > 0 ? { _id: { $nin: excludeIds } } : {}),
      };

      const docs = await Wheel.find(filter)
        .select(projection)
        .sort(sort)
        .limit(remaining)
        .lean();

      for (const doc of docs) {
        excludeIds.push(doc._id);
        relatedWheels.push(doc);
      }
    };

    if (topicPage?._id && mongoose.Types.ObjectId.isValid(String(topicPage._id))) {
      await fetchBucket({ topicPageId: new mongoose.Types.ObjectId(String(topicPage._id)) });
    }

    if (relatedWheels.length < MAX_WHEELS && communityId && mongoose.Types.ObjectId.isValid(String(communityId))) {
      await fetchBucket({ communityId: new mongoose.Types.ObjectId(String(communityId)) });
    }

    const cleanTags = Array.isArray(tags)
      ? tags.map((t) => String(t || "").trim()).filter(Boolean).slice(0, 5)
      : [];
    if (relatedWheels.length < MAX_WHEELS && cleanTags.length > 0) {
      await fetchBucket({ tags: { $in: cleanTags } });
    }

    if (relatedWheels.length < MAX_WHEELS) {
      await fetchBucket({});
    }

    const wheelIds = relatedWheels.map((w) => w._id);
    const analytics = wheelIds.length
      ? await WheelAnalytics.find({ wheel: { $in: wheelIds } })
          .select("wheel spin_count")
          .lean()
      : [];
    const spinsById = new Map(
      analytics.map((a) => [String(a.wheel), Number(a.spin_count) || 0])
    );

    relatedWheels = relatedWheels.map((w) => ({
      id: String(w._id),
      title: w.title || "Untitled Wheel",
      href: getWheelUrl(w),
      preview: w.wheelPreview || null,
      spinCount: spinsById.get(String(w._id)) || 0,
    }));
  } catch (err) {
    console.error("[SuspendedRelatedWheelsSidebar] fetch failed:", err);
  }

  return <WheelRightSidebar hub={hub} wheels={relatedWheels} />;
}

/**
 * SuspendedHubFeed — brings a full mixed fandom feed (posts, wheels, lists)
 * underneath the fold, complementing the desktop "Spin Next" wheel sidebar.
 *
 * Scope priority:
 *   1. topicPageId (automatically cascades to primary community via feedService)
 *   2. communityId
 *   3. tags
 *   4. Global hot fallback if still sparse
 */
export async function SuspendedHubFeed({
  topicPageId = null,
  communityId = null,
  hubTitle = "",
  tags = [],
  currentWheelId = null,
}) {
  const limit = 8;
  const docType = "post,wheel,list";
  const tagString = Array.isArray(tags) && tags.length > 0 ? tags.join(",") : "";

  let scopeMode = "global";
  let initialItems = [];

  if (topicPageId) {
    scopeMode = "topic";
    initialItems = await getFeedItemsSafe({
      topicPageId: String(topicPageId),
      limit: limit + 1,
      docType,
    });
  } else if (communityId) {
    scopeMode = "community";
    initialItems = await getFeedItemsSafe({
      communityId: String(communityId),
      limit: limit + 1,
      docType,
    });
  } else if (tagString) {
    scopeMode = "tag";
    initialItems = await getFeedItemsSafe({
      tag: tagString,
      limit: limit + 1,
      docType,
    });
  }

  let nextCursor = initialItems?.nextCursor || null;

  // Backfill with global hot feed if the scoped query returned fewer than 3 items.
  if (initialItems.length < 3) {
    const trending = await getFeedItemsSafe({
      limit: limit + 1,
      docType,
    });
    const seen = new Set(initialItems.map((i) => String(i._id || i.id)));
    for (const item of trending) {
      const id = String(item._id || item.id);
      if (!seen.has(id)) {
        seen.add(id);
        initialItems.push(item);
      }
    }
    if (scopeMode === "global" || !nextCursor) {
      scopeMode = "global";
      nextCursor = trending?.nextCursor || null;
    }
  }

  // Exclude the current wheel from its own feed.
  const items = initialItems
    .filter((item) => String(item._id || item.id) !== String(currentWheelId))
    .slice(0, limit);

  if (items.length === 0) return null;

  const heading = hubTitle ? `More in ${hubTitle}` : "More to Explore";

  return (
    <div className="w-full max-w-2xl px-0 sm:px-4 text-left mt-4 md:mt-8 pb-20 border-t border-border/10 pt-4 md:pt-8 bg-card/5 mx-auto">
      <div className="px-3 sm:px-0 mb-3">
        <h2 className="text-sm font-bold tracking-tight text-foreground">
          {heading}
        </h2>
      </div>
      <InfiniteFeedStream
        topicPageId={scopeMode === "topic" ? String(topicPageId) : null}
        communityId={scopeMode === "community" ? String(communityId) : null}
        tag={scopeMode === "tag" ? tagString : undefined}
        initialItems={items}
        initialNextCursor={nextCursor}
        docType={docType}
        currentContextId={currentWheelId}
      />
    </div>
  );
}
