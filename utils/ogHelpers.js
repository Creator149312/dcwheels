const SITE_URL = "https://www.spinpapa.com";

function cleanText(value, maxLen = 140) {
  const normalized = String(value || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return "";
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, Math.max(0, maxLen - 1)).trim()}…`;
}

export function buildOgImageUrl({
  type = "default",
  title = "",
  sub = "",
  author = "",
  badge = "",
  meta = "",
  items = [],
  poll = [],
} = {}) {
  const params = new URLSearchParams();
  params.set("type", type);

  const safeTitle = cleanText(title, 110);
  const safeSub = cleanText(sub, 160);
  const safeAuthor = cleanText(author, 40);
  const safeBadge = cleanText(badge, 32);
  const safeMeta = cleanText(meta, 48);

  if (safeTitle) params.set("title", safeTitle);
  if (safeSub) params.set("sub", safeSub);
  if (safeAuthor) params.set("author", safeAuthor);
  if (safeBadge) params.set("badge", safeBadge);
  if (safeMeta) params.set("meta", safeMeta);

  const safeItems = (Array.isArray(items) ? items : [])
    .map((item) => cleanText(item, 36))
    .filter(Boolean)
    .slice(0, 4);
  if (safeItems.length > 0) {
    params.set("items", safeItems.join("|"));
  }

  const safePoll = (Array.isArray(poll) ? poll : [])
    .map((opt) => cleanText(opt, 36))
    .filter(Boolean)
    .slice(0, 2);
  if (safePoll.length === 2) {
    params.set("poll", safePoll.join("|"));
  }

  return `${SITE_URL}/api/og?${params.toString()}`;
}

export function buildPostShareTitle(post, authorName = "Someone") {
  const pollOptions = Array.isArray(post?.pollOptions)
    ? post.pollOptions
        .map((opt) => cleanText(opt?.text || opt?.label || opt, 32))
        .filter(Boolean)
    : [];

  if (post?.hasPoll && pollOptions.length >= 2) {
    return `${pollOptions[0]} vs ${pollOptions[1]} — Vote on Spinpapa`;
  }

  const raw = cleanText(post?.content || post?.title || "", 72);
  if (raw) {
    return `${raw} — ${authorName}`;
  }

  return `${authorName} on Spinpapa`;
}

export function extractWheelOptionLabels(wheelData) {
  if (!Array.isArray(wheelData)) return [];
  return wheelData
    .map((item) => {
      if (typeof item === "string") return cleanText(item, 32);
      return cleanText(item?.option || item?.text || item?.name || "", 32);
    })
    .filter(Boolean);
}

export function extractListItemLabels(items) {
  if (!Array.isArray(items)) return [];
  return items
    .map((item) =>
      cleanText(
        item?.name || item?.title || item?.word || item?.label || "",
        36
      )
    )
    .filter(Boolean);
}
