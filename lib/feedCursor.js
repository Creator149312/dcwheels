import mongoose from "mongoose";

/**
 * Keyset Cursor Type:
 * {
 *   p?: [number, string] | "END",  // [hotScore, _id] for Posts
 *   l?: [number, string] | "END",  // [hotScore, _id] for Lists
 *   w?: [number, string] | "END",  // [hotScore, _id] for Wheels
 *   st?: string                    // Optional stage (e.g. "comm" for topic community cascade)
 * }
 */

export function encodeCursor(obj) {
  if (!obj || typeof obj !== "object") return null;
  return Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
}

export function decodeCursor(raw) {
  if (!raw || typeof raw !== "string") return {};

  // Backward compatibility with legacy pipe-delimited cursors (e.g. "comm|1715000000|_id|2" or "1715000000|_id|0")
  if (raw.includes("|")) {
    const parts = raw.split("|");
    let stage = null;
    let cursorVal;
    let cursorId;

    if (parts[0] === "comm") {
      stage = "comm";
      cursorVal = parts[1];
      cursorId = parts[2];
    } else {
      cursorVal = parts[0];
      cursorId = parts[1];
    }

    if (cursorId && mongoose.Types.ObjectId.isValid(cursorId)) {
      let hotScore = null;
      if (/^\d+$/.test(cursorVal)) {
        hotScore = Number(cursorVal);
      } else {
        const d = new Date(cursorVal);
        if (!Number.isNaN(d.getTime())) {
          hotScore = Math.floor(d.getTime() / 1000);
        }
      }

      if (hotScore != null && Number.isFinite(hotScore)) {
        const clean = {
          p: [hotScore, cursorId],
          l: [hotScore, cursorId],
          w: [hotScore, cursorId],
        };
        if (stage === "comm") clean.st = "comm";
        return clean;
      }
    }
  }

  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object") return {};

    const clean = {};
    for (const key of ["p", "l", "w"]) {
      const val = parsed[key];
      if (val === "END") {
        clean[key] = "END";
      } else if (
        Array.isArray(val) &&
        val.length === 2 &&
        typeof val[0] === "number" &&
        Number.isFinite(val[0]) &&
        typeof val[1] === "string" &&
        mongoose.Types.ObjectId.isValid(val[1])
      ) {
        clean[key] = [val[0], val[1]];
      }
    }
    if (parsed.st === "comm") clean.st = "comm";
    if (parsed.s && typeof parsed.s === "object") {
      clean.s = {};
      for (const key of ["p", "l", "w", "t"]) {
        const token = parsed.s[key];
        if (token === "END" || (typeof token === "string" && token.length > 0)) {
          clean.s[key] = token;
        }
      }
      if (Object.keys(clean.s).length === 0) delete clean.s;
    }
    return clean;
  } catch {
    return {}; // Safe fallback to Page 1 on corrupted or invalid cursor
  }
}

/**
 * Builds an index-bounded keyset filter.
 * Returns null if the bucket is exhausted or below minScore.
 */
export function buildKeysetFilter(cursorVal, minScore = null, useCreatedAt = false) {
  if (cursorVal === "END") return null;

  // Page 1 (no cursor for this bucket)
  if (!cursorVal) {
    if (minScore != null) {
      return useCreatedAt
        ? { createdAt: { $gte: new Date(minScore * 1000) } }
        : { hotScore: { $gte: minScore } };
    }
    return {};
  }

  const [score, id] = cursorVal;
  if (minScore != null && score < minScore) return null;

  const oid = new mongoose.Types.ObjectId(id);

  if (useCreatedAt) {
    const scoreDate = new Date(score * 1000);
    const ltRange = minScore != null
      ? { $lt: scoreDate, $gte: new Date(minScore * 1000) }
      : { $lt: scoreDate };

    return {
      $or: [
        { createdAt: ltRange },
        { createdAt: scoreDate, _id: { $lt: oid } },
      ],
    };
  }

  const ltRange = minScore != null
    ? { $lt: score, $gte: minScore }
    : { $lt: score };

  return {
    $or: [
      { hotScore: ltRange },
      { hotScore: score, _id: { $lt: oid } },
    ],
  };
}

/**
 * Advances keyset cursors strictly to the last item sent per bucket,
 * keeping buckets unchanged if 0 items were sent, and marking "END" when exhausted.
 */
export function calculateNextCursor({
  incomingCursor = {},
  buckets = {}, // { posts: { docs, hasMore }, lists: ..., wheels: ... }
  sentItems = [],
  currentStage = null,
  canCascadeToCommunity = false,
}) {
  const next = {};
  const map = [
    { key: "p", type: "post", bucket: buckets.posts },
    { key: "l", type: "list", bucket: buckets.lists },
    { key: "w", type: "wheel", bucket: buckets.wheels },
  ];

  for (const { key, type, bucket } of map) {
    if (incomingCursor[key] === "END") {
      next[key] = "END";
      continue;
    }

    if (!bucket) {
      // Bucket was not part of this feed query
      next[key] = "END";
      continue;
    }

    const { docs = [], hasMore = false } = bucket;
    const sent = sentItems.filter((item) => (item._docType || item.docType) === type);

    if (sent.length > 0) {
      if (!hasMore && sent.length >= docs.length) {
        next[key] = "END";
      } else {
        const last = sent[sent.length - 1];
        const rawScore = typeof last.hotScore === "number" && !Number.isNaN(last.hotScore)
          ? last.hotScore
          : Math.floor(new Date(last.createdAt || Date.now()).getTime() / 1000);
        next[key] = [rawScore, String(last._id || last.id)];
      }
    } else if (docs.length === 0) {
      next[key] = "END";
    } else if (incomingCursor[key]) {
      // Unsent items from previous fetch remain eligible on next page
      next[key] = incomingCursor[key];
    }
  }

  const allExhausted =
    next.p === "END" && next.l === "END" && next.w === "END";

  if (allExhausted) {
    if (!currentStage && canCascadeToCommunity) {
      // Seamlessly transition Topic Page to Community backfill
      return encodeCursor({ st: "comm" });
    }
    return null; // True EOF
  }

  if (currentStage) {
    next.st = currentStage;
  }

  return encodeCursor(next);
}
