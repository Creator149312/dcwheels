import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectMongoDB } from "@lib/mongodb";
import Post from "@models/post";
import Reaction from "@models/reaction";
import Wheel from "@models/wheel";
import UnifiedList from "@models/unifiedlist";
import { sessionUserId } from "@utils/SessionData";

const ACTIVITY_MODELS = {
  post: Post,
  wheel: Wheel,
  uwheel: Wheel,
  list: UnifiedList,
};

export async function GET(_request, { params }) {
  const { activityType, activityId } = params;
  const Model = ACTIVITY_MODELS[activityType];
  if (!Model || !mongoose.Types.ObjectId.isValid(activityId)) {
    return NextResponse.json({ error: "Invalid activity." }, { status: 400 });
  }

  try {
    await connectMongoDB();
    const userId = await sessionUserId();
    const activity = await Model.findById(activityId)
      .select("userId isPublic isDeleted shadowBanned expiresAt isSystem likeCount commentCount shareCount forkCount quoteCount")
      .lean();

    if (!activity) {
      return NextResponse.json({ error: "Activity not found." }, { status: 404 });
    }

    const isOwner = userId && String(activity.userId) === String(userId);
    const isExpired = activity.expiresAt && new Date(activity.expiresAt) <= new Date();
    const isUnavailable =
      activity.isDeleted ||
      activity.shadowBanned ||
      activity.isPublic === false ||
      activity.isSystem ||
      isExpired;
    if (isUnavailable && !isOwner) {
      return NextResponse.json({ error: "Activity not found." }, { status: 404 });
    }

    const reaction = userId
      ? await Reaction.exists({
          entityType: activityType,
          entityId: new mongoose.Types.ObjectId(activityId),
          userId: new mongoose.Types.ObjectId(userId),
          reactionType: "like",
        })
      : null;

    return NextResponse.json(
      {
        meta: {
          likeCount: activity.likeCount || 0,
          commentCount: activity.commentCount || 0,
          shareCount: activity.shareCount || 0,
          forkCount: activity.forkCount || 0,
          quoteCount: activity.quoteCount || 0,
          reactedByUser: { like: !!reaction },
        },
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("GET activity meta failed:", error);
    return NextResponse.json({ error: "Unable to fetch activity metadata." }, { status: 500 });
  }
}
