export function isPostDiscoverable(post = {}) {
  return (
    String(post.content || "").length >= 15 ||
    Boolean(post.hasPoll) ||
    Boolean(post.wheelResult?.resultLabel) ||
    Boolean(post.image) ||
    (Array.isArray(post.images) && post.images.some((image) => Boolean(image?.image)))
  );
}

export function isWheelDiscoverable(wheel = {}) {
  return Array.isArray(wheel.data) && wheel.data.length >= 4;
}

export function isListDiscoverable(list = {}) {
  return (
    Array.isArray(list.items) &&
    list.items.filter((item) => item?.type === "entity").length >= 5
  );
}
