import { validateContentSafety } from "./contentSafety.js";

/**
 * URL-safe slug generation.
 *
 * Centralized here so wheels, pages, lists, and tags all use the same rules.
 */
export function slugify(input) {
  if (typeof input !== "string") return "";
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/(^-|-$)/g, "");
}

/**
 * Tag normalizer — converts camelCase, PascalCase, or hashtagged phrases
 * (e.g. "#LoveIsWhatILike", "SuperMarioBros", "horror_movies")
 * into canonical lowercase kebab-case (e.g. "love-is-what-i-like", "super-mario-bros", "horror-movies").
 */
export function normalizeTag(input) {
  if (typeof input !== "string") return "";

  return input
    .trim()
    .replace(/^#+/, "") // strip leading hashtags
    // Split camelCase and PascalCase boundaries: "LoveIsWhatILike" -> "Love Is What I Like"
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .replace(/[\s_]+/g, "-") // spaces & underscores -> hyphens
    .replace(/[^a-z0-9-]/g, "") // strip punctuation & non-URL chars
    .replace(/-+/g, "-") // collapse repeated hyphens
    .replace(/(^-|-$)/g, ""); // trim leading/trailing hyphens
}

const TOPIC_URL_PATTERN = /(https?:\/\/|www\.|\.(com|net|org|io|co|xyz|gg|tv|me|app|dev)\b|\/)/i;
const TOPIC_ALLOWED_CHARS = /^[a-zA-Z0-9\s'-]+$/;
const TOPIC_REPEATED_CHAR = /(.)\1{4,}/;

/**
 * Threads-style custom topic tag validator & sanitizer (shared client + server).
 * Enforces 2-35 chars, letters/numbers/spaces/hyphens only, no URLs or gibberish,
 * and runs through Tier 1 content safety (blocks adult/porn/scam/obfuscated terms).
 */
export function validateCustomTopicTag(raw) {
  if (typeof raw !== "string") {
    return { valid: false, error: "Topic must be text." };
  }

  const cleaned = raw.trim().replace(/^#+/, "").replace(/\s+/g, " ");
  if (cleaned.length < 2) {
    return { valid: false, error: "Topic must be at least 2 characters." };
  }
  if (cleaned.length > 35) {
    return { valid: false, error: "Topic must be 35 characters or less." };
  }
  if (TOPIC_URL_PATTERN.test(cleaned)) {
    return { valid: false, error: "Links are not allowed in topics." };
  }
  if (!TOPIC_ALLOWED_CHARS.test(cleaned)) {
    return { valid: false, error: "Use letters, numbers, and spaces only." };
  }

  const slug = normalizeTag(cleaned);
  if (!slug || slug.length < 2 || slug.length > 35) {
    return { valid: false, error: "Please enter a valid topic name." };
  }
  if (/^\d+$/.test(slug)) {
    return { valid: false, error: "Topic cannot be numbers only." };
  }
  if (TOPIC_REPEATED_CHAR.test(slug.replace(/-/g, ""))) {
    return { valid: false, error: "Please enter a real topic name." };
  }

  const safety = validateContentSafety([cleaned, slug.replace(/-/g, " ")]);
  if (!safety.isSafe) {
    return { valid: false, error: "This topic is not allowed." };
  }

  return {
    valid: true,
    slug,
    label: formatTopicTagLabel(slug),
  };
}

/**
 * Formats a normalized tag slug (e.g. "career-advice") into a clean display label ("Career Advice").
 */
export function formatTopicTagLabel(slug) {
  if (!slug || typeof slug !== "string") return "";
  return slug
    .replace(/^#+/, "")
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

