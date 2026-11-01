import { createHmac } from "node:crypto";
import { connectMongoDB } from "@lib/mongodb";
import DailyActiveUser from "@models/dailyActiveUser";
import DailyAudienceMetric from "@models/dailyAudienceMetric";

function getUtcDay(date = new Date()) {
  const day = new Date(date);
  day.setUTCHours(0, 0, 0, 0);
  return day;
}

async function incrementDailyMetric(day, field) {
  try {
    await DailyAudienceMetric.updateOne(
      { day },
      {
        $inc: { [field]: 1 },
        $setOnInsert: { day, expiresAt: new Date(day.getTime() + 120 * 24 * 60 * 60 * 1000) },
      },
      { upsert: true }
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    await DailyAudienceMetric.updateOne({ day }, { $inc: { [field]: 1 } });
  }
}

async function recordSignedInActiveUser(day, userId) {
  const secret =
    process.env.AUDIENCE_HASH_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    process.env.AUTH_SECRET;
  if (!secret || !userId) return false;

  const userHash = createHmac("sha256", secret).update(String(userId)).digest("hex");
  try {
    await DailyActiveUser.updateOne(
      { day, userHash },
      {
        $setOnInsert: {
          day,
          userHash,
          expiresAt: new Date(day.getTime() + 120 * 24 * 60 * 60 * 1000),
        },
      },
      { upsert: true }
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
  return true;
}

export async function recordAudiencePageView(pageType, userId = null) {
  if (!["feed", "hub", "other"].includes(pageType)) {
    throw new Error("Unsupported audience page type");
  }

  await connectMongoDB();
  const day = getUtcDay();
  await incrementDailyMetric(day, `${pageType}Views`);
  return recordSignedInActiveUser(day, userId);
}

export async function recordAudienceWheelSpin() {
  await connectMongoDB();
  await incrementDailyMetric(getUtcDay(), "wheelSpins");
}