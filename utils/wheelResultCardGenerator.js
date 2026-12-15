import { IMAGE_ONLY_RESULT_LABEL } from "../lib/wheelResult";
import { loadImageSafe } from "./loadImageSafe";

const SAFE_COLOR_PATTERN = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;

function stripMarkup(value) {
  if (!value) return "";
  if (typeof window !== "undefined") {
    const element = document.createElement("div");
    element.innerHTML = value;
    return element.textContent?.trim() || "";
  }
  return String(value).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function fitFontSize(ctx, text, maxWidth, initialSize, minSize, weight = 700) {
  let size = initialSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px system-ui, -apple-system, sans-serif`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  }
  return size;
}

function wrapText(ctx, text, maxWidth) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";

  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawTextLines(ctx, lines, x, centerY, lineHeight, maxWidth) {
  const firstY = centerY - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, index) =>
    ctx.fillText(line, x, firstY + index * lineHeight, maxWidth)
  );
}

function getResultParts(resultLabel) {
  const match = resultLabel.match(/^(.*?)\s*\(([^()]*)\)\s*$/);
  return match && match[1].trim()
    ? { title: match[1].trim(), subtitle: match[2].trim() }
    : { title: resultLabel, subtitle: "" };
}

function drawImageCover(ctx, image, x, y, width, height, verticalAnchor = 0.5) {
  const imageWidth = image.naturalWidth || image.width;
  const imageHeight = image.naturalHeight || image.height;
  const scale = Math.max(width / imageWidth, height / imageHeight);
  const drawnWidth = imageWidth * scale;
  const drawnHeight = imageHeight * scale;
  const cropHeight = Math.max(0, drawnHeight - height);
  ctx.drawImage(
    image,
    x + (width - drawnWidth) / 2,
    y - cropHeight * verticalAnchor,
    drawnWidth,
    drawnHeight
  );
}

function drawImageContain(ctx, image, x, y, width, height, padding = 32) {
  const imageWidth = image.naturalWidth || image.width;
  const imageHeight = image.naturalHeight || image.height;
  const scale = Math.min(
    (width - padding * 2) / imageWidth,
    (height - padding * 2) / imageHeight
  );
  const drawnWidth = imageWidth * scale;
  const drawnHeight = imageHeight * scale;
  ctx.drawImage(
    image,
    x + (width - drawnWidth) / 2,
    y + (height - drawnHeight) / 2,
    drawnWidth,
    drawnHeight
  );
}

async function renderWheelResultCard({
  resultLabel,
  image,
  wheelTitle = "",
  contextLabel = "",
  sliceColor = "",
  sliceCount = 0,
  format = "square",
}) {
  if (typeof window === "undefined") return null;

  const title = stripMarkup(resultLabel) || "Wheel result";
  const imageOnly = Boolean(image) && title === IMAGE_ONLY_RESULT_LABEL;
  const sourceTitle = stripMarkup(wheelTitle);
  const topicLabel = stripMarkup(contextLabel).toUpperCase();
  const color = SAFE_COLOR_PATTERN.test(sliceColor) ? sliceColor : "#A1A1AA";
  const dimensions = format === "story"
    ? { width: 1080, height: 1920 }
    : { width: 1080, height: 1080 };
  const { width, height } = dimensions;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#09090B";
  ctx.fillRect(0, 0, width, height);

  const margin = 84;
  ctx.fillStyle = "#F4F4F5";
  ctx.font = "700 24px system-ui, -apple-system, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  if (topicLabel) {
    ctx.fillText(topicLabel.slice(0, 32), margin, 94, width - margin * 2 - 250);
  }

  ctx.fillStyle = "rgba(255,255,255,0.65)";
  ctx.font = "600 21px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText("SPINPAPA.COM", width - margin, 94);

  const centerX = width / 2;
  const titleY = image
    ? (format === "story" ? 205 : 170)
    : height * (format === "story" ? 0.31 : 0.29);
  const titleFontSize = fitFontSize(ctx, sourceTitle || "Your wheel", width - margin * 2, 34, 22, 600);
  ctx.font = `600 ${titleFontSize}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = "rgba(255,255,255,0.62)";
  ctx.textAlign = "center";
  ctx.fillText(sourceTitle || "Your wheel", centerX, titleY, width - margin * 2);

  const footerY = height - 90;
  if (image) {
    const imageTop = format === "story" ? 255 : 205;
    const imageBottom = format === "story" ? height - 220 : height - 180;
    const imageHeight = imageBottom - imageTop;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, imageTop, width, imageHeight);
    ctx.clip();

    if (imageOnly) {
      ctx.fillStyle = "#1C1C21";
      ctx.fillRect(0, imageTop, width, imageHeight);
      ctx.filter = "blur(42px) brightness(0.35)";
      drawImageCover(ctx, image, 0, imageTop, width, imageHeight);
      ctx.filter = "none";
      ctx.fillStyle = "rgba(9,9,11,0.2)";
      ctx.fillRect(0, imageTop, width, imageHeight);
      drawImageContain(ctx, image, 0, imageTop, width, imageHeight, 48);
    } else {
      drawImageCover(ctx, image, 0, imageTop, width, imageHeight, 0.2);
      const gradient = ctx.createLinearGradient(0, imageBottom - 360, 0, imageBottom);
      gradient.addColorStop(0, "rgba(9,9,11,0)");
      gradient.addColorStop(1, "rgba(9,9,11,0.94)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, imageBottom - 360, width, 360);

      const { title: resultTitle, subtitle } = getResultParts(title);
      const resultMaxWidth = width - margin * 2;
      const titleSize = fitFontSize(ctx, resultTitle, resultMaxWidth, format === "story" ? 108 : 96, 44, 800);
      ctx.font = `800 ${titleSize}px system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = "#FFFFFF";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const titleLines = wrapText(ctx, resultTitle, resultMaxWidth);
      const titleY = imageBottom - (subtitle ? 126 : 92);
      drawTextLines(ctx, titleLines, centerX, titleY, titleSize * 1.12, resultMaxWidth);
      if (subtitle) {
        const subtitleSize = fitFontSize(ctx, subtitle, resultMaxWidth, 48, 30, 500);
        ctx.font = `500 ${subtitleSize}px system-ui, -apple-system, sans-serif`;
        ctx.fillStyle = "rgba(255,255,255,0.76)";
        ctx.fillText(subtitle, centerX, imageBottom - 48, resultMaxWidth);
      }
    }
    ctx.restore();
  } else {
    ctx.fillStyle = color;
    ctx.fillRect(centerX - 56, titleY + 36, 112, 4);

    const resultY = height * (format === "story" ? 0.53 : 0.52);
    const resultMaxWidth = width - margin * 2;
    const { title: resultTitle, subtitle } = getResultParts(title);
    const titleSize = fitFontSize(ctx, resultTitle, resultMaxWidth, format === "story" ? 108 : 96, 44, 800);
    ctx.font = `800 ${titleSize}px system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    const titleLines = wrapText(ctx, resultTitle, resultMaxWidth);

    if (subtitle) {
      drawTextLines(ctx, titleLines, centerX, resultY - 38, titleSize * 1.12, resultMaxWidth);
      const subtitleSize = fitFontSize(ctx, subtitle, resultMaxWidth, 48, 30, 500);
      ctx.font = `500 ${subtitleSize}px system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = "rgba(255,255,255,0.68)";
      ctx.fillText(subtitle, centerX, resultY + titleLines.length * titleSize * 0.55 + 28, resultMaxWidth);
    } else {
      drawTextLines(ctx, titleLines, centerX, resultY, titleSize * 1.12, resultMaxWidth);
    }
  }

  ctx.font = "600 21px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "rgba(255,255,255,0.72)";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  if (Number.isInteger(Number(sliceCount)) && Number(sliceCount) > 0) {
    const count = Number(sliceCount);
    ctx.fillText(`1 of ${count} ${count === 1 ? "slice" : "slices"}`, margin, footerY);
  }
  ctx.textAlign = "right";
  ctx.fillStyle = "#F4F4F5";
  ctx.fillText("Spin yours at spinpapa.com", width - margin, footerY);

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error("Could not export the wheel result image."));
    }, "image/png");
  });

  return { blob, dataUrl: canvas.toDataURL("image/png") };
}

export async function generateWheelResultCard({
  resultLabel,
  resultImageUrl = "",
  ...options
}) {
  if (typeof window === "undefined") return null;

  const image = resultImageUrl ? await loadImageSafe(resultImageUrl) : null;
  try {
    return await renderWheelResultCard({ ...options, resultLabel, image });
  } catch (error) {
    if (!image) throw error;
    return renderWheelResultCard({ ...options, resultLabel, image: null });
  }
}
