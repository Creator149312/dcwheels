import { ImageResponse } from "next/og";

export const runtime = "edge";

const WIDTH = 1200;
const HEIGHT = 630;

function clamp(str, max) {
  const clean = String(str || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.length > max ? `${clean.slice(0, max - 1).trim()}…` : clean;
}

const THEME_BY_TYPE = {
  post: {
    label: "DISCUSSION",
    accent: "#38bdf8",
    pillBg: "rgba(56, 189, 248, 0.16)",
    pillBorder: "rgba(56, 189, 248, 0.45)",
    glow: "rgba(56, 189, 248, 0.22)",
  },
  poll: {
    label: "VS POLL",
    accent: "#f472b6",
    pillBg: "rgba(244, 114, 182, 0.16)",
    pillBorder: "rgba(244, 114, 182, 0.45)",
    glow: "rgba(244, 114, 182, 0.22)",
  },
  wheel: {
    label: "PICKER WHEEL",
    accent: "#a78bfa",
    pillBg: "rgba(167, 139, 250, 0.18)",
    pillBorder: "rgba(167, 139, 250, 0.48)",
    glow: "rgba(167, 139, 250, 0.24)",
  },
  list: {
    label: "LIST",
    accent: "#34d399",
    pillBg: "rgba(52, 211, 153, 0.16)",
    pillBorder: "rgba(52, 211, 153, 0.45)",
    glow: "rgba(52, 211, 153, 0.22)",
  },
  default: {
    label: "SPIN, TALK & DECIDE",
    accent: "#60a5fa",
    pillBg: "rgba(96, 165, 250, 0.16)",
    pillBorder: "rgba(96, 165, 250, 0.45)",
    glow: "rgba(96, 165, 250, 0.24)",
  },
};

export async function GET(request) {
  const { searchParams } = new URL(request.url);

  const rawType = (searchParams.get("type") || "default").toLowerCase();
  const pollRaw = searchParams.get("poll") || "";
  const pollChoices = pollRaw
    .split("|")
    .map((s) => clamp(s, 36))
    .filter(Boolean)
    .slice(0, 2);

  const effectiveType =
    rawType === "post" && pollChoices.length === 2
      ? "poll"
      : THEME_BY_TYPE[rawType]
        ? rawType
        : "default";

  const theme = THEME_BY_TYPE[effectiveType];
  const badge = clamp(searchParams.get("badge"), 32) || theme.label;
  const title =
    clamp(searchParams.get("title"), 110) ||
    (effectiveType === "default"
      ? "Spin, Talk & Decide with Fandoms"
      : "Join the conversation on Spinpapa");
  const sub = clamp(searchParams.get("sub"), 155);
  const author = clamp(searchParams.get("author"), 40);
  const meta = clamp(searchParams.get("meta"), 48);

  const items = (searchParams.get("items") || "")
    .split("|")
    .map((s) => clamp(s, 36))
    .filter(Boolean)
    .slice(0, 4);

  const titleFontSize =
    title.length > 80 ? 40 : title.length > 48 ? 48 : 56;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 64px",
          background: "linear-gradient(135deg, #090d16 0%, #111827 55%, #0f172a 100%)",
          color: "#f8fafc",
          fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
          position: "relative",
        }}
      >
        {/* Subtle ambient accent glow (radial-gradient avoids Satori software blur) */}
        <div
          style={{
            position: "absolute",
            top: "-140px",
            right: "-100px",
            width: "560px",
            height: "560px",
            borderRadius: "9999px",
            background: `radial-gradient(circle, ${theme.glow} 0%, rgba(15, 23, 42, 0) 70%)`,
            display: "flex",
          }}
        />

        {/* Top row: Brand + Content Type Badge */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            <div
              style={{
                width: "44px",
                height: "44px",
                borderRadius: "12px",
                background: "linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "24px",
                fontWeight: 800,
                color: "#ffffff",
              }}
            >
              S
            </div>
            <div
              style={{
                fontSize: "28px",
                fontWeight: 800,
                letterSpacing: "-0.02em",
                color: "#ffffff",
                display: "flex",
              }}
            >
              Spinpapa
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              padding: "10px 22px",
              borderRadius: "9999px",
              background: theme.pillBg,
              border: `2px solid ${theme.pillBorder}`,
              color: theme.accent,
              fontSize: "20px",
              fontWeight: 800,
              letterSpacing: "0.06em",
              textTransform: "uppercase",
            }}
          >
            {badge}
          </div>
        </div>

        {/* Middle: Core Content */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "22px",
            marginTop: "12px",
            marginBottom: "12px",
          }}
        >
          {author ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "12px",
                fontSize: "24px",
                fontWeight: 700,
                color: "#cbd5e1",
              }}
            >
              <div
                style={{
                  width: "36px",
                  height: "36px",
                  borderRadius: "9999px",
                  background: "rgba(255,255,255,0.12)",
                  border: "1px solid rgba(255,255,255,0.2)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "18px",
                  fontWeight: 800,
                  color: "#f8fafc",
                }}
              >
                {author.charAt(0).toUpperCase()}
              </div>
              <span style={{ display: "flex" }}>{author}</span>
            </div>
          ) : null}

          <div
            style={{
              fontSize: `${titleFontSize}px`,
              fontWeight: 800,
              lineHeight: 1.18,
              letterSpacing: "-0.025em",
              color: "#ffffff",
              display: "flex",
            }}
          >
            {title}
          </div>

          {/* VS Poll Choices */}
          {pollChoices.length === 2 ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "18px",
                marginTop: "6px",
              }}
            >
              <div
                style={{
                  flex: 1,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "20px 24px",
                  borderRadius: "18px",
                  background: "rgba(59, 130, 246, 0.18)",
                  border: "2px solid rgba(59, 130, 246, 0.5)",
                  fontSize: "28px",
                  fontWeight: 800,
                  color: "#ffffff",
                }}
              >
                {pollChoices[0]}
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: "56px",
                  height: "56px",
                  borderRadius: "9999px",
                  background: "#f43f5e",
                  fontSize: "22px",
                  fontWeight: 900,
                  color: "#ffffff",
                }}
              >
                VS
              </div>
              <div
                style={{
                  flex: 1,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "20px 24px",
                  borderRadius: "18px",
                  background: "rgba(244, 114, 182, 0.18)",
                  border: "2px solid rgba(244, 114, 182, 0.5)",
                  fontSize: "28px",
                  fontWeight: 800,
                  color: "#ffffff",
                }}
              >
                {pollChoices[1]}
              </div>
            </div>
          ) : null}

          {/* Wheel / List Preview Chips */}
          {pollChoices.length !== 2 && items.length > 0 ? (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "12px",
                marginTop: "4px",
              }}
            >
              {items.map((item, idx) => (
                <div
                  key={`${item}-${idx}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    padding: "12px 20px",
                    borderRadius: "14px",
                    background: "rgba(255, 255, 255, 0.08)",
                    border: "1px solid rgba(255, 255, 255, 0.16)",
                    fontSize: "22px",
                    fontWeight: 700,
                    color: "#e2e8f0",
                  }}
                >
                  {effectiveType === "list" ? (
                    <span style={{ color: theme.accent, fontWeight: 900 }}>
                      #{idx + 1}
                    </span>
                  ) : null}
                  <span>{item}</span>
                </div>
              ))}
            </div>
          ) : null}

          {/* Optional Subtitle (only when no poll/items already filling middle) */}
          {sub && pollChoices.length !== 2 && items.length === 0 ? (
            <div
              style={{
                fontSize: "26px",
                fontWeight: 500,
                lineHeight: 1.4,
                color: "#94a3b8",
                display: "flex",
              }}
            >
              {sub}
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid rgba(255, 255, 255, 0.12)",
            paddingTop: "20px",
            width: "100%",
          }}
        >
          <div
            style={{
              fontSize: "22px",
              fontWeight: 700,
              color: "#94a3b8",
              display: "flex",
            }}
          >
            {meta || "Tap to open on Spinpapa"}
          </div>
          <div
            style={{
              fontSize: "22px",
              fontWeight: 800,
              color: theme.accent,
              display: "flex",
            }}
          >
            spinpapa.com
          </div>
        </div>
      </div>
    ),
    {
      width: WIDTH,
      height: HEIGHT,
      headers: {
        "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
      },
    }
  );
}
