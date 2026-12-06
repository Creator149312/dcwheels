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

    // Safe wrapper degrades to an empty array on error instead of returning a 500 to the client.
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
      limit, 
      cursor,
      showPrivate
    });
    
    // Return only the first 'limit' items to client
    const items = allItems.slice(0, limit);
    const nextCursor = allItems.nextCursor || null;
    const relatedTail = allItems.relatedTail || null;

    const res = NextResponse.json({ 
      items, 
      nextCursor,
      hasMore: Boolean(nextCursor && items.length > 0),
      ...(relatedTail ? { relatedTail } : {})
    });

    // Page 1 public edge caching (thundering herd protection)
    if (!cursor && !userId && !showPrivate) {
      res.headers.set(
        "Cache-Control",
        "public, s-maxage=45, stale-while-revalidate=120"
      );
    } else {
      res.headers.set(
        "Cache-Control",
        showPrivate
          ? "private, no-store"
          : "public, s-maxage=10, stale-while-revalidate=30"
      );
    }

    return res;
  } catch (err) {
    console.error("Feed fetch error:", err);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 }
    );
  }
}