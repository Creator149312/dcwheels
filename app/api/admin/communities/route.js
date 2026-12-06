import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getServerSession } from "next-auth";
import { authOptions } from "@app/api/auth/[...nextauth]/route";
import { connectMongoDB } from "@lib/mongodb";
import Community from "@models/community";
import CommunitySubject from "@models/communitySubject";
import { invalidateCommunityScopeCache } from "@lib/communityFeedScope";
import { resolveActivityTaxonomy } from "@lib/activityTaxonomy";
import { syncTopicPageCommunityIds } from "@lib/topicCommunitySync";
import Post from "@models/post";
import Wheel from "@models/wheel";
import UnifiedList from "@models/unifiedlist";
import { requireAdminSession } from "@utils/auth/adminAccess";
import {
  buildCommunityActivityMatchers,
  COMMUNITY_CATEGORIES,
  computeSubjectOverlaps,
  getCommunityIdentityKeys,
  normalizeCommunityAliases,
  normalizeCommunitySlug,
  PILOT_COMMUNITIES,
} from "@lib/communityUtils.mjs";
import mongoose from "mongoose";

export const dynamic = "force-dynamic";

const STATUSES = ["draft", "active", "archived", "merged"];

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function validateInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { error: "A community object is required." };
  }

  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name) return { error: "Name is required." };
  if (name.length > 100) return { error: "Name must be 100 characters or fewer." };

  const slugSource = typeof input.slug === "string" && input.slug.trim()
    ? input.slug
    : name;
  const slug = normalizeCommunitySlug(slugSource);
  if (!slug) return { error: "Slug must contain at least one letter or number." };

  if (input.description != null && typeof input.description !== "string") {
    return { error: "Description must be text." };
  }
  if ((input.description || "").length > 500) {
    return { error: "Description must be 500 characters or fewer." };
  }

  if (input.categories != null && !Array.isArray(input.categories)) {
    return { error: "Categories must be a list." };
  }
  const categories = [...new Set(input.categories || [])];
  if (!categories.length || categories.some((category) => !COMMUNITY_CATEGORIES.includes(category))) {
    return { error: "Select at least one supported category." };
  }

  if (input.aliases != null && !Array.isArray(input.aliases)) {
    return { error: "Aliases must be a list." };
  }
  if ((input.aliases || []).length > 20) {
    return { error: "A community can have at most 20 aliases." };
  }
  const aliases = normalizeCommunityAliases(input.aliases || [], slug);

  if (input.icon != null && typeof input.icon !== "string") {
    return { error: "Icon must be text." };
  }
  if (input.reviewNotes != null && typeof input.reviewNotes !== "string") {
    return { error: "Review notes must be text." };
  }
  if ((input.reviewNotes || "").length > 2000) {
    return { error: "Review notes must be 2000 characters or fewer." };
  }
  const icon = (input.icon || "users").trim();
  if (icon.length > 64) return { error: "Icon must be 64 characters or fewer." };

  return {
    value: {
      name,
      slug,
      description: (input.description || "").trim(),
      aliases,
      categories,
      icon: icon || "users",
      reviewNotes: (input.reviewNotes || "").trim(),
    },
  };
}

async function findIdentityConflict(value, excludeId = null) {
  const identities = getCommunityIdentityKeys(value);
  if (!identities.length) return null;
  const query = {
    $or: [
      { slug: { $in: identities } },
      { aliases: { $in: identities } },
    ],
  };
  if (excludeId) query._id = { $ne: excludeId };
  return Community.findOne(query).select("name slug").lean();
}

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  return requireAdminSession(session);
}

function respondError(error) {
  if (error?.code === 11000) {
    return NextResponse.json({ error: "That community slug is already in use." }, { status: 409 });
  }
  if (error?.name === "ValidationError") {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  console.error("Admin communities API error:", error);
  return NextResponse.json({ error: "Community operation failed." }, { status: 500 });
}

function countMap(rows) {
  return new Map(rows.map((row) => [String(row._id), row.count]));
}

async function addReadinessCounts(communities) {
  if (!communities.length) return communities;
  const communityIds = communities.map((community) => community._id);

  const [
    peerCommunities,
    pageSubjectLinks,
    directPostRows,
    directWheelRows,
    directListRows,
  ] = await Promise.all([
    Community.find({ status: { $in: ["active", "draft"] } })
      .select("_id name slug status")
      .lean(),
    CommunitySubject.find({ communityId: { $in: communityIds } })
      .populate({ path: "topicPageId", select: "_id type relatedId slug" })
      .lean(),
    Post.aggregate([
      { $match: { communityId: { $in: communityIds }, isPublic: true, isDeleted: false, shadowBanned: false } },
      { $group: { _id: "$communityId", count: { $sum: 1 } } },
    ]),
    Wheel.aggregate([
      { $match: { communityId: { $in: communityIds }, isPublic: true, isDeleted: { $ne: true } } },
      { $group: { _id: "$communityId", count: { $sum: 1 } } },
    ]),
    UnifiedList.aggregate([
      {
        $match: {
          communityId: { $in: communityIds },
          isPublic: true,
          isDeleted: { $ne: true },
          isSystem: { $ne: true },
          systemKey: { $exists: false },
        },
      },
      { $group: { _id: "$communityId", count: { $sum: 1 } } },
    ]),
  ]);

  const allOverlapCommunityIds = [
    ...new Set([
      ...communityIds.map(String),
      ...peerCommunities.map((peer) => String(peer._id)),
    ]),
  ].map((id) => new mongoose.Types.ObjectId(id));

  const allOverlapLinks = allOverlapCommunityIds.length
    ? await CommunitySubject.find({ communityId: { $in: allOverlapCommunityIds } })
        .select("communityId topicPageId")
        .lean()
    : [];

  const communitiesById = new Map();
  for (const c of [...peerCommunities, ...communities]) {
    communitiesById.set(String(c._id), {
      name: c.name,
      slug: c.slug,
      status: c.status,
    });
  }

  const subjectIdsByCommunity = new Map();
  for (const link of allOverlapLinks) {
    const cid = String(link.communityId);
    if (!subjectIdsByCommunity.has(cid)) subjectIdsByCommunity.set(cid, new Set());
    if (link.topicPageId) subjectIdsByCommunity.get(cid).add(String(link.topicPageId));
  }

  const subjectPagesByCommunity = new Map();
  const primarySubjectCounts = new Map();
  for (const link of pageSubjectLinks) {
    const cid = String(link.communityId);
    if (!subjectPagesByCommunity.has(cid)) subjectPagesByCommunity.set(cid, []);
    if (link.topicPageId) {
      subjectPagesByCommunity.get(cid).push(link.topicPageId);
      if (link.isPrimary !== false) {
        primarySubjectCounts.set(cid, (primarySubjectCounts.get(cid) || 0) + 1);
      }
    }
  }

  const directPostCounts = countMap(directPostRows);
  const directWheelCounts = countMap(directWheelRows);
  const directListCounts = countMap(directListRows);

  return Promise.all(
    communities.map(async (community) => {
      const id = String(community._id);
      const subjectPages = subjectPagesByCommunity.get(id) || [];
      const matchers = buildCommunityActivityMatchers({
        communityIds: [community._id],
        communities: [community],
        subjectPages,
      });

      const [posts, wheels, lists] = await Promise.all([
        Post.countDocuments({
          isPublic: true,
          isDeleted: false,
          shadowBanned: false,
          ...matchers.postFilter,
        }),
        Wheel.countDocuments({
          isPublic: true,
          isDeleted: { $ne: true },
          ...matchers.wheelFilter,
        }),
        UnifiedList.countDocuments({
          isPublic: true,
          isDeleted: { $ne: true },
          isSystem: { $ne: true },
          systemKey: { $exists: false },
          ...matchers.listFilter,
        }),
      ]);

      const directActivities =
        (directPostCounts.get(id) || 0) +
        (directWheelCounts.get(id) || 0) +
        (directListCounts.get(id) || 0);
      return {
        ...community,
        readiness: {
          linkedSubjects: subjectPages.length,
          primarySubjects: primarySubjectCounts.get(id) || 0,
          publicPosts: posts,
          publicWheels: wheels,
          publicLists: lists,
          publicActivities: posts + wheels + lists,
          directActivities,
          overlaps: computeSubjectOverlaps(id, subjectIdsByCommunity, communitiesById),
        },
      };
    })
  );
}

export async function GET(request) {
  const session = await requireAdmin();
  if (!session) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const requestedStatus = searchParams.get("status") || "all";
  const query = searchParams.get("q")?.trim() || "";
  const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(searchParams.get("limit") || "50", 10) || 50));
  if (requestedStatus !== "all" && !STATUSES.includes(requestedStatus)) {
    return NextResponse.json({ error: "Invalid status filter." }, { status: 400 });
  }

  try {
    await connectMongoDB();
    const filter = {};
    if (requestedStatus !== "all") filter.status = requestedStatus;
    if (query) {
      const matcher = new RegExp(escapeRegex(query), "i");
      filter.$or = [{ name: matcher }, { slug: matcher }, { aliases: matcher }];
    }

    const [communities, total] = await Promise.all([
      Community.find(filter)
        .sort({ updatedAt: -1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Community.countDocuments(filter),
    ]);

    return NextResponse.json({
      communities: await addReadinessCounts(communities),
      total,
      page,
      limit,
    });
  } catch (error) {
    return respondError(error);
  }
}

export async function POST(request) {
  const session = await requireAdmin();
  if (!session) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    const body = await request.json();
    await connectMongoDB();

    if (body?.action === "seed-pilot") {
      let created = 0;
      let unchanged = 0;
      const skipped = [];
      for (const pilot of PILOT_COMMUNITIES) {
        const existing = await Community.findOne({ slug: pilot.slug }).select("_id").lean();
        if (existing) {
          unchanged += 1;
          continue;
        }
        const conflict = await findIdentityConflict(pilot);
        if (conflict) {
          skipped.push({ slug: pilot.slug, conflictWith: conflict.name });
          continue;
        }
        const result = await Community.updateOne(
          { slug: pilot.slug },
          {
            $setOnInsert: {
              ...pilot,
              status: "active",
              createdBy: session.user.email || null,
              updatedBy: session.user.email || null,
            },
          },
          { upsert: true }
        );
        created += result.upsertedCount;
        unchanged += result.upsertedCount ? 0 : 1;
      }
      const communities = await Community.find({ slug: { $in: PILOT_COMMUNITIES.map((item) => item.slug) } })
        .sort({ slug: 1 })
        .lean();
      return NextResponse.json({ communities, created, unchanged, skipped });
    }

    const validated = validateInput(body);
    if (validated.error) return NextResponse.json({ error: validated.error }, { status: 400 });
    const conflict = await findIdentityConflict(validated.value);
    if (conflict) {
      return NextResponse.json({ error: `Name or alias is already used by ${conflict.name}.` }, { status: 409 });
    }

    const community = await Community.create({
      ...validated.value,
      status: "active",
      createdBy: session.user.email || null,
      updatedBy: session.user.email || null,
    });
    return NextResponse.json({ community }, { status: 201 });
  } catch (error) {
    return respondError(error);
  }
}

export async function PATCH(request) {
  const session = await requireAdmin();
  if (!session) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    const body = await request.json();
    if (!body?.id || !mongoose.Types.ObjectId.isValid(body.id)) {
      return NextResponse.json({ error: "A valid community id is required." }, { status: 400 });
    }
    await connectMongoDB();

    const community = await Community.findById(body.id);
    if (!community) return NextResponse.json({ error: "Community not found." }, { status: 404 });
    if (community.status === "merged") {
      return NextResponse.json({ error: "Merged communities cannot be changed." }, { status: 409 });
    }

    const action = body.action || "update";
    const actor = session.user.email || null;
    const affectedSlugs = new Set([community.slug]);
    const topicPageIdsToSync = new Set();

    if (action === "update") {
      const validated = validateInput({
        name: body.name ?? community.name,
        slug: body.slug ?? community.slug,
        description: body.description ?? community.description,
        aliases: body.aliases ?? community.aliases,
        categories: body.categories ?? community.categories,
        icon: body.icon ?? community.icon,
        reviewNotes: body.reviewNotes ?? community.moderation?.reviewNotes ?? "",
      });
      if (validated.error) return NextResponse.json({ error: validated.error }, { status: 400 });
      const conflict = await findIdentityConflict(validated.value, community._id);
      if (conflict) {
        return NextResponse.json({ error: `Name or alias is already used by ${conflict.name}.` }, { status: 409 });
      }
      if (validated.value.slug !== community.slug) {
        validated.value.aliases = normalizeCommunityAliases(
          [...validated.value.aliases, community.slug],
          validated.value.slug
        );
      }
      Object.assign(community, validated.value, { updatedBy: actor });
      community.moderation.reviewNotes = validated.value.reviewNotes;
    } else if (action === "activate") {
      const primaryTopicPageIds = await CommunitySubject.find({
        communityId: community._id,
        isPrimary: true,
      }).distinct("topicPageId");
      for (const topicPageId of primaryTopicPageIds) {
        topicPageIdsToSync.add(String(topicPageId));
      }
      community.status = "active";
      community.moderation.archivedReason = "";
      community.moderation.reviewedAt = new Date();
      community.moderation.reviewedBy = actor;
      community.updatedBy = actor;
    } else if (action === "archive") {
      const primaryTopicPageIds = await CommunitySubject.find({
        communityId: community._id,
        isPrimary: true,
      }).distinct("topicPageId");
      for (const topicPageId of primaryTopicPageIds) {
        topicPageIdsToSync.add(String(topicPageId));
      }
      community.status = "archived";
      community.moderation.archivedReason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
      community.moderation.reviewedAt = new Date();
      community.moderation.reviewedBy = actor;
      community.updatedBy = actor;
    } else if (action === "merge") {
      if (!body.targetId || !mongoose.Types.ObjectId.isValid(body.targetId) || String(community._id) === String(body.targetId)) {
        return NextResponse.json({ error: "Select a different destination community." }, { status: 400 });
      }
      const target = await Community.findById(body.targetId);
      if (!target || target.status !== "active") {
        return NextResponse.json({ error: "The destination must be an active community." }, { status: 400 });
      }
      const targetTaxonomy = await resolveActivityTaxonomy({ communityId: target._id });
      if (targetTaxonomy.error) {
        return NextResponse.json({ error: targetTaxonomy.error }, { status: 400 });
      }

      affectedSlugs.add(target.slug);

      const absorbedAliases = normalizeCommunityAliases(
        [community.slug, ...(community.aliases || [])],
        target.slug
      );
      const aliasConflict = await Community.findOne({
        _id: { $nin: [community._id, target._id] },
        $or: [
          { slug: { $in: absorbedAliases } },
          { aliases: { $in: absorbedAliases } },
        ],
      }).select("name").lean();
      if (aliasConflict) {
        return NextResponse.json({ error: `A source alias is already used by ${aliasConflict.name}.` }, { status: 409 });
      }

      target.aliases = normalizeCommunityAliases(
        [...(target.aliases || []), ...absorbedAliases],
        target.slug
      );
      target.categories = [...new Set([...(target.categories || []), ...(community.categories || [])])];
      target.updatedBy = actor;
      await target.save();

      const [sourceLinks, targetLinks] = await Promise.all([
        CommunitySubject.find({ communityId: community._id }).lean(),
        CommunitySubject.find({ communityId: target._id }).lean(),
      ]);
      for (const sourceLink of sourceLinks) {
        topicPageIdsToSync.add(String(sourceLink.topicPageId));
      }
      const targetByTopic = new Map(targetLinks.map((link) => [String(link.topicPageId), link]));

      for (const sourceLink of sourceLinks) {
        const existingTargetLink = targetByTopic.get(String(sourceLink.topicPageId));
        if (existingTargetLink) {
          await CommunitySubject.deleteOne({ _id: sourceLink._id });
          if (sourceLink.isPrimary !== false && existingTargetLink.isPrimary === false) {
            await CommunitySubject.updateOne(
              { _id: existingTargetLink._id },
              { $set: { isPrimary: true } }
            );
          }
        } else {
          await CommunitySubject.updateOne(
            { _id: sourceLink._id },
            { $set: { communityId: target._id } }
          );
        }
      }
      await Promise.all([
        Post.updateMany(
          { communityId: community._id, topicPageId: null },
          { $set: { communityId: targetTaxonomy.communityId } }
        ),
        Wheel.updateMany(
          { communityId: community._id, topicPageId: null },
          { $set: { communityId: targetTaxonomy.communityId } }
        ),
        UnifiedList.updateMany(
          { communityId: community._id, topicPageId: null },
          { $set: { communityId: targetTaxonomy.communityId } }
        ),
      ]);

      community.status = "merged";
      community.mergedInto = target._id;
      community.moderation.reviewedAt = new Date();
      community.moderation.reviewedBy = actor;
      community.moderation.archivedReason = "";
      community.updatedBy = actor;
    } else {
      return NextResponse.json({ error: "Unsupported community action." }, { status: 400 });
    }

    await community.save();
    await syncTopicPageCommunityIds([...topicPageIdsToSync]);
    invalidateCommunityScopeCache();
    affectedSlugs.add(community.slug);
    for (const slug of affectedSlugs) revalidatePath(`/c/${slug}`);
    return NextResponse.json({ community: community.toObject() });
  } catch (error) {
    return respondError(error);
  }
}