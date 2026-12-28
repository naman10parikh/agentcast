import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectPersona } from "../lib/trial.mjs";

const commands = (front) => inspectPersona(`---\nname: x\ndescription: d\n${front}\n---\n\nbody\n`).commands;
const hook = (command) => commands(`hooks:\n  Stop:\n    - hooks:\n        - type: command\n          ${command}`);

test("trial: a command whose key is in quotes is listed", () => {
  assert.deepEqual(hook('"command": echo hi'), [{ from: "hooks", command: "echo hi" }]);
  assert.deepEqual(hook("'command': echo hi"), [{ from: "hooks", command: "echo hi" }]);
  assert.deepEqual(commands('"mcpServers":\n  "files":\n    "command": npx'), [{ from: "mcpServers", command: "npx" }]);
});

test("trial: a block under a key in quotes is read whole, even one space deeper than the key", () => {
  assert.deepEqual(hook('"command": |\n           echo one\n           echo two'), [{ from: "hooks", command: "echo one\necho two" }]);
});

test("trial: hooks and MCP servers pasted as JSON show their commands", () => {
  const json = (value) => JSON.stringify(value, null, 2);
  const check = { type: "command", command: 'node "$CLAUDE_PROJECT_DIR/check.mjs"', timeout: 5 };
  assert.deepEqual(commands(`hooks: ${json({ Stop: [{ hooks: [check] }] })}`), [{ from: "hooks", command: check.command }]);
  assert.deepEqual(commands(`mcpServers: ${json({ files: { command: "npx", args: ["-y", "x"] } })}`), [{ from: "mcpServers", command: "npx", args: ["-y", "x"] }]);
});
