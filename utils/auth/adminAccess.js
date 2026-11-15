import { cookies } from "next/headers";
import { connectMongoDB } from "@lib/mongodb";
import User from "@models/user";
import { isCurrentAdminIdentity } from "@lib/adminIdentity";
import {
  ADMIN_MFA_COOKIE,
  verifyAdminMfaProof,
} from "@lib/adminMfa";

async function findCurrentAdmin(session) {
  const userId = session?.user?.id;
  const sessionId = session?.user?.adminMfaSessionId;
  if (session?.user?.role !== "admin" || !userId || !sessionId) return null;

  await connectMongoDB();
  const user = await User.findById(userId)
    .select("role sessionVersion adminMfaEnabled")
    .lean();

  if (!isCurrentAdminIdentity(session, user)) return null;

  return { session, user, userId: String(user._id), sessionId };
}

export async function requireAdminIdentitySession(session) {
  const currentAdmin = await findCurrentAdmin(session);
  return currentAdmin?.session ?? null;
}

export async function getAdminSecurityState(session) {
  const currentAdmin = await findCurrentAdmin(session);
  if (!currentAdmin) return null;

  const proof = cookies().get(ADMIN_MFA_COOKIE)?.value;
  const verified = Boolean(
    currentAdmin.user.adminMfaEnabled &&
    verifyAdminMfaProof(proof, currentAdmin.userId, currentAdmin.sessionId)
  );

  return {
    ...currentAdmin,
    verified,
    enabled: Boolean(currentAdmin.user.adminMfaEnabled),
  };
}

export async function requireAdminSession(session) {
  const state = await getAdminSecurityState(session);
  return state?.enabled && state.verified ? state.session : null;
}