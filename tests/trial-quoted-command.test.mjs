import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectPersona } from "../lib/trial.mjs";

const command = (value) =>
  inspectPersona(`---\nname: x\ndescription: d\nhooks:\n  Stop:\n    - hooks:\n        - type: command\n          command: ${value}\n---\n\nbody\n`).commands[0].command;

test("trial: quotes inside a command are kept", () => {
  assert.equal(command('node "$CLAUDE_PROJECT_DIR/check.mjs"'), 'node "$CLAUDE_PROJECT_DIR/check.mjs"');
});

test("trial: quotes around a whole command come off, with their escapes", () => {
  assert.equal(command(String.raw`"jq -r \".tool_name\""`), 'jq -r ".tool_name"');
  assert.equal(command("'echo it''s fine'"), "echo it's fine");
  assert.equal(command('"echo hi" # a note'), "echo hi");
});
