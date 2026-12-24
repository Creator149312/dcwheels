/**
 * Epoch-based logarithmic HotScore shared by feed writers and backfills.
 *
 * hotScore = effectiveTimeSeconds
 *          + round(log10(weightedEngagement + 1) * 21 days)
 *
 * Keeping scores in epoch seconds preserves the existing feed index and cursor format.
 */
import WheelAnalytics from "../models/wheelAnalytics.js";

const DECAY_WINDOW_SECONDS = 1814400; // 21 days
const REFRESH_RETRIES = 3;
const SNAPSHOT_FIELDS = [
  "createdAt",
  "updatedAt",
  "lastEngagementAt",
  "likeCount",
  "commentCount",
  "pollOptions",
  "forkCount",
];

function isWheelModel(Model) {
  return String(Model?.modelName || "").toLowerCase() === "wheel";
}

function toEpochSeconds(value, fallbackMs = Date.now()) {
  const dateMs =
    value instanceof Date
      ? value.getTime()
      : typeof value === "number"
      ? value
      : new Date(value ?? fallbackMs).getTime();

  return Math.floor((Number.isFinite(dateMs) ? dateMs : fallbackMs) / 1000);
}

function safeCount(value) {
  const count = Number(value);
  return Number.isFinite(count) ? Math.max(0, count) : 0;
}

/**
 * Calculate a HotScore from normalized engagement counts.
 * List remixes are supplied as `listRemixes`; wheel spins as `spins`.
 */
export function calculateHotScore({
  likes = 0,
  pollVotes = 0,
  comments = 0,
  listRemixes = 0,
  spins = 0,
  createdAt = Date.now(),
  lastEngagementAt = null,
} = {}) {
  const createdSec = toEpochSeconds(createdAt);
  const activeSec = lastEngagementAt
    ? toEpochSeconds(lastEngagementAt, createdSec * 1000)
    : createdSec;
  const activityBumpSec = Math.round(Math.max(0, activeSec - createdSec) * 0.3);

  const weightedEngagement =
    safeCount(likes) +
    safeCount(pollVotes) * 1.5 +
    safeCount(spins) * 0.75 +
    safeCount(comments) * 4 +
    safeCount(listRemixes) * 8;
  const engagementBoostSec = Math.round(
    Math.log10(weightedEngagement + 1) * DECAY_WINDOW_SECONDS
  );

  return createdSec + activityBumpSec + engagementBoostSec;
}

export function sumPollVotes(pollOptions) {
  if (!Array.isArray(pollOptions) || pollOptions.length === 0) return 0;
  return pollOptions.reduce((sum, option) => sum + safeCount(option?.voteCount), 0);
}

function createSnapshotFilter(doc) {
  const filter = { _id: doc._id };
  for (const field of SNAPSHOT_FIELDS) {
    filter[field] = doc[field] === undefined ? { $exists: false } : doc[field];
  }
  return filter;
}

/**
 * Recompute and persist HotScore, retrying if engagement changes during the read.
 */
export async function refreshEntityHotScore(Model, entityId, options = {}) {
  if (!Model || !entityId) return null;

  try {
    let spins = options.spins;
    if (isWheelModel(Model) && spins === undefined) {
      const analytics = await WheelAnalytics.findOne({ wheel: entityId })
        .select("spin_count")
        .lean();
      spins = analytics?.spin_count || 0;
    }

    for (let attempt = 0; attempt < REFRESH_RETRIES; attempt += 1) {
      const doc = await Model.findById(entityId)
        .select(SNAPSHOT_FIELDS.join(" "))
        .lean();
      if (!doc) return null;

      const newHotScore = calculateHotScore({
        createdAt: doc.createdAt,
        lastEngagementAt: doc.lastEngagementAt,
        likes: doc.likeCount,
        pollVotes: sumPollVotes(doc.pollOptions),
        comments: doc.commentCount,
        listRemixes: doc.forkCount,
        spins: spins || 0,
      });

      const result = await Model.updateOne(
        createSnapshotFilter(doc),
        { $set: { hotScore: newHotScore } }
      );
      if (result.matchedCount > 0) return newHotScore;
    }

    throw new Error(`HotScore changed concurrently for entity ${entityId}`);
  } catch (err) {
    console.error("[refreshEntityHotScore] failed:", err?.message);
    return null;
  }
}
