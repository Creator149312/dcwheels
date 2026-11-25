import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateHotScore,
  refreshEntityHotScore,
  sumPollVotes,
} from "../../lib/hotScore.js";

const createdAt = new Date("2024-01-01T00:00:00.000Z");
const baseScore = Math.floor(createdAt.getTime() / 1000);
const decayWindowSeconds = 1209600;

test("calculates epoch-second scores with logarithmic engagement weights", () => {
  assert.equal(calculateHotScore({ createdAt }), baseScore);
  assert.equal(
    calculateHotScore({ createdAt, likes: 1 }),
    baseScore + Math.round(Math.log10(2) * decayWindowSeconds)
  );
  assert.equal(
    calculateHotScore({ createdAt, pollVotes: 1 }),
    baseScore + Math.round(Math.log10(2.5) * decayWindowSeconds)
  );
  assert.equal(
    calculateHotScore({ createdAt, comments: 1 }),
    baseScore + Math.round(Math.log10(5) * decayWindowSeconds)
  );
  assert.equal(
    calculateHotScore({ createdAt, listRemixes: 1 }),
    baseScore + Math.round(Math.log10(9) * decayWindowSeconds)
  );
});

test("applies only the positive 30 percent recent-activity bump", () => {
  const recentActivity = new Date("2024-01-11T00:00:00.000Z");
  const oldActivity = new Date("2023-12-31T00:00:00.000Z");

  assert.equal(
    calculateHotScore({ createdAt, lastEngagementAt: recentActivity }),
    baseScore + 3 * 86400
  );
  assert.equal(
    calculateHotScore({ createdAt, lastEngagementAt: oldActivity }),
    baseScore
  );
});

test("ignores invalid and negative counts and safely sums poll votes", () => {
  assert.equal(
    calculateHotScore({
      createdAt,
      likes: -2,
      pollVotes: Number.NaN,
      comments: "invalid",
      listRemixes: -1,
    }),
    baseScore
  );
  assert.equal(sumPollVotes([{ voteCount: 2 }, { voteCount: "3" }]), 5);
  assert.equal(sumPollVotes(null), 0);
});

test("refresh uses all stored engagement signals and retries stale snapshots", async () => {
  const updatedAt = new Date("2024-01-02T00:00:00.000Z");
  const lastEngagementAt = new Date("2024-01-03T00:00:00.000Z");
  const doc = {
    _id: "list-id",
    createdAt,
    updatedAt,
    lastEngagementAt,
    likeCount: 2,
    commentCount: 1,
    forkCount: 3,
    pollOptions: [{ voteCount: 2 }],
  };
  let updateAttempts = 0;
  const model = {
    findById() {
      return {
        select() {
          return { lean: async () => doc };
        },
      };
    },
    async updateOne(filter, update) {
      updateAttempts += 1;
      assert.equal(filter.updatedAt, updatedAt);
      if (updateAttempts === 1) return { matchedCount: 0 };
      assert.equal(
        update.$set.hotScore,
        calculateHotScore({
          createdAt,
          lastEngagementAt,
          likes: 2,
          pollVotes: 2,
          comments: 1,
          listRemixes: 3,
        })
      );
      return { matchedCount: 1 };
    },
  };

  const refreshedScore = await refreshEntityHotScore(model, doc._id);
  assert.equal(updateAttempts, 2);
  assert.equal(
    refreshedScore,
    calculateHotScore({
      createdAt,
      lastEngagementAt,
      likes: 2,
      pollVotes: 2,
      comments: 1,
      listRemixes: 3,
    })
  );
});
