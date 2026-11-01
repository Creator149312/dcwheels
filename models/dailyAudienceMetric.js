import mongoose, { Schema, models } from "mongoose";

const DailyAudienceMetricSchema = new Schema(
  {
    day: { type: Date, required: true },
    feedViews: { type: Number, default: 0, min: 0 },
    hubViews: { type: Number, default: 0, min: 0 },
    otherViews: { type: Number, default: 0, min: 0 },
    wheelSpins: { type: Number, default: 0, min: 0 },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: false }
);

DailyAudienceMetricSchema.index({ day: 1 }, { unique: true });
DailyAudienceMetricSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0 }
);

const DailyAudienceMetric =
  models.DailyAudienceMetric || mongoose.model("DailyAudienceMetric", DailyAudienceMetricSchema);

export default DailyAudienceMetric;