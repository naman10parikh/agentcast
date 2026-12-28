import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

// Stands in for the e2b package: no network, no sandbox. The errors are named as e2b 2.56 names them
const e2b = `
class TimeoutError extends Error { name = "TimeoutError"; }
class SandboxNotRunningError extends TimeoutError { name = "SandboxNotRunningError"; }
const run = async (script) => {
  if (script.includes("npx server")) throw new TimeoutError("[deadline_exceeded] the operation timed out");
  throw new SandboxNotRunningError("[unavailable] The sandbox was not found: it was killed or reached its timeout");
};
export const Sandbox = { create: async () => ({ files: { write: async () => {} }, commands: { run }, kill: async () => {} }) };
`;

test("trial: a command the expired sandbox never ran is not called a slow server", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agentcast-expired-"));
  for (const part of ["lib", "validator"]) cpSync(join(root, part), join(dir, part), { recursive: true });
  mkdirSync(join(dir, "node_modules/e2b"), { recursive: true });
  writeFileSync(join(dir, "node_modules/e2b/package.json"), '{ "name": "e2b", "type": "module", "main": "index.js" }');
  writeFileSync(join(dir, "node_modules/e2b/index.js"), e2b);
  const { trialInE2B } = await import(pathToFileURL(join(dir, "lib/trial.mjs")));
  const saved = process.env.E2B_API_KEY;
  process.env.E2B_API_KEY = "stand-in";
  try {
    const persona = "---\nname: x\ndescription: d\nmcpServers:\n  slow:\n    command: npx server\nhooks:\n  Stop:\n    - hooks:\n        - type: command\n          command: echo late\n---\nbody\n";
    const [slow, late] = (await trialInE2B(persona)).results;
    assert.match(slow.error, /did not finish in 20 s \(a server waits for input\)/);
    assert.match(late.error, /^no result: .*The sandbox was not found/);
  } finally {
    if (saved === undefined) delete process.env.E2B_API_KEY;
    else process.env.E2B_API_KEY = saved;
  }
});
