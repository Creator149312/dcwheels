/**
 * Industrial-standard feed interleaver.
 *
 * Major platforms (Instagram/YouTube/Facebook) use a "Rule-based Slotting" system.
 * This separates the DATA (Fetched from DB) from the PLACEMENT (UX rules).
 *
 * Target blend: 60% posts / 25% lists / 15% wheels over each 40-item cycle.
 * When posts are sparse, remaining wheels/lists fill the tail (each once).
 */
const FEED_MIX_PATTERN = [
  "post", "post", "list", "post", "post", "list", "post", "wheel",
  "post", "post", "list", "post", "wheel", "post", "list", "post",
  "post", "list", "post", "post", "list", "post", "wheel", "post",
  "post", "post", "list", "post", "post", "wheel", "list", "post",
  "post", "post", "list", "wheel", "post", "list", "wheel", "post",
];

function shouldInjectAd(absolutePos, firstAdPosition, adInterval) {
  if (firstAdPosition && firstAdPosition > 0) {
    if (absolutePos < firstAdPosition) return false;
    return (absolutePos - firstAdPosition) % adInterval === 0;
  }
  return absolutePos % adInterval === 0;
}

export function buildStandardFeed(items = [], options = {}) {
  const {
    topicPosition = 5,     // Batch-relative slot for the server-injected TopicPage card (after ~5 posts)
    adInterval = 7,        // Ads every 7 items
    firstAdPosition = 0,   // Optional 1-based position for the first ad (e.g. 2 -> ads at 2, 2+interval, ...)
    slotOffset = 0,        // Continue the mix pattern from a previous batch
  } = options;

  if (!items || items.length === 0) return [];

  // 1. Separate by category; each id enters exactly one queue exactly once.
  const posts = [];
  const wheels = [];
  const lists = [];
  const topics = [];
  const seen = new Set();

  items.forEach(item => {
    const id = String(item._id || item.id || "");
    if (!id || seen.has(id)) return;
    seen.add(id);
    const type = item.docType || item._docType || "post";
    if (type === "post") posts.push(item);
    else if (type === "wheel") wheels.push(item);
    else if (type === "topic") topics.push(item);
    else if (type === "list") {
      // Only entity lists with 5+ items are discovery-worthy.
      const hasMinItems = item.items && item.items.length >= 5;
      const isEntityList = item.items && item.items.some(i => i.type === "entity");
      if (hasMinItems && isEntityList) lists.push(item);
    }
  });

  // 2. Interleave: one placement per iteration, queues only move forward,
  // so an item can never be emitted twice.
  const finalFeed = [];
  const total = posts.length + wheels.length + lists.length + topics.length;
  let p = 0, w = 0, l = 0, t = 0;
  while (finalFeed.length < total) {
    if (t < topics.length && finalFeed.length === topicPosition) {
      finalFeed.push(topics[t++]);
      continue;
    }

    const preferredType =
      FEED_MIX_PATTERN[(slotOffset + finalFeed.length) % FEED_MIX_PATTERN.length];
    const fallbackTypes =
      preferredType === "post"
        ? ["post", "list", "wheel"]
        : preferredType === "list"
          ? ["list", "post", "wheel"]
          : ["wheel", "post", "list"];

    const nextType = fallbackTypes.find((type) =>
      type === "post" ? p < posts.length :
      type === "list" ? l < lists.length :
      w < wheels.length
    );

    if (nextType === "post") finalFeed.push(posts[p++]);
    else if (nextType === "list") finalFeed.push(lists[l++]);
    else if (nextType === "wheel") finalFeed.push(wheels[w++]);
    else if (t < topics.length) finalFeed.push(topics[t++]);
  }

  // 3. Ads on absolute positions so cadence continues across batches.
  const adInjectedFeed = [];
  finalFeed.forEach((item, index) => {
    adInjectedFeed.push(item);
    const absolutePos = slotOffset + index + 1;
    if (shouldInjectAd(absolutePos, firstAdPosition, adInterval) && index !== finalFeed.length - 1) {
      adInjectedFeed.push({
        isAdMarker: true,
        docType: "ad",
        id: `ad-${index}-${item.id || item._id}`
      });
    }
  });

  return adInjectedFeed;
}

export function buildStageAwareFeed(items = [], options = {}) {
  if (!items.some((item) => item._feedStage)) {
    return buildStandardFeed(items, options);
  }

  const stages = new Map();
  for (const item of items) {
    const stage = item._feedStage || "direct";
    if (!stages.has(stage)) stages.set(stage, []);
    stages.get(stage).push(item);
  }

  let slotOffset = options.slotOffset || 0;
  const feed = [];
  for (const stageItems of stages.values()) {
    const batch = buildStandardFeed(stageItems, { ...options, slotOffset });
    feed.push(...batch);
    slotOffset += batch.filter((item) => !item.isAdMarker).length;
  }
  return feed;
}

export function buildOrderedFeed(items = [], options = {}) {
  const { adInterval = 6, firstAdPosition = 0, slotOffset = 0 } = options;
  const stages = new Map();
  for (const item of items) {
    const stage = item._feedStage || "direct";
    if (!stages.has(stage)) stages.set(stage, []);
    stages.get(stage).push(item);
  }

  const feed = [];
  let contentOffset = slotOffset;
  for (const stageItems of stages.values()) {
    stageItems.forEach((item, index) => {
      feed.push(item);
      contentOffset += 1;
      if (shouldInjectAd(contentOffset, firstAdPosition, adInterval) && index < stageItems.length - 1) {
        feed.push({
          isAdMarker: true,
          docType: "ad",
          id: `ad-${contentOffset}-${item.id || item._id}`,
        });
      }
    });
  }
  return feed;
}

/**
 * Reorder a batch of feed items for the warm state: boost items whose tags,
 * community, or creator match the user's tracked affinities and follows, while
 * reserving a permanent discovery floor so the feed never becomes an echo chamber.
 *
 * @param {Array} items - raw feed items (before slotting)
 * @param {Object|null} affinityShares - { anime: 0.6, game: 0.3, ... } from getAffinityShares()
 * @param {number} discoveryFloor - fraction of items that must be non-affinity (default 15%)
 * @param {Object|null} followSignals - { communityIds: Set|Array, userIds: Set|Array }
 */
export function applyWarmOrder(
  items = [],
  affinityShares = null,
  discoveryFloor = 0.15,
  followSignals = null
) {
  if (items.length === 0) return items;

  const followedCommunities = followSignals?.communityIds
    ? new Set(followSignals.communityIds)
    : null;
  const followedUsers = followSignals?.userIds
    ? new Set(followSignals.userIds)
    : null;
  const hasFollows =
    (followedCommunities && followedCommunities.size > 0) ||
    (followedUsers && followedUsers.size > 0);

  if (!affinityShares && !hasFollows) return items;

  const scored = items.map((item, idx) => {
    const tags = item.tags || [];
    const contentType = item.contentRef?.type || null;
    let score = 0;

    if (affinityShares) {
      for (const [cat, share] of Object.entries(affinityShares)) {
        if (contentType === cat || tags.includes(cat)) score += share;
      }
    }

    if (followedCommunities && item.communityId && followedCommunities.has(String(item.communityId))) {
      score += 1.0;
    }

    if (followedUsers && item.userId && followedUsers.has(String(item.userId))) {
      score += 1.2;
    }

    return { item, score, idx };
  });

  // Boosted items first (ordered by score, preserving relative recency/hotScore on ties),
  // followed by unmatched items.
  const matched = scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .map((s) => s.item);
  const unmatched = scored.filter((s) => s.score === 0).map((s) => s.item);

  if (matched.length === 0) return items;

  // Discovery floor: interleave at least `floor` share of unmatched items
  // throughout, so a 90%-anime user still sees movies/games regularly.
  const floorCount = Math.max(1, Math.round(items.length * discoveryFloor));
  const discovery = unmatched.slice(0, floorCount);
  const rest = [...matched, ...unmatched.slice(floorCount)];

  // Sprinkle discovery items evenly across the warm feed
  const result = [...rest];
  discovery.forEach((d, idx) => {
    const pos = Math.min(result.length, Math.floor(((idx + 1) * result.length) / (floorCount + 1)));
    result.splice(pos, 0, d);
  });

  return result;
}

/**
 * Normalizes item IDs and types for consistent React key usage
 */
export function getFeedItemKey(item, index) {
  if (item.id === "home" || item._id === "home") return `home-feed-${index}`;
  return String(item.id || item._id || `item-${index}`);
}

/**
 * Distributes feed items to ensure a mix of wheels and posts.
 * Primarily used to interleave wheels into a post-heavy feed.
 */
export function distributeFeedItems(items = []) {
  if (!items || items.length === 0) return [];
  
  const wheels = items.filter(i => (i.docType === 'wheel' || i._docType === 'wheel'));
  const lists = items.filter(i => {
    const isList = (i.docType === 'list' || i._docType === 'list');
    if (!isList) return false;
    // Universal Rule: lists must have at least 5 items AND be of type 'entity'
    const hasMinItems = i.items && i.items.length >= 5;
    const isEntityList = i.items && i.items.some(item => item.type === "entity");
    return hasMinItems && isEntityList;
  });
  const posts = items.filter(i => (i.docType === 'post' || i._docType === 'post' || (!i.docType && !i._docType && i.docType !== 'list' && i._docType !== 'list')));
  
  // If we only have one type and it's posts, just return them
  if (wheels.length === 0 && lists.length === 0) return posts;
  
  const result = [];
  const mixedOther = [...wheels, ...lists];
  // Sort by createdAt descending if dates exist
  mixedOther.sort((a, b) => {
    const dateA = a.createdAt ? new Date(a.createdAt) : 0;
    const dateB = b.createdAt ? new Date(b.createdAt) : 0;
    return dateB - dateA;
  });
  
  const postLimit = 5; // Interleave 1 other item every 5 posts
  
  let otherIdx = 0;
  let postCount = 0;
  
  posts.forEach((post) => {
    result.push(post);
    postCount++;
    
    if (postCount >= postLimit && otherIdx < mixedOther.length) {
      result.push(mixedOther[otherIdx]);
      otherIdx++;
      postCount = 0;
    }
  });
  
  // Append remaining items
  while (otherIdx < mixedOther.length) {
    result.push(mixedOther[otherIdx]);
    otherIdx++;
  }
  
  return result;
}

/**
 * Injects ad markers into a feed at regular intervals.
 * Components can then render an AdUnit when they see isAdMarker: true.
 */
export function injectAdMarkers(items = [], adInterval = 6) {
  if (!items || items.length === 0) return items;
  
  const result = [];
  items.forEach((item, index) => {
    result.push(item);
    // Add ad marker AFTER the interval (e.g., after 6th item)
    if ((index + 1) % adInterval === 0 && index !== items.length - 1) {
      result.push({ 
        isAdMarker: true, 
        docType: "ad", // Consistency
        id: "ad-" + index + "-" + (item._id || item.id)
      });
    }
  });
  
  return result;
}
