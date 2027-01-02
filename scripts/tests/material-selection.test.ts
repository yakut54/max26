import { test } from "node:test";
import assert from "node:assert/strict";
import { selectMaterial, availableLinks } from "../autopost/material-selection.ts";
import type { AutoEntry } from "../autopost/autopost-model.ts";
import { config, listing, time } from "./autopost-fixture.ts";

const today = time("23:59:59");
const tomorrow = today + 1000;
const history = (kind: "link" | "image", id: string, state: AutoEntry["state"] = "confirmed"): AutoEntry => ({
  ...listing(config.sources[0], 1), kind, state, at: today,
  source: kind === "link" ? id : "renamed.png", fingerprint: id,
});

for (const kind of ["link", "image"] as const) {
  test(kind + " selects either eligible material and avoids duplicate use within the day", () => {
    const entries = [history(kind, "a"), history(kind, "b", "pending"), history(kind, "c", "unconfirmed"),
      history(kind, "d", "cancelled")];
    const ids = ["a", "b", "c", "d", "e"];
    assert.equal(selectMaterial(kind, ids, entries, today, () => 0), "d");
    assert.equal(selectMaterial(kind, ids, entries, today, size => size - 1), "e");
    assert.equal(selectMaterial(kind, ["a","b","c"], entries, today), undefined);
    assert.equal(selectMaterial(kind, ["a"], entries, tomorrow), "a");
  });

  test(kind + " prioritizes rarely used materials after midnight and a restart", () => {
    const entries = [history(kind, "a"), history(kind, "b"), history(kind, "a")];
    assert.equal(selectMaterial(kind, ["a","b","c"], entries, tomorrow), "c");
    assert.equal(selectMaterial(kind, ["a","b"], entries, tomorrow), "b");
    assert.equal(selectMaterial(kind, ["a","b"], entries.slice(1), tomorrow, size => size - 1), "b");
    assert.equal(selectMaterial(kind, ["a","b"], entries.slice(1), tomorrow, () => 0), "a");
  });
}

test("fixed and scheduled posts stay out of the random selection", () => {
  const [first, second] = config.links;
  assert.deepEqual(availableLinks({
    ...config, links: [first, config.greeting, config.banner!, second],
    scheduled: [{ url: first, at: tomorrow }],
  }), [second]);
});
