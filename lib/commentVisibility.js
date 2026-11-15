export function canAccessActivityComments(activity, userId, now = Date.now()) {
  if (!activity || activity.isDeleted === true) return false;

  const expiresAt = activity.expiresAt ? new Date(activity.expiresAt).getTime() : null;
  if (expiresAt !== null && expiresAt <= now) return false;

  const isOwner = userId && String(activity.userId) === String(userId);
  const isPublic = activity.isPublic !== false && activity.shadowBanned !== true;
  return Boolean(isPublic || isOwner);
}
