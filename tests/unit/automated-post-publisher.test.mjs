import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import { publishAutomatedPosts } from "../../lib/automatedPostPublisher.mjs";

test("automated publishing ignores legacy tags and only writes posts", async () => {
  const collectionNames = [];
  let insertedPost;
  const postsCollection = {
    find: () => ({
      project: () => ({
        toArray: async () => [],
      }),
    }),
    createIndex: async () => {},
    bulkWrite: async (operations) => {
      insertedPost = operations[0].updateOne.update.$setOnInsert;
      return { upsertedCount: 1, upsertedIds: { 0: insertedPost._id } };
    },
  };
  const db = {
    collection(name) {
      collectionNames.push(name);
      assert.equal(name, "posts");
      return postsCollection;
    },
  };

  await publishAutomatedPosts(
    db,
    [
      {
        userId: new mongoose.Types.ObjectId().toString(),
        content: "A question from the automated publisher",
        sourceKey: "test-source",
        sourceUrl: "https://example.com/story",
        tags: ["legacy-tag"],
      },
    ],
    { dryRun: false }
  );

  assert.deepEqual(collectionNames, ["posts"]);
  assert.equal(Object.hasOwn(insertedPost, "tags"), false);
});
