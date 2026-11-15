import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@app/api/auth/[...nextauth]/route";
import { connectMongoDB } from "@lib/mongodb";
import DailyActiveUser from "@models/dailyActiveUser";
import DailyAudienceMetric from "@models/dailyAudienceMetric";
import Post from "@models/post";
import PostDailyImpression from "@models/postDailyImpression";
import PostVote from "@models/postVote";
import { requireAdminSession } from "@utils/auth/adminAccess";

function dayKey(date) {
  return new Date(date).toISOString().slice(0, 10);
}

export async function GET(request) {
  const session = await getServerSession(authOptions);
  if (!(await requireAdminSession(session))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const requestedDays = Number(new URL(request.url).searchParams.get("days")) || 30;
  const days = [7, 30, 90].includes(requestedDays) ? requestedDays : 30;
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const startDay = new Date(today);
  startDay.setUTCDate(startDay.getUTCDate() - days + 1);

  try {
    await connectMongoDB();

    const [
      dailyMetrics,
      activeUserStats,
      pollVoteSeries,
      pollExposureSeries,
      creatorStats,
    ] = await Promise.all([
      DailyAudienceMetric.find({ day: { $gte: startDay, $lte: today } })
        .select("day feedViews hubViews otherViews wheelSpins")
        .sort({ day: 1 })
        .lean(),
      DailyActiveUser.aggregate([
        { $match: { day: { $gte: startDay, $lte: today } } },
        { $group: { _id: "$userHash", activeDays: { $sum: 1 } } },
        {
          $group: {
            _id: null,
            activeUsers: { $sum: 1 },
            returningUsers: { $sum: { $cond: [{ $gte: ["$activeDays", 2] }, 1, 0] } },
          },
        },
      ]),
      PostVote.aggregate([
        { $match: { createdAt: { $gte: startDay, $lte: new Date() } } },
        {
          $group: {
            _id: { $dateToString: { date: "$createdAt", format: "%Y-%m-%d", timezone: "UTC" } },
            count: { $sum: 1 },
          },
        },
      ]),
      PostDailyImpression.aggregate([
        { $match: { day: { $gte: startDay, $lte: today }, pollImpressions: { $gt: 0 } } },
        {
          $group: {
            _id: { $dateToString: { date: "$day", format: "%Y-%m-%d", timezone: "UTC" } },
            count: { $sum: "$pollImpressions" },
          },
        },
      ]),
      Post.aggregate([
        {
          $match: {
            createdAt: { $gte: startDay, $lte: new Date() },
            isPublic: true,
            isDeleted: false,
            shadowBanned: false,
            automationKey: null,
            $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
          },
        },
        { $group: { _id: "$userId", postCount: { $sum: 1 } } },
        {
          $group: {
            _id: null,
            creators: { $sum: 1 },
            repeatCreators: { $sum: { $cond: [{ $gte: ["$postCount", 2] }, 1, 0] } },
          },
        },
      ]),
    ]);

    const dailyByKey = new Map(dailyMetrics.map((row) => [dayKey(row.day), row]));
    const votesByDay = new Map(pollVoteSeries.map((row) => [row._id, row.count]));
    const pollExposuresByDay = new Map(pollExposureSeries.map((row) => [row._id, row.count]));
    const series = [];

    for (let offset = 0; offset < days; offset += 1) {
      const day = new Date(startDay);
      day.setUTCDate(startDay.getUTCDate() + offset);
      const key = dayKey(day);
      const metrics = dailyByKey.get(key);
      series.push({
        day: key,
        feedViews: metrics?.feedViews || 0,
        hubViews: metrics?.hubViews || 0,
        otherViews: metrics?.otherViews || 0,
        wheelSpins: metrics?.wheelSpins || 0,
        pollVotes: votesByDay.get(key) || 0,
        pollImpressions: pollExposuresByDay.get(key) || 0,
      });
    }

    const totals = series.reduce(
      (sum, day) => ({
        feedViews: sum.feedViews + day.feedViews,
        hubViews: sum.hubViews + day.hubViews,
        otherViews: sum.otherViews + day.otherViews,
        wheelSpins: sum.wheelSpins + day.wheelSpins,
        pollVotes: sum.pollVotes + day.pollVotes,
        pollImpressions: sum.pollImpressions + day.pollImpressions,
      }),
      { feedViews: 0, hubViews: 0, otherViews: 0, wheelSpins: 0, pollVotes: 0, pollImpressions: 0 }
    );

    const users = activeUserStats[0] || { activeUsers: 0, returningUsers: 0 };
    const creators = creatorStats[0] || { creators: 0, repeatCreators: 0 };

    return NextResponse.json({
      days,
      startDay,
      generatedAt: new Date(),
      totals: {
        ...totals,
        pageViews: totals.feedViews + totals.hubViews + totals.otherViews,
        activeUsers: users.activeUsers,
        returningUsers: users.returningUsers,
        creators: creators.creators,
        repeatCreators: creators.repeatCreators,
        pollVoteRate: totals.pollImpressions > 0 ? totals.pollVotes / totals.pollImpressions : null,
      },
      series,
      activeUserTrackingConfigured: Boolean(
        process.env.AUDIENCE_HASH_SECRET || process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET
      ),
    });
  } catch (error) {
    console.error("GET /api/admin/audience error:", error);
    return NextResponse.json({ error: "Failed to load audience metrics" }, { status: 500 });
  }
}