import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { revalidateTag, revalidatePath } from "next/cache";
import { connectMongoDB } from "@lib/mongodb";
import Post from "@models/post";
import PostVote from "@models/postVote";
import UnifiedList from "@models/unifiedlist";
import Wheel from "@models/wheel";
import { sessionUser } from "@utils/SessionData";
import { cleanupBlobAssets } from "@lib/blob-cleanup";
import { validateContentSafety } from "@lib/contentSafety";
import { updateTagCounts } from "@lib/tagUpdateHelper";
import {
  getActivityTaxonomyUpdateSelection,
  resolveActivityTaxonomy,
} from "@lib/activityTaxonomy";
import { normalizeWheelResult } from "@lib/wheelResult";
import {
  validatePollOptions,
  normalizePostEntities,
  validatePostImages,
} from "@lib/postValidation";

const POST_API_PROJECTION =
  "userId content wheelResult hasTruncation authorName authorHandle authorImage title image imageVariants images ogMeta quotedPost quotedContent contentRef entities topicPageId communityId hasPoll pollOptions isPublic isDeleted shadowBanned indexed createdAt updatedAt likeCount commentCount quoteCount shareCount tags sourceUrl expiresAt";

function getPostImageUrls(post) {
  const images = Array.isArray(post.images) && post.images.length > 0
    ? post.images
    : post.image
    ? [{ image: post.image, imageVariants: post.imageVariants }]
    : [];
  return [...new Set(
    images.flatMap((image) => [image.image, ...Object.values(image.imageVariants || {})])
      .filter((url) => typeof url === "string" && url)
  )];
}

/**
 * GET /api/post/[id]
 *
 * Fetches a post by ID. Public posts are visible to anyone.
 * Private, deleted, or shadow-banned posts are visible only to the author.
 */
export async function GET(req, { params }) {
  try {
    const { id } = params;
    await connectMongoDB();

    const post = await Post.findById(id)
      .setOptions({ includeExpired: true })
      .select(POST_API_PROJECTION)
      .lean();

    if (!post) {
      return NextResponse.json({ message: "Post not found" }, { status: 404 });
    }

    const isExpired = post.expiresAt && new Date(post.expiresAt) <= new Date();
    const isRestricted = post.isDeleted || post.shadowBanned || post.isPublic === false || isExpired;
    if (isRestricted) {
      const sessionData = await sessionUser("_id");
      const requestingUserId = sessionData?.userId;
      const isOwner = requestingUserId && String(requestingUserId) === String(post.userId);
      if (!isOwner) {
        const status = post.isDeleted || isExpired ? 410 : 403;
        const message = post.isDeleted ? "Post has been deleted" : isExpired ? "Post has expired" : "Post is not available";
        return NextResponse.json({ message }, { status });
      }
    }

    if (post.quotedPost?.postId) {
      const quotedLive = await Post.exists({
        _id: post.quotedPost.postId,
        isDeleted: { $ne: true },
        shadowBanned: { $ne: true },
        isPublic: { $ne: false },
      });
      if (!quotedLive) {
        post.quotedPost = {
          postId: String(post.quotedPost.postId),
          unavailable: true,
        };
      }
    }

    return NextResponse.json(post);
  } catch (err) {
    console.error("GET /api/post/[id] error:", err);
    return NextResponse.json({ message: "Failed to fetch post" }, { status: 500 });
  }
}

/**
 * DELETE /api/post/[id]
 *
 * Soft-deletes a post by setting isDeleted = true.
 * Only the post author may delete their own post.
 */
/**
 * PATCH /api/post/[id]
 *
 * Updates an existing post. Only the post author may edit their own post.
 * Supports updating: content, images, hasPoll, pollOptions, tags, isPublic.
 */
export async function PATCH(req, { params }) {
  try {
    const sessionData = await sessionUser("_id");
    if (!sessionData) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    const { id } = params;
    const body = await req.json();
    const {
      content,
      image,
      imageVariants,
      images,
      contentRef,
      wheelResult: wheelResultInput,
      entities,
      topicPageId,
      communityId,
      hasPoll,
      pollOptions,
      isPublic,
      ogMeta,
    } = body;

    await connectMongoDB();

    const post = await Post.findById(id)
      .setOptions({ includeExpired: true })
      .select("userId authorName isDeleted isPublic shadowBanned tags topicPageId communityId hasPoll image imageVariants images pollOptions contentRef entities wheelResult");

    if (!post) {
      return NextResponse.json({ message: "Post not found" }, { status: 404 });
    }
    const previousImageUrls = getPostImageUrls(post);

    if (post.isDeleted) {
      return NextResponse.json({ message: "Post has been deleted" }, { status: 410 });
    }

    // Allow editing only by the post author. Display names are not unique,
    // so we rely solely on the stable userId comparison.
    if (!sessionData.userId || !post.userId || String(sessionData.userId) !== String(post.userId)) {
      return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    }

    const wheelResultValidation = normalizeWheelResult(
      wheelResultInput === undefined ? post.wheelResult : wheelResultInput,
      contentRef === undefined ? post.contentRef : contentRef
    );
    if (wheelResultValidation.error) {
      return NextResponse.json({ message: wheelResultValidation.error }, { status: 400 });
    }
    const nextWheelResult = wheelResultValidation.value;

    const taxonomySelection = getActivityTaxonomyUpdateSelection(body, post);
    const taxonomy = taxonomySelection.skipResolve
      ? { topicPageId: post.topicPageId, communityId: post.communityId }
      : await resolveActivityTaxonomy(taxonomySelection);
    if (taxonomy.error) {
      return NextResponse.json({ message: taxonomy.error }, { status: 400 });
    }

    // Validate content
    if (content !== undefined) {
      const trimmedContent = content.trim();
      if (!trimmedContent && !nextWheelResult) {
        return NextResponse.json({ message: "Post content cannot be empty" }, { status: 400 });
      }
      if (trimmedContent.length > 600) {
        return NextResponse.json({ message: "Post exceeds 600 character limit" }, { status: 400 });
      }
    }

    // Tier 1 Content Safety Gate (Hard Reject on Prohibited Terms)
    const pollTextsToCheck = Array.isArray(pollOptions)
      ? pollOptions.map((o) => (typeof o === "string" ? o : o?.text || ""))
      : [];
    const fieldsToValidate = [
      content,
      nextWheelResult?.resultLabel,
      nextWheelResult?.wheelTitle,
      ...pollTextsToCheck,
    ].filter(Boolean);

    if (fieldsToValidate.length > 0) {
      const safetyCheck = validateContentSafety(fieldsToValidate);
      if (!safetyCheck.isSafe) {
        return NextResponse.json({ message: safetyCheck.error }, { status: 400 });
      }
    }

    // Validate poll & image mutual exclusivity against merged state
    const nextHasPoll = hasPoll !== undefined ? Boolean(hasPoll) : Boolean(post.hasPoll);
    const existingImages = Array.isArray(post.images) && post.images.length > 0
      ? post.images
      : post.image
      ? [{ image: post.image, imageVariants: post.imageVariants }]
      : [];
    const nextImagesInput = images !== undefined
      ? images
      : image !== undefined
      ? image
        ? [{ image, imageVariants }]
        : []
      : existingImages;
    const imageValidation = validatePostImages(nextImagesInput);
    if (imageValidation.error) {
      return NextResponse.json({ message: imageValidation.error }, { status: 400 });
    }
    const normalizedImages = imageValidation.images;
    if (nextHasPoll && normalizedImages.length > 0) {
      return NextResponse.json(
        { message: "Posts cannot have both image and poll" },
        { status: 400 }
      );
    }

    if (hasPoll !== undefined && hasPoll && pollOptions) {
      const activeOptions = pollOptions.filter((o) => o.text?.trim());
      const pollError = validatePollOptions(activeOptions);
      if (pollError) {
        return NextResponse.json({ message: pollError }, { status: 400 });
      }
    }

    // Protect active poll votes: prevent removing/deleting options once votes exist
    const existingPollOptions = Array.isArray(post.pollOptions) ? post.pollOptions : [];
    const existingVoteTotal = existingPollOptions.reduce(
      (sum, o) => sum + (Number(o.voteCount) || 0),
      0
    );
    if (existingVoteTotal > 0 && hasPoll === false) {
      return NextResponse.json(
        { message: "Cannot remove a poll after votes have been cast." },
        { status: 409 }
      );
    }

    // Apply updates directly onto the Mongoose document so pre/post-save hooks run
    if (content !== undefined) post.content = content.trim();
    if (wheelResultInput !== undefined) post.wheelResult = nextWheelResult;
    if (images !== undefined || image !== undefined) {
      const primaryImage = normalizedImages[0] || null;
      post.images = normalizedImages;
      post.image = primaryImage?.image || null;
      post.imageVariants = primaryImage?.imageVariants || null;
    }
    if (hasPoll !== undefined) post.hasPoll = hasPoll;
    if (pollOptions !== undefined && hasPoll !== false) {
      if (hasPoll) {
        const existingById = new Map(
          existingPollOptions.map((o) => [String(o._id), o])
        );
        const filtered = pollOptions.filter((o) => o.text?.trim());
        const nextOptions = filtered.map((opt, idx) => {
          const optId = opt._id || opt.id;
          const matched =
            (optId && existingById.get(String(optId))) ||
            existingPollOptions[idx] ||
            null;
          const rawTopicPageId = opt.topicPageId;
          const topicPageId =
            rawTopicPageId && mongoose.Types.ObjectId.isValid(String(rawTopicPageId))
              ? new mongoose.Types.ObjectId(String(rawTopicPageId))
              : matched?.topicPageId || null;
          return {
            ...(matched?._id ? { _id: matched._id } : {}),
            text: opt.text?.trim() || "",
            image: opt.image || null,
            topicPageId,
            imageVariants: opt.imageVariants
              ? {
                  sm: opt.imageVariants.sm || opt.image || null,
                  md: opt.imageVariants.md || opt.image || null,
                }
              : null,
            voteCount: matched ? Number(matched.voteCount) || 0 : 0,
          };
        });

        if (existingVoteTotal > 0 && nextOptions.length < existingPollOptions.length) {
          return NextResponse.json(
            { message: "Cannot remove poll options after votes have been cast." },
            { status: 409 }
          );
        }
        post.pollOptions = nextOptions;
      } else {
        post.pollOptions = [];
      }
    }
    post.topicPageId = taxonomy.topicPageId;
    post.communityId = taxonomy.communityId;
    if (entities !== undefined) {
      post.entities = normalizePostEntities(entities);
      post.contentRef = post.entities.length > 0 ? post.entities[0] : null;
    } else if (contentRef !== undefined) {
      post.contentRef = contentRef || null;
      post.entities = contentRef ? [contentRef] : [];
    }
    if (isPublic !== undefined) {
      // 🛡️ SEO & Social Permanence Policy (One-way publish door):
      // A post that is already public cannot be reverted to private.
      // If the author wishes to remove it from feeds and indexing, they can delete it.
      if (post.isPublic !== false && isPublic === false) {
        return NextResponse.json(
          { message: "Public posts cannot be reverted to private. You can delete the post if you wish to remove it." },
          { status: 409 }
        );
      }
      post.isPublic = isPublic;
    }
    if (ogMeta !== undefined) post.ogMeta = ogMeta || null;

    await post.save();

    if (images !== undefined || image !== undefined) {
      const currentImageUrls = new Set(getPostImageUrls(post));
      const removedImageUrls = previousImageUrls.filter((url) => !currentImageUrls.has(url));
      if (removedImageUrls.length > 0) {
        cleanupBlobAssets(removedImageUrls).catch((err) =>
          console.error("Delayed cleanup failed for removed post images:", err)
        );
      }
    }

    revalidateTag(`profile-${post.userId}`);
    revalidatePath(`/posts/${id}`);

    return NextResponse.json({
      message: "Post updated",
      id,
      topicPageId: post.topicPageId ? String(post.topicPageId) : null,
      communityId: post.communityId ? String(post.communityId) : null,
    });
  } catch (err) {
    console.error("PATCH /api/post/[id] error:", err);
    return NextResponse.json({ message: "Failed to update post" }, { status: 500 });
  }
}

export async function DELETE(req, { params }) {
  try {
    const sessionData = await sessionUser("_id");
    if (!sessionData) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    const { id } = params;
    await connectMongoDB();

    const post = await Post.findById(id)
      .setOptions({ includeExpired: true })
      .select("userId authorName isDeleted isPublic shadowBanned hasPoll image imageVariants images tags quotedPost quotedContent")
      .lean();

    if (!post) {
      return NextResponse.json({ message: "Post not found" }, { status: 404 });
    }

    if (post.isDeleted) {
      return NextResponse.json({ message: "Already deleted" }, { status: 410 });
    }

    // Allow deletion only by the post author. Display names are not unique,
    // so we rely solely on the stable userId comparison.
    if (!sessionData.userId || !post.userId || String(sessionData.userId) !== String(post.userId)) {
      return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    }

    await Post.updateOne({ _id: id }, { $set: { isDeleted: true, isPublic: false } });

    // Decrement tag discovery counters asynchronously if post was live
    const wasLive = post.isPublic !== false && !post.isDeleted && !post.shadowBanned;
    if (wasLive && Array.isArray(post.tags) && post.tags.length > 0) {
      updateTagCounts(post.tags, -1, "askCount").catch(() => {});
    }
    if (wasLive && post.quotedPost?.postId) {
      Post.updateOne(
        { _id: post.quotedPost.postId, quoteCount: { $gt: 0 } },
        { $inc: { quoteCount: -1 } }
      ).catch(() => {});
    }
    if (wasLive && post.quotedContent?.contentId) {
      const sourceModel =
        post.quotedContent.contentType === "list"
          ? UnifiedList
          : post.quotedContent.contentType === "wheel"
            ? Wheel
            : null;
      if (sourceModel) {
        sourceModel.updateOne(
          { _id: post.quotedContent.contentId, quoteCount: { $gt: 0 } },
          { $inc: { quoteCount: -1 } }
        ).catch((err) => console.warn("Failed to decrement quoted content count:", err));
      }
    }

    revalidateTag(`profile-${post.userId}`);
    revalidatePath(`/posts/${id}`);

    // Clean up orphaned poll votes — no value keeping them after deletion
    if (post.hasPoll) {
      await PostVote.deleteMany({ postId: id });
    }

    // Clean up post image variants if they're on Vercel Blob.
    const postImageUrls = getPostImageUrls(post);
    if (postImageUrls.length > 0) {
      cleanupBlobAssets(postImageUrls).catch((err) =>
        console.error("Delayed cleanup failed for post images:", err)
      );
    }

    return NextResponse.json({ message: "Post deleted" });
  } catch (err) {
    console.error("DELETE /api/post/[id] error:", err);
    return NextResponse.json({ message: "Failed to delete post" }, { status: 500 });
  }
}
