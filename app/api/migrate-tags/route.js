// app/api/migrate-tags/route.js
import { NextResponse } from "next/server";
import { connectMongoDB } from "@lib/mongodb";
import Wheel from "@/models/wheel"; // adjust path if needed
import { getServerSession } from "next-auth";
import { authOptions } from "@app/api/auth/[...nextauth]/route";
import { requireAdminSession } from "@utils/auth/adminAccess";

export async function POST(req) {
  if (!(await requireAdminSession(await getServerSession(authOptions)))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { limit } = await req.json();

  try {
    await connectMongoDB();
    // Get wheels that don't yet have tags field
    const wheels = await Wheel.find({
      tags: { $exists: false },
    }).limit(limit || 5);

    const results = [];

    for (const wheel of wheels) {
      // Set tags to [category] if exists, else empty array
      wheel.tags = wheel.category ? [wheel.category] : [];
      // Remove category field
      wheel.category = undefined;
      await wheel.save();
      results.push(wheel._id);
    }

    return NextResponse.json({
      message: `Migrated ${results.length} wheels`,
      migratedIds: results,
    });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
