/**
 * scripts/randomize-sept-lists.mjs
 *
 * Distributes creation dates of lists created between Sep 24 and Sep 27, 2026
 * across the preceding 1-year window (Sep 2025 - Sep 2026) to prevent feed stacking.
 *
 * Options:
 *   --dry-run : preview changes without writing to DB
 */

import dotenv from "dotenv";
dotenv.config();

import mongoose from "mongoose";
import { connectMongoDB } from "../lib/mongodb.js";
import { calculateHotScore } from "../lib/hotScore.js";

const DRY_RUN = process.argv.includes("--dry-run");

// Fisher-Yates shuffle
function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function run() {
  console.log(`🚀 Starting list date randomization (${DRY_RUN ? "DRY RUN" : "LIVE RUN"})...`);
  await connectMongoDB();

  const db = mongoose.connection.db;
  const listsColl = db.collection("unifiedlists");

  const startOld = new Date("2026-09-24T00:00:00.000Z");
  const endOld = new Date("2026-09-27T23:59:59.999Z");

  const query = {
    createdAt: { $gte: startOld, $lte: endOld },
    isSystem: { $ne: true },
  };

  const lists = await listsColl.find(query).toArray();
  console.log(`Found ${lists.length} non-system lists to randomize.`);

  if (lists.length === 0) {
    console.log("No matching lists found.");
    process.exit(0);
  }

  // Distribution window: 1 year preceding Sep 27, 2026
  // Start: Sep 24, 2025 00:00:00 UTC
  // End: Sep 27, 2026 23:59:59 UTC
  const windowStartMs = new Date("2025-09-24T00:00:00.000Z").getTime();
  const windowEndMs = new Date("2026-09-27T20:00:00.000Z").getTime();
  const totalDurationMs = windowEndMs - windowStartMs;
  const stepMs = totalDurationMs / lists.length;

  // Shuffle lists so categories/creators are distributed uniformly across time
  const shuffledLists = shuffleArray(lists);

  const bulkOps = [];
  const preview = [];

  for (let i = 0; i < shuffledLists.length; i++) {
    const list = shuffledLists[i];

    // Stratified random placement: base slot + jitter within ±1.5 days
    const slotBaseMs = windowStartMs + i * stepMs;
    const maxJitterMs = 1.5 * 24 * 60 * 60 * 1000;
    const jitterMs = (Math.random() * 2 - 1) * maxJitterMs;
    // Bound within window
    const targetMs = Math.min(windowEndMs, Math.max(windowStartMs, slotBaseMs + jitterMs));
    const newCreatedAt = new Date(Math.floor(targetMs));

    // Recalculate hotScore with new createdAt
    const newHotScore = calculateHotScore({
      createdAt: newCreatedAt,
      lastEngagementAt: list.lastEngagementAt,
      likes: list.likeCount || 0,
      pollVotes: 0,
      comments: list.commentCount || 0,
      listRemixes: list.forkCount || 0,
    });

    // Update items[].addedAt to match newCreatedAt
    const updateFields = {
      createdAt: newCreatedAt,
      hotScore: newHotScore,
    };

    // If list has items, update their addedAt sequentially
    if (Array.isArray(list.items) && list.items.length > 0) {
      const updatedItems = list.items.map((item, idx) => ({
        ...item,
        addedAt: new Date(newCreatedAt.getTime() + idx * 1000),
      }));
      updateFields.items = updatedItems;
    }

    // Ensure updatedAt is not earlier than newCreatedAt
    if (!list.updatedAt || new Date(list.updatedAt) < newCreatedAt) {
      updateFields.updatedAt = newCreatedAt;
    }

    bulkOps.push({
      updateOne: {
        filter: { _id: list._id },
        update: { $set: updateFields },
      },
    });

    preview.push({
      name: list.name,
      oldCreatedAt: list.createdAt.toISOString().slice(0, 10),
      newCreatedAt: newCreatedAt.toISOString().slice(0, 10),
      oldHotScore: list.hotScore,
      newHotScore,
    });
  }

  // Print distribution summary by month
  const monthCounts = {};
  for (const item of preview) {
    const ym = item.newCreatedAt.slice(0, 7);
    monthCounts[ym] = (monthCounts[ym] || 0) + 1;
  }

  console.log("\nDistribution by Month:");
  for (const [ym, count] of Object.entries(monthCounts).sort()) {
    console.log(`  ${ym}: ${count} lists`);
  }

  console.log("\nSample 10 updates:");
  for (const p of preview.slice(0, 10)) {
    console.log(`  "${p.name.slice(0, 45)}..." : ${p.oldCreatedAt} -> ${p.newCreatedAt} (hotScore: ${p.oldHotScore} -> ${p.newHotScore})`);
  }

  if (DRY_RUN) {
    console.log(`\n🔍 DRY RUN: ${bulkOps.length} updates prepared, no changes written to database.`);
  } else {
    console.log(`\n💾 Executing ${bulkOps.length} bulk updates in database...`);
    const res = await listsColl.bulkWrite(bulkOps, { ordered: false });
    console.log(`✅ Completed: modified ${res.modifiedCount} lists.`);
  }

  process.exit(0);
}

run().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
