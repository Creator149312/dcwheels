import assert from "node:assert/strict";
import test from "node:test";
import {
  buildOrderedFeed,
  buildStandardFeed,
  buildStageAwareFeed,
} from "../../utils/feedUtils.js";

function createFeedItems({ posts, lists, wheels }) {
  return [
    ...Array.from({ length: posts }, (_, index) => ({
      _id: `post-${index}`,
      _docType: "post",
    })),
    ...Array.from({ length: lists }, (_, index) => ({
      _id: `list-${index}`,
      _docType: "list",
      items: [{ type: "entity" }, {}, {}, {}, {}],
    })),
    ...Array.from({ length: wheels }, (_, index) => ({
      _id: `wheel-${index}`,
      _docType: "wheel",
    })),
  ];
}

function countTypes(items) {
  return items.reduce(
    (counts, item) => {
      counts[item._docType] += 1;
      return counts;
    },
    { post: 0, list: 0, wheel: 0 }
  );
}

test("builds the 60/25/15 post-list-wheel blend over a 40-item cycle", () => {
  const items = createFeedItems({ posts: 24, lists: 10, wheels: 6 });
  const feed = buildStandardFeed(items, { adInterval: 100 });

  assert.equal(feed.length, 40);
  assert.deepEqual(countTypes(feed), { post: 24, list: 10, wheel: 6 });

  for (let page = 0; page < 4; page += 1) {
    assert.deepEqual(countTypes(feed.slice(page * 8, page * 8 + 8)), {
      post: 5,
      list: 2,
      wheel: 1,
    });
  }

  assert.deepEqual(countTypes(feed.slice(32, 40)), {
    post: 4,
    list: 2,
    wheel: 2,
  });
});

test("keeps all available items when a feed type is sparse", () => {
  const items = createFeedItems({ posts: 3, lists: 1, wheels: 1 });
  const feed = buildStandardFeed(items, { adInterval: 100 });

  assert.equal(feed.length, items.length);
  assert.deepEqual(countTypes(feed), { post: 3, list: 1, wheel: 1 });
});

test("keeps Community-stage items after direct Topic Page items", () => {
  const items = [
    { _id: "direct-post", _docType: "post" },
    { _id: "direct-wheel", _docType: "wheel" },
    { _id: "community-post", _docType: "post", _feedStage: "community" },
    { _id: "community-wheel", _docType: "wheel", _feedStage: "community" },
  ];

  const feed = buildStageAwareFeed(items, { adInterval: 100 });

  assert.deepEqual(
    feed.map((item) => item._id),
    ["direct-post", "direct-wheel", "community-post", "community-wheel"]
  );
});

test("preserves server ranking for filtered feeds while separating stages", () => {
  const items = [
    { _id: "direct-high", _docType: "post", hotScore: 100 },
    { _id: "direct-low", _docType: "wheel", hotScore: 50 },
    { _id: "community-top", _docType: "list", hotScore: 200, _feedStage: "community" },
  ];

  const feed = buildOrderedFeed(items, { adInterval: 100 });

  assert.deepEqual(feed.map((item) => item._id), [
    "direct-high",
    "direct-low",
    "community-top",
  ]);
});
