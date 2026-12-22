/**
 * utils/tierBoardSnapshot.js
 *
 * Client-side HTML5 Canvas renderer that converts a Tier Board into a
 * crisp, shareable JPEG data URL for 1-click posting to the feed.
 * Gracefully falls back to styled text cards if an external image blocks CORS.
 */

const DEFAULT_TIERS = [
  { key: "S", label: "S", color: "#EF4444" },
  { key: "A", label: "A", color: "#F97316" },
  { key: "B", label: "B", color: "#EAB308" },
  { key: "C", label: "C", color: "#10B981" },
  { key: "D", label: "D", color: "#3B82F6" },
];

function loadImgElement(src, { crossOrigin = null, timeoutMs = 4500 } = {}) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    if (crossOrigin) img.crossOrigin = crossOrigin;
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      done(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      done(null);
    };
    img.src = src;
  });
}

async function loadImageWithTimeout(src, timeoutMs = 4500) {
  if (!src || typeof src !== "string") return null;

  // 1. Data URLs and same-origin paths load directly with zero CORS issues
  if (src.startsWith("data:") || src.startsWith("/")) {
    return loadImgElement(src, { timeoutMs });
  }

  // 2. For external https URLs, load via our same-origin allowlisted proxy first
  //    (AniList, TMDB, RAWG, etc. don't send CORS headers, so direct canvas loads fail).
  //    Fall back to direct CORS load for any non-allowlisted CORS-enabled host.
  if (/^https:\/\//i.test(src)) {
    const proxiedUrl = `/api/image-proxy?url=${encodeURIComponent(src)}`;
    const proxied = await loadImgElement(proxiedUrl, { timeoutMs });
    if (proxied) return proxied;

    return loadImgElement(src, { crossOrigin: "anonymous", timeoutMs: 2000 });
  }

  return loadImgElement(src, { crossOrigin: "anonymous", timeoutMs });
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(ctx, text, maxWidth, maxLines = 2) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) break;
    }
  }
  lines.push(current);

  if (lines.length > maxLines) {
    lines.length = maxLines;
  }
  // Ellipsize last line if still wider than maxWidth
  const lastIdx = lines.length - 1;
  while (lines[lastIdx].length > 1 && ctx.measureText(lines[lastIdx]).width > maxWidth) {
    lines[lastIdx] = `${lines[lastIdx].slice(0, -2)}…`;
  }
  return lines;
}

export async function renderTierBoardSnapshot({
  title = "Tier List",
  tiers,
  items = [],
}) {
  const activeTiers = Array.isArray(tiers) && tiers.length ? tiers : DEFAULT_TIERS;

  const grouped = {};
  activeTiers.forEach((t) => {
    grouped[t.key] = [];
  });
  items.forEach((item) => {
    if (item.tier && grouped[item.tier]) {
      grouped[item.tier].push(item);
    }
  });

  // TierMaker-inspired layout: wide 1200px canvas, tight gutters, and adaptive
  // 5–8 columns so small and large tier lists stay near 1:1–4:5 in the feed.
  const W = 1200;
  const PAD = 16;
  const HEADER_H = 56;
  const LABEL_W = 88;
  const CARD_GAP = 5;
  const ROW_PAD = 6;
  const MAX_SUB_ROWS_PER_TIER = 4;
  const CARD_ASPECT_RATIO = 1.15; // Balanced ratio for characters, posters, and box art

  const totalTieredItems = activeTiers.reduce((sum, t) => sum + (grouped[t.key] || []).length, 0);
  const maxTierCount = activeTiers.reduce(
    (max, t) => Math.max(max, (grouped[t.key] || []).length),
    0
  );

  let CARDS_PER_ROW = 8;
  if (totalTieredItems <= 15 && maxTierCount <= 5) {
    CARDS_PER_ROW = 5;
  } else if (totalTieredItems <= 24 && maxTierCount <= 6) {
    CARDS_PER_ROW = 6;
  } else if (totalTieredItems <= 36) {
    CARDS_PER_ROW = 7;
  }

  const BOARD_W = W - PAD * 2;
  const CONTENT_W = BOARD_W - LABEL_W - ROW_PAD * 2;
  const CARD_W = Math.floor((CONTENT_W - CARD_GAP * (CARDS_PER_ROW - 1)) / CARDS_PER_ROW);
  const CARD_H = Math.round(CARD_W * CARD_ASPECT_RATIO);
  const MAX_ITEMS_PER_TIER = CARDS_PER_ROW * MAX_SUB_ROWS_PER_TIER;

  // Prepare visible items per tier (safety valve only for extreme lists)
  const tierSlices = activeTiers.map((t) => {
    const all = grouped[t.key] || [];
    if (all.length > MAX_ITEMS_PER_TIER) {
      return {
        visible: all.slice(0, MAX_ITEMS_PER_TIER - 1),
        overflowCount: all.length - (MAX_ITEMS_PER_TIER - 1),
      };
    }
    return { visible: all, overflowCount: 0 };
  });

  // Preload only visible tiered item images with bounded concurrency (6 at a time)
  const visibleList = tierSlices.flatMap((s) => s.visible);
  const imageMap = new Map();
  const brandLogoPromise = loadImageWithTimeout("/logo/spin-wheel-logo.png", 1800);
  const IMAGE_CONCURRENCY = 6;
  let nextIdx = 0;
  await Promise.all(
    Array.from({ length: Math.min(IMAGE_CONCURRENCY, visibleList.length) }, async () => {
      while (nextIdx < visibleList.length) {
        const item = visibleList[nextIdx++];
        const id = String(item._id || item.name || item.word);
        const src =
          item.type === "entity"
            ? item.image
            : item.wordData?.startsWith("data:image") || item.wordData?.startsWith("http")
            ? item.wordData
            : null;
        if (src) {
          const loaded = await loadImageWithTimeout(src);
          if (loaded) imageMap.set(id, loaded);
        }
      }
    })
  );
  const brandLogo = await brandLogoPromise;

  // Compute each tier row height (empty tiers stay compact)
  const EMPTY_ROW_H = Math.min(CARD_H + ROW_PAD * 2, 72);
  const rowHeights = tierSlices.map(({ visible, overflowCount }) => {
    const slotCount = visible.length + (overflowCount > 0 ? 1 : 0);
    if (slotCount === 0) return EMPTY_ROW_H;
    const subRows = Math.ceil(slotCount / CARDS_PER_ROW);
    return subRows * CARD_H + (subRows - 1) * CARD_GAP + ROW_PAD * 2;
  });

  const boardH = rowHeights.reduce((sum, h) => sum + h, 0);
  const H = PAD + HEADER_H + boardH + PAD;

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  // Background
  ctx.fillStyle = "#0F1117";
  ctx.fillRect(0, 0, W, H);

  // Title Header
  ctx.fillStyle = "#F8FAFC";
  ctx.font = "800 28px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  ctx.textBaseline = "middle";
  const titleLines = wrapText(ctx, title, W - PAD * 2 - 220, 1);
  ctx.fillText(titleLines[0], PAD, PAD + HEADER_H / 2 - 2);

  // Brand lockup in the header
  const brandPillW = 174;
  const brandPillH = 38;
  const brandPillX = W - PAD - brandPillW;
  const brandPillY = PAD + (HEADER_H - brandPillH) / 2;
  drawRoundedRect(ctx, brandPillX, brandPillY, brandPillW, brandPillH, brandPillH / 2);
  ctx.fillStyle = "#1B1F29";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 1;
  ctx.stroke();
  if (brandLogo) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(brandPillX + 25, brandPillY + brandPillH / 2, 13, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(brandLogo, brandPillX + 12, brandPillY + 6, 26, 26);
    ctx.restore();
  }
  ctx.fillStyle = "#F8FAFC";
  ctx.font = "800 17px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("SPINPAPA", brandPillX + 47, brandPillY + brandPillH / 2);
  ctx.textAlign = "left";

  // Board container
  const boardX = PAD;
  const boardY = PAD + HEADER_H;
  ctx.save();
  drawRoundedRect(ctx, boardX, boardY, BOARD_W, boardH, 14);
  ctx.clip();

  ctx.fillStyle = "#181B24";
  ctx.fillRect(boardX, boardY, BOARD_W, boardH);

  const cardRadius = CARD_W >= 140 ? 10 : 7;
  const captionFontSize = CARD_W >= 195 ? 20 : CARD_W >= 165 ? 18 : CARD_W >= 140 ? 16 : 14;
  const captionLineHeight = captionFontSize + 3;
  const captionGradH = Math.round(CARD_H * 0.4);

  let y = boardY;
  activeTiers.forEach((tier, idx) => {
    const rowH = rowHeights[idx];
    const { visible: rowItems, overflowCount } = tierSlices[idx];

    // Tier label cell
    ctx.fillStyle = tier.color || "#3B82F6";
    ctx.fillRect(boardX, y, LABEL_W, rowH);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = "900 32px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(tier.label || tier.key), boardX + LABEL_W / 2, y + rowH / 2);
    ctx.textAlign = "left";

    // Row divider
    if (idx > 0) {
      ctx.fillStyle = "rgba(255,255,255,0.08)";
      ctx.fillRect(boardX, y, BOARD_W, 1.5);
    }

    // Draw cards
    rowItems.forEach((item, i) => {
      const col = i % CARDS_PER_ROW;
      const subRow = Math.floor(i / CARDS_PER_ROW);
      const cx = boardX + LABEL_W + ROW_PAD + col * (CARD_W + CARD_GAP);
      const cy = y + ROW_PAD + subRow * (CARD_H + CARD_GAP);
      const itemTitle = item.type === "word" ? item.word : item.name || "Item";
      const id = String(item._id || item.name || item.word);
      const img = imageMap.get(id);

      ctx.save();
      drawRoundedRect(ctx, cx, cy, CARD_W, CARD_H, cardRadius);
      ctx.clip();

      if (img) {
        // Object-cover crop anchored toward upper-third for portraits/characters
        const scale = Math.max(CARD_W / img.width, CARD_H / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        const dx = cx + (CARD_W - dw) / 2;
        const dy = cy + (CARD_H - dh) * 0.18;
        try {
          ctx.drawImage(img, dx, dy, dw, dh);
        } catch {
          ctx.fillStyle = "#262B3A";
          ctx.fillRect(cx, cy, CARD_W, CARD_H);
        }
      } else {
        ctx.fillStyle = "#262B3A";
        ctx.fillRect(cx, cy, CARD_W, CARD_H);
        ctx.fillStyle = "#CBD5E1";
        ctx.font = `900 ${Math.round(CARD_W * 0.3)}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText((itemTitle || "?").charAt(0).toUpperCase(), cx + CARD_W / 2, cy + CARD_H / 2 - 10);
      }

      // Bottom caption gradient + crisp 2-line title with subtle shadow
      const grad = ctx.createLinearGradient(cx, cy + CARD_H - captionGradH, cx, cy + CARD_H);
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(1, "rgba(0,0,0,0.88)");
      ctx.fillStyle = grad;
      ctx.fillRect(cx, cy + CARD_H - captionGradH, CARD_W, captionGradH);

      ctx.fillStyle = "#FFFFFF";
      ctx.font = `700 ${captionFontSize}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.shadowColor = "rgba(0,0,0,0.85)";
      ctx.shadowBlur = 3;
      ctx.shadowOffsetY = 1;
      const lines = wrapText(ctx, itemTitle, CARD_W - 10, 2);
      lines.forEach((line, lineIdx) => {
        const lineY = cy + CARD_H - 6 - (lines.length - 1 - lineIdx) * captionLineHeight;
        ctx.fillText(line, cx + CARD_W / 2, lineY);
      });
      ctx.textAlign = "left";
      ctx.restore();

      // Subtle card border
      ctx.strokeStyle = "rgba(255,255,255,0.1)";
      ctx.lineWidth = 1;
      drawRoundedRect(ctx, cx, cy, CARD_W, CARD_H, cardRadius);
      ctx.stroke();
    });

    // Overflow "+N more" tile (only triggered on extreme tiers exceeding MAX_SUB_ROWS_PER_TIER)
    if (overflowCount > 0) {
      const i = rowItems.length;
      const col = i % CARDS_PER_ROW;
      const subRow = Math.floor(i / CARDS_PER_ROW);
      const cx = boardX + LABEL_W + ROW_PAD + col * (CARD_W + CARD_GAP);
      const cy = y + ROW_PAD + subRow * (CARD_H + CARD_GAP);

      ctx.save();
      drawRoundedRect(ctx, cx, cy, CARD_W, CARD_H, cardRadius);
      ctx.fillStyle = "#232836";
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.14)";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = "#F8FAFC";
      ctx.font = `800 ${Math.round(CARD_W * 0.24)}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`+${overflowCount}`, cx + CARD_W / 2, cy + CARD_H / 2 - 8);

      ctx.fillStyle = "#94A3B8";
      ctx.font = `600 ${Math.max(11, captionFontSize)}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
      ctx.fillText("more", cx + CARD_W / 2, cy + CARD_H / 2 + 16);
      ctx.restore();
    }

    y += rowH;
  });

  ctx.restore();

  // Board outer border
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, boardX, boardY, BOARD_W, boardH, 14);
  ctx.stroke();

  return canvas.toDataURL("image/jpeg", 0.9);
}
