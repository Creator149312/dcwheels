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

const GAMING_FRANCHISE_COMMUNITY_SLUGS = [
  "roblox",
  "minecraft",
  "zelda",
  "genshin-impact",
];

const CURATED_GAME_PATTERNS = [
  /grand theft auto/i,
  /\bgta\b/i,
  /elden ring/i,
  /dark souls/i,
  /witcher/i,
  /cyberpunk/i,
  /fortnite/i,
  /call of duty/i,
  /valorant/i,
  /league of legends/i,
  /overwatch/i,
  /apex legends/i,
  /resident evil/i,
  /super mario/i,
  /\bmario\b/i,
  /legend of zelda/i,
  /\bzelda\b/i,
  /final fantasy/i,
  /god of war/i,
  /assassin's creed/i,
  /red dead/i,
  /halo/i,
  /fallout/i,
  /skyrim/i,
  /elder scrolls/i,
  /genshin/i,
  /honkai/i,
  /roblox/i,
  /minecraft/i,
  /pokemon/i,
  /pokémon/i,
  /sonic/i,
  /monster hunter/i,
  /street fighter/i,
  /tekken/i,
  /mortal kombat/i,
  /smash bros/i,
  /fifa/i,
  /rocket league/i,
  /hollow knight/i,
];

async function run() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is not set.");
  }

  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`Connected to MongoDB (${DRY_RUN ? "DRY RUN" : "APPLY MODE"})\n`);

  const gamingCommunity = await Community.findOne({ slug: "gaming", status: "active" }).lean();
  if (!gamingCommunity) {
    throw new Error("The umbrella community /c/gaming does not exist or is not active.");
  }

  console.log(`Target umbrella community: ${gamingCommunity.name} (id: ${gamingCommunity._id})\n`);

  // 1. Gather existing links from gaming franchise communities
  const franchiseCommunities = await Community.find({
    slug: { $in: GAMING_FRANCHISE_COMMUNITY_SLUGS },
  }).lean();

  const franchiseIds = franchiseCommunities.map((c) => c._id);
  const franchiseById = new Map(franchiseCommunities.map((c) => [String(c._id), c]));

  const franchiseLinks = await CommunitySubject.find({
    communityId: { $in: franchiseIds },
  })
    .populate({
      path: "topicPageId",
      select: "type slug title name",
    })
    .lean();

  console.log(`Found ${franchiseLinks.length} existing links across ${franchiseCommunities.length} gaming franchise communities.\n`);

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

  // 2. Query curated top gaming titles from TopicPage where type: "game"
  const additionalTopics = await TopicPage.find({
    type: "game",
    _id: { $nin: [...topicsToMigrate.keys()].map((id) => new mongoose.Types.ObjectId(id)) },
    $or: [
      { "title.default": { $in: CURATED_GAME_PATTERNS } },
      { "title.english": { $in: CURATED_GAME_PATTERNS } },
      { title: { $in: CURATED_GAME_PATTERNS } },
      { name: { $in: CURATED_GAME_PATTERNS } },
      { slug: { $in: CURATED_GAME_PATTERNS } },
    ],
  })
    .select("type slug title name")
    .limit(80)
    .lean();

  for (const topic of additionalTopics) {
    const tid = String(topic._id);
    if (!topicsToMigrate.has(tid)) {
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

  console.log(`Total gaming TopicPages identified to link primary to /c/gaming: ${topicsToMigrate.size}\n`);

  const preview = [];
  let updatedCount = 0;
  let createdCount = 0;

  for (const [tid, item] of topicsToMigrate) {
    const topicObjectId = new mongoose.Types.ObjectId(tid);
    const title = getTopicPageTitle(item.topic);
    const existingGamingLink = await CommunitySubject.findOne({
      communityId: gamingCommunity._id,
      topicPageId: topicObjectId,
    });

    if (DRY_RUN) {
      preview.push({
        slug: item.topic.slug,
        title: title.slice(0, 35),
        currentLinks: item.currentCommunities
          .map((c) => `${c.slug || c.communityId}${c.isPrimary ? "(primary)" : ""}`)
          .join(", ") || "none",
        action: existingGamingLink
          ? existingGamingLink.isPrimary
            ? "already primary"
            : "promote to primary"
          : "create primary link",
      });
    } else {
      // Demote any other primary links for this topic
      await CommunitySubject.updateMany(
        {
          topicPageId: topicObjectId,
          communityId: { $ne: gamingCommunity._id },
          isPrimary: true,
        },
        { $set: { isPrimary: false } }
      );

      // Upsert the link to /c/gaming as isPrimary: true
      if (existingGamingLink) {
        if (!existingGamingLink.isPrimary) {
          existingGamingLink.isPrimary = true;
          await existingGamingLink.save();
          updatedCount++;
        }
      } else {
        await CommunitySubject.create({
          communityId: gamingCommunity._id,
          topicPageId: topicObjectId,
          isPrimary: true,
          linkedBy: "link-gaming-to-umbrella",
        });
        createdCount++;
      }

      preview.push({
        slug: item.topic.slug,
        title: title.slice(0, 35),
        action: existingGamingLink ? "updated primary" : "created primary",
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
    console.log(`Created new links to /c/gaming: ${createdCount}`);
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
