export function isConfiguredAdminEmail(email) {
  const configuredEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  return Boolean(
    configuredEmail &&
      typeof email === "string" &&
      email.trim().toLowerCase() === configuredEmail
  );
}

export function isCurrentAdminIdentity(session, user) {
  return Boolean(
    session?.user?.role === "admin" &&
      session.user.id &&
      String(user?._id) === String(session.user.id) &&
      user?.role === "admin" &&
      Number(session.user.sessionVersion ?? 0) === Number(user.sessionVersion ?? 0)
  );
}