/**
 * Recalculate denormalized comment likesCount values from Reaction records.
 * Safe to rerun; Reaction documents remain the source of truth.
 *
 * Usage:
 *   node scripts/backfill-comment-likes.js
 */

require("dotenv").config();
const mongoose = require("mongoose");

async function main() {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    console.error("MONGODB_URI is not set");
    process.exit(1);
  }

  await mongoose.connect(mongoUri);
  console.log("Connected to MongoDB");

  const comments = mongoose.connection.collection("comments");
  const reactions = mongoose.connection.collection("reactions");

  const likes = await reactions
    .aggregate([
      { $match: { entityType: "comment", reactionType: "like" } },
      { $group: { _id: "$entityId", likesCount: { $sum: 1 } } },
    ])
    .toArray();

  await comments.updateMany({}, { $set: { likesCount: 0 } });

  for (let offset = 0; offset < likes.length; offset += 500) {
    const batch = likes.slice(offset, offset + 500);
    await comments.bulkWrite(
      batch.map(({ _id, likesCount }) => ({
        updateOne: {
          filter: { _id },
          update: { $set: { likesCount } },
        },
      }))
    );
  }

  console.log(`Comment like counts backfilled: ${likes.length} comments`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect();
  process.exit(1);
});
