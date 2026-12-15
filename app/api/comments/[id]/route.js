import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { connectMongoDB } from "@/lib/mongodb";
import Comment from "@models/comment";
import Reaction from "@models/reaction";
import User from "@models/user";
import Post from "@models/post";
import Wheel from "@models/wheel";
import UnifiedList from "@models/unifiedlist";
import { sessionUserId } from "@/utils/SessionData";
import { checkRateLimit, getIpFromRequest, rateLimitResponse } from "@lib/rateLimit";
import { syncListIndexedState } from "@/lib/listIndexGate";
import { refreshEntityHotScore } from "@lib/hotScore";
import { validateCommentText } from "@lib/commentText";

// ✅ Edit a comment
export async function PATCH(req, { params }) {
  try {
    await connectMongoDB();
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = params;
    const { text } = await req.json();
    const textValidation = validateCommentText(text);
    if (textValidation.error) {
      return NextResponse.json({ error: textValidation.error }, { status: 400 });
    }

    const userId = await sessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const comment = await Comment.findById(id);
    if (!comment) {
      return NextResponse.json({ error: "Comment not found" }, { status: 404 });
    }

    // Only the author can edit
    if (comment.userId.toString() !== userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (comment.isDeleted) {
      return NextResponse.json({ error: "Deleted comments cannot be edited" }, { status: 410 });
    }

    comment.text = textValidation.text;
    await comment.save();
    const populated = await comment.populate("userId", "name avatar");

    return NextResponse.json(populated, { status: 200 });
  } catch (err) {
    console.error("Error updating comment:", err);
    return NextResponse.json(
      { error: "Failed to update comment" },
      { status: 500 }
    );
  }
}

// Delete leaf comments; retain a tombstone when replies depend on the comment.
export async function DELETE(req, { params }) {
  try {
    await connectMongoDB();

    const ip = getIpFromRequest(req);
    const { limited, retryAfter } = await checkRateLimit(ip, `/api/comments/${params.id}`);
    if (limited) {
      return rateLimitResponse(retryAfter);
    }

    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = params;
    const userId = await sessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const comment = await Comment.findById(id);
    if (!comment) {
      return NextResponse.json({ error: "Comment not found" }, { status: 404 });
    }

    // Only author can delete
    if (comment.userId.toString() !== userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if (comment.isDeleted) {
      return NextResponse.json(
        { success: true, softDeleted: true, deletedCount: 0 },
        { status: 200 }
      );
    }

    // This atomic state change closes the door to new reply reservations before
    // checking children, preventing a concurrent reply from becoming orphaned.
    const deletedComment = await Comment.findOneAndUpdate(
      { _id: comment._id, userId, isDeleted: { $ne: true } },
      { $set: { isDeleted: true, text: "[Deleted]" } },
      { new: true }
    );

    if (!deletedComment) {
      return NextResponse.json(
        { success: true, softDeleted: true, deletedCount: 0 },
        { status: 200 }
      );
    }

    const hasReplies =
      deletedComment.replyCount > 0 ||
      Boolean(await Comment.exists({ parentCommentId: deletedComment._id }));

    if (!hasReplies) {
      await Reaction.deleteMany({
        entityType: "comment",
        entityId: deletedComment._id,
      });
      await Comment.deleteOne({ _id: deletedComment._id, isDeleted: true });

      if (deletedComment.parentCommentId) {
        await Comment.updateOne(
          { _id: deletedComment.parentCommentId },
          [
            {
              $set: {
                replyCount: {
                  $max: [{ $subtract: [{ $ifNull: ["$replyCount", 0] }, 1] }, 0],
                },
              },
            },
          ]
        );
      }
    }

    // Decrement denormalized count on the parent entity (never below 0)
    if (!hasReplies) {
      try {
      const decrementStage = [
        {
          $set: {
            commentCount: {
              $max: [{ $subtract: ["$commentCount", 1] }, 0],
            },
          },
        },
      ];
      if (comment.entityType === "post") {
        await Post.updateOne({ _id: comment.entityId }, decrementStage);
        refreshEntityHotScore(Post, comment.entityId).catch(() => {});
      } else if (comment.entityType === "wheel" || comment.entityType === "uwheel") {
        await Wheel.updateOne({ _id: comment.entityId }, decrementStage);
        refreshEntityHotScore(Wheel, comment.entityId).catch(() => {});
      } else if (comment.entityType === "list") {
        await UnifiedList.updateOne({ _id: comment.entityId }, decrementStage);
        syncListIndexedState(comment.entityId).catch(() => {});
        refreshEntityHotScore(UnifiedList, comment.entityId).catch(() => {});
      }
      } catch (countErr) {
        console.error("Error decrementing comment count:", countErr);
      }
    }

    return NextResponse.json(
      { success: true, softDeleted: hasReplies, deletedCount: hasReplies ? 0 : 1 },
      { status: 200 }
    );
  } catch (err) {
    console.error("Error deleting comment:", err);
    return NextResponse.json(
      { error: "Failed to delete comment" },
      { status: 500 }
    );
  }
}
