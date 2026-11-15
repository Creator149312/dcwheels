import { connectMongoDB } from "@lib/mongodb";
import Page from "@models/page";

import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@app/api/auth/[...nextauth]/route";
import { requireAdminSession } from "@utils/auth/adminAccess";

//sending request to create a page
export async function POST(request) {
  if (!(await requireAdminSession(await getServerSession(authOptions)))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { title, content, slug, wheel } = await request.json();

  await connectMongoDB();

  try {
    const creationData = await Page.create({
      title,
      content,
      slug,
      wheel,
    });
    return NextResponse.json({
      message: "Page Created Successfully",
      creationID: creationData._id,
    });
  } catch (error) {
    return NextResponse.json("Failed to Create Page");
  }
}

export async function GET(request) {
  const { slug} = await request.json();
  await connectMongoDB();
  const pageData = await Page.findOne({ slug }).populate('wheel');
  return NextResponse.json({ pageData }, { status: 200 });
}

