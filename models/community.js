import mongoose from "mongoose";
import {
  COMMUNITY_CATEGORIES,
  normalizeCommunityAliases,
  normalizeCommunitySlug,
} from "../lib/communityUtils.mjs";

const { Schema, models } = mongoose;

const CommunitySchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 120 },
    description: { type: String, default: "", trim: true, maxlength: 500 },
    aliases: {
      type: [{ type: String, trim: true, maxlength: 120 }],
      default: [],
    },
    categories: {
      type: [{ type: String, enum: COMMUNITY_CATEGORIES }],
      required: true,
      validate: {
        validator: (categories) => Array.isArray(categories) && categories.length > 0,
        message: "Select at least one category.",
      },
    },
    icon: { type: String, default: "users", trim: true, maxlength: 64 },
    status: {
      type: String,
      enum: ["draft", "active", "archived", "merged"],
      default: "active",
      index: true,
    },
    mergedInto: {
      type: Schema.Types.ObjectId,
      ref: "Community",
      default: null,
    },
    moderation: {
      reviewNotes: { type: String, default: "", trim: true, maxlength: 2000 },
      reviewedAt: { type: Date, default: null },
      reviewedBy: { type: String, default: null, trim: true, maxlength: 120 },
      archivedReason: { type: String, default: "", trim: true, maxlength: 500 },
    },
    createdBy: { type: String, default: null, trim: true, maxlength: 120 },
    updatedBy: { type: String, default: null, trim: true, maxlength: 120 },
  },
  { timestamps: true }
);

CommunitySchema.pre("validate", function normalizeCommunity() {
  this.name = typeof this.name === "string" ? this.name.trim() : this.name;
  this.slug = normalizeCommunitySlug(this.slug || this.name);
  this.aliases = normalizeCommunityAliases(this.aliases, this.slug);
  this.categories = Array.isArray(this.categories) ? [...new Set(this.categories)] : this.categories;

  if (this.status === "merged" && !this.mergedInto) {
    this.invalidate("mergedInto", "Merged communities must specify a destination.");
  }
  if (this.status !== "merged" && this.mergedInto) {
    this.invalidate("mergedInto", "Only merged communities may specify a destination.");
  }
});

CommunitySchema.index({ status: 1, updatedAt: -1 });
CommunitySchema.index({ categories: 1, status: 1 });
CommunitySchema.index({ aliases: 1 });

const Community = models.Community || mongoose.model("Community", CommunitySchema);
export default Community;