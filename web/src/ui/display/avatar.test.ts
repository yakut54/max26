import { test } from "node:test";
import assert from "node:assert/strict";
import { avatarInitial } from "./avatar.ts";

test("avatar placeholder shows the first letter in upper case", () => {
  assert.equal(avatarInitial("test27"), "T");
  assert.equal(avatarInitial("  иван"), "И");
  assert.equal(avatarInitial(""), "?");
  assert.equal(avatarInitial("   "), "?");
});
