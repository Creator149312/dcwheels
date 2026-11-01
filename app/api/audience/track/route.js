import { NextResponse } from "next/server";
import { recordAudiencePageView } from "@lib/audienceMetrics";
import { checkRateLimit, getIpFromRequest, rateLimitResponse } from "@lib/rateLimit";
import { shouldTrackView } from "@lib/wheelAnalytics";
import { sessionUserId } from "@utils/SessionData";

export async function POST(request) {
  const ip = getIpFromRequest(request);
  const limit = await checkRateLimit(ip, "/api/audience/track");
  if (limit.limited) return rateLimitResponse(limit.retryAfter);
  if (!shouldTrackView(request.headers)) {
    return NextResponse.json({ ok: true, tracked: false });
  }

  try {
    const body = await request.json();
    const userId = await sessionUserId().catch(() => null);
    const activeUserTracked = await recordAudiencePageView(body?.pageType, userId);
    return NextResponse.json({ ok: true, activeUserTracked });
  } catch (error) {
    console.error("POST /api/audience/track error:", error);
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}