import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import {
  encodeCursor,
  decodeCursor,
  buildKeysetFilter,
  calculateNextCursor,
} from "../../lib/feedCursor.js";

const VALID_ID_1 = new mongoose.Types.ObjectId().toString();
const VALID_ID_2 = new mongoose.Types.ObjectId().toString();
const VALID_ID_3 = new mongoose.Types.ObjectId().toString();

test("encodeCursor and decodeCursor round-trip cleanly", () => {
  const cursorObj = {
    p: [1748239012, VALID_ID_1],
    l: [1748190040, VALID_ID_2],
    w: "END",
  };

  const encoded = encodeCursor(cursorObj);
  assert.equal(typeof encoded, "string");

  const decoded = decodeCursor(encoded);
  assert.deepEqual(decoded, cursorObj);
});

test("decodeCursor handles corrupted or empty inputs gracefully", () => {
  assert.deepEqual(decodeCursor(null), {});
  assert.deepEqual(decodeCursor(""), {});
  assert.deepEqual(decodeCursor("not-base64-json!!!"), {});
  assert.deepEqual(decodeCursor("e30"), {}); // empty json "{}"
});

test("decodeCursor supports backward compatibility for legacy pipe cursors", () => {
  const legacyCursor = `1715000000|${VALID_ID_1}|2`;
  const decoded = decodeCursor(legacyCursor);

  assert.deepEqual(decoded, {
    p: [1715000000, VALID_ID_1],
    l: [1715000000, VALID_ID_1],
    w: [1715000000, VALID_ID_1],
  });

  const legacyCommCursor = `comm|1715000000|${VALID_ID_1}|0`;
  const decodedComm = decodeCursor(legacyCommCursor);

  assert.equal(decodedComm.st, "comm");
  assert.deepEqual(decodedComm.p, [1715000000, VALID_ID_1]);
});

test("buildKeysetFilter builds index-bounded queries and respects minScore", () => {
  // Page 1 without minScore
  assert.deepEqual(buildKeysetFilter(null), {});

  // Page 1 with minScore
  assert.deepEqual(buildKeysetFilter(null, 1000), { hotScore: { $gte: 1000 } });

  // Exhausted bucket returns null
  assert.equal(buildKeysetFilter("END"), null);

  // Score below minScore returns null
  assert.equal(buildKeysetFilter([500, VALID_ID_1], 1000), null);

  // Normal keyset filter without minScore
  const filter = buildKeysetFilter([1500, VALID_ID_1]);
  assert.ok(filter.$or);
  assert.deepEqual(filter.$or[0], { hotScore: { $lt: 1500 } });
  assert.equal(filter.$or[1].hotScore, 1500);
  assert.ok(filter.$or[1]._id.$lt);

  // Normal keyset filter with minScore
  const filterWithMin = buildKeysetFilter([1500, VALID_ID_1], 1000);
  assert.deepEqual(filterWithMin.$or[0], { hotScore: { $lt: 1500, $gte: 1000 } });
});

test("calculateNextCursor advances strictly to last item sent", () => {
  const post1 = { _id: VALID_ID_1, _docType: "post", hotScore: 2000 };
  const post2 = { _id: VALID_ID_2, _docType: "post", hotScore: 1900 };
  const wheel1 = { _id: VALID_ID_3, _docType: "wheel", hotScore: 1800 };

  const buckets = {
    posts: { docs: [post1, post2, { _id: "extra-post", _docType: "post", hotScore: 1700 }], hasMore: true },
    lists: { docs: [{ _id: "low-list", _docType: "list", hotScore: 1000 }], hasMore: true },
    wheels: { docs: [wheel1], hasMore: false },
  };

  // Only post1, post2, wheel1 were sent to client (list was not sent)
  const sentItems = [post1, post2, wheel1];

  const incomingCursor = {
    p: [2500, new mongoose.Types.ObjectId().toString()],
    l: [1200, new mongoose.Types.ObjectId().toString()],
  };

  const nextEncoded = calculateNextCursor({
    incomingCursor,
    buckets,
    sentItems,
  });

  const next = decodeCursor(nextEncoded);

  // Posts advanced to post2 (last sent post)
  assert.deepEqual(next.p, [1900, VALID_ID_2]);

  // Lists sent 0 items -> keeps incoming cursor so they remain available on page 2!
  assert.deepEqual(next.l, incomingCursor.l);

  // Wheels sent 1 item, docs length was 1, hasMore was false -> marked "END"
  assert.equal(next.w, "END");
});

test("calculateNextCursor transitions to comm stage when direct items are exhausted", () => {
  const buckets = {
    posts: { docs: [], hasMore: false },
    lists: { docs: [], hasMore: false },
    wheels: { docs: [], hasMore: false },
  };

  const nextEncoded = calculateNextCursor({
    incomingCursor: { p: "END", l: "END", w: "END" },
    buckets,
    sentItems: [],
    canCascadeToCommunity: true,
  });

  const next = decodeCursor(nextEncoded);
  assert.equal(next.st, "comm");
});

test("calculateNextCursor returns null when true EOF is reached", () => {
  const buckets = {
    posts: { docs: [], hasMore: false },
    lists: { docs: [], hasMore: false },
    wheels: { docs: [], hasMore: false },
  };

  const next = calculateNextCursor({
    incomingCursor: { p: "END", l: "END", w: "END" },
    buckets,
    sentItems: [],
    currentStage: "comm",
    canCascadeToCommunity: false,
  });

  assert.equal(next, null);
});
