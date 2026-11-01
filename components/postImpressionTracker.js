"use client";

const STORAGE_KEY = "spinpapa-post-impressions";
const IMPRESSION_DELAY_MS = 1000;
const FLUSH_DELAY_MS = 2500;
const MAX_BATCH_SIZE = 40;
const MIN_VISIBLE_HEIGHT = 200;
const VISIBILITY_THRESHOLDS = Array.from({ length: 26 }, (_, index) => index / 100);

let observer = null;
let flushTimer = null;
let isFlushing = false;
const seenPostIds = new Set();
const observedElements = new Map();
const pendingPostIds = new Set();

function getUtcDay() {
  return new Date().toISOString().slice(0, 10);
}

function hasSeenPostId(postId) {
  const key = `${STORAGE_KEY}:${getUtcDay()}:${postId}`;
  if (seenPostIds.has(key)) return true;
  try {
    if (sessionStorage.getItem(key) === "1") {
      seenPostIds.add(key);
      return true;
    }
  } catch {
    // Continue with in-memory deduplication if storage is unavailable.
  }
  return false;
}

function scheduleFlush() {
  if (flushTimer || pendingPostIds.size === 0) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushPostImpressions();
  }, FLUSH_DELAY_MS);
}

function flushPostImpressions(useBeacon = false) {
  if (pendingPostIds.size === 0 || (isFlushing && !useBeacon)) return;

  if (useBeacon && typeof navigator.sendBeacon === "function") {
    while (pendingPostIds.size > 0) {
      const postIds = [...pendingPostIds].slice(0, MAX_BATCH_SIZE);
      const body = JSON.stringify({ postIds });
      let queued = false;
      try {
        queued = navigator.sendBeacon(
          "/api/post-impressions",
          new Blob([body], { type: "application/json" })
        );
      } catch {
        break;
      }

      if (!queued) break;
      postIds.forEach((postId) => pendingPostIds.delete(postId));
    }

    if (pendingPostIds.size === 0) return;
  }

  if (isFlushing) {
    scheduleFlush();
    return;
  }

  const postIds = [...pendingPostIds].slice(0, MAX_BATCH_SIZE);
  postIds.forEach((postId) => pendingPostIds.delete(postId));
  const body = JSON.stringify({ postIds });
  isFlushing = true;
  fetch("/api/post-impressions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
  })
    .then((response) => {
      if (!response.ok) throw new Error("Post impression batch failed");
    })
    .catch(() => {})
    .finally(() => {
      isFlushing = false;
      scheduleFlush();
    });
}

function recordPostImpression(postId) {
  if (hasSeenPostId(postId)) return;

  const key = `${STORAGE_KEY}:${getUtcDay()}:${postId}`;
  seenPostIds.add(key);
  try {
    sessionStorage.setItem(key, "1");
  } catch {
    // In-memory deduplication still prevents repeats during this page session.
  }

  pendingPostIds.add(postId);
  if (pendingPostIds.size >= MAX_BATCH_SIZE) {
    flushPostImpressions();
  } else {
    scheduleFlush();
  }
}

function getObserver() {
  if (observer || typeof IntersectionObserver === "undefined") return observer;

  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const state = observedElements.get(entry.target);
        if (!state) continue;

        const hasQualifiedVisibility =
          entry.intersectionRatio >= 0.25 ||
          (entry.intersectionRect.height >= MIN_VISIBLE_HEIGHT && entry.intersectionRect.width >= 100);

        if (entry.isIntersecting && hasQualifiedVisibility) {
          state.visible = true;
          if (!state.timer) {
            state.timer = setTimeout(() => {
              state.timer = null;
              if (state.visible) recordPostImpression(state.postId);
            }, IMPRESSION_DELAY_MS);
          }
        } else {
          state.visible = false;
          clearTimeout(state.timer);
          state.timer = null;
        }
      }
    },
    { threshold: VISIBILITY_THRESHOLDS }
  );

  return observer;
}

export function observePostImpression(element, postId) {
  if (!element || !postId || typeof IntersectionObserver === "undefined") {
    return () => {};
  }

  if (hasSeenPostId(postId)) return () => {};

  const sharedObserver = getObserver();
  if (!sharedObserver) return () => {};

  const state = { postId, timer: null, visible: false };
  observedElements.set(element, state);
  sharedObserver.observe(element);

  return () => {
    clearTimeout(state.timer);
    observedElements.delete(element);
    sharedObserver.unobserve(element);

    if (observedElements.size === 0) {
      sharedObserver.disconnect();
      observer = null;
    }
  };
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => flushPostImpressions(true));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushPostImpressions(true);
  });
}