import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { checkRateLimit, rateLimitResponse } from "../../lib/rateLimit.js";

const previousUrl = process.env.UPSTASH_REDIS_REST_URL;
const previousToken = process.env.UPSTASH_REDIS_REST_TOKEN;

before(() => {
  process.env.UPSTASH_REDIS_REST_URL = "";
  process.env.UPSTASH_REDIS_REST_TOKEN = "";
  globalThis.__rateLimitStore?.clear();
});

after(() => {
  if (previousUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
  else process.env.UPSTASH_REDIS_REST_URL = previousUrl;
  if (previousToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
  else process.env.UPSTASH_REDIS_REST_TOKEN = previousToken;
});

test("share metric allows 30 requests and limits the 31st", async () => {
  const path = "/api/activity/post/507f1f77bcf86cd799439011/share";
  for (let attempt = 0; attempt < 30; attempt += 1) {
    assert.equal((await checkRateLimit("share-test", path)).limited, false);
  }
  const result = await checkRateLimit("share-test", path);
  assert.equal(result.limited, true);
  assert.equal(rateLimitResponse(result.retryAfter).status, 429);
});

test("quiz completion allows 20 requests and limits the 21st", async () => {
  const path = "/api/wheel-analytics/quiz-completion";
  for (let attempt = 0; attempt < 20; attempt += 1) {
    assert.equal((await checkRateLimit("quiz-test", path)).limited, false);
  }
  const result = await checkRateLimit("quiz-test", path);
  assert.equal(result.limited, true);
  assert.equal(rateLimitResponse(result.retryAfter).status, 429);
});

test("nonmatching paths do not consume a configured limiter", async () => {
  assert.deepEqual(await checkRateLimit("share-test", "/api/activity/post/id/view"), {
    limited: false,
  });
});

test("shared sensitive rules use an atomic Upstash request when configured", async () => {
  const previousFetch = globalThis.fetch;
  const previousUrl = process.env.UPSTASH_REDIS_REST_URL;
  const previousToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  let command;
  let count = 0;
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.example";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
  globalThis.fetch = async (url, options) => {
    command = JSON.parse(options.body);
    count += 1;
    return new Response(JSON.stringify({ result: [count, 60000] }), { status: 200 });
  };

  try {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      assert.equal(
        (await checkRateLimit("shared-test", "/api/wheel-analytics/quiz-completion")).limited,
        false
      );
    }
    const result = await checkRateLimit("shared-test", "/api/wheel-analytics/quiz-completion");
    assert.equal(result.limited, true);
    assert.equal(result.retryAfter, 60);
    assert.equal(command[0], "EVAL");
    assert.equal(command[3].startsWith("spinpapa:rate-limit:"), true);
    assert.equal(command[3].endsWith(":shared-test"), true);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = previousUrl;
    if (previousToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = previousToken;
  }
});