import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

test("mcp: a folder passed as path gets an answer and the server keeps running", () => {
  const dir = mkdtempSync(join(tmpdir(), "agentcast-mcp-"));
  const calls = [
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "persona_validate", arguments: { path: dir } } },
    { jsonrpc: "2.0", id: 2, method: "ping" },
  ];
  const r = spawnSync("node", [join(root, "mcp/server.mjs")], { input: calls.map((c) => JSON.stringify(c)).join("\n") + "\n", encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const replies = new Map(r.stdout.trim().split("\n").map((l) => JSON.parse(l)).map((m) => [m.id, m]));
  assert.match(replies.get(1).result.content[0].text, /readable `path`/);
  assert.deepEqual(replies.get(2).result, {});
});
