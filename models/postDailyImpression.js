import mongoose, { Schema, models } from "mongoose";

const PostDailyImpressionSchema = new Schema(
  {
    postId: {
      type: Schema.Types.ObjectId,
      ref: "Post",
      required: true,
    },
    day: { type: Date, required: true },
    impressions: { type: Number, default: 0, min: 0 },
    pollImpressions: { type: Number, default: 0, min: 0 },
  },
  { timestamps: false }
);

PostDailyImpressionSchema.index({ day: 1, postId: 1 }, { unique: true });
PostDailyImpressionSchema.index(
  { day: 1 },
  { expireAfterSeconds: 60 * 60 * 24 * 120 }
);

const PostDailyImpression =
  models.PostDailyImpression ||
  mongoose.model("PostDailyImpression", PostDailyImpressionSchema);

export default PostDailyImpression;