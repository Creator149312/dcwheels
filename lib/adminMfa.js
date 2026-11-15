import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

export const ADMIN_MFA_COOKIE = "sw_admin_mfa";
export const ADMIN_MFA_MAX_AGE_SECONDS = 8 * 60 * 60;

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function getEncryptionKey() {
  const value = process.env.ADMIN_MFA_SECRET;
  if (!value || !/^[a-f0-9]{64}$/i.test(value)) {
    throw new Error("ADMIN_MFA_SECRET must be a 32-byte hex value");
  }
  return Buffer.from(value, "hex");
}

function encodeBase32(buffer) {
  let bits = 0;
  let value = 0;
  let output = "";

  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function decodeBase32(value) {
  let bits = 0;
  let buffer = 0;
  const output = [];

  for (const character of value.toUpperCase().replace(/=+$/g, "")) {
    const index = BASE32_ALPHABET.indexOf(character);
    if (index < 0) throw new Error("Invalid TOTP secret");
    buffer = (buffer << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }

  return Buffer.from(output);
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export function generateTotpSecret() {
  return encodeBase32(randomBytes(20));
}

export function buildOtpAuthUrl(secret, accountName) {
  const label = encodeURIComponent(`SpinWheel:${accountName}`);
  const issuer = encodeURIComponent("SpinWheel");
  return `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

export function generateTotpCode(secret, timestamp = Date.now()) {
  const counter = Math.floor(timestamp / 30000);
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", decodeBase32(secret)).update(counterBuffer).digest();
  const offset = digest[digest.length - 1] & 15;
  const binary =
    ((digest[offset] & 127) << 24) |
    ((digest[offset + 1] & 255) << 16) |
    ((digest[offset + 2] & 255) << 8) |
    (digest[offset + 3] & 255);
  return String(binary % 1_000_000).padStart(6, "0");
}

export function verifyTotpCode(secret, code, timestamp = Date.now(), window = 1) {
  if (!/^\d{6}$/.test(String(code || ""))) return false;
  for (let offset = -window; offset <= window; offset += 1) {
    if (safeEqual(generateTotpCode(secret, timestamp + offset * 30000), code)) return true;
  }
  return false;
}

export function encryptTotpSecret(secret) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return ["v1", iv.toString("hex"), cipher.getAuthTag().toString("hex"), encrypted.toString("hex")].join(":");
}

export function decryptTotpSecret(value) {
  const [version, ivHex, tagHex, encryptedHex] = String(value || "").split(":");
  if (version !== "v1" || !ivHex || !tagHex || !encryptedHex) {
    throw new Error("Invalid encrypted TOTP secret");
  }
  const decipher = createDecipheriv("aes-256-gcm", getEncryptionKey(), Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedHex, "hex")),
    decipher.final(),
  ]).toString("utf8");
}

function getProofKey() {
  return createHmac("sha256", getEncryptionKey())
    .update("SpinWheel admin MFA proof v1")
    .digest();
}

export function createAdminMfaProof(userId, sessionId, expiresAt) {
  const payload = Buffer.from(`${userId}.${sessionId}.${expiresAt}`).toString("base64url");
  const signature = createHmac("sha256", getProofKey()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyAdminMfaProof(value, userId, sessionId, now = Date.now()) {
  try {
    const [payload, signature] = String(value || "").split(".");
    if (!payload || !signature) return false;
    const decoded = Buffer.from(payload, "base64url").toString("utf8");
    const [proofUserId, proofSessionId, expiresAtText] = decoded.split(".");
    const expiresAt = Number(expiresAtText);
    const expected = createHmac("sha256", getProofKey()).update(payload).digest("base64url");
    return (
      safeEqual(signature, expected) &&
      proofUserId === String(userId) &&
      proofSessionId === String(sessionId) &&
      Number.isFinite(expiresAt) &&
      expiresAt > now
    );
  } catch {
    return false;
  }
}