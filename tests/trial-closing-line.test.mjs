import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectPersona } from "../lib/trial.mjs";

const hook = (command) => `hooks:\n  Stop:\n    - hooks:\n        - type: command\n          command: ${command}`;
const commands = (text) => inspectPersona(text).commands.map((c) => c.command);

test("trial: a closing --- with a space after it ends the header, so the text below is not read as commands", () => {
  const text = "\nAn example:\n\n  command: echo from the text\n\n";
  assert.deepEqual(commands(`---\nname: x\ndescription: d\n${hook("echo mine")}\n--- \n${text}`), ["echo mine"]);
  assert.deepEqual(commands(`---\nname: x\ndescription: d\n${hook("echo mine")}\n---\t\n${text}---\nmore\n`), ["echo mine"]);
});

test("trial: an indented --- ends the header too, as it does in Claude Code", () => {
  assert.deepEqual(commands(`---\nname: x\ndescription: |\n  one\n  ---\n  two\n${hook("echo never read")}\n---\nbody\n`), []);
});
