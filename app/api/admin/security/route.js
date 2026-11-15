import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getServerSession } from "next-auth";
import { authOptions } from "@app/api/auth/[...nextauth]/route";
import { connectMongoDB } from "@lib/mongodb";
import User from "@models/user";
import {
  ADMIN_MFA_COOKIE,
  ADMIN_MFA_MAX_AGE_SECONDS,
  buildOtpAuthUrl,
  createAdminMfaProof,
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpSecret,
  verifyTotpCode,
} from "@lib/adminMfa";
import {
  getAdminSecurityState,
  requireAdminSession,
} from "@utils/auth/adminAccess";

const privateHeaders = { "Cache-Control": "private, no-store" };
const MFA_ATTEMPT_LIMIT = 10;
const MFA_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

function respond(body, status = 200) {
  return NextResponse.json(body, { status, headers: privateHeaders });
}

async function consumeMfaAttempt(userId) {
  const now = new Date();
  const resetWindow = {
    $lte: [{ $ifNull: ["$adminMfaAttemptResetAt", new Date(0)] }, now],
  };
  const updatedUser = await User.findOneAndUpdate(
    {
      _id: userId,
      role: "admin",
      $expr: {
        $or: [
          resetWindow,
          { $lt: [{ $ifNull: ["$adminMfaAttemptCount", 0] }, MFA_ATTEMPT_LIMIT] },
        ],
      },
    },
    [
      {
        $set: {
          adminMfaAttemptCount: {
            $cond: [
              resetWindow,
              1,
              { $add: [{ $ifNull: ["$adminMfaAttemptCount", 0] }, 1] },
            ],
          },
          adminMfaAttemptResetAt: {
            $cond: [
              resetWindow,
              new Date(now.getTime() + MFA_ATTEMPT_WINDOW_MS),
              "$adminMfaAttemptResetAt",
            ],
          },
        },
      },
    ],
    { new: true, projection: { _id: 1 } }
  ).lean();

  if (updatedUser) return { limited: false };

  const limitedUser = await User.findById(userId).select("adminMfaAttemptResetAt").lean();
  const remainingMs = new Date(limitedUser?.adminMfaAttemptResetAt || now).getTime() - now.getTime();
  return { limited: true, retryAfter: Math.max(1, Math.ceil(remainingMs / 1000)) };
}

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const state = await getAdminSecurityState(session);
    if (!state) return respond({ error: "Admin access denied" }, 403);

    return respond({ enabled: state.enabled, verified: state.verified });
  } catch (error) {
    console.error("Admin security status error:", error);
    return respond({ error: "Unable to read admin security status" }, 500);
  }
}

export async function POST(request) {
  try {
    const session = await getServerSession(authOptions);
    const body = await request.json().catch(() => ({}));

    if (body.action === "revoke-sessions") {
      const adminSession = await requireAdminSession(session);
      if (!adminSession) return respond({ error: "Admin MFA verification required" }, 403);

      await connectMongoDB();
      const result = await User.updateOne(
        { _id: adminSession.user.id, role: "admin" },
        { $inc: { sessionVersion: 1 } }
      );
      if (result.modifiedCount !== 1) return respond({ error: "Admin access changed; sign in again" }, 403);
      cookies().set(ADMIN_MFA_COOKIE, "", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/",
        maxAge: 0,
      });
      return respond({ success: true });
    }

    const state = await getAdminSecurityState(session);
    if (!state) return respond({ error: "Admin access denied" }, 403);
    if (!/^[a-f0-9]{64}$/i.test(process.env.ADMIN_MFA_SECRET || "")) {
      return respond({ error: "Admin MFA is not configured. Set ADMIN_MFA_SECRET and redeploy." }, 503);
    }

    if (body.action === "setup") {
      if (state.enabled) return respond({ error: "Admin MFA is already enabled" }, 409);

      const secret = generateTotpSecret();
      const encryptedSecret = encryptTotpSecret(secret);
      await connectMongoDB();
      await User.updateOne(
        { _id: state.userId, role: "admin" },
        { $set: { adminMfaSecretEncrypted: encryptedSecret, adminMfaEnabled: false } }
      );

      return respond({
        secret,
        otpauthUrl: buildOtpAuthUrl(secret, session.user.email || "admin"),
      });
    }

    if (body.action === "verify") {
      if (typeof body.code !== "string") return respond({ error: "A six-digit code is required" }, 400);
      const attempt = await consumeMfaAttempt(state.userId);
      if (attempt.limited) {
        return NextResponse.json(
          { error: "Too many verification attempts. Try again later." },
          {
            status: 429,
            headers: {
              ...privateHeaders,
              "Retry-After": String(attempt.retryAfter),
            },
          }
        );
      }

      const mfaUser = await User.findById(state.userId)
        .select("+adminMfaSecretEncrypted")
        .lean();
      const secret = mfaUser?.adminMfaSecretEncrypted
        ? decryptTotpSecret(mfaUser.adminMfaSecretEncrypted)
        : null;
      if (!secret || !verifyTotpCode(secret, body.code)) {
        return respond({ error: "Invalid authenticator code" }, 401);
      }

      if (!state.enabled) {
        await connectMongoDB();
        const result = await User.updateOne(
          { _id: state.userId, role: "admin" },
          { $set: { adminMfaEnabled: true, adminMfaAttemptCount: 0, adminMfaAttemptResetAt: null } }
        );
        if (result.modifiedCount !== 1) return respond({ error: "Admin session changed; sign in again" }, 403);
      } else {
        await User.updateOne(
          { _id: state.userId, role: "admin" },
          { $set: { adminMfaAttemptCount: 0, adminMfaAttemptResetAt: null } }
        );
      }

      const expiresAt = Date.now() + ADMIN_MFA_MAX_AGE_SECONDS * 1000;
      cookies().set(
        ADMIN_MFA_COOKIE,
        createAdminMfaProof(state.userId, state.sessionId, expiresAt),
        {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "strict",
          path: "/",
          maxAge: ADMIN_MFA_MAX_AGE_SECONDS,
        }
      );
      return respond({ success: true, enabled: true, verified: true });
    }

    return respond({ error: "Invalid security action" }, 400);
  } catch (error) {
    console.error("Admin security update error:", error);
    return respond({ error: "Unable to update admin security settings" }, 500);
  }
}