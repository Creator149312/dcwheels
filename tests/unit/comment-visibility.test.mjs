import assert from "node:assert/strict";
import test from "node:test";
import { canAccessActivityComments } from "../../lib/commentVisibility.js";

const now = Date.parse("2026-11-03T12:00:00Z");

test("public active activity comments are readable by guests", () => {
  assert.equal(canAccessActivityComments({ isPublic: true }, null, now), true);
});

test("private activity comments are limited to the owner", () => {
  const activity = { userId: "owner-id", isPublic: false };
  assert.equal(canAccessActivityComments(activity, "owner-id", now), true);
  assert.equal(canAccessActivityComments(activity, "other-id", now), false);
  assert.equal(canAccessActivityComments(activity, null, now), false);
});

test("deleted and expired activity comments are inaccessible", () => {
  assert.equal(canAccessActivityComments({ userId: "owner-id", isDeleted: true }, "owner-id", now), false);
  assert.equal(canAccessActivityComments({ userId: "owner-id", expiresAt: new Date(now - 1) }, "owner-id", now), false);
});

test("shadow-banned activity comments are owner-only", () => {
  const activity = { userId: "owner-id", isPublic: true, shadowBanned: true };
  assert.equal(canAccessActivityComments(activity, "owner-id", now), true);
  assert.equal(canAccessActivityComments(activity, "other-id", now), false);
});
