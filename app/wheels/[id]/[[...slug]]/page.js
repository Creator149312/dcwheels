import { cache, Suspense } from "react";
import ReactDOM from "react-dom";
import WheelWithInputContentEditable from "@components/WheelWithInputContentEditable";
import { notFound, permanentRedirect } from "next/navigation";
import { ensureArrayOfObjects } from "@utils/HelperFunctions";
import { getRelatedTopicPages } from "@components/actions/actions";
import dynamic from "next/dynamic";
import WheelInfoStatic from "@components/WheelInfoStatic";
import Description from "@components/description/Description";
import UniversalCommentsSection from "@components/UniversalCommentsSection";
import { getWheelUrl, parseWheelSlugId } from "@utils/UrlHandler";
import { buildOgImageUrl, extractWheelOptionLabels } from "@utils/ogHelpers";
import { connectMongoDB } from "@/lib/mongodb";
import { isWheelAdEligible } from "@/lib/adEligibility";
import Wheel from "@models/wheel";
import TopicPage from "@models/topicpage";
import Community from "@models/community";
import WheelAnalytics from "@models/wheelAnalytics";
import ViewTracker from "@components/ViewTracker";
import {
  SuspendedInfoActions,
  SuspendedHubFeed,
  SuspendedRelatedWheelsSidebar,
  InfoActionsSkeleton,
  HubFeedSkeleton,
  RelatedWheelsSidebarSkeleton,
} from "@components/WheelPageSections";

// AdsUnit has no SEO value so ssr:false removes it from the HTML entirely.
const AdsUnit = dynamic(() => import("@components/ads/AdsUnit"), {
  ssr: false,
});

// ISR: revalidate once a week.
export const revalidate = 604800; // 7 days

const WHEEL_PAGE_PROJECTION =
  "title description content data wheelData wheelPreview tags relatedTopics slug indexed isPublic userId createdBy createdAt updatedAt authorHandle authorName authorProfileImage likeCount commentCount forkedFrom diffRatio topicPageId communityId";

/**
 * React.cache() dedupes the identifier lookup between generateMetadata and the body.
 * This unified function handles:
 *   1. Compound user slugs: /wheels/[slug]-[id] -> direct findById(id)
 *   2. Bare ObjectIds: /wheels/[id] -> direct findById(id)
 *   3. Admin / SEO slugs: /wheels/[slug] -> findOne({ slug })
 */
const getCachedPageDataByIdentifier = cache(async (identifier) => {
  await connectMongoDB();

  let wheel = null;
  const parsed = parseWheelSlugId(identifier);

  if (parsed.id) {
    // 1. Compound slug (/wheels/[slug]-[id]) or bare ObjectId (/wheels/[id])
    wheel = await Wheel.findById(parsed.id)
      .select(WHEEL_PAGE_PROJECTION)
      .lean();
    if (!wheel && !parsed.isPureId) {
      // Fallback: check if the whole string was stored as a slug
      wheel = await Wheel.findOne({ slug: identifier })
        .select(WHEEL_PAGE_PROJECTION)
        .lean();
    }
  } else {
    // 2. Pure Admin / SEO slug (/wheels/[slug])
    wheel = await Wheel.findOne({ slug: parsed.slug })
      .select(WHEEL_PAGE_PROJECTION)
      .lean();
  }

  if (!wheel) return null;

  const [topicPage, community] = await Promise.all([
    wheel.topicPageId
      ? TopicPage.findById(wheel.topicPageId)
          .select("type title slug cover relatedId")
          .lean()
      : null,
    wheel.communityId
      ? Community.findById(wheel.communityId).select("name slug").lean()
      : null,
  ]);

  let forkedFrom = null;
  if (wheel.forkedFrom?.wheelId) {
    const sourceWheel = await Wheel.findOne({
      _id: wheel.forkedFrom.wheelId,
      isDeleted: { $ne: true },
      isPublic: { $ne: false },
    })
      .select("_id slug")
      .lean();

    if (sourceWheel) {
      forkedFrom = {
        ...wheel.forkedFrom,
        wheelId: sourceWheel._id.toString(),
        slug: sourceWheel.slug || null,
      };
    }
  }

  // STRUCTURE: Standardize the object for the UI
  const pageData = {
    title: wheel.title,
    description: wheel.description,
    content: wheel.content || [],
    wheel: {
      ...wheel,
      _id: wheel._id.toString(),
      topicPage: topicPage
        ? {
            _id: String(topicPage._id),
            type: topicPage.type || "",
            title: topicPage.title || "",
            slug: topicPage.slug || "",
            cover: topicPage.cover || null,
            relatedId: topicPage.relatedId ? String(topicPage.relatedId) : "",
          }
        : null,
      communityName: community?.name || "",
      communitySlug: community?.slug || "",
      forkedFrom,
    },
    isUserWheel: !wheel.indexed,
  };

  const resolvedTopics = await getRelatedTopicPages(wheel.relatedTopics);
  return { ...pageData, _relatedTopicDocs: resolvedTopics };
});

export async function generateMetadata({ params }) {
  const { id: identifier } = await params;
  const pageData = await getCachedPageDataByIdentifier(identifier);

  if (!pageData || !pageData.wheel) {
    return {
      title: "Wheel Not Found",
      robots: "noindex",
    };
  }

  const metaTitle = pageData.isUserWheel
    ? `${pageData.title} Picker Wheel`
    : pageData.title;

  const optionLabels = extractWheelOptionLabels(
    pageData.wheel?.wheelData || pageData.wheel?.data || []
  );
  const optionCount = optionLabels.length;
  const canonicalUrl = `https://www.spinpapa.com${getWheelUrl(pageData.wheel)}`;

  const description =
    pageData.description?.trim() ||
    (optionCount > 0
      ? `Spin "${pageData.title}" (${optionCount} options including ${optionLabels.slice(0, 3).join(", ")}) on Spinpapa!`
      : `Spin the "${pageData.title}" wheel on Spinpapa!`);

  // Only admin / verified indexed wheels should appear in search indexes.
  // User wheels (indexed: false) remain noindex, whether accessed by bare ID or compound slug.
  const isIndexed = !!pageData.wheel.indexed;

  const ogImage =
    pageData.wheel?.wheelPreview ||
    buildOgImageUrl({
      type: "wheel",
      title: pageData.title,
      author: pageData.wheel?.authorName || "",
      badge: "Picker Wheel",
      meta: optionCount > 0 ? `${optionCount} options · Tap to spin` : "Tap to spin on Spinpapa",
      items: optionLabels.slice(0, 4),
    });

  const ogDimensions = pageData.wheel?.wheelPreview
    ? { width: 640, height: 640 }
    : { width: 1200, height: 630 };

  return {
    title: metaTitle,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    robots: {
      index: isIndexed,
      follow: true,
    },
    openGraph: {
      type: "website",
      siteName: "Spinpapa",
      url: canonicalUrl,
      title: metaTitle,
      description,
      images: [{ url: ogImage, ...ogDimensions, alt: metaTitle }],
    },
    twitter: {
      card: "summary_large_image",
      title: metaTitle,
      description,
      images: [ogImage],
    },
  };
}

/**
 * Pre-generate the most popular SEO slugs and IDs for better performance.
 */
export async function generateStaticParams() {
  try {
    await connectMongoDB();

    // Only pre-render slug-based indexed wheels that have real traffic.
    // ID-based URLs (user wheels) are intentionally noindex and can be
    // server-rendered on demand. Sorting by total engagement (views +
    // spins) surfaces the wheels most likely to be searched/shared.
    const wheels = await Wheel.find({
      indexed: true,
      slug: { $exists: true, $ne: null, $type: "string" },
    })
      .select("slug")
      .lean();

    const wheelIds = wheels.map((w) => w._id);
    const analytics = await WheelAnalytics.find({
      wheel: { $in: wheelIds },
    })
      .select("wheel view_count spin_count")
      .lean();

    const scoreByWheel = new Map(
      analytics.map((a) => [
        String(a.wheel),
        (a.view_count || 0) + (a.spin_count || 0),
      ])
    );

    return wheels
      .filter((wheel) => wheel.slug && wheel.slug.trim().length > 0)
      .map((wheel) => ({
        id: wheel.slug.trim(),
        slug: [],
        score: scoreByWheel.get(String(wheel._id)) || 0,
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 500)
      .map(({ id, slug }) => ({ id, slug }));
  } catch (err) {
    console.error("generateStaticParams (/wheels/[id]/[[...slug]]) failed:", err);
    return [];
  }
}

export default async function UnifiedWheelPage({ params }) {
  const resolvedParams = await params;
  const { id: identifier } = resolvedParams;
  // Optional path suffix /wheels/xyz/some-text-here
  const urlSlugSuffix = resolvedParams.slug?.[0] || "";

  const pageData = await getCachedPageDataByIdentifier(identifier);

  if (!pageData || !pageData.wheel) {
    notFound(); 
  }

  // Privacy check: private wheels are only visible to their owner.
  // Public (isPublic !== false) and legacy wheels without the flag remain visible.
  const wheel = pageData.wheel;
  if (wheel.isPublic === false) {
    const sessionData = await sessionUser("_id email");
    const sessionUserId = sessionData?.userId ? String(sessionData.userId) : null;
    const wheelUserId = wheel.userId ? String(wheel.userId) : null;
    const ownsByUserId = wheelUserId && sessionUserId && sessionUserId === wheelUserId;
    if (!ownsByUserId) {
      notFound();
    }
  }

  // Canonical URL Enforcement & 308 Permanent Redirect:
  // If the wheel has a canonical slug (either an admin slug or a compound user slug)
  // and the current URL does not match it, permanently redirect to the canonical path.
  // This automatically upgrades legacy /wheels/[id] and mis-slugged links.
  const canonicalUrl = getWheelUrl(wheel);
  const currentPath = `/wheels/${identifier}`;
  if (canonicalUrl !== "#" && currentPath !== canonicalUrl) {
    permanentRedirect(canonicalUrl);
  }

  const wheelIdStr = wheel._id.toString();
  const resolvedDocs = pageData._relatedTopicDocs || { direct: [], secondary: [] };
  const displayTopics = resolvedDocs.direct || [];
  const wheelTopicPageId = pageData.wheel.topicPage?._id || null;
  const wheelCommunityId = pageData.wheel.communityId ? String(pageData.wheel.communityId) : null;
  const hubTitle = pageData.wheel.topicPage?.title || pageData.wheel.communityName || "";

  // ── LCP Optimization: Preload the critical above-the-fold pointer asset ──
  // Hoisted into document <head> via React 19 / Next.js resource hints.
  ReactDOM.preload("/smallredpointer.png", { as: "image" });

  return (
    <div className="flex flex-col max-w-7xl mx-auto w-full">
      <ViewTracker wheelId={wheelIdStr} />
      
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "WebApplication",
            name: pageData.title,
            description: pageData.description,
            applicationCategory: "BrowserApplication",
            operatingSystem: "All",
            offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
            ...(pageData.wheel.wheelPreview && { image: pageData.wheel.wheelPreview })
          }),
        }}
      />

      <div className="relative">
        <Suspense
          fallback={<div className="rounded-2xl bg-muted/50 border border-border w-full min-h-[30rem] animate-pulse" />}
        >
          <WheelWithInputContentEditable
            newSegments={ensureArrayOfObjects(pageData.wheel.data)}
            wheelPresetSettings={pageData.wheel.wheelData}
            wheelTitle={pageData.wheel.title}
            wheelPreview={pageData.wheel.wheelPreview}
            wheelSlug={pageData.wheel.slug || urlSlugSuffix}
            wheelTopicPage={pageData.wheel.topicPage}
            wheelCommunityId={wheelCommunityId}
            wheelCommunityName={pageData.wheel.communityName}
            wheelCommunitySlug={pageData.wheel.communitySlug}
            wheelIsPublic={pageData.wheel.isPublic !== false}
            relatedWheelsSlot={
              <Suspense fallback={<RelatedWheelsSidebarSkeleton />}>
                <SuspendedRelatedWheelsSidebar
                  currentWheelId={wheelIdStr}
                  topicPage={pageData.wheel.topicPage}
                  communityId={wheelCommunityId}
                  communityName={pageData.wheel.communityName}
                  communitySlug={pageData.wheel.communitySlug}
                  tags={pageData.wheel.tags}
                />
              </Suspense>
            }
            wheelId={wheelIdStr}
          />
        </Suspense>
      </div>

      <WheelInfoStatic wordsList={pageData.wheel} />

      <Suspense fallback={<InfoActionsSkeleton />}>
        <SuspendedInfoActions
          wheelId={wheelIdStr}
          wheelTitle={pageData.wheel.title}
          wheelEntityType="wheel"
          wheelSlug={pageData.wheel.slug || urlSlugSuffix} 
          authorHandle={pageData.wheel.authorHandle}
        />
      </Suspense>

      <div className="w-full px-3 text-left">
        <Description 
          pageData={pageData} 
          wordsList={pageData.wheel} 
          tags={pageData.wheel.tags} 
          relatedTopics={displayTopics}
          isTrendingTopics={false}
        />
      </div>

      <UniversalCommentsSection
        entityId={wheelIdStr}
        entityType="wheel"
        initialCount={pageData.wheel.commentCount || 0}
        mobileCollapsible={true}
        className="px-3 md:px-4"
      />

      {isWheelAdEligible(pageData.wheel) && (
        <div className="min-h-[90px] mt-1 sm:mt-2 px-0 sm:px-4">
          <AdsUnit slot="4694567949" />
        </div>
      )}

      <div className="flex justify-center px-0 sm:px-4">
        <Suspense fallback={<HubFeedSkeleton />}>
          <SuspendedHubFeed
            topicPageId={wheelTopicPageId}
            communityId={wheelCommunityId}
            hubTitle={hubTitle}
            tags={pageData.wheel.tags}
            currentWheelId={wheelIdStr}
          />
        </Suspense>
      </div>
    </div>
  );
}