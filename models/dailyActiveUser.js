import mongoose, { Schema, models } from "mongoose";

const DailyActiveUserSchema = new Schema(
  {
    day: { type: Date, required: true },
    userHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: false }
);

DailyActiveUserSchema.index({ day: 1, userHash: 1 }, { unique: true });
DailyActiveUserSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0 }
);

const DailyActiveUser =
  models.DailyActiveUser || mongoose.model("DailyActiveUser", DailyActiveUserSchema);

export default DailyActiveUser;