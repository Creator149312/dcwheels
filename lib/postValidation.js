export function isValidImageUrl(val) {
  if (!val) return true;
  if (typeof val !== "string") return false;
  const trimmed = val.trim();
  if (trimmed.startsWith("data:")) return false;
  return /^https?:\/\/.+/i.test(trimmed) || trimmed.startsWith("/");
}

export function validatePollOptions(pollOptions) {
  if (!Array.isArray(pollOptions) || pollOptions.length < 2 || pollOptions.length > 6) {
    return "Poll must have 2-6 options";
  }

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
