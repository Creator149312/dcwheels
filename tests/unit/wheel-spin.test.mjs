import assert from "node:assert/strict";
import test from "node:test";
import { selectWeightedWheelSegment } from "../../lib/wheelSpin.js";

test("weighted selection excludes hidden segments and keeps original indexes", () => {
  const segments = [
    { text: "hidden", weight: 100, visible: false },
    { text: "first", weight: 1 },
    { text: "second", weight: 3 },
  ];

  assert.deepEqual(selectWeightedWheelSegment(segments, 0), {
    winnerSeg: segments[1],
    originalIndex: 1,
    eligibleIndex: 0,
    eligible: [
      { seg: segments[1], originalIndex: 1 },
      { seg: segments[2], originalIndex: 2 },
    ],
  });
  assert.equal(selectWeightedWheelSegment(segments, 0.99).winnerSeg, segments[2]);
});

test("weighted selection returns null when every segment is hidden", () => {
  assert.equal(
    selectWeightedWheelSegment([{ text: "hidden", visible: false }], 0.5),
    null
  );
});
