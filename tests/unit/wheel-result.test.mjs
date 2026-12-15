import assert from "node:assert/strict";
import test from "node:test";
import { normalizeWheelResult } from "../../lib/wheelResult.js";

test("normalizes a result linked to a wheel without duplicating its title", () => {
  const result = normalizeWheelResult(
    {
      resultLabel: "<b>Kazen</b> (Fox Devil)",
      sliceColor: "#abc",
      sliceCount: 20,
      wheelTitle: "Ignored duplicate title",
    },
    { type: "wheel", externalId: "wheel-id", title: "Character Wheel" }
  );

  assert.deepEqual(result, {
    error: null,
    value: {
      resultLabel: "Kazen (Fox Devil)",
      resultImageUrl: null,
      sliceColor: "#abc",
      sliceCount: 20,
    },
  });
});

test("requires a title snapshot when a result has no linked wheel", () => {
  assert.equal(
    normalizeWheelResult(
      { resultLabel: "Kazen" },
      null
    ).error,
    "A wheel result must include its source wheel or wheel title."
  );

  assert.deepEqual(
    normalizeWheelResult({ resultLabel: "Kazen", wheelTitle: "Local wheel" }, null),
    {
      error: null,
      value: {
        resultLabel: "Kazen",
        resultImageUrl: null,
        sliceColor: null,
        sliceCount: null,
        wheelTitle: "Local wheel",
      },
    }
  );
});

test("accepts image-only results and normalizes missing labels for fallback", () => {
  assert.deepEqual(
    normalizeWheelResult(
      { resultImageUrl: "https://cdn.example.com/kazen.png" },
      { type: "wheel", externalId: "wheel-id" }
    ),
    {
      error: null,
      value: {
        resultLabel: "Image result",
        resultImageUrl: "https://cdn.example.com/kazen.png",
        sliceColor: null,
        sliceCount: null,
      },
    }
  );
});

test("rejects malformed or out-of-range wheel result data", () => {
  assert.match(
    normalizeWheelResult(
      { resultLabel: "Kazen", sliceColor: "red", wheelTitle: "Wheel" },
      null
    ).error,
    /valid hex color/
  );
  assert.match(
    normalizeWheelResult(
      { resultLabel: "Kazen", sliceCount: 1001, wheelTitle: "Wheel" },
      null
    ).error,
    /between 1 and 1000/
  );
  assert.match(
    normalizeWheelResult(
      { resultLabel: "x".repeat(241), wheelTitle: "Wheel" },
      null
    ).error,
    /240 characters/
  );
  assert.match(
    normalizeWheelResult(
      { resultLabel: "Kazen", resultImageUrl: "javascript:alert(1)", wheelTitle: "Wheel" },
      null
    ).error,
    /valid HTTP\(S\) or local URL/
  );
});
