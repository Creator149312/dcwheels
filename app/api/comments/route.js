import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { connectMongoDB } from "@/lib/mongodb";
import Comment from "@models/comment";
import Reaction from "@models/reaction";
import User from "@models/user";
import Page from "@models/page";
import Post from "@models/post";
import TopicPage from "@models/topicpage";
import Wheel from "@models/wheel";
import UnifiedList from "@models/unifiedlist";
import { sessionUserId } from "@/utils/SessionData";
import mongoose from "mongoose";
import { createNotification, enqueueNotification } from "@/lib/notificationService";
import { enqueueMilestoneCheck } from "@/lib/milestoneEmailService";
import { checkRateLimit, getIpFromRequest, rateLimitResponse } from "@lib/rateLimit";
import { syncListIndexedState } from "@/lib/listIndexGate";
import { validateContentSafety } from "@lib/contentSafety";
import { refreshEntityHotScore } from "@lib/hotScore";
import { canAccessActivityComments } from "@lib/commentVisibility";
import {
  getTopLevelCommentId,
  prependReplyMention,
  validateCommentText,
} from "@lib/commentText";

const COMMENTABLE_ACTIVITY_MODELS = {
  post: Post,
  question: Post,
  wheel: Wheel,
  uwheel: Wheel,
  list: UnifiedList,
};

async function getCommentTarget(entityType, entityId, userId) {
  if (entityType === "page" || entityType === "topicpage") {
    const Model = entityType === "page" ? Page : TopicPage;
    return (await Model.exists({ _id: entityId })) ? { isPublic: true } : null;
  }

  const Model = COMMENTABLE_ACTIVITY_MODELS[entityType];
  if (!Model) return null;

  const activity = await Model.findById(entityId)
    .select("userId isPublic isDeleted shadowBanned expiresAt")
    .lean();
  return canAccessActivityComments(activity, userId) ? activity : null;
}

// ✅ Create a new comment or reply
export async function POST(req) {
  try {
    await connectMongoDB();

    const ip = getIpFromRequest(req);
    const { limited, retryAfter } = await checkRateLimit(ip, "/api/comments");
    if (limited) {
      return rateLimitResponse(retryAfter);
    }

    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { entityType, entityId, text, parentCommentId } = await req.json();
    const textValidation = validateCommentText(text);
    if (!entityType || !entityId || textValidation.error) {
      return NextResponse.json(
        { error: textValidation.error || "Missing required fields" },
        { status: 400 }
      );
    }
    if (!Comment.schema.path("entityType").enumValues.includes(entityType)) {
      return NextResponse.json({ error: "Invalid entity type" }, { status: 400 });
    }
    if (!mongoose.isValidObjectId(entityId)) {
      return NextResponse.json({ error: "Invalid entity ID" }, { status: 400 });
    }

    const userId = await sessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const commentTarget = await getCommentTarget(entityType, entityId, userId);
    if (!commentTarget) {
      return NextResponse.json({ error: "Activity not found" }, { status: 404 });
    }

    let parentComment = null;
    let replyTarget = null;
    let commentText = textValidation.text;
    if (parentCommentId) {
      if (!mongoose.isValidObjectId(parentCommentId)) {
        return NextResponse.json({ error: "Invalid parent comment ID" }, { status: 400 });
      }

      replyTarget = await Comment.findOne({
        _id: parentCommentId,
        entityType,
        entityId,
        isDeleted: { $ne: true },
      })
        .select("_id parentCommentId userId")
        .lean();

      if (!replyTarget) {
        return NextResponse.json(
          { error: "Replies must target an active comment on this item" },
          { status: 400 }
        );
      }

      const topLevelCommentId = getTopLevelCommentId(replyTarget);
      const replyAuthor = await User.findById(replyTarget.userId).select("name").lean();
      commentText = prependReplyMention(
        commentText,
        replyAuthor?.name || "User"
      );

      const finalTextValidation = validateCommentText(commentText);
      if (finalTextValidation.error) {
        return NextResponse.json(
          { error: finalTextValidation.error },
          { status: 400 }
        );
      }
      commentText = finalTextValidation.text;

      // Tier 1 Content Safety Gate (Write-Time Hard Reject)
      const safetyCheck = validateContentSafety([commentText]);
      if (!safetyCheck.isSafe) {
        return NextResponse.json({ error: safetyCheck.error }, { status: 400 });
      }

      parentComment = await Comment.findOneAndUpdate(
        {
          _id: topLevelCommentId,
          entityType,
          entityId,
          parentCommentId: null,
          isDeleted: { $ne: true },
        },
        { $inc: { replyCount: 1 } },
        { new: true, select: "userId" }
      );

      if (!parentComment) {
        return NextResponse.json(
          { error: "The top-level comment is no longer active" },
          { status: 400 }
        );
      }
    } else {
      // Tier 1 Content Safety Gate (Write-Time Hard Reject)
      const safetyCheck = validateContentSafety([commentText]);
      if (!safetyCheck.isSafe) {
        return NextResponse.json({ error: safetyCheck.error }, { status: 400 });
      }
    }

    let comment;
    try {
      comment = await Comment.create({
        userId,
        entityType,
        entityId,
        text: commentText,
        parentCommentId: parentComment?._id || null,
      });
    } catch (createErr) {
      if (parentComment) {
        await Comment.updateOne(
          { _id: parentComment._id, replyCount: { $gt: 0 } },
          { $inc: { replyCount: -1 } }
        );
      }
      throw createErr;
    }

    // Update denormalized commentCount on the parent entity
    try {
      if (entityType === "post") {
        const updated = await Post.findByIdAndUpdate(
          entityId,
          { $inc: { commentCount: 1 }, $set: { lastEngagementAt: new Date() } },
          { new: true, select: "userId commentCount title content" }
        ).lean();
        refreshEntityHotScore(Post, entityId).catch(() => {});

        if (updated?.userId && updated.commentCount) {
          enqueueMilestoneCheck({
            userId: updated.userId,
            entityId,
            entityType: "post",
            milestoneType: "COMMENT",
            currentCount: updated.commentCount,
            entityTitle: updated.title || updated.content?.slice(0, 60) || "Post",
            entityUrl: `/posts/${entityId}`,
          });
        }
      } else if (entityType === "wheel" || entityType === "uwheel") {
        const updated = await Wheel.findByIdAndUpdate(
          entityId,
          { $inc: { commentCount: 1 }, $set: { lastEngagementAt: new Date() } },
          { new: true, select: "userId commentCount title urlEndpoint" }
        ).lean();
        refreshEntityHotScore(Wheel, entityId).catch(() => {});

        if (updated?.userId && updated.commentCount) {
          enqueueMilestoneCheck({
            userId: updated.userId,
            entityId,
            entityType: "wheel",
            milestoneType: "COMMENT",
            currentCount: updated.commentCount,
            entityTitle: updated.title || "Wheel",
            entityUrl: updated.urlEndpoint ? `/${updated.urlEndpoint}` : `/wheels/${entityId}`,
          });
        }
      } else if (entityType === "list") {
        const updated = await UnifiedList.findByIdAndUpdate(
          entityId,
          { $inc: { commentCount: 1 }, $set: { lastEngagementAt: new Date() } },
          { new: true, select: "userId commentCount name slug" }
        ).lean();
        syncListIndexedState(entityId).catch(() => {});
        refreshEntityHotScore(UnifiedList, entityId).catch(() => {});

        if (updated?.userId && updated.commentCount) {
          enqueueMilestoneCheck({
            userId: updated.userId,
            entityId,
            entityType: "list",
            milestoneType: "COMMENT",
            currentCount: updated.commentCount,
            entityTitle: updated.name || "List",
            entityUrl: updated.slug ? `/lists/${updated.slug}` : `/lists/${entityId}`,
          });
        }
      }
    } catch (countErr) {
      console.error("Error updating comment count:", countErr);
    }

    try {
      let recipientId = null;
      let link = "";
      let modelStr = "";

      if (parentCommentId) {
        link = (entityType === "wheel" || entityType === "uwheel")
          ? `/wheels/${entityId}`
          : entityType === "list"
            ? `/lists/${entityId}`
            : `/posts/${entityId}`;
        modelStr = "Comment";

        const recipientIds = new Set(
          [replyTarget?.userId, parentComment?.userId]
            .filter(Boolean)
            .map((id) => String(id))
        );
        for (const recipientId of recipientIds) {
          if (recipientId !== String(userId)) {
            enqueueNotification({
              recipientId,
              senderId: userId,
              type: "REPLY",
              entityId: comment._id,
              entityModel: modelStr,
              message: `${session.user.name || "Someone"} replied to your comment`,
              link,
            });
          }
        }
      } else {
        // It's a COMMENT on a Post or Wheel
        if (entityType === "post") {
          if (commentTarget?.userId) {
            recipientId = commentTarget.userId;
            link = `/posts/${entityId}`;
            modelStr = "Post";
          }
        } else if (entityType === "wheel" || entityType === "uwheel") {
          if (commentTarget?.userId) {
            recipientId = commentTarget.userId;
            link = commentTarget.urlEndpoint ? `/${commentTarget.urlEndpoint}` : `/wheels/${entityId}`;
            modelStr = "Wheel";
          }
        }
      }

      if (!parentCommentId && recipientId && String(recipientId) !== String(userId)) {
        enqueueNotification({
          recipientId,
          senderId: userId,
          type: parentCommentId ? "REPLY" : "COMMENT",
          entityId: comment._id,
          entityModel: modelStr,
          message: `${session.user.name || "Someone"} ${parentCommentId ? "replied to your comment" : `commented on your ${modelStr.toLowerCase()}`}`,
          link
        });
      }
    } catch (notifErr) {
      console.error("Error creating comment notification:", notifErr);
    }

    const populated = await comment.populate("userId", "name avatar");

    return NextResponse.json(populated, { status: 201 });
  } catch (err) {
    console.error("Error creating comment:", err);
    return NextResponse.json(
      { error: "Failed to create comment" },
      { status: 500 }
    );
  }
}

// ✅ Get comments (supports threaded replies via parentCommentId filter)
export async function GET(req) {
  try {
    await connectMongoDB();
    const { searchParams } = new URL(req.url);
    const entityType = searchParams.get("entityType");
    const entityId = searchParams.get("entityId");
    const parentCommentId = searchParams.get("parentCommentId");
    const limit = parseInt(searchParams.get("limit") || "15");
    const skip = parseInt(searchParams.get("skip") || "0");

    if (!entityType || !entityId) {
      return NextResponse.json(
        { error: "Missing entityType or entityId" },
        { status: 400 }
      );
    }

    if (!Comment.schema.path("entityType").enumValues.includes(entityType) || !mongoose.isValidObjectId(entityId)) {
      return NextResponse.json({ error: "Invalid entity type or ID" }, { status: 400 });
    }

    if (parentCommentId && parentCommentId !== "null" && !mongoose.isValidObjectId(parentCommentId)) {
      return NextResponse.json({ error: "Invalid parentCommentId" }, { status: 400 });
    }

    const viewerId = await sessionUserId();
    if (!(await getCommentTarget(entityType, entityId, viewerId))) {
      return NextResponse.json({ error: "Activity not found" }, { status: 404 });
    }

    const addLikeState = async (comments) => {
      if (!comments.length) return comments;
      const viewerObjectId = mongoose.isValidObjectId(viewerId)
        ? new mongoose.Types.ObjectId(viewerId)
        : null;
      const states = await Reaction.aggregate([
        {
          $match: {
            entityType: "comment",
            entityId: { $in: comments.map((comment) => comment._id) },
            reactionType: "like",
          },
        },
        {
          $group: {
            _id: "$entityId",
            likesCount: { $sum: 1 },
            likedByCurrentUser: {
              $max: {
                $cond: [{ $eq: ["$userId", viewerObjectId] }, 1, 0],
              },
            },
          },
        },
      ]);
      const stateById = new Map(
        states.map((state) => [String(state._id), state])
      );
      return comments.map((comment) => {
        const state = stateById.get(String(comment._id));
        return {
          ...comment,
          likesCount: state?.likesCount || 0,
          likedByCurrentUser: Boolean(state?.likedByCurrentUser),
        };
      });
    };

    // Replies for a specific parent: plain find
    if (parentCommentId && parentCommentId !== "null") {
      const replies = await Comment.find({
        entityType,
        entityId,
        parentCommentId,
      })
        .populate("userId", "name avatar image")
        .sort({ createdAt: 1 })
        .lean();

      const visibleReplies = replies.map((reply) =>
        reply.isDeleted ? { ...reply, userId: null } : reply
      );

      return NextResponse.json(await addLikeState(visibleReplies), {
        status: 200,
        headers: { "Cache-Control": "private, no-store" },
      });
    }

    // Top-level comments with replyCount + populated user, in a SINGLE
    // aggregation. The previous implementation ran the aggregation, then
    // re-fetched the same docs through Mongoose just to populate `userId`.
    // We now $lookup users + reply counts inline. Output shape is preserved
    // exactly: each item is a plain object with the original Comment fields,
    // `userId` is the populated subset { _id, name, avatar }, and
    // `replyCount` is appended.
    if (parentCommentId === "null" || !parentCommentId) {
      const merged = await Comment.aggregate([
        {
          $match: {
            entityType,
            entityId: new mongoose.Types.ObjectId(entityId),
            parentCommentId: null,
          },
        },
        { $sort: { createdAt: -1 } },
        { $skip: skip },
        { $limit: limit },
        {
          $lookup: {
            from: "comments",
            localField: "_id",
            foreignField: "parentCommentId",
            as: "replies",
            pipeline: [{ $count: "count" }],
          },
        },
        {
          $lookup: {
            from: "users",
            localField: "userId",
            foreignField: "_id",
            as: "user",
            pipeline: [{ $project: { name: 1, avatar: 1, image: 1 } }],
          },
        },
        {
          $addFields: {
            replyCount: {
              $ifNull: [{ $arrayElemAt: ["$replies.count", 0] }, 0],
            },
            userId: {
              $cond: [
                "$isDeleted",
                null,
                { $arrayElemAt: ["$user", 0] },
              ],
            },
          },
        },
        { $project: { replies: 0, user: 0 } },
      ]);

      return NextResponse.json(await addLikeState(merged), {
        status: 200,
        headers: { "Cache-Control": "private, no-store" },
      });
    }

    return NextResponse.json(
      { error: "Invalid parentCommentId" },
      { status: 400 }
    );
  } catch (err) {
    console.error("Error fetching comments:", err);
    return NextResponse.json(
      { error: "Failed to fetch comments" },
      { status: 500 }
    );
  }
}
