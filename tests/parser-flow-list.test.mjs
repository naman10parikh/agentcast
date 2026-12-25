import { test } from "node:test";
import assert from "node:assert/strict";
import { validateContent } from "../validator/validate.mjs";
import { inspectPersona } from "../lib/trial.mjs";

const persona = (front) => `---\nname: x\ndescription: d\n${front}\n---\nBody\n`;

test("trial: a bracketed tools list over several lines is read whole", () => {
  for (const list of [
    "[Read, Bash]",
    "[Read,\n  Bash]",
    "[\n  Read,\n  \"Bash\",\n]",
    "[ # what it uses\n  Read, # first\n  Bash\n]",
    "[Read, # first\n  # second\n  Bash]",
  ]) {
    const info = inspectPersona(persona(`tools: ${list}\npermissionMode: plan`));
    assert.deepEqual(info.tools, ["Read", "Bash"], list);
    assert.equal(info.permissionMode, "plan", list);
  }
});

test("validator: an unclosed bracket does not hide the keys after it", () => {
  const errors = validateContent(persona("skills: [one,\nallowed-tools: Read"), "/project/.claude/agents/x.md");
  assert.match(errors.join(), /ignores 'allowed-tools'/);
});
