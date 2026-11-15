import assert from "node:assert/strict";
import { before, test } from "node:test";
import {
  createAdminMfaProof,
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpCode,
  generateTotpSecret,
  verifyAdminMfaProof,
  verifyTotpCode,
} from "../../lib/adminMfa.js";
import {
  isConfiguredAdminEmail,
  isCurrentAdminIdentity,
} from "../../lib/adminIdentity.js";

before(() => {
  process.env.ADMIN_MFA_SECRET = "0123456789abcdef".repeat(4);
});

test("TOTP codes verify within the clock-skew window", () => {
  const secret = generateTotpSecret();
  const timestamp = 1_800_000_000_000;
  const code = generateTotpCode(secret, timestamp);

  assert.equal(verifyTotpCode(secret, code, timestamp), true);
  assert.equal(verifyTotpCode(secret, code, timestamp + 120_000), false);
  assert.equal(verifyTotpCode(secret, "12x456", timestamp), false);
});

test("TOTP secrets are encrypted and can be restored", () => {
  const secret = generateTotpSecret();
  const encrypted = encryptTotpSecret(secret);

  assert.notEqual(encrypted, secret);
  assert.equal(decryptTotpSecret(encrypted), secret);
});

test("MFA proofs are session-bound and expire", () => {
  const now = 1_800_000_000_000;
  const proof = createAdminMfaProof("user-1", "session-1", now + 60_000);

  assert.equal(verifyAdminMfaProof(proof, "user-1", "session-1", now), true);
  assert.equal(verifyAdminMfaProof(proof, "user-1", "session-2", now), false);
  assert.equal(verifyAdminMfaProof(proof, "user-2", "session-1", now), false);
  assert.equal(verifyAdminMfaProof(proof, "user-1", "session-1", now + 60_000), false);
});

test("admin identity requires a matching database role and session version", () => {
  const session = {
    user: { id: "user-1", role: "admin", sessionVersion: 4 },
  };

  assert.equal(isCurrentAdminIdentity(session, { _id: "user-1", role: "admin", sessionVersion: 4 }), true);
  assert.equal(isCurrentAdminIdentity(session, { _id: "user-1", role: "user", sessionVersion: 4 }), false);
  assert.equal(isCurrentAdminIdentity(session, { _id: "user-1", role: "admin", sessionVersion: 5 }), false);
});

test("admin bootstrap identity uses only configured email and normalizes case", () => {
  const previousEmail = process.env.ADMIN_EMAIL;
  process.env.ADMIN_EMAIL = "admin@example.com";

  assert.equal(isConfiguredAdminEmail("Admin@Example.com"), true);
  assert.equal(isConfiguredAdminEmail("someone@example.com"), false);
  assert.equal(isConfiguredAdminEmail("gauravsingh9314@gmail.com"), false);

  if (previousEmail === undefined) delete process.env.ADMIN_EMAIL;
  else process.env.ADMIN_EMAIL = previousEmail;
});