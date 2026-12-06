import dotenv from "dotenv";
import mongoose from "mongoose";
import sharp from "sharp";
import { put } from "@vercel/blob";

dotenv.config({ path: ".env.local" });
dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI;
const BLOB_READ_WRITE_TOKEN = process.env.BLOB_READ_WRITE_TOKEN;
const APPLY = process.argv.includes("--apply");
const BATCH_SIZE = 3;
const MAX_CENTER_IMAGE_BYTES = 5 * 1024 * 1024;
const FALLBACK_COLORS = [
  "#ef4444",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#06b6d4",
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
];

if (!MONGODB_URI) throw new Error("MONGODB_URI is not set.");
if (APPLY && !BLOB_READ_WRITE_TOKEN) {
  throw new Error("BLOB_READ_WRITE_TOKEN is required when using --apply.");
}

function escapeXml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&apos;",
  })[char]);
}

function getSegmentText(segment) {
  if (typeof segment === "string") return segment;
  if (segment && typeof segment === "object") {
    if (typeof segment.text === "string") return segment.text;
    if (typeof segment.option === "string") return segment.option;
  }
  return "Option";
}

function getSegmentColor(segment, index, colors) {
  if (typeof segment?.color === "string") return segment.color;
  if (typeof segment?.style?.backgroundColor === "string") return segment.style.backgroundColor;
  return Array.isArray(colors) && colors.length
    ? colors[index % colors.length]
    : FALLBACK_COLORS[index % FALLBACK_COLORS.length];
}

async function getCenterImageDataUri(src) {
  if (!src) return null;

  let bytes;
  let contentType;
  if (src.startsWith("data:image/")) {
    const match = src.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) throw new Error("Unsupported center image data URL.");
    contentType = match[1];
    bytes = Buffer.from(match[2], "base64");
  } else {
    const url = new URL(src);
    if (
      url.protocol !== "https:" ||
      !url.hostname.endsWith(".public.blob.vercel-storage.com")
    ) {
      throw new Error("Center image URL is not on the trusted Vercel Blob host.");
    }

    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`Center image fetch failed (${response.status}).`);
    contentType = response.headers.get("content-type")?.split(";")[0];
    if (!contentType?.startsWith("image/")) throw new Error("Center image is not an image.");
    const contentLength = Number(response.headers.get("content-length"));
    if (contentLength > MAX_CENTER_IMAGE_BYTES) throw new Error("Center image exceeds 5 MB.");
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_CENTER_IMAGE_BYTES) throw new Error("Center image exceeds 5 MB.");
    bytes = buffer;
  }

  if (bytes.length > MAX_CENTER_IMAGE_BYTES) throw new Error("Center image exceeds 5 MB.");
  const png = await sharp(bytes).resize(512, 512, { fit: "cover" }).png().toBuffer();
  return `data:image/png;base64,${png.toString("base64")}`;
}

async function renderPreview(wheel) {
  const size = 640;
  const center = size / 2;
  const radius = size * 0.45;
  const wheelData = wheel.wheelData || {};
  const segments = (Array.isArray(wheel.data) && wheel.data.length ? wheel.data : ["Option"]).slice(0, 24);
  const arc = (Math.PI * 2) / segments.length;
  const centerRadius = radius * (Math.min(Number(wheelData.innerRadius) || 0, 60) / 100);
  const centerImage = centerRadius > 0
    ? await getCenterImageDataUri(wheelData.centerImage)
    : null;

  const wedges = segments.map((segment, index) => {
    const start = -Math.PI / 2 + index * arc;
    const end = start + arc;
    const x1 = center + radius * Math.cos(start);
    const y1 = center + radius * Math.sin(start);
    const x2 = center + radius * Math.cos(end);
    const y2 = center + radius * Math.sin(end);
    const largeArc = arc > Math.PI ? 1 : 0;
    const mid = start + arc / 2;
    const textRadius = radius * ((Number(wheelData.textDistance) || 80) / 100) * 0.85;
    const textX = center + Math.cos(mid) * textRadius;
    const textY = center + Math.sin(mid) * textRadius;
    const label = getSegmentText(segment).replace(/<[^>]+>/g, "").trim() || "Option";
    const shortLabel = label.length > 16 ? `${label.slice(0, 14)}..` : label;
    return `<path d="M ${center} ${center} L ${x1} ${y1} A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2} Z" fill="${escapeXml(getSegmentColor(segment, index, wheelData.segColors))}" stroke="#fff" stroke-width="2"/><text x="${textX}" y="${textY}" text-anchor="middle" dominant-baseline="middle" fill="#111827" font-family="Arial,sans-serif" font-size="14" font-weight="600">${escapeXml(shortLabel)}</text>`;
  }).join("");

  const centerMarkup = centerRadius > 0
    ? `<circle cx="${center}" cy="${center}" r="${centerRadius}" fill="#f8fafc" stroke="#fff" stroke-width="2"/>${
        centerImage
          ? `<defs><clipPath id="center"><circle cx="${center}" cy="${center}" r="${centerRadius}"/></clipPath></defs><image href="${centerImage}" x="${center - centerRadius}" y="${center - centerRadius}" width="${centerRadius * 2}" height="${centerRadius * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#center)"/>`
          : wheelData.centerText
            ? `<text x="${center}" y="${center}" text-anchor="middle" dominant-baseline="middle" fill="#0f172a" font-family="Arial,sans-serif" font-size="20" font-weight="bold">${escapeXml(wheelData.centerText)}</text>`
            : ""
      }`
    : `<circle cx="${center}" cy="${center}" r="${radius * 0.15}" fill="#fff" stroke="#0f172a" stroke-width="4"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" fill="#f8fafc"/>${wedges}${centerMarkup}<text x="${center}" y="${size - 12}" text-anchor="middle" fill="#334155" font-family="Arial,sans-serif" font-size="14">spinpapa.com</text></svg>`;
  return sharp(Buffer.from(svg)).webp({ quality: 92 }).toBuffer();
}

function previewPath(wheel) {
  const slug = (wheel.title || "wheel")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  return `wheel-previews/${slug || "wheel"}-${wheel._id}`;
}

async function run() {
  await mongoose.connect(MONGODB_URI);
  try {
    const collection = mongoose.connection.db.collection("wheels");
    const wheels = await collection
      .find(
        { $or: [{ wheelPreview: null }, { wheelPreview: "" }], isDeleted: { $ne: true } },
        { projection: { _id: 1, title: 1, data: 1, wheelData: 1 } }
      )
      .sort({ createdAt: 1, _id: 1 })
      .toArray();

    console.info(`Found ${wheels.length} active wheels missing previews.`);
    if (!APPLY) {
      for (const wheel of wheels) console.info(`DRY RUN ${wheel._id}: ${wheel.title}`);
      console.info("No changes made. Run with --apply to upload and save previews.");
      return;
    }

    let updated = 0;
    for (let start = 0; start < wheels.length; start += BATCH_SIZE) {
      const batch = wheels.slice(start, start + BATCH_SIZE);
      const results = await Promise.all(batch.map(async (wheel) => {
        const preview = await renderPreview(wheel);
        const thumb = await sharp(preview)
          .resize(300, 300, { fit: "cover", position: "centre" })
          .webp({ quality: 88 })
          .toBuffer();
        const path = previewPath(wheel);
        const [fullUpload, thumbUpload] = await Promise.all([
          put(`${path}.webp`, preview, {
            access: "public",
            addRandomSuffix: false,
            allowOverwrite: true,
            token: BLOB_READ_WRITE_TOKEN,
          }),
          put(`${path}-thumb.webp`, thumb, {
            access: "public",
            addRandomSuffix: false,
            allowOverwrite: true,
            token: BLOB_READ_WRITE_TOKEN,
          }),
        ]);
        const result = await collection.updateOne(
          { _id: wheel._id, $or: [{ wheelPreview: null }, { wheelPreview: "" }] },
          { $set: { wheelPreview: fullUpload.url } }
        );
        if (result.modifiedCount !== 1) {
          throw new Error(`Preview uploaded, but wheel ${wheel._id} changed before its URL was saved.`);
        }
        console.info(`Updated ${wheel._id}: ${wheel.title} (${thumbUpload.url})`);
        return true;
      }));
      updated += results.filter(Boolean).length;
    }
    console.info(`Backfill complete: ${updated}/${wheels.length} wheel previews saved.`);
  } finally {
    await mongoose.disconnect();
  }
}

run().catch((error) => {
  console.error("Wheel preview backfill failed:", error);
  process.exitCode = 1;
});
