import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@app/api/auth/[...nextauth]/route";
import { requireAdminSession } from "@utils/auth/adminAccess";

export async function POST() {
  const session = await getServerSession(authOptions);
  if (!(await requireAdminSession(session))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  return NextResponse.json(
    { error: "Wheel tag updates are disabled during the taxonomy migration." },
    { status: 410 }
  );
}
