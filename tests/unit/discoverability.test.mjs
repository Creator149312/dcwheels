import assert from "node:assert/strict";
import test from "node:test";
import {
  isListDiscoverable,
  isPostDiscoverable,
  isWheelDiscoverable,
} from "../../lib/discoverability.js";

test("Post discoverability accepts substantial text, polls, images, or wheel results", () => {
  assert.equal(isPostDiscoverable({ content: "A substantive post" }), true);
  assert.equal(isPostDiscoverable({ content: "Short" }), false);
  assert.equal(isPostDiscoverable({ hasPoll: true }), true);
  assert.equal(isPostDiscoverable({ images: [{ image: "https://example.com/image.jpg" }] }), true);
  assert.equal(isPostDiscoverable({ wheelResult: { resultLabel: "Kazen" } }), true);
});

test("Wheel discoverability requires four segments", () => {
  assert.equal(isWheelDiscoverable({ data: [{}, {}, {}, {}] }), true);
  assert.equal(isWheelDiscoverable({ data: [{}, {}, {}] }), false);
});

test("List discoverability requires five entity items", () => {
  assert.equal(isListDiscoverable({ items: Array(5).fill({ type: "entity" }) }), true);
  assert.equal(isListDiscoverable({ items: [{ type: "word" }, ...Array(4).fill({ type: "entity" })] }), false);
});
