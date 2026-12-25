import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectPersona } from "../lib/trial.mjs";

const tools = (list) => inspectPersona(`---\nname: x\ndescription: d\ntools:\n${list}\nmemory: user\n---\nBody\n`);

test("trial: every tool in a YAML list is shown, whatever sits between the items", () => {
  for (const list of [
    "  - Read\n  # needed for tests\n  - Bash",
    "  # what it uses\n  - Read\n\n  - Bash",
    "- Read\n- Bash",
    "  - Read\n  - Bash",
  ]) {
    assert.deepEqual(tools(list).tools, ["Read", "Bash"], list);
  }
});
