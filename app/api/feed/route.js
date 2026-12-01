import { NextResponse } from "next/server";
import { getFeedItemsSafe } from "@lib/feedService";
import { getServerSession } from "next-auth";
import { authOptions } from "@app/api/auth/[...nextauth]/route";
import { connectMongoDB } from "@lib/mongodb";
import User from "@models/user";
import Community from "@models/community";
import mongoose from "mongoose";

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const limit = parseInt(searchParams.get("limit") || "8", 10);
    const cursor = searchParams.get("cursor"); 
    const type = searchParams.get("type"); 
    const externalId = searchParams.get("externalId"); 
    const tag = searchParams.get("tag"); 
    const userId = searchParams.get("userId"); 
    const docType = searchParams.get("docType"); 
    const q = searchParams.get("q"); 
    const communityId = searchParams.get("communityId");
    const topicPageId = searchParams.get("topicPageId");
    const sort = searchParams.get("sort");

    if (topicPageId && !mongoose.Types.ObjectId.isValid(topicPageId)) {
      return NextResponse.json({ error: "Invalid Topic Page id." }, { status: 400 });
    }

    if (communityId) {
      if (!mongoose.Types.ObjectId.isValid(communityId)) {
        return NextResponse.json({ error: "Invalid community id." }, { status: 400 });
      }
      await connectMongoDB();
      const activeCommunity = await Community.exists({ _id: communityId, status: "active" });
      if (!activeCommunity) {
        return NextResponse.json({ error: "Community not found." }, { status: 404 });
      }
    }

    let showPrivate = false;
    if (userId) {
      const session = await getServerSession(authOptions);
      if (session?.user?.email) {
        await connectMongoDB();
        const targetUser = await User.findById(userId).select("email").lean();
        if (targetUser && targetUser.email === session.user.email) {
          showPrivate = true;
        }
      }
    }

    // Request limit+1 to know if there are more items. Safe wrapper degrades
    // to an empty array on error instead of returning a 500 to the client.
    const allItems = await getFeedItemsSafe({ 
      type, 
      externalId, 
      tag, 
      userId, 
      docType, 
      q,
      communityId,
      topicPageId,
      sort,
      limit: limit + 1, 
      cursor,
      showPrivate
    });
    
    // Return only the first 'limit' items to client
    const items = allItems.slice(0, limit);
    
    // Cursor = first undisplayed item. For dedicated feeds (e.g. docType="list", "wheel", or "topic"),
    // find the first item matching that docType. For mixed discovery feeds, skip injected
    // shelf items ("list" / "topic") as cursors track the primary post/wheel stream.
    const isDedicatedListFeed = docType === "list";
    const isDedicatedTopicFeed = docType === "topic";
    const isFilteredActivityFeed = Boolean(
      (communityId || topicPageId) && docType !== "topic"
    );
    const nextItem =
      allItems
        .slice(limit)
        .find((i) => {
          const dt = i._docType || i.docType;
          if (isFilteredActivityFeed) return true;
          if (isDedicatedListFeed) {
            return dt === "list";
          }
          if (isDedicatedTopicFeed) {
            return dt === "topic";
          }
          return dt !== "list" && dt !== "topic";
        }) || null;
    const cursorStage = cursor?.startsWith("comm|");
    const isCommunityCursor = cursor && cursor.startsWith("comm|");
    const cursorParts = cursor ? cursor.split("|") : [];
    const currentListOffset = cursorStage
      ? (parseInt(cursorParts[3], 10) || 0)
      : (parseInt(cursorParts[2], 10) || 0);
    const hasInjectedSlot = items.some((i) => {
      const dt = i.docType || i._docType;
      return dt === "list" || dt === "topic";
    });
    const nextListOffset = currentListOffset + (hasInjectedSlot ? 1 : 0);

    let nextCursor = null;
    if (nextItem) {
      const isNextCommunity = nextItem._feedStage === "community" || isCommunityCursor;
      const stagePrefix = isNextCommunity ? "comm|" : "";
      const cursorScore =
        userId || isDedicatedTopicFeed || sort === "recent"
          ? nextItem.createdAt
          : (nextItem.hotScore ?? nextItem.createdAt);
      nextCursor = (isDedicatedListFeed || isDedicatedTopicFeed)
        ? `${cursorScore}|${nextItem._id || nextItem.id}`
        : isFilteredActivityFeed
          ? `${stagePrefix}${cursorScore}|${nextItem._id || nextItem.id}`
          : `${stagePrefix}${cursorScore}|${nextItem._id || nextItem.id}|${nextListOffset}`;
    }

    const res = NextResponse.json({ 
      items, 
      nextCursor,
      hasMore: !!nextCursor 
    });

    res.headers.set(
      "Cache-Control",
      showPrivate
        ? "private, no-store"
        : "public, s-maxage=30, stale-while-revalidate=60"
    );

    return res;
  } catch (err) {
    console.error("Feed fetch error:", err);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 }
    );
  }
}