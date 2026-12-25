import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const cli = (args) => spawnSync("node", [join(root, "bin/agentcast.mjs"), ...args], { encoding: "utf8" });

test("cli: trial --json exits 1 for a file that is not a persona, as it does without --json", () => {
  const file = join(mkdtempSync(join(tmpdir(), "agentcast-json-")), "notes.md");
  writeFileSync(file, "# Notes\n");
  const r = cli(["trial", file, "--json"]);
  assert.match(JSON.parse(r.stdout).error, /frontmatter/);
  assert.equal(r.status, 1);
  assert.equal(cli(["trial", file]).status, 1);
  assert.equal(cli(["trial", "architect", "--json"]).status, 0);
});
