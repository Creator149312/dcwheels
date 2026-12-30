import { notFound, permanentRedirect } from "next/navigation";
import mongoose from "mongoose";
import { getServerSession } from "next-auth";
import { authOptions } from "@app/api/auth/[...nextauth]/route";
import { getListByIdCached } from "@lib/lists";
import ListDetailClient from "./ListDetailClient";
import { getListUrl } from "@utils/UrlHandler";
import { buildOgImageUrl, extractListItemLabels } from "@utils/ogHelpers";

// ISR: list data is cached across requests and busted by revalidateTag
// whenever a mutation API route runs. Public lists remain cacheable; private
// lists trigger a server-side ownership check which makes that request dynamic.
export const revalidate = 604800; // 7 days — tag-busted instantly on mutations

export async function generateMetadata({ params }) {
  const { slugId } = await params;
  const list = await getListByIdCached(slugId);

  if (!list || list.isDeleted) {
    return {
      title: "List Not Found",
      description: "The requested list does not exist.",
      robots: "noindex",
    };
  }

  const isPublic = list.isPublic ?? true;

  // Session-free metadata: Private lists return noindex robots metadata
  // without calling getServerSession, preserving ISR / edge caching for public lists.
  // Ownership verification is enforced in ListDetailPage body.
  if (!isPublic && !list.isSystem) {
    return {
      title: "Private List",
      description: "This list is private.",
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const title = list.name ? `${list.name}` : "User List";
  const formatLabel =
    list.format === "tiered"
      ? "Tier List"
      : list.format === "ranked"
        ? "Ranked List"
        : "List";
  const itemLabels = extractListItemLabels(list.items || []);
  const itemCount = Math.max(Number(list.itemCount) || 0, itemLabels.length);
  const canonicalUrl = `https://www.spinpapa.com${getListUrl(list)}`;

  const description =
    list.description?.trim()?.length > 0
      ? list.description
      : itemLabels.length > 0
        ? `${formatLabel} (${itemCount} items): ${itemLabels.slice(0, 4).join(", ")} — explore or remix on Spinpapa.`
        : `Explore the ${formatLabel.toLowerCase()} "${title}" on Spinpapa.`;

  const ogImage = buildOgImageUrl({
    type: "list",
    title,
    author: list.authorName || "",
    badge: formatLabel,
    meta: itemCount > 0 ? `${itemCount} items · View & remix on Spinpapa` : "Explore on Spinpapa",
    items: itemLabels.slice(0, 4),
  });

  const isIndexed = list.indexed && isPublic && !list.isSystem;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    robots: {
      index: !!isIndexed,
      follow: true,
    },
    openGraph: {
      type: "website",
      siteName: "Spinpapa",
      url: canonicalUrl,
      title,
      description,
      images: [{ url: ogImage, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImage],
    },
  };
}

export default async function ListDetailPage({ params }) {
  const { slugId } = await params;
  const list = await getListByIdCached(slugId);

  if (!list || list.isDeleted) {
    notFound();
  }

  const isPublic = list.isPublic ?? true;

  // Privacy check: private lists are only visible to their owner.
  if (!isPublic && !list.isSystem) {
    const session = await getServerSession(authOptions);
    const sessionUserId = session?.user?.id ? String(session.user.id) : null;
    const listUserId = list.userId ? String(list.userId) : null;
    if (!sessionUserId || !listUserId || sessionUserId !== listUserId) {
      notFound();
    }
  }

  const canonicalUrl = getListUrl(list);
  const rawPath = `/lists/${slugId}`;

  // If list has a different canonical URL, redirect to it.
  if (canonicalUrl !== "#" && rawPath !== canonicalUrl) {
    permanentRedirect(canonicalUrl);
  }

  return (
    <ListDetailClient
      initialList={list}
      listId={list.id}
      listOwnerId={list.userId}
    />
  );
}
