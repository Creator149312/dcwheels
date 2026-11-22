import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectMongoDB } from "@lib/mongodb";
import TopicPage from "@models/topicpage";
import { resolveTitle } from "@lib/topicPage";
import { getActiveCommunitiesForSubject } from "@lib/communitySubjects";

const PREVIEW_PROJECTION =
  "_id type relatedId slug title cover description wheels worthIt rating tags details";

const ALLOWED_TYPES = new Set(["anime", "movie", "game", "character", "custom"]);

function cleanDescription(text = "") {
  if (!text) return "";
  return String(text)
    .replace(/<[^>]*>/g, " ")
    .replace(/\[Written by [^\]]+\]/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const type = (searchParams.get("type") || "").toLowerCase().trim();
    const slug = (searchParams.get("slug") || "").trim();
    const id = (searchParams.get("id") || "").trim();

    if (!slug && !id) {
      return NextResponse.json({ error: "Missing slug or id" }, { status: 400 });
    }

    if (type && !ALLOWED_TYPES.has(type)) {
      return NextResponse.json({ error: "Unsupported type" }, { status: 400 });
    }

    await connectMongoDB();

    let doc = null;

    if (slug) {
      const query = type ? { slug, type } : { slug };
      doc = await TopicPage.findOne(query).select(PREVIEW_PROJECTION).lean();
    }

    if (!doc && id) {
      if (mongoose.Types.ObjectId.isValid(id)) {
        doc = await TopicPage.findById(id).select(PREVIEW_PROJECTION).lean();
      }
      if (!doc) {
        const numericId = Number(id);
        const relatedValues = Number.isFinite(numericId) ? [id, numericId] : [id];
        const query = type
          ? { type, relatedId: { $in: relatedValues } }
          : { relatedId: { $in: relatedValues } };
        doc = await TopicPage.findOne(query).select(PREVIEW_PROJECTION).lean();
      }
    }

    if (!doc) {
      return NextResponse.json({ error: "Topic not found" }, { status: 404 });
    }

    const ratingCount = Number(doc.rating?.count || 0);
    const totalScore = Number(doc.rating?.totalScore || 0);
    const avgScore =
      ratingCount > 0 ? Number((totalScore / ratingCount).toFixed(1)) : null;

    const yes = Number(doc.worthIt?.yes || 0);
    const no = Number(doc.worthIt?.no || 0);
    const meh = Number(doc.worthIt?.meh || 0);
    const totalVotes = yes + no + meh;
    const worthItPct =
      totalVotes > 0 ? Math.round((yes / totalVotes) * 100) : null;

    const activeCommunities = await getActiveCommunitiesForSubject(doc._id).catch(() => []);
    const primaryCommunity = activeCommunities[0] || null;

    const entity = {
      _id: String(doc._id),
      type: doc.type,
      relatedId: doc.relatedId != null ? String(doc.relatedId) : null,
      slug: doc.slug,
      title: resolveTitle(doc),
      cover: doc.cover || null,
      description: cleanDescription(doc.description),
      wheelsCount: Number(doc.wheels || 0),
      avgScore,
      ratingCount,
      worthItPct,
      community: primaryCommunity
        ? {
            id: String(primaryCommunity._id),
            name: primaryCommunity.name,
            slug: primaryCommunity.slug,
          }
        : null,
      extraCommunityCount: Math.max(0, activeCommunities.length - 1),
      tags: Array.isArray(doc.tags) ? doc.tags.slice(0, 6) : [],
      details: {
        releaseYear: doc.details?.releaseYear || null,
        studioOrDirector: doc.details?.studio || doc.details?.director || null,
        episodes: doc.details?.episodes || null,
        runtime: doc.details?.runtime || null,
        platform: doc.details?.platform || null,
      },
    };

    return NextResponse.json(
      { entity },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
        },
      }
    );
  } catch (error) {
    console.error("Error in GET /api/topicpage/preview:", error);
    return NextResponse.json(
      { error: "Failed to load topic preview" },
      { status: 500 }
    );
  }
}
