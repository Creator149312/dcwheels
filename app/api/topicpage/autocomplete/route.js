import { NextResponse } from "next/server";
import { connectMongoDB } from "@lib/mongodb";
import TopicPage from "@models/topicpage";
import Community from "@models/community";
import CommunitySubject from "@models/communitySubject";
import {
  runTopicAtlasSearch,
  runTopicRegexSearch,
  formatTopic,
} from "@lib/search/topicSearch";

/**
 * GET /api/topicpage/autocomplete?q=naruto
 *
 * Returns topic-page suggestions using Atlas Search first, then regex
 * fallback. Fetches from the local database only — no external APIs.
 * Optionally attaches each topic's primary active community and returns
 * matching active communities when `includeCommunities=1`.
 */
const LIMIT = 10;
const COMMUNITY_LIMIT = 5;

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const q = searchParams.get("q");
    const includeCommunities = searchParams.get("includeCommunities") === "1";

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

    const cacheHeaders = {
      "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
    };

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
