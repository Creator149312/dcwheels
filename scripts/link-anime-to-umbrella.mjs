import dotenv from "dotenv";
import dns from "dns";
import mongoose from "mongoose";
import Community from "../models/community.js";
import CommunitySubject from "../models/communitySubject.js";
import TopicPage from "../models/topicpage.js";
import { getTopicPageTitle } from "../lib/communityUtils.mjs";
import { syncTopicPageCommunityIds } from "../lib/topicCommunitySync.js";

dotenv.config();

try {
  dns.setServers(["8.8.8.8", "1.1.1.1", "8.8.4.4"]);
} catch {
  // Ignore
}

const DRY_RUN = process.argv.includes("--dry-run");

// Target franchise communities whose topic subjects should link primary to /c/anime
const ANIME_FRANCHISE_COMMUNITY_SLUGS = [
  "naruto",
  "one-piece",
  "attack-on-titan",
  "jujutsu-kaisen",
  "dragon-ball",
  "my-hero-academia",
  "pokemon",
];

async function run() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is not set.");
  }

  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`Connected to MongoDB (${DRY_RUN ? "DRY RUN" : "APPLY MODE"})\n`);

  const animeCommunity = await Community.findOne({ slug: "anime", status: "active" }).lean();
  if (!animeCommunity) {
    throw new Error("The umbrella community /c/anime does not exist or is not active.");
  }

  console.log(`Target umbrella community: ${animeCommunity.name} (id: ${animeCommunity._id})\n`);

  // 1. Find all franchise communities
  const franchiseCommunities = await Community.find({
    slug: { $in: ANIME_FRANCHISE_COMMUNITY_SLUGS },
  }).lean();

  const franchiseIds = franchiseCommunities.map((c) => c._id);
  const franchiseById = new Map(franchiseCommunities.map((c) => [String(c._id), c]));

  // 2. Find all CommunitySubject links for these franchise communities
  const franchiseLinks = await CommunitySubject.find({
    communityId: { $in: franchiseIds },
  })
    .populate({
      path: "topicPageId",
      select: "type slug title name",
    })
    .lean();

  console.log(`Found ${franchiseLinks.length} existing links across ${franchiseCommunities.length} franchise communities.\n`);

  // Distinct topicPageIds to link to /c/anime
  const topicsToMigrate = new Map();
  for (const link of franchiseLinks) {
    if (!link.topicPageId) continue;
    const tid = String(link.topicPageId._id);
    if (!topicsToMigrate.has(tid)) {
      topicsToMigrate.set(tid, {
        topic: link.topicPageId,
        currentCommunities: [],
      });
    }
    const currentComm = franchiseById.get(String(link.communityId));
    topicsToMigrate.get(tid).currentCommunities.push({
      slug: currentComm?.slug || String(link.communityId),
      isPrimary: Boolean(link.isPrimary),
    });
  }

  // Also query any other TopicPage of type "anime" matching key anime titles
  const keywordRegexes = [
    /naruto/i,
    /attack on titan/i,
    /shingeki/i,
    /one piece/i,
    /jujutsu kaisen/i,
    /dragon ball/i,
    /my hero academia/i,
    /boku no hero/i,
    /bleach/i,
    /demon slayer/i,
    /kimetsu/i,
  ];

  const additionalTopics = await TopicPage.find({
    type: "anime",
    _id: { $nin: [...topicsToMigrate.keys()].map((id) => new mongoose.Types.ObjectId(id)) },
    $or: [
      { "title.default": { $in: keywordRegexes } },
      { "title.english": { $in: keywordRegexes } },
      { "title.romaji": { $in: keywordRegexes } },
      { slug: { $in: keywordRegexes } },
    ],
  })
    .select("type slug title name")
    .limit(50)
    .lean();

  for (const topic of additionalTopics) {
    const tid = String(topic._id);
    if (!topicsToMigrate.has(tid)) {
      // Check if it already has any CommunitySubject
      const existing = await CommunitySubject.find({ topicPageId: topic._id }).lean();
      topicsToMigrate.set(tid, {
        topic,
        currentCommunities: existing.map((e) => ({
          communityId: String(e.communityId),
          isPrimary: Boolean(e.isPrimary),
        })),
      });
    }
  }

  console.log(`Total TopicPages identified to link primary to /c/anime: ${topicsToMigrate.size}\n`);

  const preview = [];
  let updatedCount = 0;
  let createdCount = 0;

  for (const [tid, item] of topicsToMigrate) {
    const topicObjectId = new mongoose.Types.ObjectId(tid);
    const title = getTopicPageTitle(item.topic);
    const existingAnimeLink = await CommunitySubject.findOne({
      communityId: animeCommunity._id,
      topicPageId: topicObjectId,
    });

    if (DRY_RUN) {
      preview.push({
        slug: item.topic.slug,
        title: title.slice(0, 35),
        currentLinks: item.currentCommunities.map((c) => `${c.slug || c.communityId}${c.isPrimary ? "(primary)" : ""}`).join(", "),
        action: existingAnimeLink ? (existingAnimeLink.isPrimary ? "already primary" : "promote to primary") : "create primary link",
      });
    } else {
      // 1. Demote any other primary links for this topic page to avoid unique index violation
      await CommunitySubject.updateMany(
        {
          topicPageId: topicObjectId,
          communityId: { $ne: animeCommunity._id },
          isPrimary: true,
        },
        { $set: { isPrimary: false } }
      );

      // 2. Upsert the link to /c/anime as isPrimary: true
      if (existingAnimeLink) {
        if (!existingAnimeLink.isPrimary) {
          existingAnimeLink.isPrimary = true;
          await existingAnimeLink.save();
          updatedCount++;
        }
      } else {
        await CommunitySubject.create({
          communityId: animeCommunity._id,
          topicPageId: topicObjectId,
          isPrimary: true,
          linkedBy: "link-anime-to-umbrella",
        });
        createdCount++;
      }

      preview.push({
        slug: item.topic.slug,
        title: title.slice(0, 35),
        action: existingAnimeLink ? "updated primary" : "created primary",
      });
    }
  }

  console.table(preview.slice(0, 30));
  if (preview.length > 30) {
    console.log(`... and ${preview.length - 30} more.`);
  }

  console.log("\nSummary:");
  console.log(`Mode: ${DRY_RUN ? "DRY RUN (no DB changes)" : "APPLY (written to DB)"}`);
  console.log(`Total topics processed: ${topicsToMigrate.size}`);
  if (!DRY_RUN) {
    console.log(`Created new links to /c/anime: ${createdCount}`);
    console.log(`Updated existing links: ${updatedCount}`);

    console.log("\nSynchronizing communityId across Posts, Wheels, and UnifiedLists...");
    const syncResults = await syncTopicPageCommunityIds([...topicsToMigrate.keys()]);
    const totalUpdated = syncResults.reduce(
      (acc, r) => ({
        posts: acc.posts + (r.updated?.posts || 0),
        wheels: acc.wheels + (r.updated?.wheels || 0),
        lists: acc.lists + (r.updated?.lists || 0),
      }),
      { posts: 0, wheels: 0, lists: 0 }
    );
    console.log("Sync complete! Updated documents count:", totalUpdated);
  }

  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error("Migration failed:", err);
  try {
    await mongoose.disconnect();
  } catch {
    // Ignore
  }
  process.exit(1);
});
