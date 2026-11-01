import { NextResponse } from "next/server";
import { incrementWheelSpinCount } from "@lib/wheelAnalytics";
import { recordAudienceWheelSpin } from "@lib/audienceMetrics";
import { checkRateLimit, getIpFromRequest } from "@lib/rateLimit";

export async function POST(request) {
  try {
    const ip = getIpFromRequest(request);
    const { limited } = await checkRateLimit(ip, "/api/wheel-analytics/spin");
    if (limited) {
      // Silently accept to avoid breaking client-side spin flow
      return NextResponse.json({ ok: true, throttled: true }, { status: 200 });
    }

    const { wheelId, segmentLabel } = await request.json();

    if (!wheelId) {
      return NextResponse.json({ error: "wheelId is required" }, { status: 400 });
    }

    // segmentLabel is optional — older clients (and any future server-side
    // callers) can still bump just the total spin count. The lib layer
    // sanitizes / validates the label before it touches Mongo.
    await incrementWheelSpinCount(wheelId, segmentLabel);
    await recordAudienceWheelSpin().catch(() => {});
    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to increment spin count" },
      { status: 500 }
    );
  }
}
