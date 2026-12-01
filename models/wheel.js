import mongoose from "mongoose";
import { evaluateWheelQuality } from "../lib/wheelIndexGate.js";
import { calculateHotScore } from "../lib/hotScore.js";
import { isWheelDiscoverable } from "../lib/discoverability.js";
const { Schema, models } = mongoose;

/**
 * title       : used to display title at the tab of browser and heading in page
 * description : short description of the wheel (<= 500 characters)
 * data        : array of segment objects (words, images, or quiz questions)
 * userId      : ObjectId ref to User model
 * wheelData   : wheel display settings (theme, spin duration, max options, etc.)
 * authorHandle: handle/username of the author
 * authorName  : display name of the author
 */

const wheelSchema = new Schema(
  {
    title: {
      type: String,
      required: true,
      maxlength: [100, "Title cannot exceed 100 characters"],
    },
    description: {
      type: String,
      required: true,
      maxlength: [500, "Description cannot exceed 500 characters"],
    },
    data: {
      type: [Object],
      default: [],
      required: true,
      validate: {
        validator: function (v) {
          return v.length <= 1000;
        },
        message: "A wheel cannot have more than 1000 segments to ensure performance.",
      },
    }, // Array of wordDataObjects
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      index: true,
      required: true,
    },
    communityId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Community',
      default: null,
    },
    topicPageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TopicPage",
      default: null,
    },
    excludedFromCommunityIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Community" }],
      default: [],
    },
    authorHandle: {
      type: String,
      index: true,
      lowercase: true,
    },
    authorName: {
      type: String,
      index: true,
    },
    authorProfileImage: {
      type: String,
      default: null,
    },
    // SEO & Unified Routing:
    // - Admin wheels: clean SEO slug (e.g. "yes-or-no-wheel")
    // - User wheels: immutable compound slug (e.g. "dinner-ideas-660e1234567890abcdef1234")
    // Using index: true (non-unique) matching UnifiedList to prevent duplicate key errors
    slug: {
      type: String,
      lowercase: true,
      trim: true,
      index: true,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    wheelData: {
      type: Object,
      default: {},
      validate: {
        validator: function (v) {
          if (!v || typeof v !== "object") return true;
          if (v.maxNumberOfOptions !== undefined && v.maxNumberOfOptions !== null) {
            const num = Number(v.maxNumberOfOptions);
            return !isNaN(num) && num >= 1 && num <= 1000;
          }
          return true;
        },
        message: "maxNumberOfOptions must be an integer between 1 and 1000.",
      },
    },
    // Tags are lowercased + trimmed on save so that:
    //   1) equal-match queries can fully use the `tags: 1` index
    //      (case-insensitive regex can't).
    //   2) there's one canonical form per tag, preventing "Anime" vs "anime"
    //      from fragmenting results on /tags/[tagId].
    // NOTE: existing pre-normalisation data should be backfilled with:
    //   db.wheels.updateMany({}, [{ $set: { tags: { $map: { input: "$tags",
    //     as: "t", in: { $toLower: "$$t" } } } } }])
    tags: {
      type: [String],
      default: [],
      immutable: true,
    },
    //new field Added Related To
    //
    // Many-to-many association between a wheel and the TopicPages it is
    // "about". A "GTA or Need for Speed Picker" wheel has two entries
    // here — one per game. This replaces the earlier single-parent
    // `relatedTo` field; see scripts/migrate-relatedTo-to-relatedTopics.mjs
    // for the one-shot backfill that converted existing documents.
    //
    // Entries:
    //   { type: "game" | "anime" | "movie" | "character" | "custom",
    //     id:   external API id (string) or TopicPage _id (string) }
    //
    // `_id: false` keeps each sub-doc id-free — we never query individual
    // array elements by their own _id, only by {type, id}.
        relatedTopics: {
      type: [
        {
          type: {
            type: String,
            enum: ["anime", "movie", "game", "character", "custom"],
          },
          id: String,
          _id: false,
        },
      ],
      default: [],
    }, //end of relatedTopics

    editorData: {
      type: Object,
      default: {
        advOptions: false,
      },
    },
    wheelPreview: { type: String, default: null },
    // Whether this user-created wheel is visible in the public /explore gallery.
    // Defaults to false so existing wheels stay private until the owner opts in.
    // Admin-seeded wheels (createdBy = "admin") are surfaced separately via
    // the Page collection — this flag is for /uwheels user content only.
    isPublic: { type: Boolean, default: true },

    // Soft-delete: hidden from public feeds and direct hits. Preserved for audits.
    isDeleted: { type: Boolean, default: false, index: true },

    // "basic" = standard word/label wheel; "quiz" = MCQ quiz wheel where each
    // segment carries a question, options[], and correctIndex.
    // Stored explicitly so admin queries (Wheel.find({ type:"quiz" })) work.
    wheelType: { type: String, enum: ["basic", "quiz"], default: "basic" },
    // viewCount intentionally omitted — view tracking lives in WheelAnalytics.view_count
    // (bot-filtered, no auth required — a more accurate signal than auth-only visit logs)
    likeCount: { type: Number, default: 0 }, // denormalized from Reaction; kept here for fast index-based sorting
    commentCount: { type: Number, default: 0, min: 0 }, // denormalized from Comment; kept here for fast feed/page reads
    quoteCount: { type: Number, default: 0, min: 0 },
    shareCount: { type: Number, default: 0, min: 0 },
    // SEO & Content fields from legacy Page model
    content: [{ type: Object, default: {} }],
    indexed: { type: Boolean, default: false },
    isDiscoverable: { type: Boolean, default: false },

    lastEngagementAt: { type: Date, default: null },
    hotScore: {
      type: Number,
      default: () => calculateHotScore({ createdAt: new Date() }),
      index: true,
    },

    // Remix / Fork Tracking (Canonical Fork Filter):
    // If a user clicks "Remix Wheel", we link back to the parent wheel.
    // diffRatio records how much the remix modified the original slices (0.0 to 1.0).
    forkedFrom: {
      wheelId: { type: Schema.Types.ObjectId, ref: 'Wheel', default: null },
      authorHandle: { type: String, default: null },
    },
    diffRatio: { type: Number, default: 0, min: 0, max: 1 },
  },
  {
    timestamps: true,
  }
);

wheelSchema.index({ title: 1, userId: 1 }, { unique: true }); // Checked per user via userId B-tree index

// New indexes for performance improvements 
wheelSchema.index({ tags: 1 }); // speeds up $match on tags 

// NEW: Optimized userId compound index for profile/dashboard queries
wheelSchema.index({ userId: 1, createdAt: -1 });

// NEW: Compound for public profile gallery (userId + isPublic + like sorting)
wheelSchema.index({ userId: 1, isPublic: 1, likeCount: -1 });

// Multikey index on the topic associations. Serves TopicPage → related
wheelSchema.index({ "relatedTopics.type": 1, "relatedTopics.id": 1 });

// Powers the community gallery query: public user wheels sorted by likes/recency.
wheelSchema.index({ isPublic: 1, likeCount: -1, createdAt: -1 });

// SEO & Unified Routing: lookup by slug is the primary path for indexed content.
wheelSchema.index({ slug: 1 }, { sparse: true });

// SCALING: Compound indexes for high-traffic filtering & sorting
wheelSchema.index({ userId: 1, isPublic: 1, createdAt: -1 });
wheelSchema.index({ tags: 1, isPublic: 1, likeCount: -1 });

wheelSchema.index(
  { isDiscoverable: 1, hotScore: -1, _id: -1 },
  { partialFilterExpression: { isDeleted: false, isPublic: true } }
);
wheelSchema.index(
  { communityId: 1, isDiscoverable: 1, hotScore: -1, _id: -1 },
  { partialFilterExpression: { isDeleted: false, isPublic: true } }
);
wheelSchema.index(
  { topicPageId: 1, isDiscoverable: 1, hotScore: -1, _id: -1 },
  { partialFilterExpression: { isDeleted: false, isPublic: true } }
);

// Partial compound for chronological tag/topic feeds (used by the universal feed).
// Sortable from the index; skips deleted/private wheels at the index level.
// Note: this is intentionally partial ({ isDeleted: false, isPublic: true })
// so it is smaller and faster than the full compound above.
wheelSchema.index(
  { tags: 1, isPublic: 1, createdAt: -1 },
  { partialFilterExpression: { isDeleted: false, isPublic: true } }
);

wheelSchema.index(
  { isPublic: 1, hotScore: -1, _id: -1 },
  { partialFilterExpression: { isDeleted: false, isPublic: true } }
);

/**
 * Mongoose Hooks for Tag Count Automation
 * 
 * Logic: A wheel only counts towards tag discovery if:
 * 1. isPublic: true
 * 2. isDeleted: false
 */
wheelSchema.pre("validate", function () {
  this.isDiscoverable = isWheelDiscoverable(this);
  if (this.communityId != null && this.topicPageId != null) {
    this.invalidate("communityId", "Choose either a Topic Page or a Community, not both.");
  }
  if (this.isNew) this.tags = [];
});

wheelSchema.pre("save", async function (next) {
  // 1. Auto-index evaluation: set indexed based on content & engagement quality
  try {
    if (!this.isVerified) {
      this.indexed = evaluateWheelQuality(this);
    }
  } catch (indexGateErr) {
    console.error("Error evaluating wheel quality in pre-save:", indexGateErr);
  }

  // 2. Track old state for tag counts
  if (!this.isNew) {
    try {
      const oldDoc = await this.constructor
        .findById(this._id)
        .select("tags isPublic isDeleted")
        .lean();
      if (oldDoc) {
        this._oldState = {
          tags: oldDoc.tags || [],
          isPublic: oldDoc.isPublic !== false,
          isDeleted: !!oldDoc.isDeleted,
        };
      }
    } catch (err) {
      console.error("Error fetching old state in wheel pre-save:", err);
    }
  }
  next();
});

wheelSchema.post("save", async function () {
  try {
    const { updateTagCounts } = await import("../lib/tagUpdateHelper");

    const wasLive = this._oldState
      ? this._oldState.isPublic && !this._oldState.isDeleted
      : false;
    const isLive = this.isPublic && !this.isDeleted;

    if (!wasLive && isLive) {
      // Just became live (newly created OR toggled from private/deleted)
      await updateTagCounts(this.tags, 1, "wheelCount");
    } else if (wasLive && !isLive) {
      // Just hidden or deleted
      await updateTagCounts(this._oldState.tags, -1, "wheelCount");
    } else if (wasLive && isLive) {
      // Stayed live, but tags might have changed
      const oldTags = this._oldState.tags || [];
      const added = this.tags.filter((t) => !oldTags.includes(t));
      const removed = oldTags.filter((t) => !this.tags.includes(t));

      if (added.length > 0) await updateTagCounts(added, 1, "wheelCount");
      if (removed.length > 0) await updateTagCounts(removed, -1, "wheelCount");
    }
  } catch (err) {
    console.error("Error in wheel post-save hook:", err);
  }
});

// Handle physical deletion
wheelSchema.post("remove", async function () {
  try {
    const isLive = this.isPublic && !this.isDeleted;
    if (isLive) {
      const { updateTagCounts } = await import("../lib/tagUpdateHelper");
      await updateTagCounts(this.tags, -1, "wheelCount");
    }
  } catch (err) {
    console.error("Error in wheel post-remove hook:", err);
  }
});

const Wheel = models.Wheel || mongoose.model("Wheel", wheelSchema);

export default Wheel;
