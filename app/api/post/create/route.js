import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { revalidateTag } from "next/cache";
import { connectMongoDB } from "@lib/mongodb";
import Post from "@models/post";
import User from "@models/user";
import Wheel from "@models/wheel";
import TopicPage from "@models/topicpage";
import UnifiedList from "@models/unifiedlist";
import { createNotification } from "@/lib/notificationService";
import { sessionUser } from "@utils/SessionData";
import { shadowBanUser } from "@lib/shadowBan";
import { validateContentSafety } from "@lib/contentSafety";
import { normalizeTag, validateCustomTopicTag } from "@lib/slug";
import { inferActivityCommunityId, resolveActivityCommunityId } from "@lib/activityCommunity";
import { checkRateLimit, getIpFromRequest, rateLimitResponse } from "@lib/rateLimit";
import {
  validatePollOptions,
  normalizeImageVariants,
  normalizePostEntities,
  validatePostImages,
} from "@lib/postValidation";

// Posts per minute that triggers a shadow-ban (rate limit)
const RATE_LIMIT_PER_MINUTE = 10;

/**
 * POST /api/post/create
 * Create a new post or ask
 */
export async function POST(req) {
  try {
    const ip = getIpFromRequest(req);
    const rateCheck = await checkRateLimit(ip, "/api/post/create");
    if (rateCheck.limited) {
      return rateLimitResponse(rateCheck.retryAfter);
    }

    await connectMongoDB();
    const sessionData = await sessionUser("_id shadowBanned name username");
    if (!sessionData) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    const { userId, user } = sessionData;
    if (!userId || !user) {
      return NextResponse.json({ message: "User not found" }, { status: 404 });
    }

    const body = await req.json();
    const {
      content = "",
      image = null,
      imageVariants = null,
      images,
      contentRef = null,
      entities = null,
      communityId,
      hasPoll = false,
      pollOptions = [],
      tags = [],
      isPublic = true,
      ogMeta = null,
      quotedPostId = null,
      quotedContent: quotedContentInput = null,
    } = body;

    const imageValidation = validatePostImages(images, image, imageVariants);
    if (imageValidation.error) {
      return NextResponse.json({ message: imageValidation.error }, { status: 400 });
    }
    const normalizedImages = imageValidation.images;
    const primaryImage = normalizedImages[0] || null;

    const communityResult = await resolveActivityCommunityId(communityId);
    if (communityResult.error) {
      return NextResponse.json({ message: communityResult.error }, { status: 400 });
    }

    // ── 1. Content Restrictions ─────────────────────────────────────────────
    // We treat the content as the master text, similar to Facebook/Threads.
    const masterText = content.trim();
    
    if (!masterText) {
      return NextResponse.json({ message: "Post content is required" }, { status: 400 });
    }

    if (masterText.length > 600) {
      return NextResponse.json({ message: "Post must be 600 characters or less" }, { status: 400 });
    }

    // Tier 1 Content Safety Gate (Write-Time Hard Reject)
    const pollTexts = Array.isArray(pollOptions)
      ? pollOptions.map((o) => (typeof o === "string" ? o : o?.text || ""))
      : [];
    const safetyCheck = validateContentSafety([
      masterText,
      ...(Array.isArray(tags) ? tags : []),
      ...pollTexts,
    ]);
    if (!safetyCheck.isSafe) {
      return NextResponse.json({ message: safetyCheck.error }, { status: 400 });
    }

    if (hasPoll && normalizedImages.length > 0) {
      return NextResponse.json(
        { message: "Choose either an image or a poll for a post, not both." },
        { status: 400 }
      );
    }

    // ── 2. Anti-spam checks ────────────────────────────────────────────────────

    // Rate-limit: >10 posts in the last 60 seconds
    const oneMinuteAgo = new Date(Date.now() - 60_000);
    const recentCount = await Post.countDocuments({
      userId: user._id,
      createdAt: { $gte: oneMinuteAgo },
    });
    const isSpamming = recentCount >= RATE_LIMIT_PER_MINUTE;

    // Shadow-ban logic: link drops are no longer auto-banned; rely on
    // community reports or admin review instead. Only hard spam patterns
    // (e.g. flood posting) and existing bans are applied automatically.
    const shouldShadowBan = isSpamming || user.shadowBanned;
    if (isSpamming) {
      await shadowBanUser(user._id);
    }

    // ── 3. Poll Restrictions ──────────────────────────────────────────────────
    if (hasPoll) {
      const pollError = validatePollOptions(pollOptions);
      if (pollError) {
        return NextResponse.json({ message: pollError }, { status: 400 });
      }
    }

    // ── Entity & Topic Anchor Normalization ─────────────────────────────────
    let finalEntities = normalizePostEntities(entities);

    let finalContentRef = contentRef;
    if (!finalContentRef && finalEntities.length > 0) {
      finalContentRef = finalEntities[0];
    } else if (finalContentRef && finalEntities.length === 0) {
      finalEntities = [finalContentRef];
    }

    let quotedContent = null;
    let quotedContentOwnerId = null;
    let quotedContentModel = null;
    if (quotedContentInput !== null) {
      const { type: contentType, id: contentId } = quotedContentInput || {};
      if (!["list", "wheel"].includes(contentType) || !mongoose.Types.ObjectId.isValid(contentId)) {
        return NextResponse.json({ message: "Invalid quoted content." }, { status: 400 });
      }

      const source = contentType === "list"
        ? await UnifiedList.findOne({
            _id: contentId,
            isPublic: { $ne: false },
            isDeleted: { $ne: true },
            isSystem: { $ne: true },
            systemKey: { $exists: false },
          }).select("_id userId name description slug createdAt").lean()
        : await Wheel.findOne({
            _id: contentId,
            isPublic: { $ne: false },
            isDeleted: { $ne: true },
          }).select("_id userId title description slug wheelPreview authorName authorHandle createdAt").lean();

      if (!source) {
        return NextResponse.json({ message: "The quoted content is no longer available." }, { status: 404 });
      }

      const sourceAuthor = source.userId
        ? await User.findById(source.userId).select("name username").lean()
        : null;
      const title = contentType === "list" ? source.name : source.title;
      quotedContentOwnerId = source.userId || null;
      quotedContentModel = contentType === "list" ? "UnifiedList" : "Wheel";
      quotedContent = {
        contentType,
        contentId: source._id,
        slug: source.slug || null,
        title: title || "Untitled",
        authorName: source.authorName || sourceAuthor?.name || null,
        authorHandle: source.authorHandle || sourceAuthor?.username || null,
        description: (source.description || "").slice(0, 300),
        image: contentType === "wheel" ? source.wheelPreview || null : null,
        createdAt: source.createdAt || null,
      };
      finalContentRef = {
        type: contentType,
        externalId: String(source._id),
        slug: source.slug || null,
        title: title || "Untitled",
        image: quotedContent.image,
        segmentCount: 0,
      };
      finalEntities = [finalContentRef];
    }

    const normalizedTags = Array.isArray(tags)
      ? Array.from(
          new Set(
            tags
              .map((t) => {
                if (typeof t !== "string") return "";
                const res = validateCustomTopicTag(t);
                return res.valid ? res.slug : "";
              })
              .filter(Boolean)
          )
        ).slice(0, 5)
      : [];

    // If post is created within a parent TopicPage (contentRef is provided),
    // automatically inherit the parent Topic's canonical slug and top genre/meta tags.
    // This allows users to enjoy a clean-slate writing experience without having to type repetitive tags,
    // while ensuring the post surfaces in topic feeds and tag spaces with zero external API calls.
    if (finalContentRef?.type && (finalContentRef.slug || finalContentRef.externalId)) {
      try {
        const topicQuery = finalContentRef.slug
          ? { slug: finalContentRef.slug }
          : { type: finalContentRef.type, relatedId: finalContentRef.externalId };

        const parentTopic = await TopicPage.findOne(topicQuery)
          .select("slug tags type")
          .lean();

        if (parentTopic) {
          const inherited = [];
          if (parentTopic.slug) {
            // Strip leading database/route ID prefixes like "415-clash-royale" -> "clash-royale"
            const cleanSlug = parentTopic.slug.replace(/^\d+[-_]/, "").trim();
            const normSlug = normalizeTag(cleanSlug);
            if (normSlug && !inherited.includes(normSlug)) {
              inherited.push(normSlug);
            }
          }
          if (Array.isArray(parentTopic.tags)) {
            // Inherit up to 4 top genre/theme tags to keep indexing crisp and prevent tag bloat
            for (const t of parentTopic.tags.slice(0, 4)) {
              const cleaned = String(t).replace(/^\d+[-_]/, "").trim();
              const norm = normalizeTag(cleaned);
              if (norm && !inherited.includes(norm)) {
                inherited.push(norm);
              }
            }
          }

          // Merge without duplicates
          for (const t of inherited) {
            if (!normalizedTags.includes(t)) {
              normalizedTags.push(t);
            }
          }
        }
      } catch (err) {
        console.warn("Inheriting TopicPage tags failed:", err);
      }
    }

    // Safety-net fallback: If no entities were chosen, but user provided tags,
    // check if any tag exactly matches a canonical TopicPage slug and auto-bind.
    if (finalEntities.length === 0 && !finalContentRef && normalizedTags.length > 0) {
      try {
        const matchedTopic = await TopicPage.findOne({
          slug: { $in: normalizedTags },
        })
          .select("type relatedId slug title cover tags")
          .lean();

        if (matchedTopic) {
          const autoRef = {
            type: matchedTopic.type,
            externalId: String(matchedTopic.relatedId),
            slug: matchedTopic.slug,
            title:
              matchedTopic.title?.default ||
              matchedTopic.title?.english ||
              matchedTopic.title?.romaji ||
              matchedTopic.slug,
            image: matchedTopic.cover || null,
            segmentCount: 0,
          };
          finalContentRef = autoRef;
          finalEntities = [autoRef];

          // Inherit tags from matched topic as well
          const matchedSlug = normalizeTag(matchedTopic.slug);
          if (matchedSlug && !normalizedTags.includes(matchedSlug)) {
            normalizedTags.unshift(matchedSlug);
          }
          if (Array.isArray(matchedTopic.tags)) {
            for (const t of matchedTopic.tags.slice(0, 4)) {
              const norm = normalizeTag(t);
              if (norm && !normalizedTags.includes(norm)) {
                normalizedTags.push(norm);
              }
            }
          }
        }
      } catch (e) {
        console.warn("TopicPage tag fallback match failed:", e);
      }
    }

    const inferenceText = [
      masterText,
      ...(hasPoll
        ? pollOptions.map((opt) => (typeof opt === "string" ? opt : opt?.text || ""))
        : []),
    ]
      .filter(Boolean)
      .join(" ");

    const resolvedCommunityId = communityId === undefined && !communityResult.communityId
      ? await inferActivityCommunityId([...finalEntities, finalContentRef].filter(Boolean), {
          tags: normalizedTags,
          text: inferenceText,
          docType: "post",
        })
      : communityResult.communityId;

    let quotedPost = null;
    let quotedParentUserId = null;
    if (quotedPostId && mongoose.Types.ObjectId.isValid(quotedPostId)) {
      const parentPost = await Post.findOne({
        _id: quotedPostId,
        isDeleted: false,
        shadowBanned: false,
        isPublic: true,
      })
        .select("_id userId slug authorName authorHandle content image imageVariants hasPoll createdAt")
        .lean();

      if (parentPost) {
        quotedParentUserId = parentPost.userId || null;
        quotedPost = {
          postId: parentPost._id,
          slug: parentPost.slug || null,
          authorName: parentPost.authorName || "Someone",
          authorHandle: parentPost.authorHandle || null,
          content: (parentPost.content || "").slice(0, 300),
          image: parentPost.imageVariants?.sm || parentPost.image || null,
          hasPoll: !!parentPost.hasPoll,
          createdAt: parentPost.createdAt || null,
        };
      }
    }

    // Create post
    const post = new Post({
      userId: user._id,
      authorName: user.name || "Someone",
      authorHandle: user.username || null,
      content: masterText,
      image: primaryImage?.image || null,
      imageVariants: primaryImage?.imageVariants || null,
      images: normalizedImages,
      contentRef: finalContentRef || null,
      entities: finalEntities,
      ...(resolvedCommunityId ? { communityId: resolvedCommunityId } : {}),
      hasPoll: !!hasPoll,
      pollOptions: hasPoll
        ? pollOptions.map((opt) => ({
            text: (typeof opt === "string" ? opt : opt.text).trim(),
            image: typeof opt === "string" ? null : opt.image || null,
            imageVariants: typeof opt === "string" || !opt.imageVariants
              ? null
              : {
                  sm: opt.imageVariants.sm || opt.image || null,
                  md: opt.imageVariants.md || opt.image || null,
                },
            voteCount: 0,
          }))
        : [],
      tags: normalizedTags,
      isPublic: !!isPublic,
      ogMeta,
      ...(quotedPost ? { quotedPost } : {}),
      ...(quotedContent ? { quotedContent } : {}),
      shadowBanned: shouldShadowBan,
    });

    await post.save();

    // Atomically track quote count & dispatch core-loop notifications when live
    if (!shouldShadowBan && isPublic) {
      const actorName = user.name || user.username || "Someone";
      const postUrl = `/posts/${post._id}`;
      const sideEffects = [];

      if (quotedPost?.postId) {
        sideEffects.push(
          Post.updateOne({ _id: quotedPost.postId }, { $inc: { quoteCount: 1 } }).catch((err) =>
            console.warn("Failed to increment quoteCount:", err)
          )
        );
        if (quotedParentUserId && String(quotedParentUserId) !== String(user._id)) {
          sideEffects.push(
            createNotification({
              recipientId: quotedParentUserId,
              senderId: user._id,
              type: "QUOTE",
              entityId: post._id,
              entityModel: "Post",
              message: `${actorName} quoted your post: "${masterText.slice(0, 60)}${masterText.length > 60 ? "..." : ""}"`,
              link: postUrl,
            })
          );
        }
      }

      if (quotedContent?.contentId && quotedContentModel) {
        const sourceModel = quotedContentModel === "UnifiedList" ? UnifiedList : Wheel;
        sideEffects.push(
          sourceModel.updateOne(
            { _id: quotedContent.contentId },
            { $inc: { quoteCount: 1 } }
          ).catch((err) => console.warn("Failed to increment content quoteCount:", err))
        );
        if (quotedContentOwnerId && String(quotedContentOwnerId) !== String(user._id)) {
          sideEffects.push(
            createNotification({
              recipientId: quotedContentOwnerId,
              senderId: user._id,
              type: "QUOTE",
              entityId: post._id,
              entityModel: "Post",
              message: `${actorName} quoted your ${quotedContent.contentType}: "${quotedContent.title.slice(0, 50)}${quotedContent.title.length > 50 ? "..." : ""}"`,
              link: postUrl,
            })
          );
        }
      }

      if (finalContentRef?.type === "list" && (finalContentRef.externalId || finalContentRef.slug)) {
        sideEffects.push(
          (async () => {
            const query =
              finalContentRef.externalId && mongoose.Types.ObjectId.isValid(finalContentRef.externalId)
                ? { _id: finalContentRef.externalId }
                : finalContentRef.slug
                ? { slug: finalContentRef.slug }
                : null;
            if (!query) return;

            const listDoc = await UnifiedList.findOne(query).select("_id userId name").lean();
            if (!listDoc?.userId) return;

            const listOwnerId = String(listDoc.userId);
            if (
              listOwnerId !== String(user._id) &&
              (!quotedParentUserId || listOwnerId !== String(quotedParentUserId))
            ) {
              const listTitle = listDoc.name || finalContentRef.title || "your list";
              await createNotification({
                recipientId: listDoc.userId,
                senderId: user._id,
                type: "REMIX",
                entityId: listDoc._id,
                entityModel: "UnifiedList",
                message: `${actorName} posted a ranking from your list "${listTitle.slice(0, 50)}${listTitle.length > 50 ? "..." : ""}"`,
                link: postUrl,
              });
            }
          })().catch((err) => console.warn("Failed to notify list remix:", err))
        );
      }

      if (sideEffects.length > 0) {
        await Promise.allSettled(sideEffects);
      }
    }

    revalidateTag(`profile-${user._id}`);

    return NextResponse.json({
      id: String(post._id),
      communityId: post.communityId ? String(post.communityId) : null,
      pollOptions: post.pollOptions.map((option) => ({
        _id: String(option._id),
        text: option.text,
        image: option.image || null,
        imageVariants: option.imageVariants || null,
        voteCount: option.voteCount || 0,
      })),
      quotedPost: post.quotedPost?.postId
        ? {
            postId: String(post.quotedPost.postId),
            slug: post.quotedPost.slug || null,
            authorName: post.quotedPost.authorName || "Someone",
            authorHandle: post.quotedPost.authorHandle || null,
            content: post.quotedPost.content || "",
            image: post.quotedPost.image || null,
            hasPoll: !!post.quotedPost.hasPoll,
            createdAt: post.quotedPost.createdAt || null,
          }
        : null,
      message: "Post created successfully",
    });
  } catch (err) {
    console.error("POST /api/post/create error:", err);
    return NextResponse.json(
      { message: err.message || "Failed to create post" },
      { status: 500 }
    );
  }
}
