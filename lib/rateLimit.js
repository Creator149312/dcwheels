// In-process rate limiter.
//
// Previously this module hit MongoDB on every request (one findOneAndUpdate,
// sometimes a follow-up updateOne + upsert). That doubled the DB write
// volume on hot paths like /api/track-view, /api/reactiontest/toggle and
// /api/history/visit — each of which already does its own real write.
//
// Per-instance memory is the fallback; selected high-impact rules can use
// Upstash for cross-instance counters when its REST credentials are present.
// In-memory limits still provide a useful abuse-prevention backstop:
//   • On Vercel, each serverless instance warm-lives for a few minutes and
//     handles many requests; an attacker hitting the same IP hard from one
//     client will reuse the same instance most of the time.
//   • If traffic is sharded across N instances, each instance sees 1/N of
//     that IP's requests, so the effective cap is N × limit. That's still
//     a cap — scrapers and accidental loops are blocked, which is the
//     point. The limits below already include plenty of headroom.
//   • The shared rules use Upstash's atomic INCR/PEXPIRE script when configured.
//
// Memory footprint: each entry is ~80 bytes; at 100k distinct (ip,rule)
// keys that's ~8MB. We prune on access so idle keys fall off.

const RULES = [
  { pattern: /^\/api\/account\//, limit: 10, window: 60_000, shared: true },
  { pattern: /^\/api\/reactiontest\/toggle/, limit: 60, window: 60_000 },
  { pattern: /^\/api\/follow/, limit: 30, window: 60_000 },
  { pattern: /^\/api\/history\/visit/, limit: 60, window: 60_000 },

  // Wheel mutation endpoints (POST new wheel, PUT/DELETE existing wheel)
  { pattern: /^\/api\/wheel$/, limit: 15, window: 60_000 },
  { pattern: /^\/api\/wheel\/[^\/]+$/, limit: 30, window: 60_000 },

  // Writes that create blob-storage artefacts. Aggressive cap — abusive
  // uploads are the single most expensive write path (sharp re-encode +
  // blob bandwidth + storage).
  { pattern: /^\/api\/upload\//, limit: 20, window: 60_000, shared: true },
  { pattern: /^\/api\/upload-segment-image$/, limit: 20, window: 60_000, shared: true },

  // Public read endpoints — cache layer absorbs most load, but a scraper
  // hitting with cache-busting query params could still thrash Atlas
  // Search. Per-IP cap is a cheap backstop.
  { pattern: /^\/api\/wheel\/search\//, limit: 120, window: 60_000 },
  { pattern: /^\/api\/wheel\/suggest/, limit: 180, window: 60_000 },
  { pattern: /^\/api\/track-view/, limit: 120, window: 60_000 },
  { pattern: /^\/api\/audience\/track$/, limit: 60, window: 60_000 },
  { pattern: /^\/api\/post-impressions$/, limit: 30, window: 60_000 },

  // Public metrics are easy to inflate from scripts; keep these counters
  // shared across serverless instances when Upstash is configured.
  { pattern: /^\/api\/activity\/[^\/]+\/[^\/]+\/share$/, limit: 30, window: 60_000, shared: true },
  { pattern: /^\/api\/wheel-analytics\/quiz-completion$/, limit: 20, window: 60_000, shared: true },

  // AI endpoints hit OpenAI on every call — each request costs real money.
  // Aggressive cap, shared across all /api/ai/* sub-paths. Combined with
  // the auth gate inside each route this prevents a logged-in user from
  // burning the budget in a tight loop.
  { pattern: /^\/api\/ai\//, limit: 15, window: 60_000, shared: true },

  // Admin/maintenance endpoints. Each route already gates on isAdminSession
  // but a per-IP cap is a cheap backstop against accidental loops.
  { pattern: /^\/api\/admin\//, limit: 60, window: 60_000 },

  // Comments are cheap but spammy. Cap writes per IP to prevent abuse
  // without penalizing normal discussion.
  { pattern: /^\/api\/comments$/, limit: 10, window: 60_000 },
  { pattern: /^\/api\/comments\//, limit: 10, window: 60_000 },

  // Unified list mutations and creation/forking
  { pattern: /^\/api\/unifiedlist/, limit: 25, window: 60_000 },

  // Wheel spin analytics tracking (per-IP cap against automated spin flooding)
  { pattern: /^\/api\/wheel-analytics\/spin/, limit: 120, window: 60_000 },

  // Community post creation
  { pattern: /^\/api\/post\/create/, limit: 15, window: 60_000 },

  // Poll voting (both registered and frictionless guest sessions)
  { pattern: /^\/api\/post\/[^\/]+\/vote$/, limit: 60, window: 60_000, shared: true },

  // Community content reporting — prevents report spamming
  { pattern: /^\/api\/report/, limit: 10, window: 60_000 },
];

// Map<string, { count: number, resetAt: number }>
// Lives on globalThis so it survives Next.js hot reloads in dev and
// is shared across all route modules within one serverless instance.
const store =
  globalThis.__rateLimitStore || (globalThis.__rateLimitStore = new Map());

// Cap map size to prevent unbounded growth from scanners hitting unique IPs.
// When the cap is hit we drop a handful of oldest entries. This is O(1)
// amortized because Map preserves insertion order.
const MAX_ENTRIES = 50_000;

function pruneIfNeeded() {
  if (store.size < MAX_ENTRIES) return;
  const toDrop = Math.ceil(MAX_ENTRIES * 0.1);
  let i = 0;
  for (const k of store.keys()) {
    store.delete(k);
    if (++i >= toDrop) break;
  }
}

export function getIpFromRequest(req) {
  const forwarded =
    req.headers?.get?.("x-forwarded-for") ||
    req.headers?.["x-forwarded-for"];
  if (forwarded) return String(forwarded).split(",")[0].trim();
  return "unknown";
}

/**
 * Returns { limited: false } or { limited: true, retryAfter: <seconds> }.
 * May use an async shared counter; callers await it before doing expensive work.
 */
export async function checkRateLimit(ip, path) {
  const rule = RULES.find((r) => r.pattern.test(path));
  if (!rule) return { limited: false };

  if (rule.shared) {
    const sharedResult = await checkSharedRateLimit(ip, rule);
    if (sharedResult) return sharedResult;
  }

  const key = `${ip}:${rule.pattern.source}`;
  const now = Date.now();
  const entry = store.get(key);

  if (!entry || entry.resetAt <= now) {
    // No active window, or the previous window expired — start fresh.
    pruneIfNeeded();
    store.set(key, { count: 1, resetAt: now + rule.window });
    return { limited: false };
  }

  entry.count++;
  if (entry.count > rule.limit) {
    const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
    return { limited: true, retryAfter };
  }

  return { limited: false };
}

async function checkSharedRateLimit(ip, rule) {
  const restUrl = process.env.UPSTASH_REDIS_REST_URL;
  const restToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!restUrl || !restToken) return null;

  const script =
    "local n=redis.call('INCR',KEYS[1]); " +
    "if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]); end; " +
    "return {n,redis.call('PTTL',KEYS[1])}";
  const key = `spinpapa:rate-limit:${rule.pattern.source}:${ip}`;

  try {
    const response = await fetch(`${restUrl.replace(/\/+$/, "")}/`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${restToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["EVAL", script, "1", key, String(rule.window)]),
    });
    if (!response.ok) throw new Error(`Upstash returned ${response.status}`);

    const payload = await response.json();
    if (payload.error || !Array.isArray(payload.result)) {
      throw new Error(payload.error || "Invalid Upstash rate-limit response");
    }

    const [count, ttlMs] = payload.result.map(Number);
    if (!Number.isFinite(count)) throw new Error("Invalid Upstash rate-limit count");
    return count > rule.limit
      ? { limited: true, retryAfter: Math.max(1, Math.ceil(Number(ttlMs) / 1000)) }
      : { limited: false };
  } catch (error) {
    if (!globalThis.__rateLimitStoreWarningLogged) {
      console.warn("Shared rate limiter unavailable; using per-instance memory fallback:", error.message);
      globalThis.__rateLimitStoreWarningLogged = true;
    }
    return null;
  }
}

/**
 * Simple action-scoped rate limiter using the same in-memory store.
 * Use this inside Server Actions where there is no request path to key on.
 * Key can be an email, an IP, or a composite like `forgot:${email}`.
 */
export async function checkActionRateLimit(key, limit = 5, windowMs = 60 * 60 * 1000) {
  if (!key) return { limited: false };

  const now = Date.now();
  const entry = store.get(key);

  if (!entry || entry.resetAt <= now) {
    pruneIfNeeded();
    store.set(key, { count: 1, resetAt: now + windowMs });
    return { limited: false };
  }

  entry.count++;
  if (entry.count > limit) {
    const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
    return { limited: true, retryAfter };
  }

  return { limited: false };
}

/**
 * Clear an action-scoped rate limit entry.
 * Useful when an action succeeds (e.g., successful login clears failed attempts).
 */
export function clearActionRateLimit(key) {
  if (!key) return;
  store.delete(key);
}

/**
 * Helper: return a 429 response from an API route.
 */
export function rateLimitResponse(retryAfter = 60) {
  return Response.json(
    { error: "Too many requests. Please slow down." },
    {
      status: 429,
      headers: { "Retry-After": String(retryAfter), "Content-Type": "application/json" },
    }
  );
}
