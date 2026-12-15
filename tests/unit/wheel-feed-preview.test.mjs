import assert from "node:assert/strict";
import test from "node:test";
import { buildWheelFeedPreview } from "../../lib/wheelFeedPreview.js";

test("text previews favor short readable options and preserve wheel order", () => {
  const preview = buildWheelFeedPreview({
    optionCount: 39,
    previewSegments: [
      { label: "a very long option label that should not dominate the preview" },
      { label: "Shaman Stone" },
      { label: "Mark of Pride" },
      { label: "Grubsong" },
      { label: "Dash Master" },
      { label: "Dream Wielder" },
      { label: "Wayward Compass" },
    ],
  });

  assert.deepEqual(preview.previewOptions.map((option) => option.label), [
    "Shaman Stone",
    "Mark of Pride",
    "Grubsong",
    "Dash Master",
    "Dream Wielder",
  ]);
  assert.equal(preview.optionCount, 39);
  assert.equal(preview.previewMode, "text");
});

test("image-heavy wheels use up to four safe image thumbnails", () => {
  const preview = buildWheelFeedPreview({
    optionCount: 39,
    imageOptionCount: 39,
    previewImages: [
      { label: "Charm 1", image: "https://cdn.example.com/1.png" },
      { label: "Charm 2", image: "https://cdn.example.com/2.png" },
      { label: "Charm 3", image: "https://cdn.example.com/3.png" },
      { label: "Charm 4", image: "https://cdn.example.com/4.png" },
      { label: "Charm 5", image: "javascript:alert(1)" },
    ],
  });

  assert.equal(preview.previewMode, "mixedImages");
  assert.equal(preview.previewOptions.length, 4);
  assert.equal(preview.previewOptions[3].imageUrl, "https://cdn.example.com/4.png");
});

test("image-only previews omit labels and ignore sparse images in large wheels", () => {
  const imageOnly = buildWheelFeedPreview({
    optionCount: 8,
    imageOptionCount: 8,
    previewImages: [
      { image: "https://cdn.example.com/1.png" },
      { image: "https://cdn.example.com/2.png" },
      { image: "https://cdn.example.com/3.png" },
      { image: "https://cdn.example.com/4.png" },
    ],
  });
  const sparseImages = buildWheelFeedPreview({
    optionCount: 100,
    imageOptionCount: 2,
    previewSegments: [
      { label: "Option one" },
      { label: "Option two" },
      { label: "Option three" },
    ],
    previewImages: [
      { label: "Option one", image: "https://cdn.example.com/1.png" },
      { label: "Option two", image: "https://cdn.example.com/2.png" },
    ],
  });

  assert.equal(imageOnly.previewMode, "images");
  assert.equal(imageOnly.previewOptions[0].label, "");
  assert.equal(sparseImages.previewMode, "text");
});

test("long prompt previews show two readable samples", () => {
  const preview = buildWheelFeedPreview({
    optionCount: 12,
    previewSegments: [
      { label: "Survive a full match using only pistol headshots without healing" },
      { label: "Drop into the hottest zone and swap weapons after every elimination" },
      { label: "Use a short option" },
      { label: "Another short option" },
    ],
  });

  assert.equal(preview.previewMode, "longText");
  assert.equal(preview.previewOptions.length, 2);
  assert.match(preview.previewOptions[0].label, /Survive a full match/);
});

test("quiz previews expose questions only and never include answer data", () => {
  const preview = buildWheelFeedPreview({
    wheelType: "quiz",
    optionCount: 2,
    previewSegments: [
      {
        question: "Which titan was never inherited by Eren Yeager in the manga?",
        options: ["Answer A", "Answer B"],
        correctIndex: 1,
      },
      {
        question: "Which character carries the hidden key?",
        options: ["Answer C", "Answer D"],
        correctIndex: 0,
      },
    ],
  });

  assert.equal(preview.previewMode, "quizText");
  assert.equal(preview.previewOptions.length, 1);
  assert.match(preview.previewOptions[0].label, /Which titan/);
  assert.equal(JSON.stringify(preview).includes("Answer A"), false);
  assert.equal(JSON.stringify(preview).includes("correctIndex"), false);
});

test("quiz image previews omit question labels and answer payloads", () => {
  const preview = buildWheelFeedPreview({
    wheelType: "quiz",
    optionCount: 4,
    imageOptionCount: 4,
    previewImages: [
      { question: "Question one", questionImage: "https://cdn.example.com/1.png" },
      { question: "Question two", questionImage: "https://cdn.example.com/2.png" },
      { question: "Question three", questionImage: "https://cdn.example.com/3.png" },
      { question: "Question four", questionImage: "https://cdn.example.com/4.png" },
    ],
  });

  assert.equal(preview.previewMode, "quizImages");
  assert.equal(preview.previewOptions[0].label, "");
  assert.equal(JSON.stringify(preview).includes("Question one"), false);
});
