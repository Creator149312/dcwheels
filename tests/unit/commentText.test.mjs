import assert from "node:assert/strict";
import test from "node:test";
import {
  getTopLevelCommentId,
  MAX_COMMENT_LENGTH,
  prependReplyMention,
  validateCommentText,
} from "../../lib/commentText.js";

test("comment text is trimmed and capped at 400 characters", () => {
  assert.equal(MAX_COMMENT_LENGTH, 400);
  assert.deepEqual(validateCommentText("  hello  "), { text: "hello", error: null });
  assert.equal(validateCommentText("x".repeat(400)).error, null);
  assert.match(validateCommentText("x".repeat(401)).error, /400/);
  assert.equal(validateCommentText("  ").error, "Text is required");
});

test("reply mentions are prepended only when missing", () => {
  assert.equal(prependReplyMention("Good point", "Mina"), "@Mina Good point");
  assert.equal(prependReplyMention("@Mina Agreed", "Mina"), "@Mina Agreed");
});

test("reply threads resolve to the original top-level comment", () => {
  const root = { _id: "root", parentCommentId: null };
  const reply = { _id: "reply", parentCommentId: "root" };
  assert.equal(getTopLevelCommentId(root), "root");
  assert.equal(getTopLevelCommentId(reply), "root");
});
