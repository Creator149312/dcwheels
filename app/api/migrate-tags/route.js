// app/api/migrate-tags/route.js
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@app/api/auth/[...nextauth]/route";
import { requireAdminSession } from "@utils/auth/adminAccess";

export async function POST(req) {
  if (!(await requireAdminSession(await getServerSession(authOptions)))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  return NextResponse.json(
    { error: "Tag migrations are frozen." },
    { status: 410 }
  );
}
