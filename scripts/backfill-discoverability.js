import mongoose from "mongoose";
import dotenv from "dotenv";
import { connectMongoDB } from "../lib/mongodb.js";
import Post from "../models/post.js";
import Wheel from "../models/wheel.js";
import UnifiedList from "../models/unifiedlist.js";
import {
  isListDiscoverable,
  isPostDiscoverable,
  isWheelDiscoverable,
} from "../lib/discoverability.js";

dotenv.config({ path: ".env.local" });
dotenv.config();

async function backfillModel(Model, projection, evaluate) {
  const operations = [];
  let updated = 0;
  const cursor = Model.find({ isDiscoverable: { $exists: false } })
    .select(projection)
    .lean()
    .cursor();

  for await (const document of cursor) {
    operations.push({
      updateOne: {
        filter: { _id: document._id, isDiscoverable: { $exists: false } },
        update: { $set: { isDiscoverable: evaluate(document) } },
      },
    });

    if (operations.length === 500) {
      const result = await Model.bulkWrite(operations, { ordered: false });
      updated += result.modifiedCount;
      operations.length = 0;
    }
  }

  if (operations.length) {
    const result = await Model.bulkWrite(operations, { ordered: false });
    updated += result.modifiedCount;
  }

  return updated;
}

try {
  await connectMongoDB();
  const [posts, wheels, lists] = await Promise.all([
    backfillModel(Post, "content hasPoll image images", isPostDiscoverable),
    backfillModel(Wheel, "data", isWheelDiscoverable),
    backfillModel(UnifiedList, "items.type", isListDiscoverable),
  ]);
  console.info(`Backfilled discoverability: ${posts} posts, ${wheels} wheels, ${lists} lists.`);
} catch (error) {
  console.error("Discoverability backfill failed:", error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
