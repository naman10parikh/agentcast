import { test } from "node:test";
import assert from "node:assert/strict";
import { validateContent } from "../validator/validate.mjs";
import { inspectPersona } from "../lib/trial.mjs";

const persona = (front) => `---\n${front}\n---\nBody\n`;
const errors = (front) => validateContent(persona(front), "/project/.claude/agents/x.md").join();

test("trial: bypassPermissions behind a key in quotes is shown", () => {
  for (const key of ['"permissionMode"', "'permissionMode'"]) {
    const info = inspectPersona(persona(`name: x\ndescription: d\n${key}: bypassPermissions`));
    assert.equal(info.permissionMode, "bypassPermissions", key);
    assert.match(info.notes.join(), /asks for nothing/, key);
  }
});

test("validator: a key in quotes counts like any other", () => {
  assert.equal(errors('"name": x\n"description": d'), "");
  assert.match(errors('name: x\ndescription: d\n"allowed-tools": Read'), /ignores 'allowed-tools'/);
});

test("validator: an unclosed bracket does not hide a key in quotes after it", () => {
  assert.match(errors('name: x\ndescription: d\nskills: [one,\n"allowed-tools": Read'), /ignores 'allowed-tools'/);
});
