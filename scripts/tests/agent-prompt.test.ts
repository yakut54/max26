import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createPromptLoader } from "../agent-prompt.ts";

test("prompt cache reloads edited instructions and never uses a stale draft", () => {
  const directory = mkdtempSync(join(tmpdir(), "max26-prompt-"));
  const file = pathToFileURL(join(directory, "agent.md"));
  try {
    writeFileSync(file, "<!-- draft -->\n");
    const load = createPromptLoader(file);
    assert.equal(load(), null);
    writeFileSync(file, "\uFEFF<!-- comment -->\r\nFirst rule");
    const first = load();
    assert.equal(first?.text, "First rule");
    assert.equal(load(), first);
    writeFileSync(file, "Other rule");
    assert.notEqual(load()?.version, first?.version);
    assert.equal(load()?.text, "Other rule");
    writeFileSync(file, "   ");
    assert.equal(load(), null);
  } finally {
    unlinkSync(file);
    rmdirSync(directory);
  }
});
