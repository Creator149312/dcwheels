import assert from "node:assert/strict";
import test from "node:test";
import {
  isAllowedRequestOrigin,
  shouldRejectRequestOrigin,
  shouldCheckRequestOrigin,
} from "../../lib/requestOrigin.js";

const production = { nodeEnv: "production", appOrigins: "", nextAuthUrl: "" };

test("allows configured application origins", () => {
  assert.equal(isAllowedRequestOrigin("https://www.spinpapa.com", production), true);
  assert.equal(isAllowedRequestOrigin("https://spinpapa.com", production), true);
  assert.equal(
    isAllowedRequestOrigin("https://preview-123.example.vercel.app", {
      ...production,
      appOrigins: "https://preview-123.example.vercel.app",
    }),
    true
  );
});

test("rejects foreign, missing, null, and malformed origins", () => {
  assert.equal(isAllowedRequestOrigin("https://evil.example", production), false);
  assert.equal(isAllowedRequestOrigin(undefined, production), false);
  assert.equal(isAllowedRequestOrigin("null", production), false);
  assert.equal(isAllowedRequestOrigin("not-an-origin", production), false);
  assert.equal(isAllowedRequestOrigin("https://www.spinpapa.com.evil.example", production), false);
});

test("permits local development origins and keeps production strict", () => {
  assert.equal(isAllowedRequestOrigin("http://localhost:3002", { nodeEnv: "development" }), true);
  assert.equal(isAllowedRequestOrigin("http://[::1]:3000", { nodeEnv: "development" }), true);
  assert.equal(isAllowedRequestOrigin("http://localhost:3002", production), false);
});

test("checks unsafe API requests, including guest votes, but exempts NextAuth", () => {
  assert.equal(shouldCheckRequestOrigin("POST", "/api/post/123/vote"), true);
  assert.equal(shouldCheckRequestOrigin("DELETE", "/api/comments/123"), true);
  assert.equal(shouldCheckRequestOrigin("POST", "/api/auth/callback/credentials"), false);
  assert.equal(shouldCheckRequestOrigin("GET", "/api/user/settings"), false);
  assert.equal(shouldCheckRequestOrigin("POST", "/dashboard/settings"), false);
});

test("middleware policy rejects cross-site mutations but permits same-origin guest votes", () => {
  assert.equal(
    shouldRejectRequestOrigin("POST", "/api/post/123/vote", "https://evil.example", production),
    true
  );
  assert.equal(
    shouldRejectRequestOrigin("POST", "/api/post/123/vote", "https://www.spinpapa.com", production),
    false
  );
  assert.equal(
    shouldRejectRequestOrigin("POST", "/api/post/123/vote", undefined, production),
    true
  );
  assert.equal(
    shouldRejectRequestOrigin("POST", "/api/auth/callback/credentials", undefined, production),
    false
  );
});