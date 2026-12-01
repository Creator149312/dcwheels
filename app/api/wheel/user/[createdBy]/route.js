import { connectMongoDB } from "@lib/mongodb";
import Wheel from "@models/wheel";
import { NextResponse } from "next/server";
import { sessionUser } from "@utils/SessionData";
import mongoose from "mongoose";

// Note: A previous PUT handler here referenced an undefined `List` model
// and had no auth — it would have 500'd on first call. Removed entirely
// because nothing in the codebase invokes PUT on this route. Wheel
// updates go through PUT /api/wheel/[id] which enforces ownership.

export async function GET(request) {
  const sessionData = await sessionUser("_id email");
  if (!sessionData) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { userId, user: sessionUserDoc } = sessionData;

  await connectMongoDB();

  // Query indexed by userId
  const query = { userId: new mongoose.Types.ObjectId(userId) };

  const wheels = await Wheel.find(query)
    .select("_id title slug description data createdAt wheelPreview tags topicPageId communityId relatedTopics updatedAt")
    .populate("topicPageId", "type title slug cover relatedId")
    .sort({ updatedAt: -1 })
    .lean();

  const lists = wheels.map((wheel) => {
    const topicPage = wheel.topicPageId && typeof wheel.topicPageId === "object"
      ? wheel.topicPageId
      : null;
    return {
      ...wheel,
      topicPageId: topicPage?._id ? String(topicPage._id) : wheel.topicPageId,
      topicPage: topicPage
        ? {
            _id: String(topicPage._id),
            type: topicPage.type,
            title: topicPage.title,
            slug: topicPage.slug,
            cover: topicPage.cover || null,
            relatedId: topicPage.relatedId,
          }
        : null,
    };
  });

  return NextResponse.json({ lists }, { status: 200 });
}
