import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectMongoDB } from "@lib/mongodb";
import Post from "@models/post";
import Wheel from "@models/wheel";
import UnifiedList from "@models/unifiedlist";
import { checkRateLimit, getIpFromRequest, rateLimitResponse } from "@lib/rateLimit";

const ACTIVITY_MODELS = {
  post: Post,
  wheel: Wheel,
  list: UnifiedList,
};

export async function POST(request, { params }) {
  const { activityType, activityId } = params;
  const Model = ACTIVITY_MODELS[activityType];
  if (!Model || !mongoose.Types.ObjectId.isValid(activityId)) {
    return NextResponse.json({ error: "Invalid activity." }, { status: 400 });
  }

  const ip = getIpFromRequest(request);
  const { limited, retryAfter } = await checkRateLimit(
    ip,
    `/api/activity/${activityType}/${activityId}/share`
  );
  if (limited) return rateLimitResponse(retryAfter);

  try {
    await connectMongoDB();
    const filter = {
      _id: activityId,
      isPublic: true,
      isDeleted: { $ne: true },
      ...(activityType === "post" ? { shadowBanned: false } : {}),
      ...(activityType === "list" ? { isSystem: { $ne: true } } : {}),
    };
    const updated = await Model.findOneAndUpdate(filter, { $inc: { shareCount: 1 } }, { new: true })
      .select("_id shareCount")
      .lean();

    if (!updated) {
      return NextResponse.json({ error: "Activity not found." }, { status: 404 });
    }

    return NextResponse.json({ shareCount: updated.shareCount || 0 });
  } catch (error) {
    console.error("POST activity share metric failed:", error);
    return NextResponse.json({ error: "Unable to record share." }, { status: 500 });
  }
}