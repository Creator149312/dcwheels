import mongoose from "mongoose";
import Wheel from "@models/wheel";
import WheelAnalytics from "@models/wheelAnalytics";
import { buildWheelFeedPreview } from "@lib/wheelFeedPreview";

const PREVIEW_SEGMENT_SAMPLE_SIZE = 80;
const MAX_IMAGE_PREVIEW_OPTIONS = 4;

export async function enrichWheelFeedRows(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const wheelIds = [...new Set(
    rows
      .map((wheel) => String(wheel?._id || ""))
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
  )].map((id) => new mongoose.Types.ObjectId(id));

  if (wheelIds.length === 0) return rows;

  const visibleSegments = {
    $filter: {
      input: { $ifNull: ["$data", []] },
      as: "segment",
      cond: { $ne: ["$$segment.visible", false] },
    },
  };
  const segmentText = {
    $convert: {
      input: "$$segment.text",
      to: "string",
      onError: "",
      onNull: "",
    },
  };
  const hasSegmentImage = {
    $or: [
      {
        $and: [
          { $eq: [{ $type: "$$segment.image" }, "string"] },
          { $ne: ["$$segment.image", ""] },
        ],
      },
      {
        $and: [
          { $eq: [{ $type: "$$segment.questionImage" }, "string"] },
          { $ne: ["$$segment.questionImage", ""] },
        ],
      },
      {
        $regexMatch: {
          input: segmentText,
          regex: "<img\\b[^>]*\\bsrc=[\"'][^\"']+[\"']",
          options: "i",
        },
      },
    ],
  };
  const imageSegments = {
    $filter: {
      input: visibleSegments,
      as: "segment",
      cond: hasSegmentImage,
    },
  };
  const labelProjection = {
    $ifNull: [
      "$$segment.option",
      {
        $ifNull: [
          "$$segment.text",
          { $ifNull: ["$$segment.label", "$$segment.value"] },
        ],
      },
    ],
  };

  const [previewRows, analyticsRows] = await Promise.all([
    Wheel.aggregate([
      { $match: { _id: { $in: wheelIds } } },
      {
        $project: {
          _id: 1,
          wheelType: { $ifNull: ["$wheelType", "basic"] },
          optionCount: { $size: visibleSegments },
          imageOptionCount: { $size: imageSegments },
          previewSegments: {
            $map: {
              input: { $slice: [visibleSegments, PREVIEW_SEGMENT_SAMPLE_SIZE] },
              as: "segment",
              in: {
                label: labelProjection,
                question: "$$segment.question",
                questionImage: "$$segment.questionImage",
                image: "$$segment.image",
                text: "$$segment.text",
              },
            },
          },
          previewImages: {
            $map: {
              input: { $slice: [imageSegments, MAX_IMAGE_PREVIEW_OPTIONS] },
              as: "segment",
              in: {
                label: labelProjection,
                question: "$$segment.question",
                questionImage: "$$segment.questionImage",
                image: "$$segment.image",
                text: "$$segment.text",
              },
            },
          },
        },
      },
    ]),
    WheelAnalytics.find({ wheel: { $in: wheelIds } })
      .select("wheel spin_count")
      .lean(),
  ]);

  const previewByWheel = new Map(
    previewRows.map((row) => [String(row._id), row])
  );
  const spinsByWheel = new Map(
    analyticsRows.map((row) => [String(row.wheel), Number(row.spin_count) || 0])
  );

  return rows.map((wheel) => {
    const id = String(wheel?._id || "");
    const preview = previewByWheel.get(id);
    return {
      ...wheel,
      ...buildWheelFeedPreview({
        previewSegments: preview?.previewSegments,
        previewImages: preview?.previewImages,
        optionCount: preview?.optionCount,
        imageOptionCount: preview?.imageOptionCount,
        wheelType: preview?.wheelType,
      }),
      spinCount: spinsByWheel.get(id) || 0,
    };
  });
}
