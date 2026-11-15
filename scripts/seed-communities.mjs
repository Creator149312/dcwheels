/**
 * Idempotent seed script for 13 curated SpinPapa Communities.
 *
 * Usage:
 *   node scripts/seed-communities.mjs --dry-run   # preview changes without writing
 *   node scripts/seed-communities.mjs             # seed communities & link matching TopicPages
 */

import dotenv from "dotenv";
import dns from "dns";
import mongoose from "mongoose";
import Community from "../models/community.js";
import CommunitySubject from "../models/communitySubject.js";
import TopicPage from "../models/topicpage.js";
import UnifiedList from "../models/unifiedlist.js";
import {
  normalizeCommunitySlug,
  normalizeCommunityAliases,
  isCommunityReadyToActivate,
} from "../lib/communityUtils.mjs";

dotenv.config();

try {
  dns.setServers(["8.8.8.8", "1.1.1.1", "8.8.4.4"]);
} catch {
  // Ignore if restricted
}

const DRY_RUN = process.argv.includes("--dry-run");

const SEED_COMMUNITIES = [
  {
    name: "Naruto",
    slug: "naruto",
    description: "A community for Naruto anime, characters, games, and fan-made wheels & lists.",
    aliases: ["naruto shippuden", "naruto franchise"],
    categories: ["anime", "character", "game"],
    icon: "leaf",
    subjectPatterns: ["\\bnaruto\\b", "\\bsasuke\\b", "\\bkakashi\\b", "\\bitachi\\b", "\\bboruto\\b", "\\bakatsuki\\b"],
  },
  {
    name: "Pokémon",
    slug: "pokemon",
    description: "A community for Pokémon anime, games, characters, and team-building wheels.",
    aliases: ["pokemon franchise", "pocket monsters"],
    categories: ["anime", "game", "character"],
    icon: "pokeball",
    subjectPatterns: ["\\bpokemon\\b", "\\bpokémon\\b", "\\bpikachu\\b", "\\bcharizard\\b", "ash ketchum"],
  },
  {
    name: "One Piece",
    slug: "one-piece",
    description: "Discuss One Piece arcs, Straw Hat characters, tier lists, and spin wheels.",
    aliases: ["one piece anime", "straw hats"],
    categories: ["anime", "character", "game"],
    icon: "anchor",
    subjectPatterns: ["one piece", "one-piece", "\\bluffy\\b", "\\broronoa zoro\\b", "\\bsanji\\b", "\\bnami\\b"],
  },
  {
    name: "Jujutsu Kaisen",
    slug: "jujutsu-kaisen",
    description: "Debate Jujutsu Kaisen curses, sorcerers, matchups, and community tier lists.",
    aliases: ["jjk", "jujutsu kaisen anime"],
    categories: ["anime", "character"],
    icon: "flame",
    subjectPatterns: ["jujutsu kaisen", "jujutsu-kaisen", "\\bgojo\\b", "\\bsukuna\\b", "\\bitadori\\b", "megumi fushiguro"],
  },
  {
    name: "Attack on Titan",
    slug: "attack-on-titan",
    description: "Explore Attack on Titan episodes, characters, plot debates, and rankings.",
    aliases: ["aot", "shingeki no kyojin"],
    categories: ["anime", "character"],
    icon: "shield",
    subjectPatterns: ["attack on titan", "attack-on-titan", "shingeki-no-kyojin", "shingeki no kyojin", "\\bshingeki\\b", "eren yeager", "levi ackerman", "mikasa ackerman"],
  },
  {
    name: "Star Wars",
    slug: "star-wars",
    description: "Rank Star Wars films, Jedi, Sith, games, and spin galactic decision wheels.",
    aliases: ["starwars"],
    categories: ["movie", "game", "character"],
    icon: "sparkles",
    subjectPatterns: ["star wars", "star-wars", "darth vader", "luke skywalker", "mandalorian", "\\bjedi\\b"],
  },
  {
    name: "Marvel Cinematic Universe (MCU)",
    slug: "marvel",
    description: "Discuss MCU films, heroes, villains, and connected stories.",
    aliases: ["marvel", "mcu", "marvel cinematic universe", "avengers"],
    categories: ["movie", "game", "character"],
    icon: "zap",
    subjectPatterns: ["\\bmarvel\\b", "\\bavengers\\b", "iron man", "captain america", "\\bthor\\b", "\\bdeadpool\\b", "x-men"],
  },
  {
    name: "My Hero Academia (MHA)",
    slug: "my-hero-academia",
    description: "Discuss My Hero Academia quirks, heroes, villains, episodes, tier lists, and spin wheels.",
    aliases: ["mha", "boku no hero academia", "my hero academia mha"],
    categories: ["anime", "character", "game"],
    icon: "zap",
    subjectPatterns: ["my hero academia", "my-hero-academia", "boku no hero", "boku-no-hero", "izuku midoriya", "katsuki bakugo", "all might", "shoto todoroki"],
  },
  {
    name: "Disney & Pixar",
    slug: "disney-pixar",
    description: "Explore classic and modern Disney & Pixar animated movies, characters, rankings, and movie-night wheels.",
    aliases: ["disney", "pixar", "disney and pixar", "walt disney"],
    categories: ["movie", "character"],
    icon: "sparkles",
    listKeywords: ["\\bdisney\\b", "\\bpixar\\b"],
    subjectPatterns: [
      "\\bdisney\\b",
      "\\bpixar\\b",
      "toy story",
      "finding nemo",
      "finding dory",
      "inside out",
      "incredibles",
      "ratatouille",
      "monsters,? inc",
      "wall-e",
      "\\bfrozen\\b",
      "lion king",
      "\\bmoana\\b",
      "\\bencanto\\b",
      "\\baladdin\\b",
      "\\bmulan\\b",
      "beauty and the beast",
      "\\bzootopia\\b",
      "\\btangled\\b",
      "\\bbrave\\b",
    ],
  },
  {
    name: "Roblox",
    slug: "roblox",
    description: "Roblox games, challenges, dares, avatar ideas, and interactive spin wheels.",
    aliases: ["roblox games", "roblox challenges"],
    categories: ["game"],
    icon: "gamepad",
    subjectPatterns: ["\\broblox\\b"],
  },
  {
    name: "Minecraft",
    slug: "minecraft",
    description: "Minecraft survival challenges, builds, mobs, seeds, and randomizer wheels.",
    aliases: ["minecraft challenges", "mc"],
    categories: ["game"],
    icon: "cube",
    subjectPatterns: ["\\bminecraft\\b"],
  },
  {
    name: "Dragon Ball",
    slug: "dragon-ball",
    description: "Debate Dragon Ball Z & Super power levels, Saiyans, arcs, tier lists, and character wheels.",
    aliases: ["dbz", "dragon ball z", "dragon ball super", "dbs"],
    categories: ["anime", "character", "game"],
    icon: "flame",
    subjectPatterns: ["dragon ball", "dragon-ball", "\\bgoku\\b", "\\bvegeta\\b", "\\bgohan\\b", "\\bfrieza\\b", "\\bbroly\\b"],
  },
  {
    name: "Bollywood",
    slug: "bollywood",
    description: "Discover Bollywood & Indian cinema classics, thrillers, soundtracks, rankings, and watchlist wheels.",
    aliases: ["indian cinema", "hindi movies", "bollywood movies", "indian movies", "hindi cinema"],
    categories: ["movie"],
    icon: "film",
    listKeywords: ["\\bbollywood\\b", "indian army", "indian cinema", "indian films", "indian thrillers", "indian horror", "indian political", "indian underdog", "indian festivals"],
    subjectPatterns: [
      "\\bbollywood\\b",
      "3 idiots",
      "\\bdangal\\b",
      "kabhi khushi kabhie gham",
      "jab we met",
      "rang de basanti",
      "hum dil de chuke sanam",
      "dilwale dulhania le jayenge",
      "\\bsholay\\b",
      "\\blagaan\\b",
      "gangs of wasseypur",
      "\\bpathaan\\b",
      "\\bjawan\\b",
      "\\bchhichhore\\b",
      "\\braazi\\b",
      "\\bandhadhun\\b",
      "\\bdrishyam\\b",
      "zindagi na milegi dobara",
      "\\bswades\\b",
      "taare zameen par",
      "\\bchak de\\b",
      "\\bbajrangi bhaijaan\\b",
      "\\bbarfi\\b",
      "\\bqueen\\b",
      "\\bgully boy\\b",
      "\\buri\\b",
      "\\bshershaah\\b",
    ],
  },
];

async function run() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is not set.");
  }

  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`Connected to MongoDB (${DRY_RUN ? "DRY RUN" : "APPLY MODE"})`);

  const summary = [];

  for (const spec of SEED_COMMUNITIES) {
    const slug = normalizeCommunitySlug(spec.slug);
    const aliases = normalizeCommunityAliases(spec.aliases, slug);

    // Find matching TopicPages in supported categories
    const patternRegexes = spec.subjectPatterns.map((p) => new RegExp(p, "i"));
    const orClauses = [
      { "title.default": { $in: patternRegexes } },
      { "title.english": { $in: patternRegexes } },
      { "title.romaji": { $in: patternRegexes } },
      { "title.localized": { $in: patternRegexes } },
      { "title.original": { $in: patternRegexes } },
      { title: { $in: patternRegexes } },
      { name: { $in: patternRegexes } },
      { slug: { $in: patternRegexes } },
    ];

    if (Array.isArray(spec.listKeywords) && spec.listKeywords.length > 0) {
      const listRegexes = spec.listKeywords.map((k) => new RegExp(k, "i"));
      const matchingLists = await UnifiedList.find({
        isPublic: true,
        isDeleted: { $ne: true },
        $or: [{ name: { $in: listRegexes } }, { description: { $in: listRegexes } }],
      })
        .select("items")
        .lean();

      const entityIds = [
        ...new Set(
          matchingLists
            .flatMap((l) =>
              (l.items || [])
                .filter((i) => spec.categories.includes(i.entityType))
                .map((i) => String(i.entityId || ""))
            )
            .filter(Boolean)
        ),
      ];
      if (entityIds.length > 0) {
        orClauses.push({
          type: "movie",
          relatedId: {
            $in: [...entityIds, ...entityIds.map(Number).filter(Number.isFinite)],
          },
        });
      }
    }

    const rawMatchedTopics = await TopicPage.find({
      type: { $in: spec.categories },
      $or: orClauses,
    })
      .select("_id type slug title name")
      .limit(35)
      .lean();

    const matchedTopics =
      slug === "marvel"
        ? rawMatchedTopics.filter(
            (t) => !/spider[-\s]?man/i.test(`${t.slug} ${t.title || ""} ${t.name || ""}`)
          )
        : rawMatchedTopics;

    let communityDoc = await Community.findOne({
      $or: [{ slug }, { aliases: slug }],
    }).lean();

    if (!DRY_RUN) {
      if (!communityDoc) {
        const created = await Community.create({
          name: spec.name,
          slug,
          description: spec.description,
          aliases,
          categories: spec.categories,
          icon: spec.icon,
          status: isCommunityReadyToActivate(matchedTopics.length) ? "active" : "draft",
          createdBy: "seed-communities",
        });
        communityDoc = created.toObject();
      } else {
        await Community.updateOne(
          { _id: communityDoc._id },
          {
            $set: {
              description: communityDoc.description || spec.description,
              categories: communityDoc.categories?.length ? communityDoc.categories : spec.categories,
              aliases: communityDoc.aliases?.length ? communityDoc.aliases : aliases,
            },
          }
        );
      }

      let linkedCount = 0;
      for (const topic of matchedTopics) {
        const existingLink = await CommunitySubject.findOne({
          communityId: communityDoc._id,
          topicPageId: topic._id,
        }).lean();

        if (!existingLink) {
          const hasPrimaryElsewhere = await CommunitySubject.exists({
            topicPageId: topic._id,
            isPrimary: true,
          });
          await CommunitySubject.create({
            communityId: communityDoc._id,
            topicPageId: topic._id,
            isPrimary: !hasPrimaryElsewhere,
            linkedBy: "seed-communities",
          });
          linkedCount++;
        }
      }

      const totalLinks = await CommunitySubject.countDocuments({
        communityId: communityDoc._id,
      });

      if (communityDoc.status === "draft" && isCommunityReadyToActivate(totalLinks)) {
        await Community.updateOne(
          { _id: communityDoc._id },
          { $set: { status: "active" } }
        );
        communityDoc.status = "active";
      }

      summary.push({
        name: spec.name,
        slug,
        status: communityDoc.status,
        matchedSubjects: matchedTopics.length,
        newlyLinked: linkedCount,
        totalLinked: totalLinks,
      });
    } else {
      summary.push({
        name: spec.name,
        slug,
        exists: Boolean(communityDoc),
        currentStatus: communityDoc?.status || "new",
        matchedSubjects: matchedTopics.length,
        sampleSubjects: matchedTopics.slice(0, 4).map((t) => `${t.type}:${t.slug}`),
      });
    }
  }

  console.table(summary);
  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error("Seed communities failed:", err);
  try {
    await mongoose.disconnect();
  } catch {
    // ignore
  }
  process.exit(1);
});
