import { cache } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import { connectMongoDB } from "@lib/mongodb";
import Community from "@models/community";
import { getTopSubjectsForCommunity } from "@lib/communitySubjects";
import { getTopicPagePath, getTopicPageTitle, normalizeCommunitySlug } from "@lib/communityUtils.mjs";
import CommunityHubClient from "@components/communities/CommunityHubClient";
import Follow from "@models/follow";

export const revalidate = 3600;

const getCommunityBySlug = cache(async (slug) => {
  await connectMongoDB();
  const normalizedSlug = normalizeCommunitySlug(slug);
  const canonical = await Community.findOne({ slug: normalizedSlug }).lean();
  if (canonical) return canonical;
  return Community.findOne({ aliases: normalizedSlug }).lean();
});

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const community = await getCommunityBySlug(slug);
  if (!community || community.status !== "active") {
    return { title: "Community not found", robots: { index: false, follow: false } };
  }

  return {
    title: `${community.name} Community | SpinPapa`,
    description: community.description || `Explore subjects and fan activity in the ${community.name} community on SpinPapa.`,
    robots: { index: false, follow: true },
    alternates: { canonical: `https://www.spinpapa.com/c/${community.slug}` },
  };
}

export default async function CommunityPage({ params }) {
  const { slug } = await params;
  const community = await getCommunityBySlug(slug);
  if (!community) notFound();

  if (community.status === "merged" && community.mergedInto) {
    const destination = await Community.findById(community.mergedInto).select("slug status").lean();
    if (destination?.status === "active") permanentRedirect(`/c/${destination.slug}`);
    notFound();
  }
  if (community.status !== "active") notFound();

  const normalizedSlug = normalizeCommunitySlug(slug);
  if (normalizedSlug !== community.slug) permanentRedirect(`/c/${community.slug}`);

  const [subjects, followerCount] = await Promise.all([
    getTopSubjectsForCommunity(community._id, 10, community.categories),
    Follow.countDocuments({
      entityType: "community",
      entityId: community._id,
    }),
  ]);
  const linkedSubjects = subjects
    .map((subject) => {
      const path = getTopicPagePath(subject);
      if (!path) return null;
      return {
        id: String(subject._id),
        type: subject.type,
        slug: subject.slug,
        title: getTopicPageTitle(subject),
        cover: subject.cover || null,
        path,
      };
    })
    .filter(Boolean);

  return (
    <CommunityHubClient
      community={{
        id: String(community._id),
        name: community.name,
        slug: community.slug,
        description: community.description || "",
        categories: community.categories || [],
      }}
      subjects={linkedSubjects}
      initialFollowerCount={followerCount}
    />
  );
}
