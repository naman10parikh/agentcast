import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const guard = (folder) => {
  const dir = join(mkdtempSync(join(tmpdir(), "guard-library-")), folder);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "usage.md");
  writeFileSync(file, "# Usage\n\nNot a persona.\n");
  return spawnSync("node", [join(root, "hooks/persona-guard.mjs")], { input: JSON.stringify({ tool_input: { file_path: file } }), encoding: "utf8" });
};

test("hook: a document in another project's library/ folder is left alone", () => {
  const r = guard("docs/library");
  assert.equal(r.status, 0, r.stderr);
});

test("hook: a broken file in agentcast's library/ is still reported", () => {
  assert.equal(guard("agentcast/library").status, 2);
});
