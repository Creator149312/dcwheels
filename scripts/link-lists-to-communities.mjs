import dotenv from "dotenv";
import dns from "dns";
import mongoose from "mongoose";
import UnifiedList from "../models/unifiedlist.js";
import TopicPage from "../models/topicpage.js";
import Community from "../models/community.js";

dotenv.config();

try {
  dns.setServers(["8.8.8.8", "1.1.1.1", "8.8.4.4"]);
} catch {
  // Ignore
}

const DRY_RUN = process.argv.includes("--dry-run");

async function run() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI not found");
  }

  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`Connected to MongoDB (${DRY_RUN ? "DRY RUN" : "APPLY MODE"})\n`);

  const animeComm = await Community.findOne({ slug: "anime", status: "active" }).select("_id name").lean();
  const gamingComm = await Community.findOne({ slug: "gaming", status: "active" }).select("_id name").lean();

  if (!animeComm || !gamingComm) {
    throw new Error("Anime or Gaming community not found.");
  }

  console.log(`Anime Community: ${animeComm.name} (${animeComm._id})`);
  console.log(`Gaming Community: ${gamingComm.name} (${gamingComm._id})\n`);

  // 1. Identify gaming lists
  // Either topicPageId is a game topic, or list items are predominantly game entities
  const allLists = await UnifiedList.find({
    isDeleted: { $ne: true },
    isSystem: { $ne: true },
    systemKey: { $exists: false },
  })
    .select("_id name communityId topicPageId items.entityType items.entityId")
    .populate("topicPageId", "type source slug")
    .lean();

  const gamingListIds = [];
  const animeListIds = [];

  for (const list of allLists) {
    // If it already has communityId set to anime or gaming, skip
    if (list.communityId && [String(animeComm._id), String(gamingComm._id)].includes(String(list.communityId))) {
      continue;
    }

    const topicType = list.topicPageId?.type;
    const topicSource = list.topicPageId?.source;

    let gameItems = 0;
    let animeItems = 0;
    let charItems = 0;
    let movieItems = 0;

    for (const item of list.items || []) {
      if (item.entityType === "game") gameItems++;
      else if (item.entityType === "anime") animeItems++;
      else if (item.entityType === "character") charItems++;
      else if (item.entityType === "movie") movieItems++;
    }

    // Gaming criteria:
    // Topic is game OR games > 0 and games >= other types
    if (topicType === "game" || (gameItems > 0 && gameItems >= movieItems && gameItems >= (animeItems + charItems))) {
      gamingListIds.push(list);
      continue;
    }

    // Anime criteria:
    // Topic is anime OR (topic is character & source is Anilist) OR (animeItems + charItems > 0 and > movieItems + gameItems)
    if (
      topicType === "anime" ||
      (topicType === "character" && topicSource === "Anilist") ||
      ((animeItems + charItems > 0) && (animeItems + charItems >= movieItems + gameItems))
    ) {
      animeListIds.push(list);
      continue;
    }
  }

  console.log(`Found ${gamingListIds.length} gaming lists to link to /c/gaming:`);
  console.table(gamingListIds.map((l) => ({ id: String(l._id), name: l.name.slice(0, 40), topic: l.topicPageId?.slug || "none" })));

  console.log(`\nFound ${animeListIds.length} anime/character lists to link to /c/anime.`);
  console.log("Sample 15 anime lists:");
  console.table(animeListIds.slice(0, 15).map((l) => ({ id: String(l._id), name: l.name.slice(0, 40), topic: l.topicPageId?.slug || "none" })));

  if (!DRY_RUN) {
    if (gamingListIds.length > 0) {
      const gRes = await UnifiedList.updateMany(
        { _id: { $in: gamingListIds.map((l) => l._id) } },
        { $set: { communityId: gamingComm._id } }
      );
      console.log(`\nUpdated ${gRes.modifiedCount} gaming lists with communityId: gaming`);
    }

    if (animeListIds.length > 0) {
      const aRes = await UnifiedList.updateMany(
        { _id: { $in: animeListIds.map((l) => l._id) } },
        { $set: { communityId: animeComm._id } }
      );
      console.log(`Updated ${aRes.modifiedCount} anime/character lists with communityId: anime`);
    }
  } else {
    console.log("\n[DRY RUN] No database writes were made.");
  }

  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error("Failed:", err);
  try {
    await mongoose.disconnect();
  } catch {}
  process.exit(1);
});
