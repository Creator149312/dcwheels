import { createSegment } from "@utils/segmentUtils";

const DEFAULT_SEG_COLORS = [
  "#EE4040",
  "#F0CF50",
  "#815CD1",
  "#3DA5E0",
  "#34A24F",
  "#F9AA1F",
  "#EC3F3F",
  "#FF9000",
];

/**
 * Converts UnifiedList items into SpinWheel segments.
 */
export function convertListItemsToWheelSegments(items = []) {
  if (!Array.isArray(items)) return [];

  return items
    .map((item) => {
      if (!item) return null;

      if (item.type === "entity" || item.entityId) {
        const title = (item.name || item.word || "").trim();
        if (!title) return null;
        return createSegment(title, {
          type: "entity",
          image: item.image || item.wordData || null,
          payload: {
            entityType: item.entityType || null,
            entityId: item.entityId || item._id || null,
            slug: item.slug || null,
          },
        });
      }

      const word = (item.word || item.name || "").trim();
      if (!word) return null;
      const img = item.wordData || item.image || null;
      const isImage =
        typeof img === "string" &&
        (img.startsWith("data:image") || img.startsWith("http"));

      return createSegment(word, {
        type: isImage ? "image" : "basic",
        image: isImage ? img : null,
      });
    })
    .filter(Boolean);
}

/**
 * Saves a list into `SpinpapaWheel` localStorage and returns the `/wheels/create` URL.
 */
export function buildWheelFromList({
  list = {},
  overrideItems = null,
  customTitle = null,
}) {
  const itemsToSpin = Array.isArray(overrideItems) ? overrideItems : list?.items || [];
  const segments = convertListItemsToWheelSegments(itemsToSpin);
  if (segments.length === 0) return null;

  const wheelObject = {
    title: customTitle || list?.name || list?.title || "List Spin",
    description: list?.description || "",
    type: "basic",
    data: segments,
    tags: Array.isArray(list?.tags) ? list.tags : [],
    communityId: list?.communityId ? String(list.communityId) : null,
    wheelData: {
      segColors: DEFAULT_SEG_COLORS,
      spinDuration: 5,
      maxNumberOfOptions: 100,
      innerRadius: 15,
      removeWinnerAfterSpin: false,
      customPopupDisplayMessage: "The Winner is...",
      fontSize: 1,
    },
  };

  if (typeof window !== "undefined") {
    window.localStorage.setItem("SpinpapaWheel", JSON.stringify(wheelObject));
  }

  const params = new URLSearchParams();
  if (list?.communityId) {
    params.set("community", String(list.communityId));
  }
  const qs = params.toString();
  return qs ? `/wheels/create?${qs}` : "/wheels/create";
}
