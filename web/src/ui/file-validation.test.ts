import { test } from "node:test";
import assert from "node:assert/strict";
import { fileError, formatSize } from "./file-validation.ts";

const image = new File(["data"], "banner.JPEG", { type: "image/jpeg" });

test("single file must satisfy the configured type and size", () => {
  assert.equal(fileError([image], "image/png,image/jpeg", 4), undefined);
  assert.equal(fileError([image], "image/*"), undefined);
  assert.equal(fileError([image], ".jpeg,.png"), undefined);
  assert.match(fileError([image], "image/png")!, /формат/);
  assert.match(fileError([image], "image/jpeg", 3)!, /размер/i);
  assert.match(fileError([image, image])!, /один файл/);
  assert.match(fileError([new File([], "blank.png")])!, /пуст/);
  assert.equal(formatSize(5 * 1024 * 1024), "5 МБ");
});
