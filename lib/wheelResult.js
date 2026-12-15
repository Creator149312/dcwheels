const MAX_RESULT_LENGTH = 240;
const MAX_WHEEL_TITLE_LENGTH = 100;
const MAX_SLICE_COUNT = 1000;
const MAX_RESULT_IMAGE_URL_LENGTH = 2048;
const COLOR_PATTERN = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;
export const IMAGE_ONLY_RESULT_LABEL = "Image result";

function stripMarkup(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export function isValidWheelResultImageUrl(value) {
  if (
    typeof value !== "string" ||
    !value ||
    value.length > MAX_RESULT_IMAGE_URL_LENGTH
  ) {
    return false;
  }

  if (value.startsWith("/") && !value.startsWith("//")) return true;

  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function normalizeWheelResult(value, contentRef) {
  if (value == null) return { error: null, value: null };
  if (typeof value !== "object" || Array.isArray(value)) {
    return { error: "Wheel result must be an object.", value: null };
  }

  const rawResultLabel = stripMarkup(value.resultLabel);
  let resultImageUrl = null;
  if (value.resultImageUrl != null) {
    if (typeof value.resultImageUrl !== "string") {
      return { error: "Wheel result image URL must be a string.", value: null };
    }
    const candidateImageUrl = value.resultImageUrl.trim();
    if (candidateImageUrl) {
      if (!isValidWheelResultImageUrl(candidateImageUrl)) {
        return { error: "Wheel result image URL must be a valid HTTP(S) or local URL.", value: null };
      }
      resultImageUrl = candidateImageUrl;
    }
  }

  if (!rawResultLabel && !resultImageUrl) {
    return { error: "A wheel result must include a label or image.", value: null };
  }
  if (rawResultLabel.length > MAX_RESULT_LENGTH) {
    return { error: `Wheel result must be ${MAX_RESULT_LENGTH} characters or less.`, value: null };
  }
  const resultLabel = rawResultLabel || IMAGE_ONLY_RESULT_LABEL;

  const sliceColor = value.sliceColor == null ? null : String(value.sliceColor).trim();
  if (sliceColor && !COLOR_PATTERN.test(sliceColor)) {
    return { error: "Wheel result color must be a valid hex color.", value: null };
  }

  let sliceCount = null;
  if (value.sliceCount != null) {
    sliceCount = Number(value.sliceCount);
    if (!Number.isInteger(sliceCount) || sliceCount < 1 || sliceCount > MAX_SLICE_COUNT) {
      return { error: `Wheel slice count must be between 1 and ${MAX_SLICE_COUNT}.`, value: null };
    }
  }

  const hasWheelReference =
    contentRef?.type === "wheel" &&
    Boolean(String(contentRef.externalId || contentRef.id || contentRef.slug || "").trim());
  const wheelTitle = stripMarkup(value.wheelTitle);
  if (wheelTitle.length > MAX_WHEEL_TITLE_LENGTH) {
    return { error: `Wheel title must be ${MAX_WHEEL_TITLE_LENGTH} characters or less.`, value: null };
  }
  if (!hasWheelReference && !wheelTitle) {
    return { error: "A wheel result must include its source wheel or wheel title.", value: null };
  }

  return {
    error: null,
    value: {
      resultLabel,
      resultImageUrl,
      sliceColor: sliceColor || null,
      sliceCount,
      ...(!hasWheelReference ? { wheelTitle } : {}),
    },
  };
}
