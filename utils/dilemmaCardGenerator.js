/**
 * Client-side generator for poll verdict cards:
 * - 9:16 Instagram Story / TikTok (1080 x 1920)
 * - 1:1 Feed / chat (1080 x 1080)
 */

import { loadImageSafe } from "./loadImageSafe";

function stripHtml(value) {
  if (!value) return "";
  if (typeof window !== "undefined") {
    const div = document.createElement("div");
    div.innerHTML = value;
    return div.textContent?.trim() || "";
  }
  return String(value).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function getOptionLabel(option) {
  const text = stripHtml(option?.text) || "Option";
  const match = text.match(/^(.*?)\s*\((.+)\)\s*$/);
  return match
    ? { name: match[1].trim(), subtitle: match[2].trim() }
    : { name: text, subtitle: "" };
}

function getOptionImage(option) {
  return option?.image || option?.imageUrl || option?.imageVariants?.md || option?.imageVariants?.sm || null;
}

function stripTrailingHashtags(text) {
  return text.replace(/(?:\s+#[\p{L}\p{N}_-]+)+\s*$/u, "").trim();
}

function wrapText(ctx, text, maxWidth) {
  const lines = [];
  let line = "";

  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function fitHeadline(ctx, text, maxWidth, maxLines, startSize, minSize) {
  for (let size = startSize; size >= minSize; size -= 2) {
    ctx.font = `800 ${size}px system-ui, -apple-system, sans-serif`;
    const lines = wrapText(ctx, text, maxWidth);
    if (lines.length <= maxLines) return { lines, size };
  }
  ctx.font = `800 ${minSize}px system-ui, -apple-system, sans-serif`;
  return { lines: wrapText(ctx, text, maxWidth), size: minSize };
}

function drawImageCover(ctx, img, x, y, width, height) {
  const imgWidth = img.naturalWidth || img.width;
  const imgHeight = img.naturalHeight || img.height;
  if (!imgWidth || !imgHeight) return;

  const targetRatio = width / height;
  const imgRatio = imgWidth / imgHeight;
  let sourceWidth = imgWidth;
  let sourceHeight = imgHeight;
  let sourceX = 0;
  let sourceY = 0;

  if (imgRatio > targetRatio) {
    sourceWidth = imgHeight * targetRatio;
    sourceX = (imgWidth - sourceWidth) / 2;
  } else {
    sourceHeight = imgWidth / targetRatio;
    sourceY = (imgHeight - sourceHeight) / 2;
  }

  ctx.drawImage(img, sourceX, sourceY, sourceWidth, sourceHeight, x, y, width, height);
}

function fillTextFitted(ctx, text, x, y, maxWidth, startSize, minSize, weight = 800) {
  let size = startSize;
  ctx.font = `${weight} ${size}px system-ui, -apple-system, sans-serif`;
  while (ctx.measureText(text).width > maxWidth && size > minSize) {
    size -= 2;
    ctx.font = `${weight} ${size}px system-ui, -apple-system, sans-serif`;
  }
  ctx.fillText(text, x, y, maxWidth);
}

function roundedRectPath(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

function drawTypographicPanel(ctx, option, box, { picked, percentage }) {
  const { x, y, width, height } = box;
  const { name, subtitle } = getOptionLabel(option);
  const centerX = x + width / 2;
  const centerY = y + height / 2;
  let titleSize = name.length <= 18 ? 44 : name.length <= 35 ? 34 : 28;
  const maxTitleWidth = width - 80;

  ctx.save();
  if (picked) {
    const gradient = ctx.createLinearGradient(x, y + height, x + width, y);
    gradient.addColorStop(0, "#e4e4e7");
    gradient.addColorStop(1, "#f4f4f5");
    ctx.fillStyle = gradient;
  } else {
    ctx.fillStyle = "#121215";
  }
  ctx.fillRect(x, y, width, height);

  if (picked) {
    const glow = ctx.createRadialGradient(centerX, centerY, 8, centerX, centerY, Math.max(width, height) * 0.68);
    glow.addColorStop(0, "rgba(9, 9, 11, 0.035)");
    glow.addColorStop(1, "rgba(9, 9, 11, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(x, y, width, height);
  }

  ctx.save();
  ctx.globalAlpha = 0.06;
  ctx.fillStyle = picked ? "#09090b" : "#ffffff";
  ctx.font = "900 190px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`${percentage}%`, centerX, centerY);
  ctx.restore();

  if (picked) {
    const badgeWidth = 142;
    const badgeHeight = 42;
    roundedRectPath(ctx, x + 26, y + 26, badgeWidth, badgeHeight, badgeHeight / 2);
    ctx.fillStyle = "#09090b";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 19px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("MY PICK", x + 26 + badgeWidth / 2, y + 26 + badgeHeight / 2);
  }

  ctx.font = `800 ${titleSize}px system-ui, -apple-system, sans-serif`;
  let titleLines = wrapText(ctx, name, maxTitleWidth);
  while (titleLines.length > 3 && titleSize > 18) {
    titleSize -= 2;
    ctx.font = `800 ${titleSize}px system-ui, -apple-system, sans-serif`;
    titleLines = wrapText(ctx, name, maxTitleWidth);
  }
  const titleLineHeight = titleSize * 1.16;
  const visibleTitleLines = titleLines;
  const percentSize = 94;
  const subtitleHeight = subtitle ? 34 : 0;
  const percentHeight = percentSize * 1.08;
  const titleHeight = visibleTitleLines.length * titleLineHeight;
  const blockHeight = percentHeight + 16 + titleHeight + (subtitle ? 8 + subtitleHeight : 0);
  let cursorY = centerY - blockHeight / 2;

  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = picked ? "#09090b" : "rgba(255, 255, 255, 0.9)";
  ctx.font = `900 ${percentSize}px system-ui, -apple-system, sans-serif`;
  ctx.fillText(`${percentage}%`, centerX, cursorY);
  cursorY += percentHeight + 16;

  ctx.font = `800 ${titleSize}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = picked ? "#09090b" : "rgba(255, 255, 255, 0.86)";
  visibleTitleLines.forEach((line) => {
    ctx.fillText(line, centerX, cursorY, maxTitleWidth);
    cursorY += titleLineHeight;
  });

  if (subtitle) {
    cursorY += 8;
    ctx.fillStyle = picked ? "rgba(9, 9, 11, 0.68)" : "rgba(255, 255, 255, 0.58)";
    ctx.font = "500 24px system-ui, -apple-system, sans-serif";
    fillTextFitted(ctx, subtitle, centerX, cursorY, maxTitleWidth, 24, 17, 500);
  }
  ctx.restore();
}

async function drawArtworkPanel(ctx, option, box, { picked, compact = false }) {
  const { x, y, width, height } = box;
  const label = getOptionLabel(option);

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();

  const imageSource = getOptionImage(option);
  const image = imageSource ? await loadImageSafe(imageSource) : null;
  if (image) {
    drawImageCover(ctx, image, x, y, width, height);
  } else {
    const placeholder = ctx.createLinearGradient(x, y, x + width, y + height);
    placeholder.addColorStop(0, "#27272a");
    placeholder.addColorStop(1, "#09090b");
    ctx.fillStyle = placeholder;
    ctx.fillRect(x, y, width, height);
  }

  if (!picked) {
    ctx.fillStyle = "rgba(9, 9, 11, 0.32)";
    ctx.fillRect(x, y, width, height);
  }

  const gradient = ctx.createLinearGradient(0, y + height * 0.48, 0, y + height);
  gradient.addColorStop(0, "rgba(9, 9, 11, 0)");
  gradient.addColorStop(1, "rgba(9, 9, 11, 0.9)");
  ctx.fillStyle = gradient;
  ctx.fillRect(x, y + height * 0.48, width, height * 0.52);

  if (picked) {
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = compact ? 4 : 5;
    ctx.strokeRect(x + ctx.lineWidth / 2, y + ctx.lineWidth / 2, width - ctx.lineWidth, height - ctx.lineWidth);

    const badgeWidth = compact ? 132 : 158;
    const badgeHeight = compact ? 38 : 46;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x + 24, y + 24, badgeWidth, badgeHeight);
    ctx.fillStyle = "#09090b";
    ctx.font = `800 ${compact ? 19 : 23}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("MY PICK", x + 24 + badgeWidth / 2, y + 24 + badgeHeight / 2);
  }

  const padding = compact ? 25 : 34;
  const availableWidth = width - padding * 2;
  const nameY = y + height - (label.subtitle ? (compact ? 92 : 108) : (compact ? 58 : 66));
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#ffffff";
  ctx.shadowColor = "rgba(0, 0, 0, 0.7)";
  ctx.shadowBlur = 10;
  fillTextFitted(ctx, label.name, x + padding, nameY, availableWidth, compact ? 32 : 40, compact ? 20 : 24);

  if (label.subtitle) {
    ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
    ctx.shadowBlur = 6;
    fillTextFitted(
      ctx,
      label.subtitle,
      x + padding,
      nameY + (compact ? 30 : 36),
      availableWidth,
      compact ? 20 : 24,
      compact ? 15 : 17,
      500
    );
  }
  ctx.restore();
}

function drawVersusBadge(ctx, x, y, size) {
  ctx.save();
  ctx.fillStyle = "#09090b";
  ctx.beginPath();
  ctx.arc(x, y, size, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${Math.round(size * 0.72)}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("VS", x, y + 1);
  ctx.restore();
}

function drawScoreBar(ctx, { x, y, width, percentA, percentB, selectedIndex, compact = false }) {
  const height = compact ? 26 : 34;
  const labelGap = compact ? 72 : 92;
  const barX = x + labelGap;
  const barWidth = width - labelGap * 2;
  const firstWidth = barWidth * (percentA / 100);
  const firstColor = selectedIndex === 0 ? "#ffffff" : "#3f3f46";
  const secondColor = selectedIndex === 1 ? "#ffffff" : "#3f3f46";

  ctx.save();
  ctx.textBaseline = "middle";
  ctx.font = `800 ${compact ? 26 : 32}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "left";
  ctx.fillText(`${percentA}%`, x, y + height / 2);
  ctx.textAlign = "right";
  ctx.fillText(`${percentB}%`, x + width, y + height / 2);

  ctx.fillStyle = "#27272a";
  ctx.fillRect(barX, y + (height - (compact ? 16 : 20)) / 2, barWidth, compact ? 16 : 20);
  ctx.fillStyle = firstColor;
  ctx.fillRect(barX, y + (height - (compact ? 16 : 20)) / 2, firstWidth, compact ? 16 : 20);
  ctx.fillStyle = secondColor;
  ctx.fillRect(barX + firstWidth, y + (height - (compact ? 16 : 20)) / 2, barWidth - firstWidth, compact ? 16 : 20);
  ctx.restore();
}

function drawThinSplitBar(ctx, { x, y, width, percentA, selectedIndex }) {
  const height = 10;
  const firstWidth = width * (percentA / 100);
  ctx.save();
  ctx.fillStyle = selectedIndex === 0 ? "#ffffff" : "#3f3f46";
  ctx.fillRect(x, y, firstWidth, height);
  ctx.fillStyle = selectedIndex === 1 ? "#ffffff" : "#3f3f46";
  ctx.fillRect(x + firstWidth, y, width - firstWidth, height);
  ctx.restore();
}

function drawFooter(ctx, width, height, totalVotes) {
  ctx.save();
  ctx.fillStyle = "rgba(255, 255, 255, 0.82)";
  ctx.font = "700 22px system-ui, -apple-system, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText("spinpapa.com", 48, height - 48);
  ctx.textAlign = "right";
  ctx.fillStyle = "#a1a1aa";
  ctx.font = "600 21px system-ui, -apple-system, sans-serif";
  ctx.fillText(totalVotes >= 25 ? `${totalVotes.toLocaleString()} votes` : "Vote your side", width - 48, height - 48);
  ctx.restore();
}

function drawBackground(ctx, width, height) {
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, "#09090b");
  gradient.addColorStop(0.55, "#141417");
  gradient.addColorStop(1, "#09090b");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
}

async function drawBinaryCard(ctx, { options, voteCounts, selectedOptionId, postTitle, totalVotes, isStory, width, height, useImageLayout }) {
  const optionA = options[0] || { text: "Option A" };
  const optionB = options[1] || { text: "Option B" };
  const idA = optionA._id ?? optionA.id;
  const idB = optionB._id ?? optionB.id;
  const countA = voteCounts[idA] || optionA.voteCount || 0;
  const countB = voteCounts[idB] || optionB.voteCount || 0;
  const total = countA + countB;
  const percentA = total ? Math.round((countA / total) * 100) : 50;
  const percentB = total ? 100 - percentA : 50;
  let selectedIndex = -1;
  if (selectedOptionId != null) {
    if (String(selectedOptionId) === String(idB)) selectedIndex = 1;
    else if (String(selectedOptionId) === String(idA)) selectedIndex = 0;
  }
  const labels = [getOptionLabel(optionA), getOptionLabel(optionB)];
  const headline = stripTrailingHashtags(stripHtml(postTitle).replace(/[\r\n]+/g, " ").trim());
  const title = headline.length <= 75
    ? headline
    : `${labels[0].name} vs ${labels[1].name}`;

  ctx.save();
  const headlineLayout = fitHeadline(ctx, title || "Who takes the crown?", width - 112, 2, isStory ? 54 : 48, 30);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const headlineLineHeight = headlineLayout.size * 1.12;
  const headlineY = isStory ? 136 : 112;
  headlineLayout.lines.forEach((line, index) => {
    ctx.fillText(line, width / 2, headlineY + (index - (headlineLayout.lines.length - 1) / 2) * headlineLineHeight);
  });
  ctx.restore();

  const artY = isStory ? 245 : 198;
  const artHeight = isStory ? 1344 : 756;
  if (isStory) {
    const panelHeight = artHeight / 2;
    const panelA = { x: 0, y: artY, width, height: panelHeight };
    const panelB = { x: 0, y: artY + panelHeight, width, height: panelHeight };
    if (useImageLayout) {
      await drawArtworkPanel(ctx, optionA, panelA, { picked: selectedIndex === 0 });
      await drawArtworkPanel(ctx, optionB, panelB, { picked: selectedIndex === 1 });
    } else {
      drawTypographicPanel(ctx, optionA, panelA, { picked: selectedIndex === 0, percentage: percentA });
      drawTypographicPanel(ctx, optionB, panelB, { picked: selectedIndex === 1, percentage: percentB });
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, artY + panelHeight - 2, width, 4);
    drawVersusBadge(ctx, width / 2, artY + panelHeight, 48);
    if (useImageLayout) {
      drawScoreBar(ctx, { x: 48, y: 1620, width: width - 96, percentA, percentB, selectedIndex });
    } else {
      drawThinSplitBar(ctx, { x: 48, y: 1632, width: width - 96, percentA, selectedIndex });
    }
  } else {
    const panelWidth = width / 2;
    const panelA = { x: 0, y: artY, width: panelWidth, height: artHeight };
    const panelB = { x: panelWidth, y: artY, width: panelWidth, height: artHeight };
    if (useImageLayout) {
      await drawArtworkPanel(ctx, optionA, panelA, { picked: selectedIndex === 0, compact: true });
      await drawArtworkPanel(ctx, optionB, panelB, { picked: selectedIndex === 1, compact: true });
    } else {
      drawTypographicPanel(ctx, optionA, panelA, { picked: selectedIndex === 0, percentage: percentA });
      drawTypographicPanel(ctx, optionB, panelB, { picked: selectedIndex === 1, percentage: percentB });
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(panelWidth - 2, artY, 4, artHeight);
    drawVersusBadge(ctx, panelWidth, artY + artHeight / 2, 42);
    if (useImageLayout) {
      drawScoreBar(ctx, { x: 48, y: 968, width: width - 96, percentA, percentB, selectedIndex, compact: true });
    } else {
      drawThinSplitBar(ctx, { x: 48, y: 976, width: width - 96, percentA, selectedIndex });
    }
  }

  drawFooter(ctx, width, height, totalVotes);
}

async function drawMultiOptionCard(ctx, { options, voteCounts, selectedOptionId, postTitle, totalVotes, isStory, width, height, useImageLayout }) {
  const count = options.length;
  const columns = 2;
  const top = isStory ? 260 : 205;
  const bottom = height - (isStory ? 220 : 170);
  const gap = isStory ? 18 : 12;
  const tileWidth = (width - gap * (columns - 1)) / columns;
  const tileHeight = (bottom - top - gap) / 2;
  const title = stripTrailingHashtags(stripHtml(postTitle).replace(/[\r\n]+/g, " ").trim()) || "Choose your side";

  ctx.save();
  const headlineLayout = fitHeadline(ctx, title, width - 96, 2, isStory ? 48 : 40, 26);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lineHeight = headlineLayout.size * 1.12;
  headlineLayout.lines.forEach((line, index) => {
    ctx.fillText(line, width / 2, 112 + (index - (headlineLayout.lines.length - 1) / 2) * lineHeight);
  });
  ctx.restore();

  for (let i = 0; i < count; i++) {
    const option = options[i];
    const id = option._id ?? option.id;
    const votes = voteCounts[id] || option.voteCount || 0;
    const percentage = totalVotes ? Math.round((votes / totalVotes) * 100) : Math.round(100 / count);
    const x = (i % columns) * (tileWidth + gap);
    const y = top + Math.floor(i / columns) * (tileHeight + gap);
    const box = { x, y, width: tileWidth, height: tileHeight };
    const picked = String(selectedOptionId) === String(id);
    if (useImageLayout) {
      await drawArtworkPanel(ctx, option, box, { picked, compact: true });
      ctx.save();
      ctx.fillStyle = "#ffffff";
      ctx.font = "800 28px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "right";
      ctx.textBaseline = "bottom";
      ctx.fillText(`${percentage}%`, x + tileWidth - 20, y + tileHeight - 20);
      ctx.restore();
    } else {
      drawTypographicPanel(ctx, option, box, { picked, percentage });
    }
  }

  drawFooter(ctx, width, height, totalVotes);
}

export async function generateDilemmaCard({
  postTitle = "",
  options = [],
  voteCounts = {},
  selectedOptionId = null,
  format = "story",
}) {
  if (typeof window === "undefined") return null;

  const isStory = format === "story";
  const width = 1080;
  const height = isStory ? 1920 : 1080;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  drawBackground(ctx, width, height);
  const safeOptions = options.slice(0, 4);
  const totalVotes = safeOptions.reduce((sum, option) => {
    const id = option._id ?? option.id;
    return sum + (voteCounts[id] || option.voteCount || 0);
  }, 0);
  const useImageLayout = safeOptions.every((option) => Boolean(getOptionImage(option)));

  if (safeOptions.length === 2) {
    await drawBinaryCard(ctx, {
      options: safeOptions,
      voteCounts,
      selectedOptionId,
      postTitle,
      totalVotes,
      isStory,
      width,
      height,
      useImageLayout,
    });
  } else if (safeOptions.length > 2) {
    await drawMultiOptionCard(ctx, {
      options: safeOptions,
      voteCounts,
      selectedOptionId,
      postTitle,
      totalVotes,
      isStory,
      width,
      height,
      useImageLayout,
    });
  } else {
    drawFooter(ctx, width, height, totalVotes);
  }

  const dataUrl = canvas.toDataURL("image/png", 0.95);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png", 0.95));
  return { dataUrl, blob };
}
