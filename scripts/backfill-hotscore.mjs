/**
 * scripts/backfill-hotscore.mjs
 *
 * Backfills the logarithmic epoch `hotScore` across all existing Post, Wheel,
 * and UnifiedList documents in MongoDB.
 *
 * Usage:
 *   node scripts/backfill-hotscore.mjs
 */

import "dotenv/config";
import mongoose from "mongoose";
import { calculateHotScore, sumPollVotes } from "../lib/hotScore.js";

const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI) {
  console.error("❌ MONGODB_URI is not set in environment.");
  process.exit(1);
}

const BATCH_SIZE = 500;
const MAX_PASSES = 5;

function createSnapshotFilter(doc, fields) {
  const filter = { _id: doc._id };
  for (const field of fields) {
    filter[field] = doc[field] === undefined ? { $exists: false } : doc[field];
  }
  return filter;
}

async function backfillCollection(
  db,
  collectionName,
  { isPost = false, isList = false, isWheel = false } = {}
) {
  const col = db.collection(collectionName);
  const snapshotFields = [
    "createdAt",
    "updatedAt",
    "lastEngagementAt",
    "likeCount",
    "commentCount",
    ...(isPost ? ["pollOptions"] : []),
    ...(isList ? ["forkCount"] : []),
  ];

  const spinCountByWheelId = new Map();
  if (isWheel) {
    const analyticsCursor = db
      .collection("wheelanalytics")
      .find({}, { projection: { wheel: 1, spin_count: 1 } });
    for await (const row of analyticsCursor) {
      if (row?.wheel) {
        spinCountByWheelId.set(String(row.wheel), Number(row.spin_count) || 0);
      }
    }
  }

  for (let pass = 1; pass <= MAX_PASSES; pass += 1) {
    const cursor = col.find(
      {},
      {
        projection: {
          _id: 1,
          ...Object.fromEntries(snapshotFields.map((field) => [field, 1])),
        },
      }
    );
    let ops = [];
    let attempted = 0;
    let matched = 0;

    const flush = async () => {
      if (ops.length === 0) return;
      const result = await col.bulkWrite(ops, { ordered: false });
      attempted += ops.length;
      matched += result.matchedCount;
      ops = [];
    };

    for await (const doc of cursor) {
      const hotScore = calculateHotScore({
        createdAt: doc.createdAt || doc._id.getTimestamp(),
        lastEngagementAt: doc.lastEngagementAt,
        likes: doc.likeCount,
        pollVotes: isPost ? sumPollVotes(doc.pollOptions) : 0,
        comments: doc.commentCount,
        listRemixes: isList ? doc.forkCount : 0,
        spins: isWheel ? spinCountByWheelId.get(String(doc._id)) || 0 : 0,
      });

      ops.push({
        updateOne: {
          filter: createSnapshotFilter(doc, snapshotFields),
          update: { $set: { hotScore } },
        },
      });

      if (ops.length >= BATCH_SIZE) {
        await flush();
      }
    }

    await flush();
    const conflicts = attempted - matched;
    console.log(
      `Pass ${pass}: matched ${matched}/${attempted} documents in '${collectionName}'` +
        (conflicts ? ` (${conflicts} changed during backfill; retrying)` : "")
    );
    if (conflicts === 0) return;
  }

  throw new Error(
    `Backfill could not stabilize '${collectionName}' after ${MAX_PASSES} passes`
  );
}

async function run() {
  console.log("🔌 Connecting to MongoDB...");
  await mongoose.connect(MONGODB_URI);
  try {
    const db = mongoose.connection.db;
    await backfillCollection(db, "posts", { isPost: true });
    await backfillCollection(db, "wheels", { isWheel: true });
    await backfillCollection(db, "unifiedlists", { isList: true });
    console.log("🎉 HotScore backfill complete!");
  } finally {
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error("❌ Backfill failed:", err);
  process.exit(1);
});
