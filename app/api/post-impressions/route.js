import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { connectMongoDB } from "@lib/mongodb";
import { checkRateLimit, getIpFromRequest, rateLimitResponse } from "@lib/rateLimit";
import { shouldTrackView } from "@lib/wheelAnalytics";
import Post from "@models/post";
import PostDailyImpression from "@models/postDailyImpression";

const MAX_POSTS_PER_BATCH = 40;
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

function getUtcDay() {
  const day = new Date();
  day.setUTCHours(0, 0, 0, 0);
  return day;
}

function getDuplicateWriteIndexes(error) {
  const writeErrors = error.writeErrors?.length
    ? error.writeErrors
    : error.result?.getWriteErrors?.() || [];
  return writeErrors
    .filter((writeError) => (writeError.code ?? writeError.err?.code) === 11000)
    .map((writeError) => writeError.index ?? writeError.err?.index)
    .filter(Number.isInteger);
}

export async function POST(request) {
  const ip = getIpFromRequest(request);
  const rateLimit = await checkRateLimit(ip, "/api/post-impressions");
  if (rateLimit.limited) return rateLimitResponse(rateLimit.retryAfter);

  if (!shouldTrackView(request.headers)) {
    return NextResponse.json({ ok: true, tracked: 0 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  if (
    !Array.isArray(body?.postIds) ||
    body.postIds.length === 0 ||
    body.postIds.length > MAX_POSTS_PER_BATCH
  ) {
    return NextResponse.json({ error: "Invalid impression batch" }, { status: 400 });
  }

  const ids = [...new Set(body.postIds.filter(
    (postId) => typeof postId === "string" && OBJECT_ID_PATTERN.test(postId)
  ))].map((postId) => new mongoose.Types.ObjectId(postId));

  if (ids.length === 0) {
    return NextResponse.json({ ok: true, tracked: 0 });
  }

  try {
    await connectMongoDB();

    const posts = await Post.find({
      _id: { $in: ids },
      isPublic: true,
      isDeleted: false,
      shadowBanned: false,
    })
      .select("_id hasPoll")
      .lean();

    if (posts.length === 0) {
      return NextResponse.json({ ok: true, tracked: 0 });
    }

    const day = getUtcDay();
    const operations = posts.map((post) => ({
      updateOne: {
        filter: { day, postId: post._id },
        update: {
          $inc: {
            impressions: 1,
            ...(post.hasPoll ? { pollImpressions: 1 } : {}),
          },
          $setOnInsert: { day, postId: post._id },
        },
        upsert: true,
      },
    }));

    try {
      await PostDailyImpression.bulkWrite(operations, { ordered: false });
    } catch (error) {
      const duplicateIndexes = getDuplicateWriteIndexes(error);
      const writeErrors = error.writeErrors?.length
        ? error.writeErrors
        : error.result?.getWriteErrors?.() || [];

      if (duplicateIndexes.length === 0 || duplicateIndexes.length !== writeErrors.length) {
        throw error;
      }

      const retryOperations = duplicateIndexes.map((index) => {
        const post = posts[index];
        return {
          updateOne: {
            filter: { day, postId: post._id },
            update: {
              $inc: {
                impressions: 1,
                ...(post.hasPoll ? { pollImpressions: 1 } : {}),
              },
            },
          },
        };
      });
      await PostDailyImpression.bulkWrite(retryOperations, { ordered: false });
    }

    return NextResponse.json({ ok: true, tracked: posts.length });
  } catch (error) {
    console.error("POST /api/post-impressions error:", error);
    return NextResponse.json({ error: "Failed to record impressions" }, { status: 500 });
  }
}