import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";
import { authOptions } from "@app/api/auth/[...nextauth]/route";
import { connectMongoDB } from "@lib/mongodb";
import { createHash } from "node:crypto";
import mongoose from "mongoose";
import User from "@models/user";
import { publishAutomatedPosts } from "@lib/automatedPostPublisher.mjs";
import { requireAdminSession } from "@utils/auth/adminAccess";

const SYSTEM_USER_EMAIL = process.env.SYSTEM_USER_EMAIL || process.env.ADMIN_EMAIL;

/**
 * POST /api/admin/post-generator/publish
 *
 * Saves approved draft posts to the database.
 * Body: { posts: [{ title, content, pollOptions, tags, contentRef }] }
 */
export async function POST(req) {
  try {
    const session = await getServerSession(authOptions);
    if (!(await requireAdminSession(session))) {
      return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    }

    const { posts } = await req.json();

    if (!Array.isArray(posts) || posts.length === 0 || posts.length > 30) {
      return NextResponse.json({ message: "No posts to publish" }, { status: 400 });
    }
    if (!SYSTEM_USER_EMAIL) {
      return NextResponse.json({ message: "System publisher email is not configured" }, { status: 503 });
    }

    await connectMongoDB();
    const db = mongoose.connection.db;
    const botUser = await User.findOne({ email: SYSTEM_USER_EMAIL })
      .select("_id name username image")
      .lean();
    if (!botUser) {
      return NextResponse.json({ message: "Configured system publisher was not found" }, { status: 500 });
    }

    const docsToPublish = [];
    for (const post of posts) {
      const contentRef = post.contentRef;
      const type = contentRef?.type;
      const externalId = String(contentRef?.externalId || "");
      if (!type || !externalId) {
        return NextResponse.json({ message: "Each draft needs a topic reference" }, { status: 400 });
      }

      let slug = contentRef.slug;
      if (!slug) {
        const topicPage = await db.collection("topicpages").findOne(
          { type, relatedId: parseInt(externalId, 10) || externalId },
          { projection: { slug: 1 } }
        );
        slug = topicPage?.slug;
      }
      if (!slug) {
        return NextResponse.json({ message: "Could not resolve the topic link for a draft" }, { status: 400 });
      }

      const content = String(post.content || "").trim();
      const contentHash = createHash("sha256").update(content).digest("hex").slice(0, 24);
      docsToPublish.push({
        userId: botUser._id,
        authorName: botUser.name || botUser.username || "Spinpapa",
        authorHandle: botUser.username || null,
        authorImage: botUser.image || null,
        content,
        tags: Array.isArray(post.tags) ? post.tags.slice(0, 7) : [],
        pollOptions: Array.isArray(post.pollOptions) ? post.pollOptions.slice(0, 4) : [],
        contentRef: {
          type,
          externalId,
          slug,
          title: contentRef.title || "",
          image: contentRef.image || null,
        },
        sourceKey: `admin-ai:${type}:${externalId}`,
        automationKey: `admin-ai:${type}:${externalId}:${contentHash}`,
        sourceUrl: `/${type}/${slug}`,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      });
    }

    const result = await publishAutomatedPosts(db, docsToPublish, { dryRun: false });
    revalidatePath("/");
    for (const post of docsToPublish) {
      revalidatePath(post.sourceUrl);
    }

    return NextResponse.json({
      message: `Published ${result.insertedCount} post(s); skipped ${result.duplicates} duplicates.`,
      insertedCount: result.insertedCount,
      duplicateCount: result.duplicates,
    });
  } catch (err) {
    console.error("POST /api/admin/post-generator/publish error:", err);
    return NextResponse.json({ message: err.message }, { status: 500 });
  }
}
