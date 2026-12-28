import { test } from "node:test";
import assert from "node:assert/strict";
import { validateContent } from "../validator/validate.mjs";
import { evalContent } from "../eval/eval.mjs";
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

test("eval: a persona with Windows line endings scores the same as with any other", () => {
  const text = "---\nname: x\ndescription: d\ntools: Read\n---\n\nDO NOT MODIFY FILES. Answer with:\n\n```\n## Report\n```\n";
  assert.equal(evalContent(text).total, 10);
  assert.deepEqual(evalContent(text.replace(/\n/g, "\r\n")), evalContent(text));
});
