import { randomInt } from "node:crypto";
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { connectMongoDB } from "@lib/mongodb";
import { incrementWheelSpinCount } from "@lib/wheelAnalytics";
import { recordAudienceWheelSpin } from "@lib/audienceMetrics";
import { checkRateLimit, getIpFromRequest } from "@lib/rateLimit";
import {
  IMAGE_ONLY_RESULT_LABEL,
  isValidWheelResultImageUrl,
  normalizeWheelResult,
} from "@lib/wheelResult";
import { selectWeightedWheelSegment } from "@lib/wheelSpin";
import Wheel from "@models/wheel";
import { sessionUser } from "@utils/SessionData";

function getSegmentLabel(segment) {
  const value =
    segment?.option ?? segment?.text ?? segment?.label ?? segment?.value ?? "";
  if (typeof value !== "string") return String(value || "").trim();
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

function getSegmentImage(segment) {
  const imageFromMarkup =
    typeof segment?.text === "string"
      ? /<img\b[^>]*\bsrc=["']([^"']+)["']/i.exec(segment.text)?.[1]
      : "";
  const imageUrl = typeof segment?.image === "string" && segment.image.trim()
    ? segment.image.trim()
    : imageFromMarkup?.trim() || null;
  return isValidWheelResultImageUrl(imageUrl) ? imageUrl : null;
}

function getSegmentColor(segment) {
  const color = typeof segment?.color === "string" ? segment.color.trim() : "";
  return /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color) ? color : null;
}

export async function POST(request, { params }) {
  try {
    if (!mongoose.Types.ObjectId.isValid(params.id)) {
      return NextResponse.json({ error: "Invalid wheel id." }, { status: 400 });
    }

    const ip = getIpFromRequest(request);
    const { limited } = await checkRateLimit(ip, "/api/wheel-analytics/spin");
    if (limited) {
      return NextResponse.json({ error: "Please wait before spinning again." }, { status: 429 });
    }

    await connectMongoDB();
    const wheel = await Wheel.findById(params.id)
      .select("_id title userId isPublic isDeleted data")
      .lean();
    if (!wheel || wheel.isDeleted) {
      return NextResponse.json({ error: "Wheel not found." }, { status: 404 });
    }

    const sessionData = await sessionUser("_id");
    const isOwner =
      sessionData?.userId &&
      String(sessionData.userId) === String(wheel.userId);
    if (wheel.isPublic === false && !isOwner) {
      return NextResponse.json({ error: "Wheel not found." }, { status: 404 });
    }

    const randomValue = randomInt(0, 0x100000000) / 0x100000000;
    const selection = selectWeightedWheelSegment(wheel.data, randomValue);
    if (!selection) {
      return NextResponse.json({ error: "This wheel has no visible options." }, { status: 409 });
    }

    const winner = selection.winnerSeg;
    const label = getSegmentLabel(winner);
    const imageUrl = getSegmentImage(winner);
    const normalized = normalizeWheelResult(
      {
        resultLabel: label || (imageUrl ? IMAGE_ONLY_RESULT_LABEL : "Option"),
        resultImageUrl: imageUrl,
        sliceColor: getSegmentColor(winner),
        sliceCount: selection.eligible.length,
      },
      { type: "wheel", externalId: String(wheel._id) }
    );
    if (normalized.error) {
      return NextResponse.json({ error: normalized.error }, { status: 500 });
    }

    const spinCount = await incrementWheelSpinCount(wheel._id, label || null);
    recordAudienceWheelSpin().catch((error) => {
      console.error("Inline wheel spin audience metric failed:", error);
    });

    return NextResponse.json(
      {
        wheelResult: normalized.value,
        spinCount,
        optionCount: selection.eligible.length,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("POST /api/wheel/[id]/spin failed:", error);
    return NextResponse.json({ error: "Could not spin this wheel." }, { status: 500 });
  }
}
