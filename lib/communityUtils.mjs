export const COMMUNITY_CATEGORIES = ["anime", "movie", "game", "character"];

export const SUBJECT_OVERLAP_WARNING_THRESHOLD = 0.3;

export function getUnambiguousCommunityId(communityIds) {
  const uniqueIds = [...new Set((communityIds || []).filter(Boolean).map(String))];
  return uniqueIds.length === 1 ? uniqueIds[0] : null;
}

/**
 * Resolve one unambiguous active Community ID from CommunitySubject links.
 * - Prefers a single active community that covers all matched subjects.
 * - Uses `isPrimary !== false` links to break ties when a subject is cross-listed
 *   as secondary in multiple communities.
 * - Returns null when multiple unrelated primary communities compete.
 */
export function resolveInferredCommunityId(links, activeCommunityIds) {
  return resolveSubjectCommunityMatch(links, activeCommunityIds).communityId;
}

/**
 * Resolve one unambiguous active Community ID from CommunitySubject links while
 * distinguishing "no active community links" from "conflicting communities".
 */
export function resolveSubjectCommunityMatch(links, activeCommunityIds) {
  const activeSet = new Set((activeCommunityIds || []).filter(Boolean).map(String));
  if (!activeSet.size || !Array.isArray(links) || !links.length) {
    return { communityId: null, conflicted: false };
  }

  const activeLinks = links.filter(
    (link) => link?.communityId && activeSet.has(String(link.communityId))
  );
  if (!activeLinks.length) {
    return { communityId: null, conflicted: false };
  }

  const matchedTopicIds = [
    ...new Set(
      activeLinks
        .map((link) => (link.topicPageId != null ? String(link.topicPageId) : ""))
        .filter(Boolean)
    ),
  ];

  if (matchedTopicIds.length > 0) {
    const topicsByCommunity = new Map();
    for (const link of activeLinks) {
      if (link.topicPageId == null) continue;
      const cid = String(link.communityId);
      if (!topicsByCommunity.has(cid)) topicsByCommunity.set(cid, new Set());
      topicsByCommunity.get(cid).add(String(link.topicPageId));
    }

    const sharedCommunityIds = [...topicsByCommunity.entries()]
      .filter(([, topicSet]) => matchedTopicIds.every((tid) => topicSet.has(tid)))
      .map(([cid]) => cid);

    if (!sharedCommunityIds.length) {
      return { communityId: null, conflicted: true };
    }
    if (sharedCommunityIds.length === 1) {
      return { communityId: sharedCommunityIds[0], conflicted: false };
    }

    const sharedSet = new Set(sharedCommunityIds);
    const sharedPrimaryLinks = activeLinks.filter(
      (link) => link.isPrimary !== false && sharedSet.has(String(link.communityId))
    );
    if (sharedPrimaryLinks.length > 0) {
      const winner = getUnambiguousCommunityId(sharedPrimaryLinks.map((link) => link.communityId));
      return { communityId: winner, conflicted: !winner };
    }
    const winner = getUnambiguousCommunityId(sharedCommunityIds);
    return { communityId: winner, conflicted: !winner };
  }

  const primaryLinks = activeLinks.filter((link) => link.isPrimary !== false);
  if (primaryLinks.length > 0) {
    const winner = getUnambiguousCommunityId(primaryLinks.map((link) => link.communityId));
    return { communityId: winner, conflicted: !winner };
  }
  const winner = getUnambiguousCommunityId(activeLinks.map((link) => link.communityId));
  return { communityId: winner, conflicted: !winner };
}

export function isCommunityReadyToActivate(subjectCount) {
  return Number.isInteger(subjectCount) && subjectCount > 0;
}

export const PILOT_COMMUNITIES = [
  {
    name: "Naruto",
    slug: "naruto",
    description: "A community for Naruto anime, characters, games, and fan-made activities.",
    aliases: ["naruto shippuden", "naruto franchise"],
    categories: ["anime", "character", "game"],
    icon: "leaf",
    status: "draft",
  },
  {
    name: "One Piece",
    slug: "one-piece",
    description: "Discuss One Piece arcs, characters, rankings, and fan-made activities.",
    aliases: ["one piece anime", "straw hats"],
    categories: ["anime", "character", "game"],
    icon: "anchor",
    status: "draft",
  },
  {
    name: "Pokémon",
    slug: "pokemon",
    description: "A community for Pokémon anime, games, characters, and fan-made activities.",
    aliases: ["pokemon franchise", "pocket monsters"],
    categories: ["anime", "game", "character"],
    icon: "pokeball",
    status: "draft",
  },
];

export function normalizeCommunitySlug(value) {
  if (typeof value !== "string") return "";

  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export function normalizeCommunityAliases(aliases, canonicalSlug = "") {
  if (!Array.isArray(aliases)) return [];

  return [...new Set(
    aliases
      .filter((alias) => typeof alias === "string")
      .map(normalizeCommunitySlug)
      .filter((alias) => alias && alias !== canonicalSlug)
  )].slice(0, 20);
}

export function getTopicPageTitle(topicPage) {
  const title = topicPage?.title;
  if (typeof title === "string") return title;
  return title?.default || title?.english || title?.romaji || title?.localized || title?.original || "Untitled subject";
}

export function getTopicPagePath(topicPage) {
  if (!topicPage?.slug || !COMMUNITY_CATEGORIES.includes(topicPage.type)) return null;
  return `/${topicPage.type}/${topicPage.slug}`;
}

export function getCommunityIdentityKeys({ name = "", slug = "", aliases = [] } = {}) {
  return [
    ...new Set(
      [slug, name, ...(Array.isArray(aliases) ? aliases : [])]
        .filter((item) => typeof item === "string")
        .map(normalizeCommunitySlug)
        .filter(Boolean)
    ),
  ];
}

export function computeSubjectOverlaps(
  targetCommunityId,
  subjectIdsByCommunity,
  communitiesById,
  threshold = SUBJECT_OVERLAP_WARNING_THRESHOLD
) {
  const targetKey = String(targetCommunityId || "");
  const targetSubjects = subjectIdsByCommunity?.get(targetKey);
  if (!targetKey || !targetSubjects || targetSubjects.size === 0) return [];

  const overlaps = [];
  for (const [otherId, otherSubjects] of subjectIdsByCommunity.entries()) {
    if (otherId === targetKey || !otherSubjects || otherSubjects.size === 0) continue;

    const otherMeta = communitiesById?.get(otherId);
    if (!otherMeta || ["merged", "archived"].includes(otherMeta.status)) continue;

    let sharedCount = 0;
    for (const subjectId of targetSubjects) {
      if (otherSubjects.has(subjectId)) sharedCount += 1;
    }
    if (sharedCount === 0) continue;

    const overlapRatio = sharedCount / targetSubjects.size;
    if (overlapRatio > threshold) {
      overlaps.push({
        communityId: otherId,
        name: otherMeta.name,
        slug: otherMeta.slug,
        status: otherMeta.status,
        sharedCount,
        totalSubjects: targetSubjects.size,
        overlapRatio: Number(overlapRatio.toFixed(2)),
        overlapPercent: Math.round(overlapRatio * 100),
      });
    }
  }

  return overlaps.sort(
    (a, b) =>
      b.overlapRatio - a.overlapRatio ||
      b.sharedCount - a.sharedCount ||
      String(a.name || "").localeCompare(String(b.name || ""))
  );
}

/**
 * Build Threads-style dynamic activity match clauses for one or more Communities.
 * Matches direct Community destinations and destinations on linked TopicPages.
 * During migration, legacy references are matched only on activities without
 * scalar taxonomy destinations.
 */
export function buildCommunityActivityMatchers({
  communityIds = [],
  subjectPages = [],
} = {}) {
  const validCommunityIds = [...new Set((communityIds || []).filter(Boolean))];
  if (!validCommunityIds.length) {
    return {
      postClauses: [],
      wheelClauses: [],
      listClauses: [],
      postFilter: null,
      wheelFilter: null,
      listFilter: null,
    };
  }

  const idCondition = validCommunityIds.length === 1 ? validCommunityIds[0] : { $in: validCommunityIds };

  const byType = new Map();
  const topicPageIds = new Set();
  for (const subject of subjectPages || []) {
    if (!subject || !COMMUNITY_CATEGORIES.includes(subject.type)) continue;
    if (subject._id != null && String(subject._id).trim()) {
      topicPageIds.add(String(subject._id).trim());
    }

    if (!byType.has(subject.type)) {
      byType.set(subject.type, { externalIds: new Set(), wheelIds: new Set() });
    }
    const bucket = byType.get(subject.type);

    if (subject.relatedId != null && String(subject.relatedId).trim() !== "") {
      const strId = String(subject.relatedId).trim();
      bucket.externalIds.add(strId);
      bucket.wheelIds.add(strId);
      if (/^\d+$/.test(strId)) {
        const numId = Number(strId);
        if (Number.isSafeInteger(numId)) {
          bucket.externalIds.add(numId);
          bucket.wheelIds.add(numId);
        }
      }
    }
    if (subject._id != null && String(subject._id).trim() !== "") {
      bucket.wheelIds.add(String(subject._id).trim());
    }
  }

  const postClauses = [{ communityId: idCondition }];
  const wheelClauses = [{ communityId: idCondition }];
  const listClauses = [{ communityId: idCondition }];
  if (topicPageIds.size > 0) {
    const topicPageCondition = { $in: [...topicPageIds] };
    postClauses.push({ topicPageId: topicPageCondition });
    wheelClauses.push({ topicPageId: topicPageCondition });
    listClauses.push({ topicPageId: topicPageCondition });
  }

  const legacyOnly = (clause) => ({
    $and: [
      { communityId: null, topicPageId: null },
      clause,
    ],
  });

  for (const [type, bucket] of byType.entries()) {
    const externalIds = [...bucket.externalIds];
    const wheelIds = [...bucket.wheelIds];

    if (externalIds.length > 0) {
      postClauses.push(
        legacyOnly({ "contentRef.type": type, "contentRef.externalId": { $in: externalIds } }),
        legacyOnly({ entities: { $elemMatch: { type, externalId: { $in: externalIds } } } })
      );
      listClauses.push(legacyOnly({
        items: { $elemMatch: { entityType: type, entityId: { $in: externalIds } } },
      }));
      listClauses.push(legacyOnly({
        relatedTopics: { $elemMatch: { type, id: { $in: [...externalIds].map(String) } } },
      }));
    }

    if (wheelIds.length > 0) {
      wheelClauses.push(legacyOnly({
        relatedTopics: { $elemMatch: { type, id: { $in: wheelIds } } },
      }));
    }
  }

  const toFilter = (clauses) => (clauses.length === 1 ? clauses[0] : { $or: clauses });

  return {
    postClauses,
    wheelClauses,
    listClauses,
    postFilter: { ...toFilter(postClauses), $nor: [{ excludedFromCommunityIds: { $in: validCommunityIds } }] },
    wheelFilter: { ...toFilter(wheelClauses), $nor: [{ excludedFromCommunityIds: { $in: validCommunityIds } }] },
    listFilter: { ...toFilter(listClauses), $nor: [{ excludedFromCommunityIds: { $in: validCommunityIds } }] },
  };
}

// Common English words, idioms, and broad category names that should not
// trigger automatic plain-text community routing on their own.
export const AMBIGUOUS_COMMUNITY_TEXT_TERMS = new Set([
  "adopt me",
  "anime",
  "arcane",
  "avatar",
  "bleach",
  "character",
  "characters",
  "custom",
  "dark",
  "doors",
  "film",
  "films",
  "friends",
  "game",
  "games",
  "gaming",
  "ghost",
  "hero",
  "house",
  "lost",
  "monster",
  "monsters",
  "movie",
  "movies",
  "office",
  "one day",
  "soul",
  "your name",
]);

export function normalizeTextForCommunityMatch(value) {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function getSafeCommunityTextPhrases(community) {
  if (!community) return [];
  const rawTerms = [
    community.name,
    typeof community.slug === "string" ? community.slug.replace(/-/g, " ") : "",
    ...(Array.isArray(community.aliases)
      ? community.aliases.map((alias) =>
          typeof alias === "string" ? alias.replace(/-/g, " ") : ""
        )
      : []),
  ];

  const phrases = new Set();
  for (const raw of rawTerms) {
    const normalized = normalizeTextForCommunityMatch(raw);
    if (!normalized || normalized.length < 4) continue;
    if (AMBIGUOUS_COMMUNITY_TEXT_TERMS.has(normalized)) continue;
    phrases.add(normalized);
  }
  return [...phrases];
}

/**
 * Conservatively match plain text against curated community identities.
 * Requires word-boundary matches and abstains (returns null) if 2+ communities match.
 */
export function matchCommunityFromText(text, communities) {
  const normalizedText = normalizeTextForCommunityMatch(text);
  if (!normalizedText || !Array.isArray(communities) || !communities.length) return null;

  const paddedText = ` ${normalizedText} `;
  const matchedIds = new Set();
  const matchedById = new Map();

  for (const community of communities) {
    const id = community?._id ?? community?.id;
    if (!id) continue;
    const phrases = getSafeCommunityTextPhrases(community);
    for (const phrase of phrases) {
      if (paddedText.includes(` ${phrase} `)) {
        const key = String(id);
        matchedIds.add(key);
        matchedById.set(key, community);
        break;
      }
    }
    if (matchedIds.size > 1) {
      return null;
    }
  }

  if (matchedIds.size !== 1) return null;
  const [onlyId] = [...matchedIds];
  return matchedById.get(onlyId) || null;
}

/**
 * Shared pure helper for client-side live suggestions from tags + plain text.
 * Tags take precedence over plain text; conflicts abstain (return null).
 */
export function inferCommunitySuggestionFromTextAndTags({
  tags = [],
  text = "",
  communities = [],
} = {}) {
  if (!Array.isArray(communities) || !communities.length) return null;

  const normalizedTags = [
    ...new Set(
      (Array.isArray(tags) ? tags : [])
        .filter((tag) => typeof tag === "string")
        .map(normalizeCommunitySlug)
        .filter(Boolean)
    ),
  ];

  if (normalizedTags.length > 0) {
    const tagMatched = [];
    for (const community of communities) {
      const id = community?._id ?? community?.id;
      if (!id) continue;
      const keys = getCommunityIdentityKeys(community);
      if (normalizedTags.some((tag) => keys.includes(tag))) {
        tagMatched.push(community);
      }
    }
    if (tagMatched.length === 1) return tagMatched[0];
    if (tagMatched.length > 1) return null;
  }

  return matchCommunityFromText(text, communities);
}