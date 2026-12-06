import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { revalidatePath } from "next/cache";
import mongoose from "mongoose";
import { authOptions } from "@app/api/auth/[...nextauth]/route";
import { connectMongoDB } from "@lib/mongodb";
import Community from "@models/community";
import Post from "@models/post";
import Wheel from "@models/wheel";
import UnifiedList from "@models/unifiedlist";
import { resolveActivityTaxonomy } from "@lib/activityTaxonomy";
import { requireAdminSession } from "@utils/auth/adminAccess";
import { getListUrl, getPostUrl, getWheelUrl } from "@utils/UrlHandler";

export const dynamic = "force-dynamic";

const ACTIVITY_MODELS = {
  post: Post,
  wheel: Wheel,
  list: UnifiedList,
};

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getActivityTitle(type, activity) {
  if (type === "post") return activity.title || activity.content || "Post";
  if (type === "wheel") return activity.title || "Wheel";
  return activity.name || "List";
}

function formatActivity(type, activity, communityId = null) {
  const path = type === "post"
    ? getPostUrl(activity)
    : type === "wheel"
      ? getWheelUrl(activity)
      : getListUrl(activity);

  return {
    id: String(activity._id),
    type,
    title: String(getActivityTitle(type, activity)).replace(/\s+/g, " ").trim().slice(0, 140),
    path,
    createdAt: activity.createdAt ? new Date(activity.createdAt).toISOString() : null,
    isPublic: activity.isPublic !== false,
    isDeleted: activity.isDeleted === true,
    isExcluded: communityId
      ? (activity.excludedFromCommunityIds || []).some((id) => String(id) === String(communityId))
      : false,
  };
}

function getSearchFilter(type, matcher, communityId) {
  const base = {
    communityId: { $in: [null, communityId] },
    topicPageId: null,
  };
  if (type === "post") {
    return {
      ...base,
      isDeleted: false,
      isPublic: true,
      shadowBanned: false,
      $or: [{ title: matcher }, { content: matcher }],
    };
  }
  if (type === "wheel") {
    return {
      ...base,
      isDeleted: { $ne: true },
      isPublic: true,
      $or: [{ title: matcher }, { description: matcher }],
    };
  }
  return {
    ...base,
    isDeleted: { $ne: true },
    isSystem: { $ne: true },
    systemKey: { $exists: false },
    isPublic: true,
    $or: [{ name: matcher }, { description: matcher }],
  };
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
  const requestedType = searchParams.get("type") || "all";
  if (!mongoose.Types.ObjectId.isValid(communityId)) {
    return NextResponse.json({ error: "A valid community id is required." }, { status: 400 });
  }
  if (requestedType !== "all" && !ACTIVITY_MODELS[requestedType]) {
    return NextResponse.json({ error: "Invalid activity type." }, { status: 400 });
  }

  try {
    await connectMongoDB();
    const community = await Community.findById(communityId).select("_id status").lean();
    if (!community || community.status === "merged") {
      return NextResponse.json({ error: "Community not found." }, { status: 404 });
    }

    const types = requestedType === "all" ? Object.keys(ACTIVITY_MODELS) : [requestedType];
    const linkedGroups = await Promise.all(types.map(async (type) => {
      const model = ACTIVITY_MODELS[type];
      const linked = await model.find({ communityId: community._id })
        .select("_id title content name description slug createdAt isPublic isDeleted excludedFromCommunityIds")
        .sort({ createdAt: -1, _id: -1 })
        .limit(50)
        .lean();
      return linked.map((activity) => formatActivity(type, activity, community._id));
    }));

    let results = [];
    if (query.length >= 2) {
      const matcher = new RegExp(escapeRegex(query), "i");
      const resultGroups = await Promise.all(types.map(async (type) => {
        const model = ACTIVITY_MODELS[type];
        const resultsForType = await model.find(getSearchFilter(type, matcher, community._id))
          .select("_id title content name description slug createdAt isPublic isDeleted excludedFromCommunityIds")
          .sort({ createdAt: -1, _id: -1 })
          .limit(10)
          .lean();
        return resultsForType.map((activity) => formatActivity(type, activity, community._id));
      }));
      results = resultGroups.flat()
        .filter((activity) => !linkedGroups.flat().some((linked) => linked.id === activity.id && linked.type === activity.type))
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    }

    return NextResponse.json({
      linkedActivities: linkedGroups.flat().sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)),
      results,
    });
  } catch (error) {
    console.error("GET /api/admin/communities/activities error:", error);
    return NextResponse.json({ error: "Unable to load community activities." }, { status: 500 });
  }
}

export async function PATCH(request) {
  const session = await requireAdmin();
  if (!session) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    const body = await request.json();
    const { communityId, activityId, activityType, action } = body || {};
    if (!mongoose.Types.ObjectId.isValid(communityId || "") || !mongoose.Types.ObjectId.isValid(activityId || "")) {
      return NextResponse.json({ error: "Valid community and activity ids are required." }, { status: 400 });
    }
    if (!ACTIVITY_MODELS[activityType] || !["link", "unlink", "exclude", "restore"].includes(action)) {
      return NextResponse.json({ error: "Choose a valid activity type and action." }, { status: 400 });
    }

    await connectMongoDB();
    const community = await Community.findById(communityId).select("_id slug status").lean();
    if (!community || community.status === "merged") {
      return NextResponse.json({ error: "Community not found." }, { status: 404 });
    }

    const model = ACTIVITY_MODELS[activityType];
    let activity;
    if (action === "exclude" || action === "restore") {
      activity = await model.findOneAndUpdate(
        { _id: activityId, isPublic: true, isDeleted: { $ne: true } },
        action === "exclude"
          ? { $addToSet: { excludedFromCommunityIds: community._id } }
          : { $pull: { excludedFromCommunityIds: community._id } },
        { new: true }
      ).select("_id title content name description slug createdAt isPublic isDeleted excludedFromCommunityIds").lean();
      if (!activity) return NextResponse.json({ error: "Public activity not found." }, { status: 404 });
    } else if (action === "link") {
      const taxonomy = await resolveActivityTaxonomy({ communityId: community._id });
      if (taxonomy.error) {
        return NextResponse.json({ error: taxonomy.error }, { status: 400 });
      }

      const filter = getSearchFilter(activityType, null, community._id);
      delete filter.$or;
      filter._id = activityId;
      activity = await model.findOneAndUpdate(
        filter,
        {
          $set: {
            communityId: taxonomy.communityId,
            topicPageId: taxonomy.topicPageId,
          },
          $pull: { excludedFromCommunityIds: community._id },
        },
        { new: true }
      ).select("_id title content name description slug createdAt isPublic isDeleted excludedFromCommunityIds").lean();
      if (!activity) {
        const exists = await model.exists({ _id: activityId });
        if (!exists) return NextResponse.json({ error: "Activity not found." }, { status: 404 });
        return NextResponse.json({ error: "Activity is private, unavailable, or already belongs to another community." }, { status: 409 });
      }
    } else {
      const currentActivity = await model.findOne({
        _id: activityId,
        communityId: community._id,
      })
        .select("topicPageId")
        .lean();
      if (!currentActivity) {
        return NextResponse.json({ error: "Linked activity not found." }, { status: 404 });
      }
      if (currentActivity.topicPageId) {
        return NextResponse.json(
          { error: "Topic Page activities follow their primary Community. Use exclude to hide this activity here." },
          { status: 409 }
        );
      }
      activity = await model.findOneAndUpdate(
        { _id: activityId, communityId: community._id },
        { $set: { communityId: null } },
        { new: true }
      ).select("_id title content name description slug createdAt isPublic isDeleted excludedFromCommunityIds").lean();
      if (!activity) return NextResponse.json({ error: "Linked activity not found." }, { status: 404 });
    }

    revalidatePath(`/c/${community.slug}`);
    return NextResponse.json({ action, activity: formatActivity(activityType, activity, community._id) });
  } catch (error) {
    console.error("PATCH /api/admin/communities/activities error:", error);
    return NextResponse.json({ error: "Unable to update community activity." }, { status: 500 });
  }
}
