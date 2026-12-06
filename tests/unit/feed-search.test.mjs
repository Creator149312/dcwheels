import assert from "node:assert/strict";
import test from "node:test";
import { buildFeedSearchStage } from "../../lib/search/feedSearch.js";
import { decodeCursor, encodeCursor } from "../../lib/feedCursor.js";

test("builds boosted Atlas Search queries for the real content fields", () => {
  const stage = buildFeedSearchStage("Marvel", "post");
  const should = stage.$search.compound.should;
  const pathBoost = new Map(
    should.map((clause) => [
      clause.text.path,
      clause.text.score.boost.value,
    ])
  );

  assert.equal(pathBoost.get("contentRef.title"), 12);
  assert.equal(pathBoost.get("entities.title"), 12);
  assert.equal(pathBoost.get("pollOptions.text"), 6);
  assert.equal(pathBoost.get("content"), 1);
  assert.equal("synonyms" in should[0].text, false);
  assert.equal(stage.$search.compound.minimumShouldMatch, 1);
});

test("supports Atlas Search continuation tokens", () => {
  const stage = buildFeedSearchStage("Jujutsu Kaisen", "list", "opaque-token");
  assert.equal(stage.$search.searchAfter, "opaque-token");
  assert.equal(
    stage.$search.compound.should.find((clause) => clause.text.path === "items.name")
      .text.score.boost.value,
    6
  );
});

test("keeps recent community searches chronologically sorted", () => {
  const stage = buildFeedSearchStage("Marvel", "post", null, true);
  assert.deepEqual(stage.$search.sort, { createdAt: -1 });
});

test("preserves Atlas continuation tokens in feed cursors", () => {
  const encoded = encodeCursor({ s: { p: "posts-token", l: "END", t: "topics-token" } });
  assert.deepEqual(decodeCursor(encoded).s, {
    p: "posts-token",
    l: "END",
    t: "topics-token",
  });
});

test("rejects unsupported search content types", () => {
  assert.throws(
    () => buildFeedSearchStage("query", "community"),
    /Unsupported Atlas feed search type/
  );
});
