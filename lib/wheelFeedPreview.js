import { isValidWheelResultImageUrl } from "./wheelResult.js";

const MAX_TEXT_PREVIEW_OPTIONS = 5;
const MAX_IMAGE_PREVIEW_OPTIONS = 4;
const MAX_LONG_TEXT_PREVIEW_OPTIONS = 2;

function cleanSegmentText(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function getWheelSegmentLabel(segment) {
  return cleanSegmentText(
    segment?.option ?? segment?.text ?? segment?.label ?? segment?.value ?? ""
  );
}

function getWheelSegmentQuestion(segment) {
  return cleanSegmentText(segment?.question ?? "");
}

export function getWheelSegmentImage(segment) {
  const imageFromMarkup =
    typeof segment?.text === "string"
      ? /<img\b[^>]*\bsrc=["']([^"']+)["']/i.exec(segment.text)?.[1]
      : "";
  const imageUrl =
    typeof (segment?.questionImage || segment?.image) === "string" &&
    (segment.questionImage || segment.image).trim()
      ? (segment.questionImage || segment.image).trim()
      : imageFromMarkup?.trim() || "";

  return isValidWheelResultImageUrl(imageUrl) ? imageUrl : "";
}

function hasImagePreviewCoverage(imageCount, optionCount, imageOptions) {
  return (
    imageOptions.length >= 2 &&
    optionCount > 0 &&
    imageCount / optionCount >= 0.4
  );
}

function getMedianLength(labels) {
  if (labels.length === 0) return 0;
  const lengths = labels.map((label) => label.length).sort((a, b) => a - b);
  const middle = Math.floor(lengths.length / 2);
  return lengths.length % 2
    ? lengths[middle]
    : (lengths[middle - 1] + lengths[middle]) / 2;
}

function chooseLongTextPreview(candidates) {
  const preferred = candidates.filter(
    ({ label }) =>
      label.length >= 30 && label.length <= 120 && /\s/.test(label)
  );
  const selected = preferred.slice(0, MAX_LONG_TEXT_PREVIEW_OPTIONS);

  if (selected.length < MAX_LONG_TEXT_PREVIEW_OPTIONS) {
    for (const candidate of candidates) {
      if (selected.includes(candidate)) continue;
      selected.push(candidate);
      if (selected.length === MAX_LONG_TEXT_PREVIEW_OPTIONS) break;
    }
  }

  return selected.map(({ label }) => ({ label }));
}

export function buildWheelFeedPreview({
  previewSegments = [],
  previewImages = [],
  optionCount = 0,
  imageOptionCount = 0,
  wheelType = "basic",
}) {
  const safeOptionCount = Math.max(0, Number(optionCount) || 0);
  const safeImageOptionCount = Math.max(0, Number(imageOptionCount) || 0);
  const imageOptions = previewImages
    .map((segment) => ({
      label: wheelType === "quiz" ? "" : getWheelSegmentLabel(segment),
      imageUrl: getWheelSegmentImage(segment),
    }))
    .filter((option) => option.imageUrl)
    .slice(0, MAX_IMAGE_PREVIEW_OPTIONS);

  if (
    wheelType === "quiz" &&
    hasImagePreviewCoverage(safeImageOptionCount, safeOptionCount, imageOptions)
  ) {
    return {
      optionCount: safeOptionCount,
      imageOptionCount: safeImageOptionCount,
      wheelType: "quiz",
      previewMode: "quizImages",
      previewOptions: imageOptions,
    };
  }

  const candidates = previewSegments
    .map((segment, index) => ({
      label:
        wheelType === "quiz"
          ? getWheelSegmentQuestion(segment)
          : getWheelSegmentLabel(segment),
      index,
    }))
    .filter((option) => option.label);

  if (wheelType === "quiz") {
    const teaser =
      candidates.find(
        ({ label }) =>
          label.length >= 30 && label.length <= 120 && /\s/.test(label)
      ) || candidates[0];

    return {
      optionCount: safeOptionCount,
      imageOptionCount: safeImageOptionCount,
      wheelType: "quiz",
      previewMode: "quizText",
      previewOptions: teaser ? [{ label: teaser.label }] : [],
    };
  }

  if (
    hasImagePreviewCoverage(
      safeImageOptionCount,
      safeOptionCount,
      imageOptions
    )
  ) {
    const hasTextLabels = imageOptions.some((option) => option.label);
    return {
      optionCount: safeOptionCount,
      imageOptionCount: safeImageOptionCount,
      wheelType: "basic",
      previewMode: hasTextLabels ? "mixedImages" : "images",
      previewOptions: imageOptions,
    };
  }

  const labels = candidates.map(({ label }) => label);
  const longTextMode =
    getMedianLength(labels) > 50 ||
    labels.filter((label) => label.length > 60).length >= 2;
  if (longTextMode) {
    return {
      optionCount: safeOptionCount,
      imageOptionCount: safeImageOptionCount,
      wheelType: "basic",
      previewMode: "longText",
      previewOptions: chooseLongTextPreview(candidates),
    };
  }

  const scoreLabel = (label) => {
    if (label.length >= 4 && label.length <= 24) return 0;
    if (label.length >= 2 && label.length <= 35) return 1;
    if (label.length <= 50) return 2;
    return 3;
  };
  const previewOptions = candidates
    .sort((a, b) => scoreLabel(a.label) - scoreLabel(b.label) || a.index - b.index)
    .slice(0, MAX_TEXT_PREVIEW_OPTIONS)
    .sort((a, b) => a.index - b.index)
    .map(({ label }) => ({ label }));

  return {
    optionCount: safeOptionCount,
    imageOptionCount: safeImageOptionCount,
    wheelType: "basic",
    previewMode: "text",
    previewOptions,
  };
}
