"use server";
import { unstable_cache } from "next/cache";
import { getServerSession } from "next-auth";
import { headers } from "next/headers";
import { connectMongoDB } from "@lib/mongodb";
import { checkActionRateLimit } from "@lib/rateLimit";
import { authOptions } from "@app/api/auth/[...nextauth]/route";
import User, { RESERVED_USERNAMES } from "@models/user";
import EmailVerificationToken from "@models/emailverificationtoken";
import PasswordReset from "@models/passwordreset";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import Page from "@models/page";
import mongoose from "mongoose";
import {
  validatePassword,
  validateUsername,
  validateEmail,
} from "@utils/Validator";
import Wheel from "@models/wheel";
import TopicPage from "@models/topicpage";
import { Resend } from "resend";
import Registration from "@app/(auth)/email/registration";
import uuid4 from "uuid4";
import PasswordResetEmail from "@app/(auth)/email/PasswordResetEmail";
import {
  ensureArrayOfObjects,
  replaceUnderscoreWithDash,
} from "@utils/HelperFunctions";
import Reaction from "@models/reaction";
import Follow from "@models/follow";
import Comment from "@models/comment";
import WheelAnalytics from "@models/wheelAnalytics";
import Tag from "@models/tag";
import Post from "@models/post";
import apiConfig from "@utils/ApiUrlConfig";
import { OpenAI } from "openai";
import { extractTopSegments } from "@lib/wheelAnalytics";
import UnifiedList from "@models/unifiedlist";
import { ensureSavedListExists } from "@lib/savedList";
import {
  fetchAnime,
  fetchMovies,
} from "../../app/(content)/[type]/TopicPagesHelperFunctions";
import { slugify } from "@utils/HelperFunctions";
import { isCleanText, isTopicDocSafe } from "@/lib/contentSafety";

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY, // Ensure to set your API key in environment variables
});

/**
 * Build a rate-limit key for Server Actions.
 * Prefer an email identifier when available (stops abuse per-account),
 * otherwise fall back to the request IP.
 */
function getRateLimitKey(email = null) {
  if (email) return email.toLowerCase().trim();
  const forwarded = headers().get("x-forwarded-for");
  const ip = forwarded ? forwarded.split(",")[0].trim() : "unknown";
  return `ip:${ip}`;
}

//this method is used when user is logged in
export const updateNewPassword = async (formData) => {
  let errorData = { error: "" };
  const session = await getServerSession(authOptions);

  // Validate all three password fields and surface the FIRST error. The
  // previous implementation overwrote `errorData.error` on each line, so a
  // bad currentPassword or newPassword was silently discarded if the
  // retypeNewPassword check happened to pass, and vice versa.
  const current =
    formData instanceof FormData
      ? formData.get("currentPassword")
      : formData.currentPassword;
  const next =
    formData instanceof FormData
      ? formData.get("newPassword")
      : formData.newPassword;
  const retype =
    formData instanceof FormData
      ? formData.get("retypeNewPassword")
      : formData.retypeNewPassword;

  errorData.error =
    validatePassword(current) ||
    validatePassword(next) ||
    validatePassword(retype) ||
    (next !== retype ? "Passwords do not match" : "");

  if (errorData.error.length !== 0) {
    return errorData;
  }
  let ifPasswordsMatch = false;
  try {
    if (session && errorData.error.length === 0) {
      await connectMongoDB();
      // Use findOne + lean-ish path — the previous `User.find().[0]` loaded
      // an array only to throw the rest away, and masked a "no such user"
      // situation as a crash (userData[0].password on undefined).
      const userData = await User.findOne({ email: session.user.email })
        .select("password")
      if (!userData) {
        return { error: "User not found" };
      }

      ifPasswordsMatch = await bcrypt.compare(current, userData.password);
      const newhashedPassword = await bcrypt.hash(next, 10);

      if (ifPasswordsMatch) {
        const filter = { email: session.user.email };
        const update = { password: newhashedPassword };
        await User.findOneAndUpdate(filter, update);
      } else {
        return {
          error: "Please enter the correct Password!",
        };
      }
    } else {
      //send error message to client
      return {
        error: "Please login to change Password!",
      };
    }
  } catch (error) {
    return { error: "Error resetting password" };
  }

  // if (ifPasswordsMatch) {
  //   redirect("/login");
  // }
};

//this method is used when user has forgot his current password
export const updateNewPasswordbyToken = async (formData, token) => {
  // Normalize input: handle both FormData and plain objects from client components
  const getValue = (key) => {
    if (formData instanceof FormData) return formData.get(key);
    return formData?.[key];
  };

  await connectMongoDB();
  let record = await PasswordReset.findOne({ token: token });

  if (record) {
    const newPassword = getValue("newPassword");
    const retypeNewPassword = getValue("retypeNewPassword");

    let errorData = "";
    errorData = validatePassword(newPassword) || validatePassword(retypeNewPassword);

    if (newPassword !== retypeNewPassword)
      errorData = "Passwords do not match";

    if (errorData.length !== 0) {
      return { error: errorData };
    }

    // Rate limit reset attempts per token / email
    const rl = await checkActionRateLimit(
      `reset:${getRateLimitKey(record.email)}`,
      5,
      60 * 60 * 1000
    );
    if (rl.limited) {
      return {
        error: `Too many password reset attempts. Please try again in ${rl.retryAfter} seconds.`,
      };
    }

    try {
      const newhashedPassword = await bcrypt.hash(newPassword, 10);
      const update = { password: newhashedPassword };

      const user = await User.findOne({ email: record.email }).select("authMethod").lean();
      // Google-only accounts that set a password become credentials-capable.
      if (user?.authMethod === "google") update.authMethod = "emailPassword";

      await User.findOneAndUpdate({ email: record.email }, update);
      await PasswordReset.deleteOne({ token });

      return { success: "Password updated successfully." };
    } catch (error) {
      console.error("updateNewPasswordbyToken error:", error);
      return { error: "Error resetting password" };
    }
  } else {
    return { error: "InValid Password Reset Request" };
  }
};

const sendAccountVerificationEmail = async (email, token) => {
  const resend = new Resend(process.env.EMAIL_API_KEY);
  try {
    const { error } = await resend.emails.send({
      from: "Spinpapa <onboarding@spinpapa.com>",
      to: [`${email}`],
      subject: "Verify your Spinpapa account",
      react: <Registration email={email} token={token} />,
    });
    if (error) {
      console.error("[AuthEmail] Verification email Resend error:", error);
      return { error: "Failed to send account verification email" };
    }
  } catch (error) {
    console.error("[AuthEmail] Verification email exception:", error);
    return { error: "Failed to send account verification email" };
  }
};

const sendPasswordResetLinkEmail = async (email, token) => {
  const resend = new Resend(process.env.EMAIL_API_KEY);
  try {
    const { error } = await resend.emails.send({
      from: "Spinpapa <onboarding@spinpapa.com>",
      to: [`${email}`],
      subject: "Reset your Spinpapa password",
      react: <PasswordResetEmail email={email} token={token} />,
    });
    if (error) {
      console.error("[AuthEmail] Password reset email Resend error:", error);
      return { error: "Failed to send password reset email" };
    }
  } catch (error) {
    console.error("[AuthEmail] Password reset email exception:", error);
    return { error: "Failed to send password reset email" };
  }
};

export const registerUser = async (formData) => {
  let errorData = { error: "" };

  const usernameVal =
    formData instanceof FormData ? formData.get("username") : formData.username;
  const emailVal =
    formData instanceof FormData ? formData.get("email") : formData.email;
  const passwordVal =
    formData instanceof FormData ? formData.get("password") : formData.password;

  let vu = validateUsername(usernameVal);
  let ve = validateEmail(emailVal);
  let vp = validatePassword(passwordVal);

  if (vu.length !== 0) errorData.error = vu;
  if (ve.length !== 0) errorData.error = ve;
  if (vp.length !== 0) errorData.error = vp;

  try {
    if (errorData.error.length !== 0) {
      return { error: errorData.error };
    }

    await connectMongoDB();

    const rawUsername = usernameVal;
    const password = passwordVal;
    const email = emailVal.toLowerCase().trim();

    // Rate limit registration attempts per email / IP
    const rl = await checkActionRateLimit(
      `register:${getRateLimitKey(email)}`,
      5,
      60 * 60 * 1000
    );
    if (rl.limited) {
      return {
        error: `Too many registration attempts. Please try again in ${rl.retryAfter} seconds.`,
      };
    }

    // Standardize handle from username (lowercase, trim, alphanumeric)
    const handle = rawUsername
      .toLowerCase()
      .trim()
      .replace(/\s+/g, "_")
      .replace(/[^a-z0-9_.-]/g, "");

    // 1. Check against reserved handles
    if (RESERVED_USERNAMES.has(handle)) {
      return {
        error: "This username is reserved. Please choose another.",
      };
    }

    // 2. Check for existing email
    const user = await User.findOne({ email }).select("_id");
    if (user) {
      return {
        error: "User with this email already exists!",
      };
    }

    // 3. Check for existing handle or name
    // We check both the username field and the display name field for collisions.
    const userNameTaken = await User.findOne({
      $or: [{ username: handle }, { name: new RegExp(`^${handle}$`, "i") }],
    }).select("_id");

    if (userNameTaken) {
      return {
        error: "Username is already taken!",
      };
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    let newUser;
    try {
      newUser = await User.create({
        name: rawUsername, // use raw as display name
        username: handle, // use normalized as handle
        email,
        password: hashedPassword,
        authMethod: "emailPassword",
      });
    } catch (dbErr) {
      // Catch unique-index race conditions (e.g. simultaneous registrations)
      if (dbErr?.code === 11000) {
        const field = Object.keys(dbErr?.keyPattern || {})[0];
        if (field === "email") {
          return { error: "User with this email already exists!" };
        }
        if (field === "username") {
          return { error: "Username is already taken!" };
        }
        return { error: "That account detail is already in use." };
      }
      throw dbErr;
    }

    // Create default "Saved" list for the new user
    await ensureSavedListExists(newUser._id);

    let timeNow = new Date();
    let expiringTime = new Date(timeNow.getTime() + 2 * 24 * 60 * 60 * 1000); // 2 days

    let token = uuid4();

    // Create verification token (upsert to handle repeated registration attempts)
    await EmailVerificationToken.findOneAndUpdate(
      { email },
      { 
        token, 
        expires: expiringTime 
      },
      { upsert: true, new: true }
    );

    await sendAccountVerificationEmail(email, token);
    return { success: true };
  } catch (error) {
    console.error("Registration Error:", error);
    return { error: "Error Registering User" };
  }
};

export const generatePasswordResetLink = async (formData) => {
  let errorData = { error: "" };
  let token = "";

  // Normalize input: handle both FormData and plain objects from client components
  const getValue = (key) => {
    if (formData instanceof FormData) return formData.get(key);
    return formData?.[key];
  };

  const email = getValue("email");

  let ve = validateEmail(email);

  if (ve.length !== 0) errorData.error = ve;

  try {
    if (errorData.error.length !== 0) {
      return { error: errorData.error };
    }

    // Rate limit forgot-password requests per email / IP
    const rl = await checkActionRateLimit(
      `forgot:${getRateLimitKey(email)}`,
      3,
      60 * 60 * 1000
    );
    if (rl.limited) {
      return {
        error: `Too many password reset requests. Please try again in ${rl.retryAfter} seconds.`,
      };
    }

    await connectMongoDB();

    const ifUserExists = await User.findOne({ email });

    // Always return the same message, even if the email isn't registered.
    // This prevents account-enumeration attacks via timing or response content.
    if (ifUserExists) {
      const user = await PasswordReset.findOne({ email }).select("_id");

      const expiresAt = new Date(Date.now() + 3600 * 1000); // expire in 1 hr
      token = uuid4();

      if (user) {
        await PasswordReset.findOneAndUpdate(
          { email },
          { token, expires: expiresAt }
        );
      } else {
        await PasswordReset.create({
          email,
          token,
          expires: expiresAt,
        });
      }

      await sendPasswordResetLinkEmail(email, token);
    }

    return { success: "If an account exists, a password reset link has been sent." };
  } catch (error) {
    console.error("generatePasswordResetLink error:", error);
    return { error: "Unexpected Error Occured!" };
  }
};

export const verifyUserEmailbyToken = async (token) => {
  //check if token is valid
  await connectMongoDB();

  const record = await EmailVerificationToken.findOne({ token });

  if (record) {
    const currentTime = new Date();
    if (record.expires > currentTime) {
      //finally set the emailVerified field in user table to current date.

      let ifUserExists = await User.findOne({ email: record.email });

      if (ifUserExists) {
        if (ifUserExists.emailVerified) {
          return { success: "Email Verified Successfully!" };
        }
        await User.findOneAndUpdate(
          { email: record.email },
          { emailVerified: new Date() },
        );

        // Delete the token immediately since it's used
        await EmailVerificationToken.deleteOne({ token });

        return { success: "Email Verified Successfully!" };
      } else {
        return { error: "User doesn't Exist!" };
      }
    } else {
      //token expired
      let newToken = uuid4();

      // Rate limit verification-resend requests per email / IP
      const rl = await checkActionRateLimit(
        `verify:${getRateLimitKey(record.email)}`,
        3,
        60 * 60 * 1000
      );
      if (rl.limited) {
        return {
          error: `Too many verification attempts. Please try again in ${rl.retryAfter} seconds.`,
        };
      }

      // Use relative URL or Environment variable for the verification link
      const baseUrl = process.env.NEXTAUTH_URL || "https://www.spinpapa.com";
      let verificationLink = `${baseUrl}/verify/new-email?token=${newToken}`;

      await EmailVerificationToken.findOneAndUpdate(
        { email: record.email },
        {
          token: newToken,
          expires: new Date(Date.now() + 3600 * 1000),
        }
      );

      await sendAccountVerificationEmail(record.email, newToken);
      return { success: "Verification Email has been sent Successfully" };
    }
  } else {
    return { error: "Invalid Token" };
  }
};

export async function getPageDataBySlug(slug) {
  await connectMongoDB();

  // Single aggregation with $lookup — replaces the prior .populate() pattern
  // which issued 2 sequential round-trips (Page findOne → Wheel findOne).
  // This halves DB latency for /wheels/[slug] at scale.
  const results = await Page.aggregate([
    { $match: { slug } },
    { $limit: 1 },
    {
      $lookup: {
        from: "wheels", // Mongoose pluralizes "Wheel" → "wheels"
        localField: "wheel",
        foreignField: "_id",
        as: "wheel",
      },
    },
    { $addFields: { wheel: { $arrayElemAt: ["$wheel", 0] } } },
    {
      $project: {
        title: 1,
        description: 1,
        content: 1,
        // Explicit wheel-field projection: excludes editorData, relatedTopics,
        // isPublic, and likeCount which are not consumed by /wheels/[slug].
        // likeCount is intentionally omitted — getWheelMeta fetches the live
        // count from the Reaction collection (more accurate, real-time).
        "wheel._id": 1,
        "wheel.title": 1,
        "wheel.description": 1,
        "wheel.data": 1,
        "wheel.wheelData": 1,
        "wheel.tags": 1,
        "wheel.wheelPreview": 1,
        "wheel.createdBy": 1,
        "wheel.authorHandle": 1,
        "wheel.createdAt": 1,
        "wheel.isPublic": 1,
        "wheel.relatedTopics": 1,
      },
    },
  ]);

  // Preserve legacy contract: caller checks `pageData === undefined` for 404 redirect.
  return results[0] || undefined;
}

/**
 * Direct DB fetch for a wheel by ObjectId.
 * Use this in SSR contexts instead of HTTP self-calling /api/wheel/[id] —
 * avoids the extra serverless invocation + JSON round-trip (~200-400ms saved).
 */
export async function getWheelById(wheelId) {
  if (!wheelId || !mongoose.Types.ObjectId.isValid(wheelId)) return null;
  await connectMongoDB();
  // Explicit projection — excludes heavy/unused fields (editorData,
  // isPublic, likeCount) that /uwheels/[wheelId] never renders.
  return Wheel.findOne({ _id: wheelId })
    .select(
      "title description data wheelData tags wheelPreview createdBy authorHandle createdAt wheelType isPublic relatedTopics",
    )
    .lean();
}

/**
 * Paginated wheels filtered by a single tag.
 * Used by `/tags/[tagId]` (SSR) and the "Load more" client action.
 *
 * Perf notes:
 *   - Lowercases the tag so the equality match can use the `tags: 1` index.
 *     Wheel.tags is normalised on write (see models/wheel.js setter).
 *   - `.lean()` returns plain JS objects — faster + smaller payload.
 *   - Caller should prefer cursor-based pagination for deep pages
 *     (see P1 audit); this keeps skip/limit for backward-compat.
 */
/**
 * Resolve a raw tag string to its canonical slug using the Tag collection.
 * Falls back to the normalized raw string if the Tag collection is empty
 * or the tag isn't yet registered (backward-compatible during migration).
 *
 * Returns { canonical: string, tagDoc: TagDocument|null }
 */
export async function resolveTagSlug(raw) {
  if (!raw || typeof raw !== "string") return { canonical: "", tagDoc: null };
  const normalized = raw.toLowerCase().trim();
  try {
    const tagDoc = await Tag.findOne({
      $or: [{ slug: normalized }, { aliases: normalized }],
    }).lean();
    if (tagDoc) return { canonical: tagDoc.slug, tagDoc };
  } catch (_) {
    // Tag collection missing or error — degrade gracefully
  }
  return { canonical: normalized, tagDoc: null };
}

export async function getUnifiedTagFeed(
  tag,
  { limit = 20, cursor = null } = {},
) {
  if (!tag || typeof tag !== "string") return [];
  try {
    await connectMongoDB();

    // tag is already the canonical slug (resolved by the page before calling here)
    const safeLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));

    const postMatch = {
      tags: tag,
      isPublic: true,
      shadowBanned: { $ne: true },
      isDeleted: { $ne: true },
      $and: [
        {
          $or: [
            { expiresAt: null },
            { expiresAt: { $gt: new Date() } },
          ],
        },
      ],
    };
    const wheelMatch = {
      tags: tag,
      isPublic: true,
      isDeleted: false,
    };
    const listMatch = {
      tags: tag,
      isSystem: false,
      isPublic: { $ne: false },
      isDeleted: { $ne: true },
    };

    if (cursor) {
      const cursorDate = new Date(cursor);
      postMatch.createdAt = { $lt: cursorDate };
      wheelMatch.createdAt = { $lt: cursorDate };
      listMatch.createdAt = { $lt: cursorDate };
    }

    const items = await Post.aggregate([
      // ── 1. Posts that match the tag ──────────────────────────────────────
      { $match: postMatch },
      {
        $project: {
          _docType: { $literal: "post" },
          userId: 1,
          title: 1,
          content: 1,
          authorName: 1,
          authorImage: 1,
          createdAt: 1,
          image: 1,
          hasPoll: 1,
          pollOptions: 1,
          tags: 1,
          likeCount: 1,
          commentCount: 1,
          contentRef: 1,
          wheelResult: 1,
          sourceUrl: 1,
          expiresAt: 1,
        },
      },
      // ── 2. Wheels that match the tag ─────────────────────────────────────
      {
        $unionWith: {
          coll: "wheels",
          pipeline: [
            { $match: wheelMatch },
            {
              $project: {
                _docType: { $literal: "wheel" },
                title: 1,
                description: 1,
                authorName: 1,
                authorProfileImage: 1,
                createdAt: 1,
                wheelPreview: 1,
                likeCount: 1,
                commentCount: 1,
                tags: 1,
              },
            },
          ],
        },
      },
      // ── 3. Lists that match the tag ──────────────────────────────────────
      {
        $unionWith: {
          coll: "unifiedlists",
          pipeline: [
            { $match: listMatch },
            {
              $project: {
                _docType: { $literal: "list" },
                title: "$name",
                description: 1,
                authorName: 1, // Will handle below
                createdAt: 1,
                tags: 1,
                userId: 1,
                likeCount: 1,
                commentCount: 1,
                itemsCount: { $size: "$items" },
              },
            },
          ],
        },
      },
      { $sort: { createdAt: -1 } },
      { $limit: safeLimit + 1 },
    ]);

    const postOrListUserIds = [
      ...new Set(
        items
          .filter(
            (doc) =>
              (doc._docType === "post" || doc._docType === "list") &&
              doc.userId,
          )
          .map((doc) => String(doc.userId)),
      ),
    ];
    const users = postOrListUserIds.length
      ? await User.find({ _id: { $in: postOrListUserIds } })
          .select("name")
          .lean()
      : [];
    const nameById = new Map(
      users.map((u) => [String(u._id), u.name || "Community"]),
    );

    return items.map((doc) => {
      const docType = doc._docType; // reliably "post", "wheel" or "list"
      const base = {
        id: String(doc._id),
        _id: String(doc._id),
        docType,
        title: doc.title || "",
        authorName:
          doc.authorName || nameById.get(String(doc.userId)) || "Community",
        createdAt:
          doc.createdAt instanceof Date
            ? doc.createdAt.toISOString()
            : String(doc.createdAt || ""),
        tags: doc.tags || [],
      };

      if (docType === "post") {
        return {
          ...base,
          userId: doc.userId ? String(doc.userId) : null,
          content: doc.content || "",
          authorImage: doc.authorImage || null,
          hasPoll: doc.hasPoll || false,
          pollOptions: (doc.pollOptions || []).map((o) => ({
            _id: String(o._id),
            text: o.text || "",
            voteCount: o.voteCount || 0,
          })),
          likeCount: doc.likeCount || 0,
          commentCount: doc.commentCount || 0,
          image: doc.image || null,
          contentRef: doc.contentRef || null,
          wheelResult: doc.wheelResult || null,
        };
      }

      if (docType === "list") {
        return {
          ...base,
          description: doc.description || "",
          itemsCount: doc.itemsCount || 0,
          likeCount: doc.likeCount || 0,
          commentCount: doc.commentCount || 0,
        };
      }

      // wheel
      return {
        ...base,
        description: doc.description || "",
        authorProfileImage: doc.authorProfileImage || null,
        wheelPreview: doc.wheelPreview || "",
        likeCount: doc.likeCount || 0,
        commentCount: doc.commentCount || 0,
      };
    });
  } catch (err) {
    console.error("[getUnifiedTagFeed] error:", err);
    return [];
  }
}

export async function getWheelsByTag(tag, { limit = 20, skip = 0 } = {}) {
  if (!tag || typeof tag !== "string") return [];
  await connectMongoDB();

  const { canonical } = await resolveTagSlug(tag);

  return Wheel.find({ tags: canonical })
    .select("title slug wheelPreview createdAt")
    .sort({ createdAt: -1 })
    .skip(Math.max(0, parseInt(skip, 10) || 0))
    .limit(Math.max(1, Math.min(100, parseInt(limit, 10) || 20)))
    .lean();
}

/**
 * Paginated active dilemmas filtered by a single tag.
 * Used by the "Dilemmas" tab on /tags/[tagId] (Space pages).
 */
export async function getAsksByTag(tag, { limit = 12, skip = 0 } = {}) {
  if (!tag || typeof tag !== "string") return [];
  await connectMongoDB();

  const { canonical } = await resolveTagSlug(tag);

  return Post.find({
    tags: canonical,
    hasPoll: true,
    isPublic: true,
    isDeleted: { $ne: true },
  })
    .select("content pollOptions userId createdAt tags")
    .sort({ createdAt: -1 })
    .skip(Math.max(0, parseInt(skip, 10) || 0))
    .limit(Math.max(1, Math.min(50, parseInt(limit, 10) || 12)))
    .lean();
}

/**
 * Count stats for a tag Space: { wheelCount, askCount, listCount }
 * Called in SSR to power the hero stats bar.
 */
/**
 * Stats for a tag Space hero bar.
 * Also returns the Tag document (displayName, description, thumbnailUrl)
 * so the page can render richer metadata without an extra query.
 */
export async function getTagSpaceStats(tag) {
  if (!tag || typeof tag !== "string")
    return { wheelCount: 0, askCount: 0, listCount: 0, tagDoc: null };
  await connectMongoDB();
  const { canonical, tagDoc } = await resolveTagSlug(tag);
  const [wheelCount, askCount, listCount] = await Promise.all([
    Wheel.countDocuments({ tags: canonical, isPublic: true, isDeleted: false }),
    Post.countDocuments({
      tags: canonical,
      isPublic: true,
      shadowBanned: { $ne: true },
      isDeleted: { $ne: true },
    }),
    UnifiedList.countDocuments({
      tags: canonical,
      isSystem: false,
      isPublic: { $ne: false },
      isDeleted: { $ne: true },
    }),
  ]);
  return { wheelCount, askCount, listCount, tagDoc };
}

/**
 * Direct DB aggregation for tag-based related wheels.
 * Mirrors /api/related-wheels/advanced but called in-process for SSR use.
 */
export async function getRelatedWheelsByTags(tags, currentId = null) {
  if (!Array.isArray(tags) || tags.length === 0) return [];
  await connectMongoDB();

  const excludeId =
    currentId && mongoose.Types.ObjectId.isValid(currentId)
      ? new mongoose.Types.ObjectId(currentId)
      : null;

  const pipeline = [
    {
      $match: {
        tags: { $in: tags },
        ...(excludeId ? { _id: { $ne: excludeId } } : {}),
      },
    },
    {
      $addFields: {
        overlapCount: {
          $size: {
            $filter: {
              input: "$tags",
              as: "tag",
              cond: { $in: ["$$tag", tags] },
            },
          },
        },
      },
    },
    { $match: { overlapCount: { $gte: 1 } } },
    { $sort: { overlapCount: -1, createdAt: -1 } },
    { $limit: 20 },
    {
      $project: {
        _id: 1,
        title: 1,
        wheelPreview: 1,
        tags: 1,
        overlapCount: 1,
      },
    },
  ];

  const candidates = await Wheel.aggregate(pipeline);

  // Diversity injection — same logic as /api/related-wheels/advanced
  const topOverlap = candidates.slice(0, 7);
  const shuffled = candidates.slice(7).sort(() => 0.5 - Math.random());
  return [...topOverlap, ...shuffled.slice(0, 3)];
}

export async function getAllWheelPages() {
  await connectMongoDB();

  const Slugs = await Page.aggregate([
    {
      $project: {
        _id: 0,
        slug: 1,
      },
    },
  ]);

  return Slugs.map((doc) => doc.slug);
}

export async function storeWheelDataToDatabase(initialJSONData) {
  try {
    const { jsonKey, jsonData } = initialJSONData; // Extract the JSON data from the request body

    // console.log("JsonKey = ", jsonKey);
    // console.log("jsonData = ", jsonData);

    // Validate the JSON data to ensure it has the necessary fields
    if (
      !jsonData ||
      !jsonData.title ||
      !jsonData.description ||
      !jsonData.segments
    ) {
      return { message: "Invalid JSON format. Missing required fields." };
    }

    await connectMongoDB();

    // Step 1: Create the Wheel
    const wheelData = jsonData; // Directly use the JSON data received

    const dataObjectForSegments = ensureArrayOfObjects(wheelData.segments);

    const wheelExists = await Wheel.findOne({ title: wheelData.title });
    let wheel = null;

    if (wheelExists) {
      wheel = await Wheel.findOneAndUpdate({
        title: wheelData.title,
        description: wheelData.description,
        category: wheelData.category || "",
      });
    } else {
      wheel = new Wheel({
        title: wheelData.title,
        description: wheelData.description,
        data: dataObjectForSegments || [], // Handle content if present
        createdBy: "gauravsingh9314@gmail.com", // Assuming admin for simplicity
        category: wheelData.category || "",
      });
      // Save the wheel to the database
      await wheel.save();
    }

    // console.log("Wheel Saved");

    const pageSlug = replaceUnderscoreWithDash(jsonKey);
    // Step 2: Create the Page
    const pageData = {
      title: `${wheelData.title}`,
      description: `${wheelData.description}`,
      content: wheelData.content || [],
      slug: pageSlug.toLowerCase(),
      indexed: true,
      wheel: wheel._id, // Reference to the created wheel
    };

    const page = new Page(pageData);
    await page.save();

    // console.log("Paged Saved");
    return {
      success: "Page and Wheel Created Successfully",
    };
  } catch (error) {
    // console.log("Error ", error);
    return { error: "Error Creating Page and Wheel" };
  }
}

/**
 * Get reaction + follow stats for any entity.
 *
 * @param {Object} params
 * @param {string} params.entityType - e.g. "post", "review", "question", "topicpage", "wheel"
 * @param {string} params.entityId   - ObjectId string
 */

export async function getContentStats({
  entityType,
  entityId,
  show,
  userEmail,
  userId: passedUserId,
  knownCounts,
}) {
  await connectMongoDB();

  const id = mongoose.Types.ObjectId.isValid(entityId)
    ? new mongoose.Types.ObjectId(entityId)
    : entityId;

  // Resolve userId — prefer passed ID (from session.user.id), fall back to email lookup
  let userId = null;
  try {
    if (passedUserId && mongoose.Types.ObjectId.isValid(passedUserId)) {
      userId = new mongoose.Types.ObjectId(passedUserId);
    } else if (userEmail) {
      const user = await User.findOne({ email: userEmail })
        .select("_id")
        .lean();
      if (user) userId = user._id;
    } else {
      const session = await getServerSession(authOptions);
      if (session?.user?.id) {
        userId = new mongoose.Types.ObjectId(session.user.id);
      } else if (session?.user?.email) {
        const user = await User.findOne({ email: session.user.email })
          .select("_id")
          .lean();
        if (user) userId = user._id;
      }
    }
  } catch (err) {
    console.error("User lookup failed:", err);
  }

  // Build all queries in parallel instead of sequential
  const queries = [];
  const queryKeys = [];

  if (show?.like) {
    // Skip countDocuments when the caller already has the denormalized count
    // (e.g. PostCard passes likeCount straight from the post document).
    // This eliminates one DB round-trip per feed card on the global feed.
    if (knownCounts?.like == null) {
      queries.push(
        Reaction.countDocuments({
          entityType,
          entityId: id,
          reactionType: "like",
        }),
      );
      queryKeys.push("likeCount");
    }

    if (userId) {
      queries.push(
        Reaction.findOne({ entityType, entityId: id, userId })
          .select("reactionType")
          .lean(),
      );
      queryKeys.push("userReact");
    }
  }

  if (show?.follow) {
    queries.push(Follow.countDocuments({ entityType, entityId: id }));
    queryKeys.push("followCount");

    if (userId) {
      queries.push(Follow.findOne({ entityType, entityId: id, userId }).lean());
      queryKeys.push("userFollow");
    }
  }

  const results = await Promise.all(queries);

  // Map results back by key
  const resultMap = {};
  queryKeys.forEach((key, i) => {
    resultMap[key] = results[i];
  });

  const result = {};

  if (show?.like) {
    // Use the known count if supplied, otherwise use the freshly queried count.
    result.reactions = { like: knownCounts?.like ?? resultMap.likeCount ?? 0 };
    result.reactedByUser = {
      like: !!resultMap.userReact,
    };
  }

  if (show?.follow) {
    result.followCount = resultMap.followCount || 0;
    result.isFollowing = !!resultMap.userFollow;
  }

  return result;
}

/**
 * Batch viewer state for many entities in a single DB round-trip.
 *
 * Called from the StatsBatchProvider. Given a list of {entityType, entityId},
 * returns a map keyed `${entityType}:${entityId}` with the current user's
 * reaction/follow state for each item.
 *
 * @param {Object} params
 * @param {Array<{entityType: string, entityId: string}>} params.items
 * @param {string|null} params.userId
 * @param {string|null} params.userEmail
 */
export async function getBatchContentStats({ items = [], userId: passedUserId, userEmail }) {
  await connectMongoDB();

  if (!Array.isArray(items) || items.length === 0) return {};

  // Resolve userId using the same logic as getContentStats
  let userId = null;
  try {
    if (passedUserId && mongoose.Types.ObjectId.isValid(passedUserId)) {
      userId = new mongoose.Types.ObjectId(passedUserId);
    } else if (userEmail) {
      const user = await User.findOne({ email: userEmail }).select("_id").lean();
      if (user) userId = user._id;
    } else {
      const session = await getServerSession(authOptions);
      if (session?.user?.id) {
        userId = new mongoose.Types.ObjectId(session.user.id);
      } else if (session?.user?.email) {
        const user = await User.findOne({ email: session.user.email })
          .select("_id")
          .lean();
        if (user) userId = user._id;
      }
    }
  } catch (err) {
    console.error("[getBatchContentStats] user lookup failed:", err);
  }

  if (!userId) return {};

  // Group valid IDs by entityType
  const groups = {};
  const validKeys = new Set();
  items.forEach(({ entityType, entityId }) => {
    if (!entityType || !entityId) return;
    if (!mongoose.Types.ObjectId.isValid(entityId)) return;
    if (!groups[entityType]) groups[entityType] = [];
    groups[entityType].push(new mongoose.Types.ObjectId(entityId));
    validKeys.add(`${entityType}:${entityId}`);
  });

  if (Object.keys(groups).length === 0) return {};

  const [reactions, follows] = await Promise.all([
    Reaction.find({
      entityType: { $in: Object.keys(groups) },
      entityId: { $in: Object.values(groups).flat() },
      userId,
    })
      .select("entityType entityId reactionType")
      .lean(),
    Follow.find({
      entityType: { $in: Object.keys(groups) },
      entityId: { $in: Object.values(groups).flat() },
      userId,
    })
      .select("entityType entityId")
      .lean(),
  ]);

  const result = {};
  validKeys.forEach((key) => {
    result[key] = { like: false, follow: false };
  });

  reactions.forEach(({ entityType, entityId, reactionType }) => {
    const key = `${entityType}:${String(entityId)}`;
    if (result[key] && reactionType === "like") {
      result[key].like = true;
    }
  });

  follows.forEach(({ entityType, entityId }) => {
    const key = `${entityType}:${String(entityId)}`;
    if (result[key]) {
      result[key].follow = true;
    }
  });

  return result;
}

/**
 * Batched wheel-page hydration data.
 * Replaces 3 separate client calls (/api/wheel-analytics/:id,
 * /api/comments/count, getContentStats) with a single parallel DB round-trip.
 *
 * Called from SSR (page.js) to pass as `initialMeta` prop so the client
 * renders with real numbers immediately — no 0→N flicker, no client fetch.
 *
 * Also powers /api/wheel/:id/meta for any client-side refresh scenarios.
 *
 * @param {string} wheelId - The wheel's ObjectId.
 * @param {string|null} userId - Optional current user id for `reactedByUser`.
 */
export async function getWheelMeta(wheelId, userId = null) {
  if (!wheelId || !mongoose.Types.ObjectId.isValid(wheelId)) {
    return null;
  }
  await connectMongoDB();

  const wheelObjectId = new mongoose.Types.ObjectId(wheelId);
  const userObjectId =
    userId && mongoose.Types.ObjectId.isValid(userId)
      ? new mongoose.Types.ObjectId(userId)
      : null;

  // Run all 4 independent reads in parallel. Like/comment counts are
  // denormalized on the wheel document, so we skip countDocuments here.
  const wheelFilter = {
    _id: wheelObjectId,
    isDeleted: { $ne: true },
    $or: [{ isPublic: { $ne: false } }],
  };
  if (userObjectId) wheelFilter.$or.push({ userId: userObjectId });

  const [analytics, wheelDoc, userReact] = await Promise.all([
    WheelAnalytics.findOne({ wheel: wheelObjectId })
      .select("view_count spin_count segmentHits lastSpunAt")
      .lean(),
    Wheel.findOne(wheelFilter)
      .select("userId isPublic isDeleted likeCount commentCount shareCount forkCount")
      .lean(),
    userObjectId
      ? Reaction.findOne({
          entityType: "wheel",
          entityId: wheelObjectId,
          userId: userObjectId,
        })
          .select("reactionType")
          .lean()
      : Promise.resolve(null),
  ]);

  if (!wheelDoc) return null;

  return {
    analytics: {
      view_count: analytics?.view_count || 0,
      spin_count: analytics?.spin_count || 0,
      lastSpunAt: analytics?.lastSpunAt
        ? new Date(analytics.lastSpunAt).toISOString()
        : null,
      topSegments: extractTopSegments(analytics?.segmentHits, 5),
    },
    commentCount: wheelDoc?.commentCount || 0,
    shareCount: wheelDoc?.shareCount || 0,
    forkCount: wheelDoc?.forkCount || 0,
    reactions: { like: wheelDoc?.likeCount || 0 },
    reactedByUser: { like: !!userReact },
  };
}

/**
 * Calls the OpenAI Chat Completions API with a given prompt and logs usage metadata.
 *
 * This function serves two purposes:
 * 1. Executes a request to the OpenAI API using the specified model and options.
 * 2. Logs metadata about the request/response (user ID, prompt, token usage, etc.)
 *    into the `ApiLog` collection for later analysis and cost tracking.
 *
 * The logging is done in a "fire-and-forget" style, meaning the API response
 * is returned immediately to the caller without waiting for the database write.
 * This improves responsiveness under concurrent load.
 *
 * @async
 * @function callOpenAI
 * @param {string} userId - Unique identifier of the user making the request.
 * @param {string} prompt - The text prompt to send to the OpenAI model.
 * @param {object} options - Additional options for the OpenAI API call
 *                           (e.g., max_tokens, temperature).
 *
 * @returns {Promise<object>} The raw response object returned by OpenAI.
 *
 * @example
 * const response = await callOpenAI("user123", "Give me 5 color codes", { max_tokens: 200 });
 * console.log(response.choices[0].message.content);
 *
 * @remarks
 * - The function uses the `gpt-4o-mini` model by default.
 * - Metadata stored in MongoDB includes:
 *   - `userId`: to attribute usage to a specific user.
 *   - `prompt`: the text sent to the API (consider sanitizing if sensitive).
 *   - `model`: which OpenAI model was used.
 *   - `promptTokens` and `completionTokens`: token usage metrics from OpenAI.
 *   - `responseId`: unique identifier for the API response (useful for debugging).
 * - Errors during logging are caught and printed, but do not affect the API response.
 */
export async function callOpenAI(userId, prompt, options, promptToStoreInDB) {
  // Call OpenAI with a 25-second timeout to prevent serverless execution hangs
  const signal = options?.signal || AbortSignal.timeout(25000);
  const response = await openai.chat.completions.create(
    {
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: prompt }],
      ...options,
    },
    { signal }
  );

  return response;
}

const formatTopicPage = (p) => ({
  title:
    p.title?.default ||
    p.title?.english ||
    p.title?.romaji ||
    p.title?.localized ||
    "Topic",
  slug: p.slug,
  type: p.type,
  cover: p.cover,
  id: p.relatedId,
  _id: p._id?.toString(),
});

/**
 * Maps relatedTopics (type + id) to actual TopicPage documents (slug + title).
 * Also fetches secondary relations via tag overlap to fill up to 10 recommendations.
 */
export async function getRelatedTopicPages(relatedTopics) {
  if (
    !relatedTopics ||
    !Array.isArray(relatedTopics) ||
    relatedTopics.length === 0
  )
    return { direct: [], secondary: [] };

  await connectMongoDB();

  const validTopics = relatedTopics.filter((t) => t.type && t.id);
  if (validTopics.length === 0) return { direct: [], secondary: [] };

  const queries = validTopics.map((t) => {
    const num = Number(t.id);
    const resolvedId = !isNaN(num) ? num : t.id;
    return { type: t.type, relatedId: resolvedId };
  });

  const directPages = await TopicPage.find({ $or: queries })
    .select("title slug type cover relatedId tags")
    .lean();

  if (directPages.length === 0) return { direct: [], secondary: [] };

  const safeDirectPages = directPages.filter(isTopicDocSafe);
  if (safeDirectPages.length === 0) return { direct: [], secondary: [] };

  const formattedDirect = safeDirectPages.map(formatTopicPage);
  let formattedSecondary = [];

  if (formattedDirect.length < 10) {
    const allTags = [...new Set(safeDirectPages.flatMap((p) => p.tags || []))];
    const directIds = safeDirectPages.map((p) => p._id);

    if (allTags.length > 0) {
      const secondaryPages = await TopicPage.aggregate([
        {
          $match: {
            tags: { $in: allTags.slice(0, 30) },
            _id: { $nin: directIds },
          },
        },
        {
          $addFields: {
            overlapCount: {
              $size: {
                $filter: {
                  input: "$tags",
                  as: "t",
                  cond: { $in: ["$$t", allTags] },
                },
              },
            },
          },
        },
        { $sort: { overlapCount: -1, wheels: -1, updatedAt: -1 } },
        { $limit: (10 - formattedDirect.length) * 2 },
        { $project: { title: 1, cover: 1, slug: 1, type: 1, relatedId: 1, tags: 1 } },
      ]);

      const safeSecondaryPages = secondaryPages
        .filter(isTopicDocSafe)
        .slice(0, 10 - formattedDirect.length);

      formattedSecondary = safeSecondaryPages.map(formatTopicPage);
    }
  }

  return { direct: formattedDirect, secondary: formattedSecondary };
}

/**
 * Fetches higher-value TopicPages (trending/featured) for global discovery.
 * Tries external APIs first, then falls back to the local TopicPage collection
 * so the sidebar never stays empty when APIs are down.
 */
const _getTrendingTopicPagesUncached = async (limit = 9) => {

  const countPerType = Math.ceil(limit / 3);
  const shuffle = (arr) => [...arr].sort(() => Math.random() - 0.5);

  try {
    const perType = 12;

    const [moviesRes, animeRes] = await Promise.allSettled([
      fetchMovies({ page: 1 }),
      fetchAnime({ page: 1, perPage: perType }),
    ]);

    const movies = (
      moviesRes.status === "fulfilled" ? moviesRes.value || [] : []
    ).slice(0, 10);
    const anime = (
      animeRes.status === "fulfilled" ? animeRes.value || [] : []
    ).slice(0, 10);

    const hasApiData = movies.length > 0 || anime.length > 0;
    if (hasApiData) {
      const formattedMovies = shuffle(movies)
        .filter((m) => !m.adult && isCleanText(m.title))
        .slice(0, countPerType)
        .map((m) => {
          const title = m.title;
          return {
            title,
            slug: `${m.id}-${slugify(title)}`,
            type: "movie",
            cover: `https://image.tmdb.org/t/p/w500${m.poster_path}`,
            id: m.id,
          };
        });

      const formattedAnime = shuffle(anime)
        .filter((a) => !a.isAdult)
        .map((a) => {
          const title = a.title?.english || a.title?.romaji || "Anime";
          return {
            title,
            slug: `${a.id}-${slugify(title)}`,
            type: "anime",
            cover: a.coverImage?.large,
            id: a.id,
          };
        })
        .filter(isTopicDocSafe)
        .slice(0, countPerType);

      return [...formattedMovies, ...formattedAnime].slice(0, limit);
    }
  } catch (err) {
    console.error("[getTrendingTopicPages] external API fetch failed:", err);
  }

  // Local DB fallback: highest-value TopicPages (most wheels, recently updated).
  try {
    await connectMongoDB();
    const fallbackPages = await TopicPage.find({
      cover: { $exists: true, $ne: null },
      slug: { $exists: true, $ne: null },
    })
      .sort({ wheels: -1, updatedAt: -1 })
      .limit(limit * 2)
      .select("title slug type cover relatedId wheels tags description")
      .lean();

    if (fallbackPages.length > 0) {
      return fallbackPages.filter(isTopicDocSafe).slice(0, limit).map(formatTopicPage);
    }
  } catch (err) {
    console.error("[getTrendingTopicPages] local fallback failed:", err);
  }

  return [];
};

const _getCachedTrendingTopicPages = unstable_cache(_getTrendingTopicPagesUncached, ["trending-topic-pages"], { revalidate: 86400, tags: ["trending-topic-pages"] });

export async function getTrendingTopicPages(limit = 9) {
  return _getCachedTrendingTopicPages(limit);
}

