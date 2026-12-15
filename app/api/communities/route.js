import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectMongoDB } from "@lib/mongodb";
import Community from "@models/community";
import Follow from "@models/follow";
import { sessionUserId } from "@utils/SessionData";

export const dynamic = "force-dynamic";

export async function GET(req) {
  try {
    await connectMongoDB();
    const { searchParams } = new URL(req.url);
    const followedOnly = searchParams.get("followed") === "1";
    const sidebar = searchParams.get("sidebar") === "1";
    const requestedLimit = Number.parseInt(searchParams.get("limit"), 10);
    const limit = Number.isInteger(requestedLimit) && requestedLimit > 0
      ? Math.min(requestedLimit, 100)
      : null;

    if (sidebar) {
      const SIDEBAR_COMMUNITY_SLUGS = ["anime", "gaming", "movies"];
      const pinnedDocs = await Community.find({
        slug: { $in: SIDEBAR_COMMUNITY_SLUGS },
        status: "active",
      })
        .select("name slug categories icon")
        .lean();
      const pinnedBySlug = new Map(pinnedDocs.map((c) => [c.slug, c]));
      const communities = SIDEBAR_COMMUNITY_SLUGS.map((slug) => pinnedBySlug.get(slug)).filter(Boolean);

      return NextResponse.json(
        {
          communities: communities.map((community) => ({
            id: String(community._id),
            name: community.name,
            slug: community.slug,
            icon: community.icon || null,
            categories: community.categories || [],
          })),
        },
        { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } }
      );
    }

    if (followedOnly) {
      const userId = await sessionUserId();
      if (!userId) {
        return NextResponse.json(
          { communities: [] },
          { headers: { "Cache-Control": "private, no-store" } }
        );
      }

      const follows = await Follow.find({ userId, entityType: "community" })
        .select("entityId")
        .limit(50)
        .lean();

      const ids = follows
        .map((f) => f.entityId)
        .filter((id) => id && mongoose.Types.ObjectId.isValid(String(id)));

      if (ids.length === 0) {
        return NextResponse.json(
          { communities: [] },
          { headers: { "Cache-Control": "private, no-store" } }
        );
      }

      const communities = await Community.find({ _id: { $in: ids }, status: "active" })
        .select("name slug categories")
        .sort({ name: 1, _id: 1 })
        .lean();

      return NextResponse.json(
        {
          communities: communities.map((community) => ({
            id: String(community._id),
            name: community.name,
            slug: community.slug,
            categories: community.categories || [],
          })),
        },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    let communitiesQuery = Community.find({ status: "active" })
      .select("name slug aliases categories")
      .lean();
    if (limit) communitiesQuery = communitiesQuery.limit(limit);
    const communities = await communitiesQuery;

    return NextResponse.json(
      {
        communities: communities.map((community) => ({
          id: String(community._id),
          name: community.name,
          slug: community.slug,
          aliases: community.aliases || [],
          categories: community.categories || [],
        })),
      },
      { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } }
    );
  } catch (error) {
    console.error("GET /api/communities error:", error);
    return NextResponse.json({ error: "Unable to load communities." }, { status: 500 });
  }
}