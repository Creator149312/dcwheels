// app/api/lists/[id]/route.js
import { NextResponse } from "next/server";
import { revalidatePath, revalidateTag } from "next/cache";
import { connectMongoDB } from "@lib/mongodb";
import UnifiedList from "@models/unifiedlist";
import { getListUrl } from "@utils/UrlHandler";
import { getServerSession } from "next-auth";
import { sessionUserId } from "@utils/SessionData";
import { cleanupBlobAssets } from "@lib/blob-cleanup";
import { syncListIndexedState } from "@lib/listIndexGate";
import { validateContentSafety } from "@lib/contentSafety";
import {
  getActivityTaxonomyUpdateSelection,
  resolveActivityTaxonomy,
} from "@lib/activityTaxonomy";

// GET is public/private depending on list.isPublic. The data itself is
// tag-busted on mutations via revalidateTag, so we don't force dynamic on GET.
// PUT/DELETE remain dynamic because they mutate state.

export async function GET(req, { params }) {
  await connectMongoDB();

  try {
    const { id } = params;
    const editRequested = new URL(req.url).searchParams.get("edit") === "1";

    // Fetch the list first, then gate access:
    // - Owner always allowed
    // - Non-owners allowed only if list.isPublic === true
    const list = await UnifiedList.findOne({ _id: id, isDeleted: { $ne: true } })
      .select("_id userId name description tags topicPageId communityId relatedTopics createdAt updatedAt isPublic isSystem items format tierConfig slug")
      .populate("topicPageId", "type title slug cover relatedId")
      .lean();

    if (!list) {
      return NextResponse.json(
        { error: "List not found or access denied" },
        { status: 404 }
      );
    }

    if (editRequested) {
      const requestingUserId = await sessionUserId();
      if (!requestingUserId || String(requestingUserId) !== String(list.userId)) {
        return NextResponse.json({ error: "Only the list owner can edit this list." }, { status: 403 });
      }
    }

    if (!list.isPublic) {
      const requestingUserId = await sessionUserId();
      if (!requestingUserId || String(requestingUserId) !== String(list.userId)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
    }

    // ✅ 3. Format response
    const topicPage = list.topicPageId && typeof list.topicPageId === "object"
      ? list.topicPageId
      : null;
    const formatted = {
      id: list._id,
      name: list.name,
      slug: list.slug || "",
      userId: list.userId,
      description: list.description,
      tags: list.tags || [],
      communityId: list.communityId ? String(list.communityId) : null,
      topicPageId: topicPage?._id
        ? String(topicPage._id)
        : list.topicPageId
          ? String(list.topicPageId)
          : null,
      topicPage: topicPage
        ? {
            _id: String(topicPage._id),
            type: topicPage.type,
            title: topicPage.title,
            slug: topicPage.slug,
            cover: topicPage.cover || null,
            relatedId: topicPage.relatedId,
          }
        : null,
      relatedTopics: list.relatedTopics || [],
      createdAt: list.createdAt,
      updatedAt: list.updatedAt,
      isPublic: list.isPublic ?? true,
      isSystem: list.isSystem ?? false,
      format: list.format || "standard",
      tierConfig: list.tierConfig?.length
        ? list.tierConfig
        : [
            { key: "S", label: "S", color: "#EF4444" },
            { key: "A", label: "A", color: "#F97316" },
            { key: "B", label: "B", color: "#EAB308" },
            { key: "C", label: "C", color: "#10B981" },
            { key: "D", label: "D", color: "#3B82F6" },
          ],
      items: list.items.map((item) => ({
        _id: item._id,
        type: item.type,
        word: item.word,
        wordData: item.wordData,
        entityType: item.entityType,
        entityId: item.entityId,
        name: item.name,
        slug: item.slug,
        image: item.image,
        status: item.status ?? "want",
        tier: item.tier || null,
        rank: item.rank ?? null,
        addedAt: item.addedAt,
      })),
    };

    const headers = editRequested || !list.isPublic
      ? { "Cache-Control": "private, no-store" }
      : { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" };

    return NextResponse.json({ list: formatted }, { status: 200, headers });
  } catch (err) {
    console.error("GET /api/lists/:id error:", err);
    return NextResponse.json(
      { error: "Failed to fetch list", details: err.message },
      { status: 500 }
    );
  }
}

export async function PUT(req, { params }) {
  await connectMongoDB();

  try {
    const { id } = params;

    // ✅ 1. Auth check
    const userId = await sessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // ✅ 2. Parse body
    const body = await req.json();
    const { name, description, format, tierConfig, topicPageId, communityId, relatedTopics, items, expectedUpdatedAt } = body;

    if (!name && !description && !format && !tierConfig && topicPageId === undefined && communityId === undefined && relatedTopics === undefined && items === undefined) {
      return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
    }

    if (items !== undefined) {
      if (!Array.isArray(items) || items.length > 250) {
        return NextResponse.json({ error: "Items must be an array of at most 250 entries." }, { status: 400 });
      }
      if (!expectedUpdatedAt) {
        return NextResponse.json({ error: "Reload the list before saving edits." }, { status: 400 });
      }
      const itemsSafety = validateListItemsSafety(items);
      if (!itemsSafety.isSafe) {
        return NextResponse.json({ error: itemsSafety.error }, { status: 400 });
      }
    }

    // Tier 1 Content Safety Gate (Write-Time Hard Reject)
    const safetyCheck = validateContentSafety([
      name,
      description,
    ]);
    if (!safetyCheck.isSafe) {
      return NextResponse.json({ error: safetyCheck.error }, { status: 400 });
    }

    // ✅ 3. Fetch list (must belong to user)
    const list = await UnifiedList.findOne({ _id: id, userId, isDeleted: { $ne: true } });

    if (!list) {
      return NextResponse.json(
        { error: "List not found or access denied" },
        { status: 404 }
      );
    }

    if (items !== undefined && new Date(expectedUpdatedAt).getTime() !== new Date(list.updatedAt).getTime()) {
      return NextResponse.json(
        { error: "This list changed while you were editing. Reload it and reapply your changes." },
        { status: 409 }
      );
    }

    if (list.isSystem && communityId !== undefined) {
      return NextResponse.json({ error: "System lists cannot be assigned to a community." }, { status: 403 });
    }
    if (list.isSystem && topicPageId !== undefined) {
      return NextResponse.json({ error: "System lists cannot be assigned to a Topic Page." }, { status: 403 });
    }
    if (list.isSystem && relatedTopics !== undefined) {
      return NextResponse.json({ error: "System lists cannot be assigned to subjects." }, { status: 403 });
    }

    const taxonomySelection = getActivityTaxonomyUpdateSelection(body, list);
    const taxonomy = taxonomySelection.skipResolve
      ? { topicPageId: list.topicPageId, communityId: list.communityId }
      : await resolveActivityTaxonomy(taxonomySelection);
    if (taxonomy.error) {
      return NextResponse.json({ error: taxonomy.error }, { status: 400 });
    }
    list.topicPageId = taxonomy.topicPageId;
    list.communityId = taxonomy.communityId;

    // ✅ 4. Protect system lists — name and description cannot be changed by user
    if (list.isSystem) {
      if (name && name !== list.name) {
        return NextResponse.json(
          { error: `The ${list.name} list cannot be renamed` },
          { status: 403 }
        );
      }
      if (description !== undefined && description !== list.description) {
        return NextResponse.json(
          { error: `The description of a system list cannot be modified` },
          { status: 403 }
        );
      }
    }

    // ✅ 5. Prevent duplicate list names or using reserved names
    if (!list.isSystem && name && name !== list.name) {
      if (name.trim().length < 2 || !/[a-z0-9]/i.test(name)) {
        return NextResponse.json(
          { error: "List name must be at least 2 characters long and contain alphanumeric characters." },
          { status: 400 }
        );
      }

      // Block renaming to reserved system names
      const RESERVED_NAMES = ["Saved", "Favorites", "My Collection"];
      if (RESERVED_NAMES.map(n => n.toLowerCase()).includes(name.trim().toLowerCase())) {
        return NextResponse.json(
          { error: `"${name.trim()}" is a reserved list name. Please choose a different name.` },
          { status: 409 }
        );
      }

      const exists = await UnifiedList.findOne({ userId, name, isDeleted: { $ne: true } }).lean();
      if (exists) {
        return NextResponse.json(
          { error: "A list with this name already exists" },
          { status: 409 }
        );
      }
      list.name = name;
    }

    if (!list.isSystem && description !== undefined && description.length > 2000) {
      return NextResponse.json(
        { error: "Description must be 2000 characters or less." },
        { status: 400 }
      );
    }

    if (!list.isSystem && description !== undefined) {
      list.description = description;
    }

    if (relatedTopics !== undefined) {
      if (!Array.isArray(relatedTopics)) {
        return NextResponse.json({ error: "Related subjects must be an array." }, { status: 400 });
      }
      list.relatedTopics = [...new Map(relatedTopics
        .filter((topic) => topic && ["anime", "movie", "game", "character", "custom"].includes(topic.type) && typeof topic.id === "string" && topic.id.trim())
        .map((topic) => [`${topic.type}:${topic.id.trim()}`, { type: topic.type, id: topic.id.trim() }])).values()];
    }

    if (format !== undefined) {
      const VALID_FORMATS = ["standard", "ranked", "tiered"];
      if (VALID_FORMATS.includes(format)) {
        list.format = format;
      }
    }

    if (tierConfig !== undefined && Array.isArray(tierConfig)) {
      list.tierConfig = tierConfig;
    }

    let removedItemImages = [];
    if (items !== undefined) {
      const updatedItems = [];
      const seenItemIds = new Set();
      for (const [index, incoming] of items.entries()) {
        if (!incoming || !["word", "entity"].includes(incoming.type)) {
          return NextResponse.json({ error: "Each item must be a word or catalog entity." }, { status: 400 });
        }

        const existing = incoming._id ? list.items.id(String(incoming._id)) : null;
        if (incoming._id && (!existing || seenItemIds.has(String(incoming._id)))) {
          return NextResponse.json({ error: "An item no longer belongs to this list. Reload and try again." }, { status: 409 });
        }
        if (incoming._id) seenItemIds.add(String(incoming._id));

        const imageField = incoming.type === "word" ? incoming.wordData : incoming.image;
        if (typeof imageField === "string" && imageField.startsWith("data:")) {
          return NextResponse.json({ error: "Upload item images before saving the list." }, { status: 400 });
        }

        if (incoming.type === "word") {
          const word = typeof incoming.word === "string" ? incoming.word.trim() : "";
          if (!word) return NextResponse.json({ error: "Each custom item needs a name." }, { status: 400 });
          updatedItems.push({
            _id: existing?._id,
            type: "word",
            word: word.slice(0, 300),
            wordData: incoming.wordData ?? existing?.wordData ?? "",
            status: ["want", "in-progress", "done"].includes(incoming.status) ? incoming.status : "want",
            tier: incoming.tier ? String(incoming.tier).trim() : null,
            rank: Number.isFinite(incoming.rank) ? incoming.rank : (format === "ranked" || list.format === "ranked" ? index + 1 : null),
            addedAt: existing?.addedAt || new Date(),
          });
        } else {
          if (!incoming.entityType || incoming.entityId == null || !incoming.name || !incoming.slug) {
            return NextResponse.json({ error: "Catalog items need a type, id, name, and slug." }, { status: 400 });
          }
          updatedItems.push({
            _id: existing?._id,
            type: "entity",
            entityType: incoming.entityType,
            entityId: incoming.entityId,
            name: String(incoming.name).trim().slice(0, 200),
            slug: String(incoming.slug).trim(),
            image: incoming.image ?? existing?.image ?? "",
            status: ["want", "in-progress", "done"].includes(incoming.status) ? incoming.status : "want",
            tier: incoming.tier ? String(incoming.tier).trim() : null,
            rank: Number.isFinite(incoming.rank) ? incoming.rank : (format === "ranked" || list.format === "ranked" ? index + 1 : null),
            addedAt: existing?.addedAt || new Date(),
          });
        }
      }
      const retainedImageUrls = new Set(updatedItems.filter((item) => item.type === "word").map((item) => item.wordData));
      removedItemImages = [...new Set(list.items
        .filter((item) => item.type === "word" && typeof item.wordData === "string" && item.wordData.includes(".blob.vercel-storage.com"))
        .map((item) => item.wordData)
        .filter((url) => !retainedImageUrls.has(url)))];
      list.items = updatedItems;
    }

    if (items !== undefined) {
      list.$where = { updatedAt: new Date(expectedUpdatedAt) };
    }
    try {
      await list.save();
    } catch (saveError) {
      if (items !== undefined && saveError.name === "DocumentNotFoundError") {
        return NextResponse.json(
          { error: "This list changed while you were editing. Reload it and reapply your changes." },
          { status: 409 }
        );
      }
      throw saveError;
    }
    if (removedItemImages.length > 0) {
      cleanupBlobAssets(removedItemImages).catch((error) => console.warn("Blob cleanup failed after list edit:", error));
    }

    // Re-evaluate quality gate on update (e.g. description lengthened or generic title changed)
    await syncListIndexedState(list._id);

    // Bust ISR cache for this detail page.
    revalidatePath(`/lists/${id}`);
    revalidatePath(getListUrl(list));
    revalidateTag(`list-${id}`);  // bust unstable_cache entry in lib/lists.js
    if (list.slug) {
      revalidateTag(`list-${list.slug}`);
    }
    if (list.userId) {
      revalidateTag(`profile-${list.userId}`);
    }

    return NextResponse.json(
      {
        message: "List updated",
        list: {
          id: list._id,
          name: list.name,
          userId: list.userId,
          description: list.description,
          tags: list.tags,
          communityId: list.communityId ? String(list.communityId) : null,
          topicPageId: list.topicPageId ? String(list.topicPageId) : null,
          relatedTopics: list.relatedTopics || [],
          isPublic: list.isPublic ?? false,
          isSystem: list.isSystem ?? false,
          format: list.format || "standard",
          tierConfig: list.tierConfig,
          items: list.items,
        },
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("PUT /api/lists/:id error:", err);
    return NextResponse.json(
      { error: "Failed to update list", details: err.message },
      { status: 500 }
    );
  }
}

export async function DELETE(req, { params }) {
  await connectMongoDB();

  try {
    const { id } = params;

    // ✅ 1. Auth check
    const userId = await sessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // ✅ 2. Find list first so we can read item images before deleting
    const list = await UnifiedList.findOne({ _id: id, userId, isDeleted: { $ne: true } });

    if (!list) {
      return NextResponse.json(
        { error: "List not found or access denied" },
        { status: 404 }
      );
    }

    // ✅ 3. Protect system lists — they cannot be deleted
    if (list.isSystem) {
      return NextResponse.json(
        { error: `The ${list.name} list is a system list and cannot be deleted` },
        { status: 403 }
      );
    }

    // ✅ 4. Collect all Vercel Blob URLs from word items before deletion
    const blobUrls = list.items
      .filter((i) => i.type === "word" && typeof i.wordData === "string" && i.wordData.includes(".blob.vercel-storage.com"))
      .map((i) => i.wordData);

    // ✅ 4. Soft-delete the list
    list.isDeleted = true;
    await list.save();

    revalidatePath(`/lists/${id}`);
    revalidatePath(getListUrl(list));
    revalidateTag(`list-${id}`);
    if (list.slug) {
      revalidateTag(`list-${list.slug}`);
    }
    if (list.userId) {
      revalidateTag(`profile-${list.userId}`);
    }

    // ✅ 5. Best-effort blob cleanup (never blocks the response)
    if (blobUrls.length > 0) {
      cleanupBlobAssets(blobUrls).catch((e) => console.warn("Blob cleanup failed after list delete:", e));
    }

    return NextResponse.json(
      { message: "List deleted successfully" },
      { status: 200 }
    );
  } catch (err) {
    console.error("DELETE /api/lists/:id error:", err);
    return NextResponse.json(
      { error: "Failed to delete list", details: err.message },
      { status: 500 }
    );
  }
}

export async function PATCH(req, { params }) {
  await connectMongoDB();

  try {
    const { id } = params;

    // ✅ 1. Auth check
    const userId = await sessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // ✅ 2. Parse body — allow isPublic, format, and tierConfig updates
    const body = await req.json();
    const { isPublic, format, tierConfig } = body;

    if (isPublic === undefined && format === undefined && tierConfig === undefined) {
      return NextResponse.json(
        { error: "Must provide isPublic, format, or tierConfig" },
        { status: 400 }
      );
    }

    // ✅ 3. Find and update list
    const list = await UnifiedList.findOne({ _id: id, userId, isDeleted: { $ne: true } });

    if (!list) {
      return NextResponse.json(
        { error: "List not found or access denied" },
        { status: 404 }
      );
    }

    if (isPublic !== undefined) {
      if (typeof isPublic !== "boolean") {
        return NextResponse.json(
          { error: "Invalid isPublic. Must be a boolean." },
          { status: 400 }
        );
      }

      // 🛡️ SEO & Permanence Policy (One-way publish door):
      // Once a list has been published publicly, it cannot be reverted to private.
      // Reverting to private causes Google 404s, index thrashing, and breaks shared links.
      // The creator must delete the list if they want it removed from the platform.
      if (list.isPublic && isPublic === false) {
        return NextResponse.json(
          {
            error:
              "Public lists cannot be reverted to private. You can delete the list if you wish to remove it.",
          },
          { status: 409 }
        );
      }

      list.isPublic = isPublic;
    }

    if (format !== undefined) {
      const VALID_FORMATS = ["standard", "ranked", "tiered"];
      if (!VALID_FORMATS.includes(format)) {
        return NextResponse.json(
          { error: "Invalid format. Must be 'standard', 'ranked', or 'tiered'." },
          { status: 400 }
        );
      }
      list.format = format;
    }

    if (tierConfig !== undefined) {
      if (!Array.isArray(tierConfig) || tierConfig.length === 0) {
        return NextResponse.json(
          { error: "tierConfig must be a non-empty array of tier rows." },
          { status: 400 }
        );
      }
      list.tierConfig = tierConfig;
    }

    await list.save();

    // ✅ 6. Revalidate cache
    revalidatePath(`/lists/${id}`);
    revalidatePath(getListUrl(list));
    revalidateTag(`list-${id}`);
    if (list.slug) {
      revalidateTag(`list-${list.slug}`);
    }
    if (list.userId) {
      revalidateTag(`profile-${list.userId}`);
    }

    // ✅ 4. Format and return full list object
    const formatted = {
      id: list._id,
      name: list.name,
      slug: list.slug || "",
      userId: list.userId,
      description: list.description,
      tags: list.tags || [],
      createdAt: list.createdAt,
      updatedAt: list.updatedAt,
      isPublic: list.isPublic ?? true,
      isSystem: list.isSystem ?? false,
      format: list.format || "standard",
      tierConfig: list.tierConfig,
      items: list.items.map((item) => ({
        _id: item._id,
        type: item.type,
        word: item.word,
        wordData: item.wordData,
        entityType: item.entityType,
        entityId: item.entityId,
        name: item.name,
        slug: item.slug,
        image: item.image,
        status: item.status ?? "want",
        tier: item.tier || null,
        rank: item.rank ?? null,
        addedAt: item.addedAt,
      })),
    };

    return NextResponse.json(
      {
        message: "List settings updated",
        list: formatted,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("PATCH /api/unifiedlist/:id error:", err);
    return NextResponse.json(
      { error: "Failed to update settings", details: err.message },
      { status: 500 }
    );
  }
}
