export const MAX_POST_IMAGES = 5;

export function isValidImageUrl(val) {
  if (!val) return true;
  if (typeof val !== "string") return false;
  const trimmed = val.trim();
  if (trimmed.startsWith("data:")) return false;
  return /^https?:\/\/.+/i.test(trimmed) || trimmed.startsWith("/");
}

const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;

export function isValidObjectIdString(val) {
  return typeof val === "string" && OBJECT_ID_REGEX.test(val.trim());
}

export function validatePollOptions(pollOptions) {
  if (!Array.isArray(pollOptions) || pollOptions.length < 2 || pollOptions.length > 6) {
    return "Poll must have 2-6 options";
  }

  const seenTopicPageIds = new Set();

  for (const opt of pollOptions) {
    const text = (typeof opt === "string" ? opt : opt?.text || "").trim();
    if (!text) {
      return "Poll options cannot be empty";
    }
    if (text.length > 65) {
      return "Poll options must be 65 characters or less";
    }
    const image = typeof opt === "string" ? null : opt?.image || null;
    if (image && !isValidImageUrl(image)) {
      return "Poll option image must be a valid URL";
    }
    const rawTopicPageId = typeof opt === "string" ? null : opt?.topicPageId;
    if (rawTopicPageId != null && rawTopicPageId !== "") {
      const normalizedId = String(rawTopicPageId).trim();
      if (!isValidObjectIdString(normalizedId)) {
        return "Poll option topic reference must be a valid ID";
      }
      if (seenTopicPageIds.has(normalizedId)) {
        return "Matchup options must be two different topics";
      }
      seenTopicPageIds.add(normalizedId);
    }
  }

  return null;
}

export function normalizeImageVariants(imageVariants, fallbackImage = null) {
  if (!imageVariants) return null;
  return {
    sm: imageVariants.sm || fallbackImage || null,
    md: imageVariants.md || fallbackImage || null,
    lg: imageVariants.lg || fallbackImage || null,
  };
}

export function validatePostImages(images, legacyImage = null, legacyImageVariants = null) {
  const source = images === undefined
    ? legacyImage
      ? [{ image: legacyImage, imageVariants: legacyImageVariants }]
      : []
    : images;

  if (!Array.isArray(source)) {
    return { error: "Post images must be an array", images: [] };
  }
  if (source.length > MAX_POST_IMAGES) {
    return { error: `Posts can have at most ${MAX_POST_IMAGES} images`, images: [] };
  }

  const normalizedImages = source.map((entry) => {
    const image = typeof entry?.image === "string" ? entry.image.trim() : "";
    return {
      image,
      imageVariants: normalizeImageVariants(entry?.imageVariants, image),
    };
  });

  if (normalizedImages.some(({ image }) => !image || !isValidImageUrl(image))) {
    return { error: "Each post image must be a valid URL", images: [] };
  }
  if (
    normalizedImages.some(({ imageVariants }) =>
      Object.values(imageVariants || {}).some((url) => url && !isValidImageUrl(url))
    )
  ) {
    return { error: "Post image variants must be valid URLs", images: [] };
  }

  return { error: null, images: normalizedImages };
}

export function normalizePostEntities(entities) {
  if (!Array.isArray(entities)) return [];
  return entities
    .filter((e) => e && (e.externalId || e.slug || e.title))
    .slice(0, 3)
    .map((e) => ({
      type: e.type || "",
      externalId: e.externalId ? String(e.externalId) : "",
      slug: e.slug || "",
      title: e.title || "",
      image: e.image || null,
      segmentCount: Number(e.segmentCount) || 0,
    }));
}
