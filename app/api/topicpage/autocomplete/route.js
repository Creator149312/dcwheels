import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectMongoDB } from "@lib/mongodb";
import TopicPage from "@models/topicpage";
import Community from "@models/community";
import CommunitySubject from "@models/communitySubject";
import { isTopicDocSafe } from "@/lib/contentSafety";
import {
  runTopicAtlasSearch,
  runTopicRegexSearch,
  formatTopic,
} from "@lib/search/topicSearch";

/**
 * GET /api/topicpage/autocomplete?q=naruto
 * GET /api/topicpage/autocomplete?suggestFor=<topicPageId>
 *
 * Returns topic-page suggestions using Atlas Search first, then regex
 * fallback. Fetches from the local database only — no external APIs.
 * Optionally attaches each topic's primary active community and returns
 * matching active communities when `includeCommunities=1`.
 * When `suggestFor` is supplied without `q`, returns up to 6 index-backed
 * sibling topics for VS matchup picking.
 */
const LIMIT = 10;
const SUGGEST_LIMIT = 6;
const COMMUNITY_LIMIT = 5;

const MATCHUP_TOPIC_PROJECTION = {
  _id: 1,
  type: 1,
  relatedId: 1,
  slug: 1,
  title: 1,
  cover: 1,
  "details.releaseYear": 1,
  wheels: 1,
  "rating.count": 1,
};

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function popularityScore(doc) {
  return (doc.rating?.count || 0) * 3 + (doc.wheels || 0);
}

async function getMatchupSuggestions(suggestForId) {
  if (!mongoose.Types.ObjectId.isValid(suggestForId)) return [];
  const sourceId = new mongoose.Types.ObjectId(suggestForId);
  const sourceTopic = await TopicPage.findById(sourceId)
    .select("_id type")
    .lean();
  if (!sourceTopic) return [];

  const collected = [];
  const seenIds = new Set([String(sourceId)]);

  // 1. Sibling topics in the same primary community (hits CommunitySubject indexes)
  const primaryLink = await CommunitySubject.findOne({ topicPageId: sourceId })
    .sort({ isPrimary: -1, createdAt: 1 })
    .select("communityId")
    .lean();

  if (primaryLink?.communityId) {
    const siblingLinks = await CommunitySubject.find({
      communityId: primaryLink.communityId,
      topicPageId: { $ne: sourceId },
    })
      .select("topicPageId")
      .limit(24)
      .lean();

    const siblingIds = siblingLinks.map((l) => l.topicPageId).filter(Boolean);
    if (siblingIds.length > 0) {
      const siblingDocs = await TopicPage.find({ _id: { $in: siblingIds } })
        .select(MATCHUP_TOPIC_PROJECTION)
        .lean();

      const safeSiblings = siblingDocs
        .filter((d) => !seenIds.has(String(d._id)) && isTopicDocSafe(d))
        .sort((a, b) => {
          const sameTypeA = a.type === sourceTopic.type ? 1 : 0;
          const sameTypeB = b.type === sourceTopic.type ? 1 : 0;
          if (sameTypeA !== sameTypeB) return sameTypeB - sameTypeA;
          return popularityScore(b) - popularityScore(a);
        });

      for (const doc of safeSiblings) {
        if (collected.length >= SUGGEST_LIMIT) break;
        seenIds.add(String(doc._id));
        collected.push(doc);
      }
    }
  }

  // 2. Backfill with same-type topics if fewer than SUGGEST_LIMIT (uses type/createdAt index)
  if (collected.length < SUGGEST_LIMIT && sourceTopic.type) {
    const backfillDocs = await TopicPage.find({
      type: sourceTopic.type,
      _id: { $ne: sourceId },
    })
      .sort({ createdAt: -1 })
      .limit(18)
      .select(MATCHUP_TOPIC_PROJECTION)
      .lean();

    const safeBackfill = backfillDocs
      .filter((d) => !seenIds.has(String(d._id)) && isTopicDocSafe(d))
      .sort((a, b) => popularityScore(b) - popularityScore(a));

    for (const doc of safeBackfill) {
      if (collected.length >= SUGGEST_LIMIT) break;
      seenIds.add(String(doc._id));
      collected.push(doc);
    }
  }

  return collected.map(formatTopic);
}

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q");
    const suggestFor = searchParams.get("suggestFor");
    const excludeId = searchParams.get("excludeId")?.trim() || "";
    const includeCommunities = searchParams.get("includeCommunities") === "1";

    const cacheHeaders = {
      "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
    };

    if ((!q || q.trim().length < 2) && suggestFor) {
      await connectMongoDB();
      const topics = await getMatchupSuggestions(suggestFor.trim());
      return NextResponse.json({ topics }, { headers: cacheHeaders });
    }

    if (!q || q.trim().length < 2) {
      return NextResponse.json(includeCommunities ? { topics: [], communities: [] } : { topics: [] });
    }

    await connectMongoDB();

    const trimmed = q.trim();
    let docs = [];

    try {
      docs = await runTopicAtlasSearch(TopicPage, trimmed, LIMIT);
    } catch (err) {
      console.warn("Topic autocomplete Atlas Search failed:", err.message);
    }

    if (docs.length === 0) {
      docs = await runTopicRegexSearch(TopicPage, trimmed, LIMIT, {}, { prefixOnly: true });
    }

    if (excludeId) {
      docs = docs.filter((d) => String(d._id) !== excludeId);
    }

    // Resolve primary active community for each returned topic
    const topicIds = docs.map((d) => d._id).filter(Boolean);
    const topicCommunityMap = new Map();
    if (topicIds.length > 0) {
      const links = await CommunitySubject.find({ topicPageId: { $in: topicIds } })
        .sort({ isPrimary: -1, createdAt: 1 })
        .populate({ path: "communityId", select: "_id name slug status" })
        .lean();

      for (const link of links) {
        const comm = link.communityId;
        if (!comm || comm.status !== "active") continue;
        const key = String(link.topicPageId);
        if (!topicCommunityMap.has(key)) {
          topicCommunityMap.set(key, {
            id: String(comm._id),
            name: comm.name,
            slug: comm.slug,
          });
        }
      }
    }

    const topics = docs.map((doc) => {
      const formatted = formatTopic(doc);
      const community = topicCommunityMap.get(String(doc._id)) || null;
      return community ? { ...formatted, community } : formatted;
    });

    if (!includeCommunities) {
      return NextResponse.json({ topics }, { headers: cacheHeaders });
    }

    const regex = new RegExp(`^${escapeRegex(trimmed)}`, "i");
    const communityDocs = await Community.find({
      status: "active",
      $or: [{ name: regex }, { slug: regex }, { aliases: regex }],
    })
      .select("_id name slug categories")
      .sort({ name: 1, _id: 1 })
      .limit(COMMUNITY_LIMIT)
      .lean();

    const communities = communityDocs.map((c) => ({
      id: String(c._id),
      name: c.name,
      slug: c.slug,
      categories: c.categories || [],
    }));

    return NextResponse.json({ topics, communities }, { headers: cacheHeaders });
  } catch (err) {
    console.error("Topic autocomplete error:", err);
    return NextResponse.json({ topics: [], communities: [], error: "Search failed" }, { status: 500 });
  }
}
