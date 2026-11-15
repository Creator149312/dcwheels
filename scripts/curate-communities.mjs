import dotenv from "dotenv";
import dns from "dns";
import mongoose from "mongoose";
import Community from "../models/community.js";
import { normalizeCommunityAliases } from "../lib/communityUtils.mjs";

dotenv.config();

try {
  dns.setServers(["8.8.8.8", "1.1.1.1", "8.8.4.4"]);
} catch {
  // Ignore if restricted
}

const APPLY = process.argv.includes("--apply");
const ARCHIVE_TARGETS = [
  { name: "Spider-Man", slug: "spider-man" },
  { name: "Genshin Impact", slug: "genshin-impact" },
  { name: "The Legend of Zelda", slug: "zelda" },
];

async function run() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is not set.");
  }

  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`Connected to MongoDB (${APPLY ? "APPLY MODE" : "DRY RUN"})`);

  const summary = [];

  for (const target of ARCHIVE_TARGETS) {
    const community = await Community.findOne({ slug: target.slug }).select("_id name slug status").lean();
    if (!community) {
      summary.push({ name: target.name, action: "not found" });
      continue;
    }

    if (community.status === "merged") {
      summary.push({ name: community.name, slug: community.slug, status: community.status, action: "skipped merged" });
      continue;
    }

    if (APPLY && community.status !== "archived") {
      await Community.updateOne(
        { _id: community._id },
        {
          $set: {
            status: "archived",
            "moderation.archivedReason": "Retired from curated community suggestions; existing associations are retained.",
            updatedBy: "community-curation",
          },
        }
      );
    }

    summary.push({
      name: community.name,
      slug: community.slug,
      status: APPLY ? "archived" : community.status,
      action: community.status === "archived" ? "unchanged" : APPLY ? "archived" : "would archive",
    });
  }

  const marvel = await Community.findOne({ slug: "marvel" }).select("_id name slug status").lean();
  if (!marvel) {
    summary.push({ name: "Marvel", slug: "marvel", action: "not found" });
  } else if (marvel.status === "merged") {
    summary.push({ name: marvel.name, slug: marvel.slug, status: marvel.status, action: "skipped merged" });
  } else {
    const aliases = normalizeCommunityAliases(
      ["marvel", "mcu", "marvel cinematic universe", "avengers"],
      marvel.slug
    );
    if (APPLY) {
      await Community.updateOne(
        { _id: marvel._id },
        {
          $set: {
            name: "Marvel Cinematic Universe (MCU)",
            description: "Discuss MCU films, heroes, villains, and connected stories.",
            aliases,
            updatedBy: "community-curation",
          },
        }
      );
    }

    summary.push({
      name: APPLY ? "Marvel Cinematic Universe (MCU)" : marvel.name,
      slug: marvel.slug,
      status: marvel.status,
      action: marvel.name === "Marvel Cinematic Universe (MCU)" ? "unchanged" : APPLY ? "renamed; slug retained" : "would rename; slug retained",
    });
  }

  console.table(summary);
  await mongoose.disconnect();
}

run().catch(async (error) => {
  console.error("Community curation failed:", error);
  try {
    await mongoose.disconnect();
  } catch {
    // Ignore disconnect errors
  }
  process.exit(1);
});