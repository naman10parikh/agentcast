import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

function project(file, content) {
  const dir = mkdtempSync(join(tmpdir(), "agentcast-args-"));
  mkdirSync(join(dir, ".claude/agents"), { recursive: true });
  writeFileSync(join(dir, ".claude/agents", file), content);
  return dir;
}

test("cli: validate --file=<path> and --dir=<path> check that path, not the current project", () => {
  const here = project("good.md", "---\nname: good\ndescription: d\n---\nx\n");
  const other = project("bad.md", "---\nname: bad\n---\nx\n");
  for (const arg of [`--file=${join(other, ".claude/agents/bad.md")}`, `--dir=${join(other, ".claude/agents")}`]) {
    const r = spawnSync("node", [join(root, "bin/agentcast.mjs"), "validate", arg], { cwd: here, encoding: "utf8" });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /bad\.md/);
  }
});
