import { NextResponse } from "next/server";
import { connectMongoDB } from "@lib/mongodb";
import { getFeedItemsSafe } from "@lib/feedService";
import Community from "@models/community";
import Follow from "@models/follow";
import { sessionUserId } from "@utils/SessionData";
import mongoose from "mongoose";

export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    const userId = await sessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    await connectMongoDB();
    const { searchParams } = new URL(request.url);
    const requestedLimit = Number.parseInt(searchParams.get("limit") || "8", 10);
    const limit = Math.max(1, Math.min(20, Number.isNaN(requestedLimit) ? 8 : requestedLimit));
    const cursor = searchParams.get("cursor");

    const follows = await Follow.find({
      userId,
      entityType: { $in: ["user", "community"] },
    })
      .select("entityType entityId")
      .limit(500)
      .lean();

    const followedUserIds = follows
      .filter((follow) => follow.entityType === "user" && mongoose.Types.ObjectId.isValid(String(follow.entityId)))
      .map((follow) => new mongoose.Types.ObjectId(String(follow.entityId)));
    const requestedCommunityIds = follows
      .filter((follow) => follow.entityType === "community" && mongoose.Types.ObjectId.isValid(String(follow.entityId)))
      .map((follow) => new mongoose.Types.ObjectId(String(follow.entityId)));
    const activeCommunities = requestedCommunityIds.length
      ? await Community.find({ _id: { $in: requestedCommunityIds }, status: "active" }).select("_id").lean()
      : [];
    const followedCommunityIds = activeCommunities.map((community) => community._id);

    if (followedUserIds.length === 0 && followedCommunityIds.length === 0) {
      return NextResponse.json(
        { items: [], nextCursor: null, hasMore: false, hasFollowTargets: false },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    const allItems = await getFeedItemsSafe({
      forYou: true,
      followedUserIds,
      followedCommunityIds,
      limit: limit + 1,
      cursor,
    });
    const items = allItems.slice(0, limit);
    const nextItem = allItems
      .slice(limit)
      .find((item) => !["list", "topic"].includes(item._docType || item.docType)) || null;
    const hasInjectedList = items.some((item) => (item._docType || item.docType) === "list");
    const nextCursor = nextItem
      ? `${nextItem.hotScore ?? Math.floor(new Date(nextItem.createdAt).getTime() / 1000)}|${nextItem._id || nextItem.id}|${hasInjectedList ? 1 : 0}`
      : null;

    return NextResponse.json(
      { items, nextCursor, hasMore: Boolean(nextCursor), hasFollowTargets: followedUserIds.length + followedCommunityIds.length > 0 },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("GET /api/feed/for-you error:", error);
    return NextResponse.json(
      { error: "Unable to load your feed." },
      { status: 500, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}