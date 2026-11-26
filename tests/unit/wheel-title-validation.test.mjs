import assert from "node:assert/strict";
import test from "node:test";
import { validateWheelTitle } from "../../utils/Validator.js";

test("allows natural punctuation and non-English wheel titles", () => {
  assert.equal(validateWheelTitle("Which character are you in Ramayana?"), "");
  assert.equal(validateWheelTitle("¿Quién eres?"), "");
  assert.equal(validateWheelTitle("Naruto: Shippuden — Best Arc!"), "");
  assert.equal(validateWheelTitle("Who's the hero?"), "");
});

test("rejects missing, too-short, overlong, and control-character titles", () => {
  assert.notEqual(validateWheelTitle("   "), "");
  assert.notEqual(validateWheelTitle("abc"), "");
  assert.notEqual(validateWheelTitle("a".repeat(101)), "");
  assert.notEqual(validateWheelTitle("Wheel\u0000Title"), "");
});
