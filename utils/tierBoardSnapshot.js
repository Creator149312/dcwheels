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

export async function renderTierBoardSnapshot({ title = "Tier List", tiers, items = [] }) {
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

  // Layout constants (1080px wide crisp card)
  const W = 1080;
  const PAD = 28;
  const HEADER_H = 74;
  const FOOTER_H = 38;
  const LABEL_W = 104;
  const CARD_W = 92;
  const CARD_H = 122;
  const CARD_GAP = 10;
  const ROW_PAD = 12;
  const BOARD_W = W - PAD * 2;
  const CONTENT_W = BOARD_W - LABEL_W - ROW_PAD * 2;
  const CARDS_PER_ROW = Math.max(1, Math.floor((CONTENT_W + CARD_GAP) / (CARD_W + CARD_GAP)));

  // Preload all tiered item images in parallel
  const tieredList = activeTiers.flatMap((t) => grouped[t.key] || []);
  const imageMap = new Map();
  await Promise.all(
    tieredList.map(async (item) => {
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
    })
  );

  // Compute each tier row height
  const rowHeights = activeTiers.map((t) => {
    const count = (grouped[t.key] || []).length;
    const subRows = Math.max(1, Math.ceil(count / CARDS_PER_ROW));
    return Math.max(CARD_H + ROW_PAD * 2, subRows * CARD_H + (subRows - 1) * CARD_GAP + ROW_PAD * 2);
  });

  const boardH = rowHeights.reduce((sum, h) => sum + h, 0);
  const H = PAD + HEADER_H + boardH + FOOTER_H + PAD;

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  // Background
  ctx.fillStyle = "#0F1117";
  ctx.fillRect(0, 0, W, H);

  // Title Header
  ctx.fillStyle = "#F8FAFC";
  ctx.font = "800 30px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  ctx.textBaseline = "middle";
  const titleLines = wrapText(ctx, title, W - PAD * 2 - 140, 1);
  ctx.fillText(titleLines[0], PAD, PAD + HEADER_H / 2 - 4);

  // Subtle badge top-right
  ctx.fillStyle = "#94A3B8";
  ctx.font = "700 16px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText("TIER LIST", W - PAD, PAD + HEADER_H / 2 - 4);
  ctx.textAlign = "left";

  // Board container
  const boardX = PAD;
  const boardY = PAD + HEADER_H;
  ctx.save();
  drawRoundedRect(ctx, boardX, boardY, BOARD_W, boardH, 18);
  ctx.clip();

  ctx.fillStyle = "#181B24";
  ctx.fillRect(boardX, boardY, BOARD_W, boardH);

  let y = boardY;
  activeTiers.forEach((tier, idx) => {
    const rowH = rowHeights[idx];
    const rowItems = grouped[tier.key] || [];

    // Tier label cell
    ctx.fillStyle = tier.color || "#3B82F6";
    ctx.fillRect(boardX, y, LABEL_W, rowH);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = "900 34px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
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
      drawRoundedRect(ctx, cx, cy, CARD_W, CARD_H, 10);
      ctx.clip();

      if (img) {
        // Object-cover crop
        const scale = Math.max(CARD_W / img.width, CARD_H / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        const dx = cx + (CARD_W - dw) / 2;
        const dy = cy + (CARD_H - dh) / 2;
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
        ctx.font = "900 28px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText((itemTitle || "?").charAt(0).toUpperCase(), cx + CARD_W / 2, cy + CARD_H / 2 - 14);
      }

      // Bottom caption gradient
      const grad = ctx.createLinearGradient(cx, cy + CARD_H - 46, cx, cy + CARD_H);
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(1, "rgba(0,0,0,0.88)");
      ctx.fillStyle = grad;
      ctx.fillRect(cx, cy + CARD_H - 46, CARD_W, 46);

      ctx.fillStyle = "#FFFFFF";
      ctx.font = "700 11px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      const lines = wrapText(ctx, itemTitle, CARD_W - 10, 2);
      lines.forEach((line, lineIdx) => {
        const lineY = cy + CARD_H - 6 - (lines.length - 1 - lineIdx) * 13;
        ctx.fillText(line, cx + CARD_W / 2, lineY);
      });
      ctx.textAlign = "left";
      ctx.restore();

      // Subtle card border
      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      ctx.lineWidth = 1;
      drawRoundedRect(ctx, cx, cy, CARD_W, CARD_H, 10);
      ctx.stroke();
    });

    y += rowH;
  });

  ctx.restore();

  // Board outer border
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, boardX, boardY, BOARD_W, boardH, 18);
  ctx.stroke();

  // Footer attribution
  ctx.fillStyle = "#64748B";
  ctx.font = "600 14px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillText("Made on SpinPapa — Rank it your way", PAD, boardY + boardH + FOOTER_H / 2 + 4);

  return canvas.toDataURL("image/jpeg", 0.9);
}
