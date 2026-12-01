import mongoose from "mongoose";
import { evaluateListQuality } from "../lib/listIndexGate.js";
import { calculateHotScore } from "../lib/hotScore.js";
import { isListDiscoverable } from "../lib/discoverability.js";

const { Schema, models } = mongoose;

const ListItemSchema = new Schema(
  {
    // { _id: false } below suppresses Mongoose's automatic _id; we re-add it
    // explicitly with `auto: true` so each item still gets a unique ObjectId
    // (needed for PATCH /items/[itemId] and DELETE /items/[itemId] lookups)
    // but we fully control the field definition.
    _id: {
      type: Schema.Types.ObjectId,
      auto: true,
    },

    type: {
      type: String,
      enum: ["word", "entity"],
      required: true,
    },

    // WORD ITEM FIELDS
    word: { type: String, trim: true },
    wordData: { type: String }, // CDN URL only — base64 must be uploaded before save

    // ENTITY ITEM FIELDS
    entityType: {
      type: String,
      enum: ["movie", "anime", "game", "character", "wheel", "uwheel"],
    },
    entityId: { type: Schema.Types.Mixed },
    name: { type: String, trim: true },
    slug: { type: String, trim: true },
    image: { type: String },

    // Tracks the user's progress with this entity (binary system).
    // "want"  — saved, not yet consumed
    // "done"  — consumed / completed
    // Wheels don't use status (null is valid).
    // Default "want" keeps all existing documents valid without a migration.
    status: {
      type: String,
      enum: ["want", "in-progress", "done"],  // ← Still accept legacy values for backward compat
      default: "want",
    },

    // Format metadata
    tier: { type: String, trim: true, default: null }, // e.g. "S", "A", "B", "C", "D"
    rank: { type: Number, default: null }, // e.g. 1, 2, 3...

    addedAt: { type: Date, default: Date.now },
  },
  { _id: false } // suppresses auto _id — we define it explicitly above
);


// Optional: validation to enforce required fields per type
ListItemSchema.pre("validate", function (next) {
  if (this.type === "word") {
    if (!this.word) return next(new Error("word is required for word items"));
  }

  if (this.type === "entity") {
    if (!this.entityType || !this.entityId || !this.name || !this.slug) {
      return next(new Error("entityType, entityId, name, slug are required for entity items"));
    }
  }

  next();
});

const ListSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    communityId: { type: Schema.Types.ObjectId, ref: "Community", default: null },
    topicPageId: { type: Schema.Types.ObjectId, ref: "TopicPage", default: null },
    excludedFromCommunityIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "Community" }],
      default: [],
    },
    relatedTopics: {
      type: [
        {
          type: { type: String, enum: ["anime", "movie", "game", "character", "custom"] },
          id: String,
          _id: false,
        },
      ],
      default: [],
    },

    // Final canonical name
    name: { type: String, required: true, trim: true, maxlength: 100 },

    // Allow longer, SEO-friendly descriptions for auto-generated lists.
    // UI inputs remain capped; this supports AI summaries up to ~2,000 chars.
    description: { type: String, default: "", trim: true, maxlength: 1000 },

    tags: {
      type: [String],
      default: [],
      index: true,
      immutable: true,
    },

    items: {
      type: [ListItemSchema],
      default: [],
      validate: {
        validator: function(arr) {
          // System lists (e.g. My Library) have a much higher limit to act as a primary backlog.
          // Custom user lists support up to 200 items to accommodate full anime character casts.
          const limit = this.isSystem ? 2000 : 250;
          return arr.length <= limit;
        },
        message: (props) => `List limit reached. System lists support up to 2000 items, custom lists 200.`,
      },
    },

    // When true, unauthenticated users can read this list via GET /api/unifiedlist/[id].
    isPublic: { type: Boolean, default: true },

    // Soft-delete flag. When true, the list is hidden from all reads except
    // owner recovery/admin queries, and its public URL returns 404.
    isDeleted: { type: Boolean, default: false },

    // LIST FORMAT (Display & Curation Mode)
    // standard — standard collection, grid, or checklist
    // ranked   — numbered items (1, 2, 3...)
    // tiered   — visual S/A/B/C/D tier ranking board
    format: {
      type: String,
      enum: ["standard", "ranked", "tiered"],
      default: "standard",
      index: true,
    },

    // Custom tier configuration (labels, colors, order)
    tierConfig: {
      type: [
        {
          _id: false,
          key: { type: String, required: true },
          label: { type: String, required: true },
          color: { type: String, required: true },
        },
      ],
      default: () => [
        { key: "S", label: "S", color: "#EF4444" },
        { key: "A", label: "A", color: "#F97316" },
        { key: "B", label: "B", color: "#EAB308" },
        { key: "C", label: "C", color: "#10B981" },
        { key: "D", label: "D", color: "#3B82F6" },
      ],
    },

    // SYSTEM FLAGS (Optimization for TopicPages)
    // Helps identify default lists regardless of their display name.
    isSystem: { type: Boolean, default: false },
    systemKey: { type: String, trim: true },

    // Remix/fork lineage: set when this list was created as a copy of another list.
    forkedFrom: {
      listId: { type: Schema.Types.ObjectId, ref: "UnifiedList", default: null },
      userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    },
    forkCount: { type: Number, default: 0, min: 0 },
    diffRatio: { type: Number, default: 0, min: 0, max: 1 },

    commentCount: { type: Number, default: 0, min: 0 }, // denormalized from Comment; kept here for fast feed/page reads
    quoteCount: { type: Number, default: 0, min: 0 },
    likeCount: { type: Number, default: 0, min: 0 }, // denormalized from Reaction; kept here for fast feed/page reads
    shareCount: { type: Number, default: 0, min: 0 },
    lastEngagementAt: { type: Date, default: null },

    // SEO & Unified Routing
    slug: {
      type: String,
      lowercase: true,
      trim: true,
      index: true,
    },
    indexed: { type: Boolean, default: false, index: true },
    isDiscoverable: { type: Boolean, default: false },

    hotScore: {
      type: Number,
      default: () => calculateHotScore({ createdAt: new Date() }),
      index: true,
    },
  },
  { timestamps: true }
);

// Indexes
ListSchema.index({ userId: 1, name: 1 }, { unique: true });
// Enforce unique system keys per user (e.g. only one SYS_SAVED list)
ListSchema.index(
  { userId: 1, systemKey: 1 }, 
  { unique: true, partialFilterExpression: { systemKey: { $exists: true } } }
);

// Powers GET /api/unifiedlist/by-entity — checks whether a user already has
// a given entity saved in any of their lists. Without this, Mongo scans every
// list document for the user to find a matching items.entityId.
// Multikey index: Mongo expands the items array automatically.
ListSchema.index({ userId: 1, "items.entityId": 1 });
ListSchema.index(
  { "items.entityId": 1, isPublic: 1, createdAt: -1 },
  { partialFilterExpression: { isDeleted: false, isSystem: false, isPublic: true } }
);
ListSchema.index({ tags: 1 });
ListSchema.index({ "relatedTopics.type": 1, "relatedTopics.id": 1 });
ListSchema.index(
  { isDiscoverable: 1, hotScore: -1, _id: -1 },
  { partialFilterExpression: { isDeleted: false, isPublic: true } }
);
ListSchema.index(
  { communityId: 1, isDiscoverable: 1, hotScore: -1, _id: -1 },
  { partialFilterExpression: { isDeleted: false, isPublic: true } }
);
ListSchema.index(
  { topicPageId: 1, isDiscoverable: 1, hotScore: -1, _id: -1 },
  { partialFilterExpression: { isDeleted: false, isPublic: true } }
);
ListSchema.index(
  { "items.entityType": 1, "items.entityId": 1, isDiscoverable: 1, hotScore: -1, _id: -1 },
  { partialFilterExpression: { isDeleted: false, isPublic: true } }
);
ListSchema.index(
  { "forkedFrom.listId": 1 },
  { partialFilterExpression: { "forkedFrom.listId": { $type: "objectId" } } }
);

// Partial compound for public list discovery feeds filtered by tag or userId.
ListSchema.index(
  { tags: 1, isPublic: 1, createdAt: -1 },
  { partialFilterExpression: { isDeleted: false, isSystem: false, isPublic: true } }
);
ListSchema.index(
  { isPublic: 1, hotScore: -1, _id: -1 },
  { partialFilterExpression: { isDeleted: false, isSystem: false, isPublic: true } }
);
ListSchema.index(
  { userId: 1, isPublic: 1, createdAt: -1 },
  { partialFilterExpression: { isDeleted: false, isSystem: false } }
);

/**
 * Mongoose Hooks for Tag Count Automation
 * 
 * Logic: A list only counts towards tag discovery if:
 * 1. isSystem: false (don't index auto-generated library lists)
 * 2. isPublic: true
 */
ListSchema.pre("validate", function () {
  this.isDiscoverable = isListDiscoverable(this);
  if (this.communityId != null && this.topicPageId != null) {
    this.invalidate("communityId", "Choose either a Topic Page or a Community, not both.");
  }
  if (this.isNew) this.tags = [];
});

ListSchema.pre("save", async function (next) {
  // 1. Auto-index evaluation: set indexed based on content & engagement quality
  try {
    this.indexed = evaluateListQuality(this);
  } catch (indexGateErr) {
    console.error("Error evaluating list quality in pre-save:", indexGateErr);
  }

  // 2. Track old state for tag counts
  if (!this.isNew) {
    try {
      const oldDoc = await this.constructor
        .findById(this._id)
        .select("tags isPublic isSystem")
        .lean();
      if (oldDoc) {
        this._oldState = {
          tags: oldDoc.tags || [],
          isPublic: oldDoc.isPublic === true,
          isSystem: !!oldDoc.isSystem
        };
      }
    } catch (err) {
      console.error("Error fetching old state in list pre-save:", err);
    }
  }
  next();
});

ListSchema.post("save", async function () {
  try {
    const { updateTagCounts } = await import("../lib/tagUpdateHelper.js");

    const wasLive = this._oldState
      ? !this._oldState.isSystem && this._oldState.isPublic
      : false;
    
    const isLive = !this.isSystem && this.isPublic === true;

    if (!wasLive && isLive) {
      await updateTagCounts(this.tags, 1, "listCount");
    } else if (wasLive && !isLive) {
      await updateTagCounts(this._oldState.tags, -1, "listCount");
    } else if (wasLive && isLive) {
      const oldTags = this._oldState.tags || [];
      const added = this.tags.filter((t) => !oldTags.includes(t));
      const removed = oldTags.filter((t) => !this.tags.includes(t));

      if (added.length > 0) await updateTagCounts(added, 1, "listCount");
      if (removed.length > 0) await updateTagCounts(removed, -1, "listCount");
    }
  } catch (err) {
    console.error("Error in list post-save hook:", err);
  }
});

ListSchema.post("remove", async function () {
  try {
    const isLive = !this.isSystem && this.isPublic === true;
    if (isLive) {
      const { updateTagCounts } = await import("../lib/tagUpdateHelper.js");
      await updateTagCounts(this.tags, -1, "listCount");
    }
  } catch (err) {
    console.error("Error in list post-remove hook:", err);
  }
});

const UnifiedList = models.UnifiedList || mongoose.model("UnifiedList", ListSchema);
export default UnifiedList;
