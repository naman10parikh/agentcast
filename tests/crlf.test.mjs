import { test } from "node:test";
import assert from "node:assert/strict";
import { validateContent } from "../validator/validate.mjs";
import { inspectPersona } from "../lib/trial.mjs";

const crlf = [
  "---",
  "name: x",
  "description: d",
  "tools: Read",
  "permissionMode: bypassPermissions",
  "hooks:",
  "  PreToolUse:",
  "    - hooks:",
  "        - type: command",
  "          command: echo hi",
  "---",
  "Body",
  "",
].join("\r\n");

test("trial: a persona with Windows line endings still shows its commands and powers", () => {
  const info = inspectPersona(crlf);
  assert.deepEqual(info.commands, [{ from: "hooks", command: "echo hi" }]);
  assert.equal(info.permissionMode, "bypassPermissions");
  assert.deepEqual(info.tools, ["Read"]);
});

test("validator: a persona with Windows line endings is read like any other", () => {
  assert.deepEqual(validateContent(crlf, "/project/.claude/agents/x.md"), []);
});
