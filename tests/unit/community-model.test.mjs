import assert from "node:assert/strict";
import test from "node:test";
import Community from "../../models/community.js";
import CommunitySubject from "../../models/communitySubject.js";
import TopicPage from "../../models/topicpage.js";
import Post from "../../models/post.js";
import Wheel from "../../models/wheel.js";
import UnifiedList from "../../models/unifiedlist.js";
import Follow from "../../models/follow.js";
import QuizCompletion from "../../models/quizCompletion.js";
import WheelAnalytics from "../../models/wheelAnalytics.js";
import { feedCache } from "../../lib/feedCache.js";
import {
  getActivityTaxonomyUpdateSelection,
  getFallbackCommunitySlugForTopic,
  invalidateTaxonomyCommunityCache,
  resolveActivityTaxonomy,
} from "../../lib/activityTaxonomy.js";
import { syncTopicPageCommunityId } from "../../lib/topicCommunitySync.js";
import {
  buildCommunityActivityMatchers,
  computeSubjectOverlaps,
  getCommunityIdentityKeys,
  getTopicPagePath,
  getTopicPageTitle,
  getUnambiguousCommunityId,
  inferCommunitySuggestionFromTextAndTags,
  matchCommunityFromText,
  normalizeCommunitySlug,
  PILOT_COMMUNITIES,
  resolveInferredCommunityId,
  resolveSubjectCommunityMatch,
} from "../../lib/communityUtils.mjs";

test("community identity is normalized and active is the default", async () => {
  const community = new Community({
    name: " Pokémon ",
    categories: ["anime", "game", "anime"],
    aliases: ["Pocket Monsters", "Pokémon", "pocket monsters"],
  });

  await community.validate();

  assert.equal(community.slug, "pokemon");
  assert.deepEqual(community.aliases, ["pocket-monsters"]);
  assert.deepEqual(community.categories, ["anime", "game"]);
  assert.equal(community.status, "active");
});

test("communities require at least one supported category", async () => {
  const community = new Community({ name: "Uncategorized", categories: [] });
  await assert.rejects(community.validate(), /Select at least one category/);

  const unsupported = new Community({ name: "Unsupported", categories: ["music"] });
  await assert.rejects(unsupported.validate(), /is not a valid enum value/);
});

test("merged communities require a destination", async () => {
  const community = new Community({
    name: "Old name",
    categories: ["anime"],
    status: "merged",
  });
  await assert.rejects(community.validate(), /Merged communities must specify a destination/);
});

test("pilot communities have canonical unique slugs and start active", () => {
  const slugs = PILOT_COMMUNITIES.map((community) => community.slug);

  assert.equal(new Set(slugs).size, PILOT_COMMUNITIES.length);
  assert.ok(PILOT_COMMUNITIES.every((community) => community.status === "active"));
  assert.equal(normalizeCommunitySlug("Pokémon"), "pokemon");
});

test("subject links preserve the existing typed slug route", () => {
  const subject = {
    type: "movie",
    slug: "634649-spider-man-no-way-home",
    title: { default: "Spider-Man: No Way Home" },
  };

  assert.equal(getTopicPagePath(subject), "/movie/634649-spider-man-no-way-home");
  assert.equal(getTopicPageTitle(subject), "Spider-Man: No Way Home");
  assert.equal(getTopicPagePath({ ...subject, type: "custom" }), null);
  assert.equal(getTopicPageTitle({ title: "Peter Parker" }), "Peter Parker");
});

test("activity community associations are optional by default", () => {
  assert.equal(new Post().communityId, null);
  assert.equal(new Wheel().communityId, null);
  assert.equal(new UnifiedList().communityId, null);
  assert.equal(new Post().topicPageId, null);
  assert.equal(new Wheel().topicPageId, null);
  assert.equal(new UnifiedList().topicPageId, null);
  assert.equal(Post.schema.path("topicPageId").options.ref, "TopicPage");
  assert.equal(Wheel.schema.path("topicPageId").options.ref, "TopicPage");
  assert.equal(UnifiedList.schema.path("topicPageId").options.ref, "TopicPage");
  assert.deepEqual(new Post().excludedFromCommunityIds, []);
  assert.deepEqual(new Wheel().excludedFromCommunityIds, []);
  assert.deepEqual(new UnifiedList().excludedFromCommunityIds, []);
  assert.deepEqual(new UnifiedList().relatedTopics, []);
});

test("activity taxonomy accepts only one optional destination", async () => {
  assert.deepEqual(await resolveActivityTaxonomy({}), {
    topicPageId: null,
    communityId: null,
  });
  assert.deepEqual(await resolveActivityTaxonomy({ topicPageId: null, communityId: "" }), {
    topicPageId: null,
    communityId: null,
  });

  assert.deepEqual(
    await resolveActivityTaxonomy({
      topicPageId: "not-an-object-id",
      communityId: "not-an-object-id",
    }),
    { error: "Choose either a Topic Page or a Community, not both." }
  );
  assert.deepEqual(
    await resolveActivityTaxonomy({
      topicPageId: new TopicPage()._id,
      communityId: new Community()._id,
    }),
    { error: "Choose either a Topic Page or a Community, not both." }
  );
  assert.deepEqual(
    await resolveActivityTaxonomy({ topicPageId: "not-an-object-id" }),
    { error: "Select a valid Topic Page." }
  );
  assert.deepEqual(
    await resolveActivityTaxonomy({ communityId: "not-an-object-id" }),
    { error: "Select a valid community." }
  );
});

test("activity taxonomy rejects an explicitly selected inactive Community", async () => {
  const originalExists = Community.exists;
  Community.exists = async () => false;
  try {
    assert.deepEqual(
      await resolveActivityTaxonomy({ communityId: new Community()._id }),
      { error: "Only active communities can be selected." }
    );
  } finally {
    Community.exists = originalExists;
  }
});

test("activity models allow a derived Community alongside a Topic Page", async () => {
  const destinations = {
    communityId: new Community()._id,
    topicPageId: new Post()._id,
  };
  const examples = [
    [Post, { userId: new Community()._id, content: "A valid post" }],
    [Wheel, { userId: new Community()._id, title: "A valid wheel", description: "A valid description" }],
    [UnifiedList, { userId: new Community()._id, name: "A valid list" }],
  ];

  for (const [Model, requiredFields] of examples) {
    const activity = new Model({ ...requiredFields, ...destinations });
    await activity.validate();
  }
});

test("topic-only activity taxonomy derives its active primary Community", async () => {
  const topicPageId = new TopicPage()._id;
  const communityId = new Community()._id;
  const originals = {
    topicExists: TopicPage.exists,
    subjectFindOne: CommunitySubject.findOne,
    communityExists: Community.exists,
  };
  let primaryLink = { communityId };
  let communityIsActive = true;

  TopicPage.exists = async () => true;
  CommunitySubject.findOne = () => ({
    select() {
      return {
        lean: async () => primaryLink,
      };
    },
  });
  Community.exists = async () => communityIsActive;

  try {
    assert.deepEqual(await resolveActivityTaxonomy({ topicPageId }), {
      topicPageId,
      communityId,
    });

    communityIsActive = false;
    assert.deepEqual(await resolveActivityTaxonomy({ topicPageId }), {
      topicPageId,
      communityId: null,
    });

    communityIsActive = true;
    primaryLink = null;
    assert.deepEqual(await resolveActivityTaxonomy({ topicPageId }), {
      topicPageId,
      communityId: null,
    });
  } finally {
    TopicPage.exists = originals.topicExists;
    CommunitySubject.findOne = originals.subjectFindOne;
    Community.exists = originals.communityExists;
  }
});

test("activity taxonomy falls back to umbrella communities based on topic type and source", async () => {
  assert.equal(getFallbackCommunitySlugForTopic({ type: "anime" }), "anime");
  assert.equal(getFallbackCommunitySlugForTopic({ type: "movie" }), "movies");
  assert.equal(getFallbackCommunitySlugForTopic({ type: "game" }), "gaming");
  assert.equal(getFallbackCommunitySlugForTopic({ type: "character", source: "Anilist" }), "anime");
  assert.equal(getFallbackCommunitySlugForTopic({ type: "character", source: "TMDB" }), "movies");
  assert.equal(getFallbackCommunitySlugForTopic({ type: "character", source: "RAWG" }), "gaming");
  assert.equal(getFallbackCommunitySlugForTopic({ type: "custom" }), null);
  assert.equal(getFallbackCommunitySlugForTopic({ type: "other" }), null);

  const topicPageId = new TopicPage()._id;
  const animeCommunityId = new Community()._id;
  const customCommunityId = new Community()._id;

  invalidateTaxonomyCommunityCache();

  const originals = {
    topicExists: TopicPage.exists,
    topicFindById: TopicPage.findById,
    subjectFindOne: CommunitySubject.findOne,
    communityFindOne: Community.findOne,
    communityExists: Community.exists,
  };

  let topicDoc = { type: "anime", source: "Anilist" };
  let primaryLink = null;

  TopicPage.exists = async () => true;
  TopicPage.findById = () => ({
    select() {
      return {
        lean: async () => topicDoc,
      };
    },
  });
  CommunitySubject.findOne = () => ({
    select() {
      return {
        lean: async () => primaryLink,
      };
    },
  });
  Community.findOne = ({ slug }) => ({
    select() {
      return {
        lean: async () => (slug === "anime" ? { _id: animeCommunityId } : null),
      };
    },
  });
  Community.exists = async () => true;

  try {
    // 1. Unlinked anime topic falls back to /c/anime
    const resultFallback = await resolveActivityTaxonomy({ topicPageId });
    assert.deepEqual(resultFallback, {
      topicPageId,
      communityId: animeCommunityId,
    });

    // 2. Curated primary link overrides the fallback
    primaryLink = { communityId: customCommunityId };
    const resultCurated = await resolveActivityTaxonomy({ topicPageId });
    assert.deepEqual(resultCurated, {
      topicPageId,
      communityId: customCommunityId,
    });

    // 3. Custom unlinked topic resolves to null
    primaryLink = null;
    topicDoc = { type: "custom" };
    const resultCustom = await resolveActivityTaxonomy({ topicPageId });
    assert.deepEqual(resultCustom, {
      topicPageId,
      communityId: null,
    });
  } finally {
    TopicPage.exists = originals.topicExists;
    TopicPage.findById = originals.topicFindById;
    CommunitySubject.findOne = originals.subjectFindOne;
    Community.findOne = originals.communityFindOne;
    Community.exists = originals.communityExists;
    invalidateTaxonomyCommunityCache();
  }
});

test("activity taxonomy update selection preserves omitted taxonomy only for non-taxonomy edits", () => {
  const topicPageId = new TopicPage()._id;
  const communityId = new Community()._id;

  assert.deepEqual(
    getActivityTaxonomyUpdateSelection({}, { topicPageId, communityId }),
    { topicPageId, communityId, skipResolve: true }
  );
  assert.deepEqual(
    getActivityTaxonomyUpdateSelection({ topicPageId: null }, { topicPageId, communityId }),
    { topicPageId: null, communityId: null, skipResolve: false }
  );
  assert.deepEqual(
    getActivityTaxonomyUpdateSelection({ topicPageId }, { topicPageId: null, communityId: null }),
    { topicPageId, communityId: null, skipResolve: false }
  );
  assert.deepEqual(
    getActivityTaxonomyUpdateSelection({ communityId }, { topicPageId, communityId: null }),
    { topicPageId: null, communityId, skipResolve: false }
  );
  assert.deepEqual(
    getActivityTaxonomyUpdateSelection({ topicPageId: null, communityId: null }, { topicPageId, communityId }),
    { topicPageId: null, communityId: null, skipResolve: false }
  );
});

test("topic Community synchronization updates all activity collections", async () => {
  const topicPageId = new TopicPage()._id;
  const communityId = new Community()._id;
  const originals = {
    topicExists: TopicPage.exists,
    subjectFindOne: CommunitySubject.findOne,
    communityExists: Community.exists,
    postUpdateMany: Post.updateMany,
    wheelUpdateMany: Wheel.updateMany,
    listUpdateMany: UnifiedList.updateMany,
  };
  const updates = [];

  TopicPage.exists = async () => true;
  CommunitySubject.findOne = () => ({
    select() {
      return {
        lean: async () => ({ communityId }),
      };
    },
  });
  Community.exists = async () => true;
  for (const [Model, collection] of [
    [Post, "posts"],
    [Wheel, "wheels"],
    [UnifiedList, "lists"],
  ]) {
    Model.updateMany = async (filter, update) => {
      updates.push({ collection, filter, update });
      return { modifiedCount: 1 };
    };
  }

  try {
    const result = await syncTopicPageCommunityId(topicPageId);
    assert.deepEqual(result, {
      communityId,
      updated: { posts: 1, wheels: 1, lists: 1 },
    });
    assert.equal(updates.length, 3);
    assert.ok(updates.every(({ filter, update }) =>
      String(filter.topicPageId) === String(topicPageId) &&
      String(update.$set.communityId) === String(communityId)
    ));
  } finally {
    TopicPage.exists = originals.topicExists;
    CommunitySubject.findOne = originals.subjectFindOne;
    Community.exists = originals.communityExists;
    Post.updateMany = originals.postUpdateMany;
    Wheel.updateMany = originals.wheelUpdateMany;
    UnifiedList.updateMany = originals.listUpdateMany;
  }
});

test("activity tags remain readable but are immutable and omitted from new records", async () => {
  const examples = [
    [Post, { userId: new Community()._id, content: "A valid post" }],
    [Wheel, { userId: new Community()._id, title: "A valid wheel", description: "A valid description" }],
    [UnifiedList, { userId: new Community()._id, name: "A valid list" }],
  ];

  for (const [Model, requiredFields] of examples) {
    assert.equal(Model.schema.path("tags").options.immutable, true);

    const activity = new Model({ ...requiredFields, tags: ["legacy-tag"] });
    await activity.validate();
    assert.deepEqual(activity.tags, []);
  }
});

test("community feeds use isolated cache keys without changing ordinary feed keys", () => {
  const ordinaryKey = feedCache.generateCacheKey("", "", "", "", "post,wheel,list", "");
  assert.equal(ordinaryKey, feedCache.generateCacheKey("", "", "", "", "post,wheel,list", "", ""));
  assert.notEqual(
    feedCache.generateCacheKey("", "", "", "", "post,wheel,list", "", "community-a"),
    feedCache.generateCacheKey("", "", "", "", "post,wheel,list", "", "community-b")
  );
  assert.notEqual(
    feedCache.generateCacheKey("global", "", "", "", "", "", "", "for-you-user-a"),
    feedCache.generateCacheKey("global", "", "", "", "", "", "", "for-you-user-b")
  );
});

test("community follows use the existing Follow relation", async () => {
  const follow = new Follow({
    userId: new Community()._id,
    entityId: new Community()._id,
    entityType: "community",
  });

  await follow.validate();
  assert.equal(follow.entityType, "community");
});

test("participation metrics default safely on existing activity models", () => {
  assert.equal(new Post().shareCount, 0);
  assert.equal(new Wheel().shareCount, 0);
  assert.equal(new UnifiedList().shareCount, 0);
  assert.equal(new WheelAnalytics().quiz_completion_count, 0);
});

test("quiz completion attempts are unique per wheel", () => {
  const uniqueAttemptIndex = QuizCompletion.schema.indexes().find(
    ([fields, options]) => fields.wheel === 1 && fields.attemptId === 1 && options.unique
  );
  assert.ok(uniqueAttemptIndex);
});

test("subject inference requires exactly one active community", () => {
  assert.equal(getUnambiguousCommunityId(["community-a", "community-a"]), "community-a");
  assert.equal(getUnambiguousCommunityId(["community-a", "community-b"]), null);
  assert.equal(getUnambiguousCommunityId([]), null);
});

test("CommunitySubject defaults isPrimary to true and enforces partial unique primary index", () => {
  const link = new CommunitySubject({
    communityId: new Community()._id,
    topicPageId: new Community()._id,
  });
  assert.equal(link.isPrimary, true);

  const primaryIndex = CommunitySubject.schema.indexes().find(
    ([fields, options]) =>
      fields.topicPageId === 1 &&
      Object.keys(fields).length === 1 &&
      options?.unique === true &&
      options?.partialFilterExpression?.isPrimary === true
  );
  assert.ok(primaryIndex);
});

test("resolveInferredCommunityId prefers primary active community and shared multi-subject umbrella", () => {
  // Single subject linked to both primary (Spider-Man) and secondary (Marvel)
  assert.equal(
    resolveInferredCommunityId(
      [
        { topicPageId: "t-spidey", communityId: "c-spidey", isPrimary: true },
        { topicPageId: "t-spidey", communityId: "c-marvel", isPrimary: false },
      ],
      ["c-spidey", "c-marvel"]
    ),
    "c-spidey"
  );

  // Two subjects where c-marvel covers both (Iron Man primary + Spider-Man secondary)
  assert.equal(
    resolveInferredCommunityId(
      [
        { topicPageId: "t-ironman", communityId: "c-marvel", isPrimary: true },
        { topicPageId: "t-spidey", communityId: "c-spidey", isPrimary: true },
        { topicPageId: "t-spidey", communityId: "c-marvel", isPrimary: false },
      ],
      ["c-spidey", "c-marvel"]
    ),
    "c-marvel"
  );

  // Cross-fandom subjects with no shared community return null
  assert.equal(
    resolveInferredCommunityId(
      [
        { topicPageId: "t-naruto", communityId: "c-anime", isPrimary: true },
        { topicPageId: "t-spidey", communityId: "c-spidey", isPrimary: true },
      ],
      ["c-anime", "c-spidey"]
    ),
    null
  );

  // Draft/inactive primary ignored when secondary community is active
  assert.equal(
    resolveInferredCommunityId(
      [
        { topicPageId: "t-spidey", communityId: "c-draft", isPrimary: true },
        { topicPageId: "t-spidey", communityId: "c-marvel", isPrimary: false },
      ],
      ["c-marvel"]
    ),
    "c-marvel"
  );
});

test("buildCommunityActivityMatchers uses scalar Community and linked Topic Page destinations", () => {
  const matchers = buildCommunityActivityMatchers({
    communityIds: ["comm-switch"],
    subjectPages: [
      { _id: "topic-obj-1", type: "game", relatedId: "3328", slug: "zelda-totk" },
    ],
  });

  assert.ok(Array.isArray(matchers.postFilter.$or));
  assert.deepEqual(matchers.postFilter.$nor, [
    { excludedFromCommunityIds: { $in: ["comm-switch"] } },
  ]);
  assert.deepEqual(matchers.postFilter.$or[0], { communityId: "comm-switch" });
  assert.deepEqual(matchers.postFilter.$or[1], {
    topicPageId: { $in: ["topic-obj-1"] },
  });
  assert.equal(matchers.postFilter.$or.length, 2);
  assert.equal(matchers.wheelFilter.$or.length, 2);
  assert.equal(matchers.listFilter.$or.length, 2);
  assert.ok(!matchers.postFilter.$or.some((clause) => clause.tags));
  assert.ok(!matchers.wheelFilter.$or.some((clause) => clause.tags));
  assert.ok(!matchers.listFilter.$or.some((clause) => clause.tags));
});

test("identity keys and subject overlap warnings guard against duplicates", () => {
  assert.deepEqual(
    getCommunityIdentityKeys({
      name: "FPS & Shooters",
      slug: "shooter-hub",
      aliases: ["First Person Shooter"],
    }),
    ["shooter-hub", "fps-and-shooters", "first-person-shooter"]
  );

  const subjectIdsByCommunity = new Map([
    ["c1", new Set(["s1", "s2", "s3", "s4"])],
    ["c2", new Set(["s1", "s2", "s5"])], // 2/4 = 50% > 30%
    ["c3", new Set(["s1"])], // 1/4 = 25% <= 30%
    ["c4", new Set(["s1", "s2", "s3"])], // archived -> ignored
  ]);
  const communitiesById = new Map([
    ["c1", { name: "Shonen Anime", slug: "shonen-anime", status: "active" }],
    ["c2", { name: "Action Anime", slug: "action-anime", status: "draft" }],
    ["c3", { name: "Naruto", slug: "naruto", status: "active" }],
    ["c4", { name: "Old Anime", slug: "old-anime", status: "archived" }],
  ]);

  const overlaps = computeSubjectOverlaps("c1", subjectIdsByCommunity, communitiesById);
  assert.equal(overlaps.length, 1);
  assert.equal(overlaps[0].communityId, "c2");
  assert.equal(overlaps[0].overlapPercent, 50);
  assert.equal(overlaps[0].sharedCount, 2);
});

test("resolveSubjectCommunityMatch distinguishes unlinked subjects from competing community conflicts", () => {
  // No links at all -> not conflicted
  assert.deepEqual(resolveSubjectCommunityMatch([], ["c-anime", "c-game"]), {
    communityId: null,
    conflicted: false,
  });

  // Links only to draft/inactive communities -> not conflicted
  assert.deepEqual(
    resolveSubjectCommunityMatch(
      [{ topicPageId: "t1", communityId: "c-draft", isPrimary: true }],
      ["c-anime"]
    ),
    { communityId: null, conflicted: false }
  );

  // Two subjects in competing active communities -> conflicted
  assert.deepEqual(
    resolveSubjectCommunityMatch(
      [
        { topicPageId: "t-naruto", communityId: "c-naruto", isPrimary: true },
        { topicPageId: "t-zelda", communityId: "c-zelda", isPrimary: true },
      ],
      ["c-naruto", "c-zelda"]
    ),
    { communityId: null, conflicted: true }
  );
});

test("matchCommunityFromText matches curated identities conservatively and abstains on conflicts or generic words", () => {
  const communities = [
    { id: "c-roblox", name: "Roblox", slug: "roblox", aliases: ["blox-fruits", "adopt-me"] },
    { id: "c-naruto", name: "Naruto", slug: "naruto", aliases: ["naruto-shippuden"] },
    { id: "c-onepiece", name: "One Piece", slug: "one-piece", aliases: ["straw-hats"] },
    { id: "c-bleach", name: "Bleach", slug: "bleach", aliases: [] },
    { id: "c-short", name: "GTA", slug: "gta", aliases: [] },
  ];

  // Curated unambiguous alias match
  assert.equal(
    matchCommunityFromText("Best Blox Fruits trade values right now", communities)?.id,
    "c-roblox"
  );

  // Word-boundary check: "robloxian" should not match "roblox"
  assert.equal(matchCommunityFromText("My robloxian avatar", communities), null);

  // Ambiguous common English words / short phrases do not auto-route from plain text
  assert.equal(matchCommunityFromText("Please adopt me a pet today", communities), null);
  assert.equal(matchCommunityFromText("I spilled bleach on my shirt", communities), null);
  assert.equal(matchCommunityFromText("GTA lobby is packed", communities), null);

  // Competing communities in the same text abstain (null)
  assert.equal(matchCommunityFromText("Naruto vs One Piece power scaling", communities), null);
});

test("inferCommunitySuggestionFromTextAndTags prioritizes tags and abstains on tag conflicts", () => {
  const communities = [
    { id: "c-roblox", name: "Roblox", slug: "roblox", aliases: ["blox-fruits"] },
    { id: "c-naruto", name: "Naruto", slug: "naruto", aliases: ["naruto-shippuden"] },
  ];

  // Explicit tag wins over plain text
  assert.equal(
    inferCommunitySuggestionFromTextAndTags({
      tags: ["naruto"],
      text: "Blox Fruits crossover idea",
      communities,
    })?.id,
    "c-naruto"
  );

  // Conflicting tags abstain even if one name appears in text
  assert.equal(
    inferCommunitySuggestionFromTextAndTags({
      tags: ["naruto", "roblox"],
      text: "Naruto wins",
      communities,
    }),
    null
  );

  // Falls back to conservative text match when tags are empty/unrelated
  assert.equal(
    inferCommunitySuggestionFromTextAndTags({
      tags: ["tierlist"],
      text: "Best Blox Fruits sword ranking",
      communities,
    })?.id,
    "c-roblox"
  );
});