import { notFound } from "next/navigation";
import { cache } from "react";
import { cookies } from "next/headers";
import { connectMongoDB } from "@/lib/mongodb";
import Post from "@models/post";
import User from "@models/user";
import PostVote from "@models/postVote";
import PostCard from "@components/PostCard";
import mongoose from "mongoose";
import dynamicLoader from "next/dynamic";
import { getPostUrl } from "@utils/UrlHandler";
import { buildOgImageUrl, buildPostShareTitle } from "@utils/ogHelpers";
import { sessionUser } from "@utils/SessionData";
import { isPostAdEligible } from "@/lib/adEligibility";
import { GUEST_COOKIE_NAME } from "@/middleware";

const AdsUnit = dynamicLoader(() => import("@components/ads/AdsUnit"), {
  ssr: false,
});

// ISR: Cache public post pages and revalidate on demand or every 5 minutes.
// Eliminates cold/warm serverless function execution and DB hits on high-volume reads.
export const revalidate = 300;

// Deduplicate database queries between generateMetadata and SinglePostPage during a single request
const getPostAndAuthor = cache(async (id) => {
  if (!mongoose.Types.ObjectId.isValid(id)) return null;

  await connectMongoDB();

  // Authors can view their own private/deleted/shadow-banned posts; everyone
  // else only sees live public content. This matches GET /api/post/[id].
  const sessionData = await sessionUser("_id").catch(() => null);
  const requestingUserId = sessionData?.userId?.toString?.() || sessionData?.userId;

  const POST_PAGE_PROJECTION =
    "userId content hasTruncation authorName authorHandle authorImage title image imageVariants images ogMeta quotedPost quotedContent contentRef entities hasPoll pollOptions isPublic isDeleted shadowBanned indexed createdAt updatedAt likeCount commentCount quoteCount shareCount tags sourceUrl expiresAt";

  const unrestrictedPost = await Post.findById(id)
    .setOptions({ includeExpired: true })
    .select(POST_PAGE_PROJECTION)
    .lean();
  if (!unrestrictedPost) return null;

  const isOwner = requestingUserId && String(unrestrictedPost.userId) === String(requestingUserId);
  const isExpired = unrestrictedPost.expiresAt && new Date(unrestrictedPost.expiresAt) <= new Date();
  const isRestricted = unrestrictedPost.isDeleted || unrestrictedPost.shadowBanned || unrestrictedPost.isPublic === false || isExpired;

  if (isRestricted && !isOwner) return null;

  const author = unrestrictedPost.userId
    ? await User.findById(unrestrictedPost.userId).select("name avatar").lean()
    : null;

  // Resolve whether the current user (registered OR guest) has already voted on this post's poll
  let userVotedOptionId = null;
  if (unrestrictedPost.hasPoll) {
    let voteQuery = null;
    if (requestingUserId) {
      voteQuery = { postId: unrestrictedPost._id, userId: requestingUserId };
    } else {
      const guestId = cookies().get(GUEST_COOKIE_NAME)?.value;
      if (guestId) {
        voteQuery = { postId: unrestrictedPost._id, guestId };
      }
    }

    if (voteQuery) {
      const existingVote = await PostVote.findOne(voteQuery)
        .select("optionId")
        .lean();
      if (existingVote) {
        userVotedOptionId = String(existingVote.optionId);
      }
    }
  }

  if (unrestrictedPost.quotedPost?.postId) {
    const quotedLive = await Post.exists({
      _id: unrestrictedPost.quotedPost.postId,
      isDeleted: { $ne: true },
      shadowBanned: { $ne: true },
      isPublic: { $ne: false },
    });
    if (!quotedLive) {
      unrestrictedPost.quotedPost = {
        postId: String(unrestrictedPost.quotedPost.postId),
        unavailable: true,
      };
    }
  }

  return { post: { ...unrestrictedPost, userVotedOptionId }, author };
});

export async function generateMetadata({ params }) {
  const { id } = await params;
  const data = await getPostAndAuthor(id);
  if (!data) {
    return { title: "Post Not Found", description: "The requested post does not exist.", robots: "noindex" };
  }

  const { post, author } = data;
  const authorName = author?.name || post.authorName || "Someone";
  const canonicalUrl = `https://www.spinpapa.com${getPostUrl(post)}`;

  // Trim description for metadata
  const raw = (post.content || "").replace(/\s+/g, " ").trim();
  const pollOptions = Array.isArray(post.pollOptions)
    ? post.pollOptions
        .map((opt) => String(opt?.text || opt?.label || "").trim())
        .filter(Boolean)
    : [];
  const isVsPoll = Boolean(post.hasPoll && pollOptions.length >= 2);

  const description = raw
    ? raw.length > 160
      ? raw.slice(0, 157).trim() + "..."
      : raw
    : isVsPoll
      ? `Vote now: ${pollOptions[0]} vs ${pollOptions[1]} on Spinpapa.`
      : `${authorName} shared a post on Spinpapa.`;

  const metaTitle = buildPostShareTitle(post, authorName);

  // Prefer WhatsApp-safe (<300KB) medium image variant if available; otherwise
  // generate a dynamic Threads/X-style 1200x630 card via /api/og.
  const uploadedImage =
    post.images?.[0]?.imageVariants?.md ||
    post.images?.[0]?.imageVariants?.lg ||
    post.images?.[0]?.url ||
    post.imageVariants?.md ||
    post.imageVariants?.lg ||
    post.image ||
    post.contentRef?.image ||
    null;

  const ogImage = uploadedImage || buildOgImageUrl({
    type: "post",
    title: raw || (isVsPoll ? `${pollOptions[0]} vs ${pollOptions[1]}` : `${authorName}'s Post`),
    sub: isVsPoll ? `Cast your vote and join the debate` : "",
    author: authorName,
    badge: isVsPoll ? "VS Poll" : "Discussion",
    meta: isVsPoll
      ? "Vote & defend your pick on Spinpapa"
      : `${post.commentCount || 0} comments · Join the debate`,
    poll: isVsPoll ? pollOptions.slice(0, 2) : [],
  });

  const isIndexed = post.isPublic && !post.isDeleted && post.indexed !== false;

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
      type: "article",
      siteName: "Spinpapa",
      url: canonicalUrl,
      title: metaTitle,
      description,
      images: [{ url: ogImage, width: 1200, height: 630, alt: metaTitle }],
    },
    twitter: {
      card: "summary_large_image",
      title: metaTitle,
      description,
      images: [ogImage],
    },
  };
}

export default async function SinglePostPage({ params }) {
  const { id } = await params;

  const data = await getPostAndAuthor(id);
  if (!data) {
    notFound();
  }

  const { post, author } = data;

  // Structure the post for the PostCard component
  const postData = {
    ...post,
    id: post._id.toString(),
    _id: post._id.toString(),
    authorName: author?.name || "Someone",
    authorAvatar: author?.avatar || null,
  };

  return (
    <main className="max-w-2xl mx-auto px-0 py-0 sm:px-6 sm:py-6">
      <div className="mb-3 sm:mb-6 border-b sm:border border-border/60 bg-card rounded-none sm:rounded-xl overflow-hidden">
        <PostCard post={postData} defaultOpenComments={true} />
      </div>

      {isPostAdEligible(post) && (
        <div className="min-h-[90px] my-3 sm:my-6">
          <AdsUnit slot="4694567949" />
        </div>
      )}
    </main>
  );
}
