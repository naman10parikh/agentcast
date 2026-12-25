import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFrontmatter, validateContent } from "../validator/validate.mjs";
import { inspectPersona } from "../lib/trial.mjs";

const at = "/project/.claude/agents/x.md";
const persona = (front) => `---\n${front}\n---\nBody\n`;

test("validator: a YAML comment is not part of the value", () => {
  assert.deepEqual(validateContent(persona("name: x\ndescription: d\nmodel: opus # needs deep reasoning\nmemory: \"user\" # shared"), at), []);
  assert.match(validateContent(persona("name: x\ndescription: # TODO\ntools: Read"), at).join(), /missing required key 'description'/);
  assert.match(inspectPersona(persona("name: x\ndescription: d\npermissionMode: bypassPermissions # ci")).notes.join(), /asks for nothing/);
});

test("parser: lists lose their comments, and a # that is not a comment stays", () => {
  const fm = parseFrontmatter(persona("name: x\ndescription: \"Fix issue #12, then # 13\"\ntools: [Read, Grep] # read only\nskills:\n  - one # first\n  - c#"));
  assert.equal(fm.description, "Fix issue #12, then # 13");
  assert.deepEqual(fm.tools, ["Read", "Grep"]);
  assert.deepEqual(fm.skills, ["one", "c#"]);
});
