import test from "node:test";
import assert from "node:assert/strict";
import { passwordStrength } from "./password-strength.ts";

test("password strength grows with length and variety", () => {
  assert.equal(passwordStrength("").score, 0);
  assert.equal(passwordStrength("short").score, 1);
  assert.equal(passwordStrength("длинный пароль").tone, "warning");
  assert.equal(passwordStrength("Длинный Пароль 2027!").score, 3);
  assert.match(passwordStrength("short").label, /низкая/);
});
