import { test } from "node:test";
import assert from "node:assert/strict";
import { validateContent } from "../validator/validate.mjs";

const check = (front) => validateContent(`---\n${front}\n---\n\nBody\n`, "/project/.claude/agents/x.md");

test("validator: a required key left blank is missing", () => {
  assert.match(check("name: x\ndescription:\ntools: Read").join(), /missing required key 'description'/);
  assert.match(check('name: x\ndescription: ""').join(), /missing required key 'description'/);
  assert.match(check("name:\ndescription: d").join(), /missing required key 'name'/);
});

test("validator: a description on the next, indented line still counts as present", () => {
  assert.deepEqual(check("name: x\ndescription:\n  when to use it\ntools: Read"), []);
  assert.deepEqual(check("name: x\ndescription:\n# a comment\n  when to use it\ntools: Read"), []);
  assert.match(check("name: x\ndescription:\n  # only a comment\ntools: Read").join(), /missing required key 'description'/);
});
