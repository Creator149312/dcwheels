import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectMongoDB } from "@lib/mongodb";
import Wheel from "@models/wheel";
import WheelAnalytics from "@models/wheelAnalytics";
import QuizCompletion from "@models/quizCompletion";
import { checkRateLimit, getIpFromRequest, rateLimitResponse } from "@lib/rateLimit";

export async function POST(request) {
  try {
    const body = await request.json();
    const wheelId = String(body.wheelId || "");
    const attemptId = String(body.attemptId || "");
    if (!mongoose.Types.ObjectId.isValid(wheelId) || !/^[\w-]{16,80}$/.test(attemptId)) {
      return NextResponse.json({ error: "Invalid quiz completion." }, { status: 400 });
    }

    const ip = getIpFromRequest(request);
    const { limited, retryAfter } = await checkRateLimit(ip, "/api/wheel-analytics/quiz-completion");
    if (limited) return rateLimitResponse(retryAfter);

    await connectMongoDB();
    const wheel = await Wheel.findOne({
      _id: wheelId,
      wheelType: "quiz",
      isPublic: true,
      isDeleted: { $ne: true },
    }).select("_id").lean();
    if (!wheel) return NextResponse.json({ error: "Quiz not found." }, { status: 404 });

    try {
      await QuizCompletion.create({ wheel: wheel._id, attemptId });
    } catch (error) {
      if (error?.code === 11000) return NextResponse.json({ ok: true, duplicate: true });
      throw error;
    }

    await WheelAnalytics.findOneAndUpdate(
      { wheel: wheel._id },
      {
        $inc: { quiz_completion_count: 1 },
        $setOnInsert: { view_count: 0, spin_count: 0 },
      },
      { upsert: true }
    );

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("POST quiz completion metric failed:", error);
    return NextResponse.json({ error: "Unable to record quiz completion." }, { status: 500 });
  }
}