import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFrontmatter } from "../validator/validate.mjs";
import { inspectPersona } from "../lib/trial.mjs";

const persona = (front) => `---\nname: x\ndescription: d\n${front}\n---\nBody\n`;
const readWhole = (list) => {
  const info = inspectPersona(persona(`tools:${list}\npermissionMode: plan`));
  assert.deepEqual(info.tools, ["Read", "Bash"], list);
  assert.equal(info.permissionMode, "plan", list);
};

test("trial: a tools list that runs on over the next lines is read whole", () => {
  for (const list of [" Read,\n  Bash", " Read,\n\n  Bash # tests", ' "Read,\n  Bash" # what it uses']) readWhole(list);
});

test("trial: a tools list that starts on the line under its key is read, with or without brackets", () => {
  for (const list of ["\n  Read,\n  Bash", "\n# what it uses\n  # and no more\n  Read, Bash", '\n  [\n    "Read",\n    "Bash",\n  ]']) readWhole(list);
});

test("parser: a nested map only counts as present, and the keys after it are still read", () => {
  const fm = parseFrontmatter(persona('hooks:\n  "Stop":\n    - hooks:\n        - type: command\n          command: echo hi\nmemory: user'));
  assert.equal(fm.hooks, "(block)");
  assert.equal(fm.memory, "user");
});
