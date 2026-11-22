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

    const communities = await Community.find({ status: "active" })
      .select("name slug aliases categories")
      .sort({ name: 1, _id: 1 })
      .lean();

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