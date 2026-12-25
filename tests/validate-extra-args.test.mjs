import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "../validator/validate.mjs";

test("validate: a second file is never skipped in silence", () => {
  const root = mkdtempSync(join(tmpdir(), "agentcast-args-"));
  try {
    const dir = join(root, ".claude", "agents");
    mkdirSync(dir, { recursive: true });
    const good = join(dir, "good.md");
    const bad = join(dir, "bad.md");
    writeFileSync(good, "---\nname: good\ndescription: d\n---\nx\n");
    writeFileSync(bad, "---\nname: bad\n---\nx\n");
    assert.equal(main(["--file", good]), 0);
    assert.equal(main([`--file=${good}`]), 0);
    assert.equal(main(["--file", good, bad]), 1);
    assert.equal(main(["--file", good, "--file", bad]), 1);
    assert.equal(main(["--library"]), 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
