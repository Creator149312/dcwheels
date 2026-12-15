import dotenv from "dotenv";
import dns from "dns";
import mongoose from "mongoose";
import Community from "../models/community.js";
import {
  normalizeCommunitySlug,
  normalizeCommunityAliases,
} from "../lib/communityUtils.mjs";

dotenv.config();

try {
  dns.setServers(["8.8.8.8", "1.1.1.1", "8.8.4.4"]);
} catch {
  // Ignore if restricted
}

const DRY_RUN = process.argv.includes("--dry-run");

const UMBRELLA_COMMUNITIES = [
  {
    name: "Anime",
    slug: "anime",
    description: "The home for all anime discussions, character VS polls, power rankings, and fan wheels.",
    aliases: ["anime and manga", "japanese animation", "anime hub"],
    categories: ["anime", "character"],
    icon: "tv",
  },
  {
    name: "Gaming",
    slug: "gaming",
    description: "Explore video games, characters, tier lists, survival challenges, and decision wheels.",
    aliases: ["video games", "games", "gaming hub"],
    categories: ["game", "character"],
    icon: "gamepad",
  },
  {
    name: "Movies",
    slug: "movies",
    description: "Discuss blockbuster films, cinema universes, character debates, and movie-night wheels.",
    aliases: ["films", "cinema", "movie hub", "movies and tv"],
    categories: ["movie", "character"],
    icon: "film",
  },
];

async function run() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is not set in environment.");
  }

  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`Connected to MongoDB (${DRY_RUN ? "DRY RUN" : "APPLY MODE"})`);

  const results = [];

  for (const spec of UMBRELLA_COMMUNITIES) {
    const slug = normalizeCommunitySlug(spec.slug);
    const aliases = normalizeCommunityAliases(spec.aliases, slug);

    let doc = await Community.findOne({
      $or: [{ slug }, { aliases: slug }],
    });

    if (!doc) {
      if (!DRY_RUN) {
        doc = await Community.create({
          name: spec.name,
          slug,
          description: spec.description,
          aliases,
          categories: spec.categories,
          icon: spec.icon,
          status: "active",
          createdBy: "ensure-umbrella-communities",
        });
        results.push({
          name: doc.name,
          slug: doc.slug,
          action: "created",
          status: doc.status,
          id: String(doc._id),
        });
      } else {
        results.push({
          name: spec.name,
          slug,
          action: "would create",
          status: "active",
        });
      }
    } else {
      if (!DRY_RUN) {
        let changed = false;
        if (doc.status !== "active") {
          doc.status = "active";
          changed = true;
        }
        if (!doc.description) {
          doc.description = spec.description;
          changed = true;
        }
        if (changed) {
          await doc.save();
        }
        results.push({
          name: doc.name,
          slug: doc.slug,
          action: changed ? "updated to active" : "already active",
          status: doc.status,
          id: String(doc._id),
        });
      } else {
        results.push({
          name: doc.name,
          slug: doc.slug,
          action: doc.status === "active" ? "already active" : "would activate",
          status: doc.status,
          id: String(doc._id),
        });
      }
    }
  }

  console.table(results);
  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error("Failed to ensure umbrella communities:", err);
  try {
    await mongoose.disconnect();
  } catch {
    // Ignore
  }
  process.exit(1);
});
