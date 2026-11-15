const DEFAULT_APP_ORIGINS = [
  "https://www.spinpapa.com",
  "https://spinpapa.com",
];

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function normalizeOrigin(value) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function isAllowedRequestOrigin(
  origin,
  {
    appOrigins = process.env.APP_ORIGINS,
    nextAuthUrl = process.env.NEXTAUTH_URL,
    nodeEnv = process.env.NODE_ENV,
  } = {}
) {
  if (typeof origin !== "string" || !origin || origin === "null") return false;
  const normalizedOrigin = normalizeOrigin(origin);
  if (!normalizedOrigin) return false;

  if (nodeEnv !== "production") {
    const hostname = new URL(normalizedOrigin).hostname;
    if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]") {
      return true;
    }
  }

  const configuredOrigins = [
    ...DEFAULT_APP_ORIGINS,
    nextAuthUrl,
    ...(appOrigins || "").split(","),
  ]
    .map((value) => normalizeOrigin(value?.trim()))
    .filter(Boolean);

  return configuredOrigins.includes(normalizedOrigin);
}

export function shouldCheckRequestOrigin(method, pathname) {
  if (!MUTATING_METHODS.has(String(method || "").toUpperCase())) return false;
  if (!pathname?.startsWith("/api/")) return false;

  // NextAuth validates its own CSRF token and provider state.
  if (pathname === "/api/auth" || pathname.startsWith("/api/auth/")) return false;

  return true;
}

export function shouldRejectRequestOrigin(method, pathname, origin, options) {
  return (
    shouldCheckRequestOrigin(method, pathname) &&
    !isAllowedRequestOrigin(origin, options)
  );
}