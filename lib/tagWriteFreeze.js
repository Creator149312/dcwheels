export function freezeTagUpdate(update) {
  if (!update) return update;

  if (Array.isArray(update)) {
    for (const stage of update) {
      if (stage?.$set && typeof stage.$set === "object") delete stage.$set.tags;
      if (stage?.$unset && typeof stage.$unset === "object") delete stage.$unset.tags;
    }
    return update;
  }

  delete update.tags;
  if (update.$set && typeof update.$set === "object") delete update.$set.tags;
  if (update.$unset && typeof update.$unset === "object") delete update.$unset.tags;
  if (update.$addToSet && typeof update.$addToSet === "object") delete update.$addToSet.tags;
  if (update.$push && typeof update.$push === "object") delete update.$push.tags;
  if (update.$pull && typeof update.$pull === "object") delete update.$pull.tags;
  return update;
}
