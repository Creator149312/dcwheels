import mongoose from "mongoose";
import { calculateHotScore } from "../lib/hotScore.js";
import { isPostDiscoverable } from "../lib/discoverability.js";
const { Schema, models } = mongoose;

/**
 * Post — unified model for community discussion.
 *
 * Handles both:
 * 1. Ask/Questions: "Should I watch Demon Slayer?"
 * 2. Posts/Shares: "Just finished Demon Slayer, amazing!"
 *
 * Both can optionally have a poll attached.
 */

const pollOptionSchema = new Schema({
  _id: { type: Schema.Types.ObjectId, auto: true },
  text: {
    type: String,
    required: true,
    maxlength: 65,
  },
  image: {
    type: String,
    default: null,
  },
  // Poll option image variants: sm=240px, md=480px. Legacy fallback to `image`.
  imageVariants: {
    sm: { type: String, default: null },
    md: { type: String, default: null },
  },

  // Denormalized vote tally for this option. Updated atomically by the vote API.
  voteCount: {
    type: Number,
    default: 0,
    min: 0,
  },
});

const postImageSchema = new Schema(
  {
    image: { type: String, required: true },
    imageVariants: {
      sm: { type: String, default: null },
      md: { type: String, default: null },
      lg: { type: String, default: null },
    },
  },
  { _id: false }
);

const postSchema = new Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    communityId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Community",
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
    
    // Denormalized author info for high-performance feed fetching
    authorName: {
      type: String,
      index: true,
    },
    authorHandle: {
      type: String,
      index: true,
      lowercase: true,
    },
    authorImage: {
      type: String,
      default: null,
    },
    
    // Main content (600 chars max, similar to Threads/Twitter)
    content: {
      type: String,
      required: true,
      maxlength: 600,
    },

    // UI hint for feeds to apply "See More" logic
    hasTruncation: {
      type: Boolean,
      default: false,
    },
    
    // Optional image/media
    // Legacy posts only store `image`. New posts store `imageVariants` and keep
    // `image` pointing to the largest variant for backward compatibility.
    image: {
      type: String,
      default: null,
    },

    imageVariants: {
      sm: { type: String, default: null }, // 480px
      md: { type: String, default: null }, // 780px
      lg: { type: String, default: null }, // 1080px
    },
    images: {
      type: [postImageSchema],
      default: [],
    },
    
    // Link to content (anime, movie, game, wheel)
    contentRef: {
      type: {
        type: String,
        enum: ["anime", "movie", "game", "wheel", "character", "list", ""],
      },
      externalId: String,  // e.g. "21" (AniList ID)
      slug: String,        // e.g. "1291608-dhurandhar" — full URL slug
      title: String,       // Cached title
      image: String,       // Cached cover image
      segmentCount: {      // Wheel-only: number of segments for preview cards
        type: Number,
        default: 0,
      },
    },

    // Multi-entity anchor array (e.g. cross-fandom debates / VS polls, max 3)
    entities: {
      type: [
        {
          type: {
            type: String,
            enum: ["anime", "movie", "game", "wheel", "character", "list", ""],
          },
          externalId: String,
          slug: String,
          title: String,
          image: String,
          segmentCount: {
            type: Number,
            default: 0,
          },
          _id: false,
        },
      ],
      default: [],
      validate: [
        (v) => !v || v.length <= 3,
        "A post can reference at most 3 topics",
      ],
    },
    
    // OpenGraph Link Preview metadata
    ogMeta: {
      url: String,
      title: String,
      description: String,
      image: String,
      siteName: String,
    },

    // Quote-Remix reference (Threads-style embedded parent post snapshot)
    quotedPost: {
      type: {
        postId: { type: mongoose.Schema.Types.ObjectId, ref: "Post", default: null },
        slug: { type: String, default: null },
        authorName: { type: String, default: null },
        authorHandle: { type: String, default: null },
        content: { type: String, default: null },
        image: { type: String, default: null },
        hasPoll: { type: Boolean, default: false },
        createdAt: { type: Date, default: null },
        _id: false,
      },
      default: null,
    },
    quotedContent: {
      type: {
        contentType: { type: String, enum: ["list", "wheel"], required: true },
        contentId: { type: mongoose.Schema.Types.ObjectId, required: true },
        slug: { type: String, default: null },
        title: { type: String, default: null },
        authorName: { type: String, default: null },
        authorHandle: { type: String, default: null },
        description: { type: String, default: null },
        image: { type: String, default: null },
        createdAt: { type: Date, default: null },
        _id: false,
      },
      default: null,
    },

    sourceUrl: { type: String, default: null },
    sourceKey: { type: String, default: null },
    automationKey: { type: String, default: null },
    expiresAt: { type: Date, default: null },
    
    // Optional poll
    hasPoll: {
      type: Boolean,
      default: false,
    },
    
    pollOptions: {
      type: [pollOptionSchema],
      default: [],
      validate: [
        (v) => v.length === 0 || (v.length >= 2 && v.length <= 6),
        "Poll must have 2-6 options if enabled",
      ],
    },
    
    // Tags for filtering
    tags: {
      type: [String],
      default: [],
      immutable: true,
    },
    
    // Engagement metrics
    likeCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    
    commentCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    quoteCount: { type: Number, default: 0, min: 0 },
    shareCount: { type: Number, default: 0, min: 0 },
    
    // Visibility
    isPublic: {
      type: Boolean,
      default: true,
    },

    // Soft-delete: author deleted the post. Hidden everywhere but preserved
    // for audit/moderation purposes (same pattern as Reddit/Facebook).
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },

    // Moderation: set true if the author is shadow-banned or the post was
    // auto-flagged. Hidden from the public feed but the author can't tell.
    shadowBanned: {
      type: Boolean,
      default: false,
      index: true,
    },

    // Running tally of community reports against this post.
    reportCount: {
      type: Number,
      default: 0,
      min: 0,
    },

    // SEO & Unified Routing
    slug: {
      type: String,
      lowercase: true,
      trim: true,
      index: true,
    },
    indexed: { type: Boolean, default: false },
    isDiscoverable: { type: Boolean, default: false },

    lastEngagementAt: { type: Date, default: null },
    hotScore: {
      type: Number,
      default: () => calculateHotScore({ createdAt: new Date() }),
      index: true,
    },
  },
  { timestamps: true }
);

function excludeExpiredPosts() {
  if (this.getOptions().includeExpired) return;
  this.and([
    {
      $or: [
        { expiresAt: null },
        { expiresAt: { $gt: new Date() } },
      ],
    },
  ]);
}

postSchema.pre(["find", "findOne", "findOneAndUpdate", "countDocuments"], excludeExpiredPosts);

/**
 * Automate truncation flag: 180 chars is the threshold for the "See More" UI.
 */
postSchema.pre("save", function (next) {
  if (this.content && this.content.length > 180) {
    this.hasTruncation = true;
  } else {
    this.hasTruncation = false;
  }

  // Generate SEO-friendly slug from content
  if (this.content) {
    this.slug = this.content
      .toLowerCase()
      .trim()
      .replace(/\s+/g, "-")
      .replace(/[^a-z0-9-]/g, "")
      .replace(/^-+|-+$/g, "")
      .slice(0, 100);
  }

  if (this.isNew && !this.hotScore) {
    const ts = this.createdAt ? new Date(this.createdAt).getTime() : Date.now();
    this.hotScore = calculateHotScore({ createdAt: ts });
  }

  next();
});

// Indexes for common queries
postSchema.index({ userId: 1, createdAt: -1 });
postSchema.index(
  { automationKey: 1 },
  {
    unique: true,
    partialFilterExpression: { automationKey: { $type: "string" } },
  }
);

postSchema.pre("validate", function () {
  this.isDiscoverable = isPostDiscoverable(this);
  if (this.communityId != null && this.topicPageId != null) {
    this.invalidate("communityId", "Choose either a Topic Page or a Community, not both.");
  }
  if (this.isNew) this.tags = [];
});

// PARTIAL INDEXES (Top-tier optimization used by X/Threads): 
// These indexes only include "live" public content. They are smaller, faster, 
// and skip all deleted/shadow-banned content at the database level.
postSchema.index(
  { isPublic: 1, createdAt: -1 },
  { partialFilterExpression: { isDeleted: false, shadowBanned: false, isPublic: true } }
);

postSchema.index(
  { isPublic: 1, hotScore: -1, _id: -1 },
  { partialFilterExpression: { isDeleted: false, shadowBanned: false, isPublic: true } }
);

postSchema.index(
  { "contentRef.externalId": 1, "contentRef.type": 1, createdAt: -1 },
  { partialFilterExpression: { isDeleted: false, shadowBanned: false, isPublic: true } }
);

postSchema.index(
  { "entities.externalId": 1, "entities.type": 1, createdAt: -1 },
  { partialFilterExpression: { isDeleted: false, shadowBanned: false, isPublic: true } }
);

postSchema.index(
  { tags: 1, createdAt: -1 },
  { partialFilterExpression: { isDeleted: false, shadowBanned: false, isPublic: true } }
);

// Compound for public user/profile feeds that filter by userId + isPublic + sort by recency.
postSchema.index(
  { userId: 1, isPublic: 1, createdAt: -1 },
  { partialFilterExpression: { isDeleted: false, shadowBanned: false } }
);

postSchema.index(
  { isDiscoverable: 1, hotScore: -1, _id: -1 },
  { partialFilterExpression: { isDeleted: false, shadowBanned: false, isPublic: true } }
);
postSchema.index(
  { communityId: 1, isDiscoverable: 1, hotScore: -1, _id: -1 },
  { partialFilterExpression: { isDeleted: false, shadowBanned: false, isPublic: true } }
);
postSchema.index(
  { topicPageId: 1, isDiscoverable: 1, hotScore: -1, _id: -1 },
  { partialFilterExpression: { isDeleted: false, shadowBanned: false, isPublic: true } }
);

/**
 * Mongoose Hooks for Tag Count Automation
 * 
 * Logic: A post only counts towards tag discovery if:
 * 1. isPublic: true
 * 2. isDeleted: false
 * 3. shadowBanned: false
 */
postSchema.pre("save", async function (next) {
  if (!this.isNew) {
    try {
      const oldDoc = await this.constructor
        .findById(this._id)
        .select("tags isPublic isDeleted shadowBanned")
        .lean();
      if (oldDoc) {
        this._oldState = {
          tags: oldDoc.tags || [],
          isPublic: oldDoc.isPublic !== false,
          isDeleted: !!oldDoc.isDeleted,
          shadowBanned: !!oldDoc.shadowBanned,
        };
      }
    } catch (err) {
      console.error("Error fetching old state in post pre-save:", err);
    }
  }
  next();
});

postSchema.post("save", function () {
  const wasLive = this._oldState
    ? this._oldState.isPublic &&
      !this._oldState.isDeleted &&
      !this._oldState.shadowBanned
    : false;
  const isLive = this.isPublic && !this.isDeleted && !this.shadowBanned;

  const currentTags = this.tags || [];
  const oldTags = this._oldState?.tags || [];

  if (!(!wasLive && isLive) && !(wasLive && !isLive) && !(wasLive && isLive)) {
    return;
  }

  import("../lib/tagUpdateHelper.js")
    .then(({ updateTagCounts }) => {
      if (!wasLive && isLive) {
        return updateTagCounts(currentTags, 1, "askCount");
      }
      if (wasLive && !isLive) {
        return updateTagCounts(oldTags, -1, "askCount");
      }
      const added = currentTags.filter((t) => !oldTags.includes(t));
      const removed = oldTags.filter((t) => !currentTags.includes(t));
      return Promise.all([
        added.length > 0 ? updateTagCounts(added, 1, "askCount") : null,
        removed.length > 0 ? updateTagCounts(removed, -1, "askCount") : null,
      ]);
    })
    .catch((err) => {
      console.error("Error in post post-save hook:", err);
    });
});

postSchema.post("remove", async function () {
  try {
    const isLive = this.isPublic && !this.isDeleted && !this.shadowBanned;
    if (isLive) {
      const { updateTagCounts } = await import("../lib/tagUpdateHelper.js");
      await updateTagCounts(this.tags, -1, "askCount");
    }
  } catch (err) {
    console.error("Error in post post-remove hook:", err);
  }
});

const Post = models.Post || mongoose.model("Post", postSchema);

export default Post;
