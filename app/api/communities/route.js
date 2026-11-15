import { NextResponse } from "next/server";
import { connectMongoDB } from "@lib/mongodb";
import Community from "@models/community";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await connectMongoDB();
    const communities = await Community.find({ status: "active" })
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
      { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } }
    );
  } catch (error) {
    console.error("GET /api/communities error:", error);
    return NextResponse.json({ error: "Unable to load communities." }, { status: 500 });
  }
}