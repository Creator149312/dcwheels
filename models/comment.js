import mongoose, { Schema, models } from "mongoose";

const CommentSchema = new Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    // The content type this comment belongs to
    entityType: {
      type: String,
      enum: ["post", "question", "page", "wheel", "uwheel", "list", "topicpage"],
      required: true,
      index: true,
    },

    // The specific entity ID
    entityId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },

    // The actual comment text
    text: { type: String, required: true, trim: true, maxlength: 400 },

    // Write-time context snapshot (e.g. "Spun: Itachi" or "Picked Madara")
    contextBadge: { type: String, default: null, trim: true, maxlength: 80 },

    // Optional: for threaded replies
    parentCommentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Comment",
      default: null,
    },

    replyCount: { type: Number, default: 0, min: 0 },
    likesCount: { type: Number, default: 0, min: 0 },
    isDeleted: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

// Supports chronological top-level listings and reply lookups.
CommentSchema.index({ entityType: 1, entityId: 1, parentCommentId: 1, createdAt: -1 });
// Supports author comment history.
CommentSchema.index({ userId: 1, createdAt: -1 });

const Comment =
  models.Comment || mongoose.model("Comment", CommentSchema);

export default Comment;
