import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";
import mongoose from "mongoose";
import { authOptions } from "@app/api/auth/[...nextauth]/route";
import { connectMongoDB } from "@lib/mongodb";
import Community from "@models/community";
import CommunitySubject from "@models/communitySubject";
import TopicPage from "@models/topicpage";
import { invalidateCommunityScopeCache } from "@lib/communityFeedScope";
import { syncTopicPageCommunityId } from "@lib/topicCommunitySync";
import { requireAdminSession } from "@utils/auth/adminAccess";
import { COMMUNITY_CATEGORIES, getTopicPagePath, getTopicPageTitle } from "@lib/communityUtils.mjs";

export const dynamic = "force-dynamic";

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function formatSubject(topicPage, extra = {}) {
  return {
    id: String(topicPage._id),
    type: topicPage.type,
    slug: topicPage.slug,
    title: getTopicPageTitle(topicPage),
    path: getTopicPagePath(topicPage),
    cover: topicPage.cover || null,
    ...extra,
  };
}

async function getPrimaryMapForTopics(topicIds) {
  if (!topicIds.length) return new Map();
  const primaryLinks = await CommunitySubject.find({
    topicPageId: { $in: topicIds },
    isPrimary: true,
  })
    .populate({ path: "communityId", select: "_id name slug status" })
    .lean();

  const map = new Map();
  for (const link of primaryLinks) {
    if (link.communityId && link.communityId.status !== "merged") {
      map.set(String(link.topicPageId), {
        id: String(link.communityId._id),
        name: link.communityId.name,
        slug: link.communityId.slug,
        status: link.communityId.status,
      });
    }
  }
  return map;
}

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  return requireAdminSession(session);
}

export async function GET(request) {
  const session = await requireAdmin();
  if (!session) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const communityId = searchParams.get("communityId") || "";
  const query = searchParams.get("q")?.trim() || "";
  const type = searchParams.get("type") || "all";
  if (!mongoose.Types.ObjectId.isValid(communityId)) {
    return NextResponse.json({ error: "A valid community id is required." }, { status: 400 });
  }
  if (type !== "all" && !COMMUNITY_CATEGORIES.includes(type)) {
    return NextResponse.json({ error: "Invalid subject category." }, { status: 400 });
  }

  try {
    await connectMongoDB();
    const community = await Community.findById(communityId).select("_id categories status").lean();
    if (!community || community.status === "merged") {
      return NextResponse.json({ error: "Community not found." }, { status: 404 });
    }

    const links = await CommunitySubject.find({ communityId: community._id })
      .populate({ path: "topicPageId", select: "type slug title cover details" })
      .sort({ isPrimary: -1, createdAt: 1, _id: 1 })
      .lean();

    let rawResults = [];
    if (query.length >= 2) {
      const matcher = new RegExp(escapeRegex(query), "i");
      const filter = {
        type: type === "all" ? { $in: community.categories } : type,
        $or: [
          { "title.default": matcher },
          { "title.english": matcher },
          { "title.romaji": matcher },
          { "title.localized": matcher },
          { "title.original": matcher },
          { slug: matcher },
        ],
      };
      const linkedIds = links.map((link) => link.topicPageId?._id).filter(Boolean);
      if (linkedIds.length) filter._id = { $nin: linkedIds };

      rawResults = await TopicPage.find(filter)
        .select("type slug title cover")
        .sort({ "title.default": 1, _id: 1 })
        .limit(20)
        .lean();
    }

    const allTopicIds = [
      ...links.map((link) => link.topicPageId?._id).filter(Boolean),
      ...rawResults.map((topic) => topic._id),
    ];
    const primaryByTopicId = await getPrimaryMapForTopics(allTopicIds);

    const linkedSubjects = links
      .filter((link) => link.topicPageId)
      .map((link) => {
        const topicId = String(link.topicPageId._id);
        const isPrimary = link.isPrimary !== false;
        const primaryOwner = primaryByTopicId.get(topicId) || null;
        return formatSubject(link.topicPageId, {
          isPrimary,
          primaryCommunity:
            primaryOwner && primaryOwner.id !== String(community._id) ? primaryOwner : null,
        });
      });

    const results = rawResults.map((topic) =>
      formatSubject(topic, {
        primaryCommunity: primaryByTopicId.get(String(topic._id)) || null,
      })
    );

    return NextResponse.json({ linkedSubjects, results });
  } catch (error) {
    console.error("GET /api/admin/communities/subjects error:", error);
    return NextResponse.json({ error: "Unable to load community subjects." }, { status: 500 });
  }
}

export async function PATCH(request) {
  const session = await requireAdmin();
  if (!session) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    const body = await request.json();
    const { communityId, topicPageId, action } = body || {};
    if (!mongoose.Types.ObjectId.isValid(communityId || "") || !mongoose.Types.ObjectId.isValid(topicPageId || "")) {
      return NextResponse.json({ error: "Valid community and subject ids are required." }, { status: 400 });
    }
    if (!["link", "unlink", "set-primary"].includes(action)) {
      return NextResponse.json({ error: "Action must be link, unlink, or set-primary." }, { status: 400 });
    }

    await connectMongoDB();
    const [community, topicPage] = await Promise.all([
      Community.findById(communityId),
      TopicPage.findById(topicPageId).select("_id type slug title cover").lean(),
    ]);
    if (!community || community.status === "merged") {
      return NextResponse.json({ error: "Community not found." }, { status: 404 });
    }
    if (!topicPage) return NextResponse.json({ error: "Subject not found." }, { status: 404 });

    const previousPrimary = await CommunitySubject.findOne({
      topicPageId: topicPage._id,
      isPrimary: true,
    })
      .populate({ path: "communityId", select: "slug" })
      .lean();
    const association = { communityId: community._id, topicPageId: topicPage._id };
    let isPrimaryResult = false;
    if (action === "link") {
      if (!community.categories.includes(topicPage.type)) {
        return NextResponse.json(
          { error: `Add the ${topicPage.type} category to this community before linking this subject.` },
          { status: 400 }
        );
      }
      const existing = await CommunitySubject.findOne(association).select("_id isPrimary").lean();
      if (existing) {
        isPrimaryResult = existing.isPrimary !== false;
      } else {
        const otherPrimary = await CommunitySubject.exists({
          topicPageId: topicPage._id,
          isPrimary: true,
          communityId: { $ne: community._id },
        });
        isPrimaryResult = !otherPrimary;
        await CommunitySubject.updateOne(
          association,
          {
            $setOnInsert: {
              ...association,
              isPrimary: isPrimaryResult,
              linkedBy: session.user.email || null,
            },
          },
          { upsert: true }
        );
      }
    } else if (action === "set-primary") {
      const existing = await CommunitySubject.findOne(association).select("_id").lean();
      if (!existing) {
        return NextResponse.json({ error: "Link this subject first before marking it primary." }, { status: 404 });
      }
      await CommunitySubject.updateMany(
        { topicPageId: topicPage._id, communityId: { $ne: community._id }, isPrimary: true },
        { $set: { isPrimary: false } }
      );
      await CommunitySubject.updateOne(association, { $set: { isPrimary: true } });
      isPrimaryResult = true;
    } else {
      const removed = await CommunitySubject.findOneAndDelete(association).lean();
      if (removed?.isPrimary) {
        const remaining = await CommunitySubject.find({ topicPageId: topicPage._id })
          .populate({ path: "communityId", select: "_id status" })
          .sort({ createdAt: 1, _id: 1 })
          .lean();
        const nextPrimary =
          remaining.find((item) => item.communityId?.status === "active") ||
          remaining.find((item) => item.communityId && item.communityId.status !== "merged");
        if (nextPrimary) {
          await CommunitySubject.updateOne(
            { _id: nextPrimary._id, isPrimary: { $ne: true } },
            { $set: { isPrimary: true } }
          );
        }
      }
    }

    await syncTopicPageCommunityId(topicPage._id);
    invalidateCommunityScopeCache();
    if (previousPrimary?.communityId?.slug) {
      revalidatePath(`/c/${previousPrimary.communityId.slug}`);
    }
    revalidatePath(`/c/${community.slug}`);
    const topicPath = getTopicPagePath(topicPage);
    if (topicPath) revalidatePath(topicPath);

    return NextResponse.json({
      action,
      subject: formatSubject(topicPage, action === "unlink" ? {} : { isPrimary: isPrimaryResult }),
      community: { id: String(community._id), slug: community.slug, name: community.name },
    });
  } catch (error) {
    if (error?.code === 11000) {
      return NextResponse.json({ error: "This subject is already linked." }, { status: 409 });
    }
    console.error("PATCH /api/admin/communities/subjects error:", error);
    return NextResponse.json({ error: "Unable to update community subjects." }, { status: 500 });
  }
}