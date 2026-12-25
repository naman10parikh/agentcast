import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const cli = (args, cwd) => spawnSync("node", [join(root, "bin/agentcast.mjs"), ...args], { encoding: "utf8", cwd });

test("cli: add --dir <path> installs there and leaves the current project alone", () => {
  const here = mkdtempSync(join(tmpdir(), "agentcast-here-"));
  const other = join(mkdtempSync(join(tmpdir(), "agentcast-other-")), ".claude/agents");
  mkdirSync(join(here, ".claude/agents"), { recursive: true });
  const mine = join(here, ".claude/agents/architect.md");
  writeFileSync(mine, "my own edits\n");
  const r = cli(["add", "--dir", other, "architect", "--force"], here);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(existsSync(join(other, "architect.md")));
  assert.equal(cli(["add", "architect", "--force", "--dir"], here).status, 1);
  assert.equal(cli(["add", "architect", "--dir", other, "--force"], here).status, 0);
  assert.equal(readFileSync(mine, "utf8"), "my own edits\n");
});
