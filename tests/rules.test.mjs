// Rules that must hold for every input, tried on generated ones. The seed is fixed, so every run tries the same inputs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateContent } from "../validator/validate.mjs";
import { inspectPersona } from "../lib/trial.mjs";

let seed = 20261228;
/** A whole number from 0 up to n - 1. */
function int(n) {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) % n;
}
const pick = (list) => list[int(list.length)];
const some = (least, most, make) => Array.from({ length: least + int(most - least + 1) }, (_, i) => make(i));
const shuffle = (list) => list.map((x) => [int(1e6), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
const sp = (n) => " ".repeat(n);
const WORDS = ["echo", "npx -y", "a/b.mjs", '"$DIR/a b"', "it's", "日本語", "שלום", "🚀", "a\u{2028}b", "a\u{2029} b", "a\u{a0}# b", "\\", "\\n", "#", "c#", ":", "note:", "-", "|", ">", "&&", "{", "]", ",", "*x", "&x", "!x", "%", "@", "command:", "tools: Bash", "'", '"', "0", "-1", "NaN", "null", "---x", "\t", "\x1b[2K", "\r", "\0"];
/** Text of any kind: empty, very long, other alphabets, control characters, or what looks like YAML. */
const text = () => pick(["", "", "", "  "]) + (int(60) ? some(0, 6, () => pick(WORDS) + pick([" ", " ", " ", "  ", "\n", "\n\n  ", ""])).join("") : pick(WORDS).repeat(200)).trim();
const NOTE = " # it's \"so\"\u{2028} - x: y";
const NAMED = { "\0": "0", "\t": "t", "\n": "n", "\r": "r", "\x1b": "e", '"': '"', "\\": "\\", "\u{a0}": "_", "\u{2028}": "L", "\u{2029}": "P" };
/** YAML may break a line at a space between two words. */
const wrap = (s, nl) => s.replace(/(?<=[^\s\\]) (?=[^\s#])/g, (space) => (int(4) ? space : nl));
/** The text as the value of a YAML key at column col, in any style that can hold it. */
function yaml(t, col) {
  const nl = "\n" + sp(col + 1 + int(4));
  const chars = [...t].map((c, i, all) => {
    const code = NAMED[c] && (/[\0-\x1f"\\]/.test(c) || int(2)) ? "\\" + NAMED[c] : int(20) ? c : "\\U" + c.codePointAt(0).toString(16).padStart(8, "0");
    return code + (int(30) || /\s/.test(c + (all[i + 1] ?? " ")) ? "" : "\\" + nl);
  });
  const styles = ['"' + wrap(chars.join(""), nl) + '"'];
  if (!/[\0-\x1f]/.test(t)) styles.push("'" + wrap(t.replace(/'/g, "''"), nl) + "'");
  if (!/[\0-\x1f]|^$|^[-\s?:,[\]{}#&*!|>'"%@]|:( |$)| #|^(null|NaN|\d.*)$/.test(t)) styles.push(wrap(t, nl), wrap(t, nl));
  const values = [pick([" ", "  ", " \t", nl, NOTE + nl]) + pick(styles) + pick(["", "", " # note", NOTE])];
  if (!/[\0-\x08\x0b-\x1f]/.test(t) && t.split("\n").some((l) => /^\S/.test(l))) {
    const block = (mark, s) => " " + mark + pick(["", "-", "+"]) + pick(["", NOTE]) + s.split("\n").map((l) => (l ? nl + l : "\n")).join("");
    values.push(block("|" + (/^\s/.test(t) || !int(3) ? nl.length - 1 - col : ""), t));
    if (!/^[ \t]/m.test(t)) values.push(block(">", wrap(t.replace(/\n+/g, "$&\n"), "\n")));
  }
  return pick(values);
}
const key = (k) => pick([k, k, JSON.stringify(k), "'" + k + "'"]);
/** A persona: these header lines in any order, beside keys Claude Code does not know, with any of YAML's line ends. */
function persona(parts) {
  const other = some(0, 2, () => pick(["error", "x-meta", "mcp-servers", "__proto__", "Custom2"]) + ":" + pick([yaml("a" + text(), 0), "\n  command: echo no", "\n- command: echo no"]));
  const lines = shuffle(["name: x", "description:" + yaml("d" + text(), 0), ...parts, ...other]).join(pick(["\n", "\n\n", "\n# tools: Bash\n"]));
  const ends = pick([["\n"], ["\r\n"], ["\r\n", "\r"]]);
  return ("---\n" + lines + "\n--- \nbody\n  command: echo no\n").replace(/\n/g, () => pick(ends));
}

const TOOLS = ["Read", "Write", "Bash", "mcp__github__create_issue", "mcp__play-wright__*", "Bash(npm run test *)", "Bash(ls [a-z]*)", "Agent(worker, researcher)", "Agent(scan:a, scan:b, fix)"];
/** A tools value: one text, a list in brackets, or a list with one tool on each line. */
function toolsValue(tools) {
  const dash = sp(int(4));
  const item = (t, nl) => pick([t, t, '"' + t + '"', "'" + t + "'"].slice(!nl && /[,[]/.test(t) ? 2 : 0)).replace(/ /g, (space) => (nl && !int(3) ? nl : space));
  return pick([
    () => yaml(tools.join(pick([", ", ",", ",\n"])), 0),
    () => " [" + tools.map((t) => item(t)).join(pick([", ", ",", ",\n  ", ", # Write\n  "])) + "]" + pick(["", NOTE]),
    () => pick(["", NOTE]) + "\n" + tools.map((t) => dash + "- " + item(t, "\n" + dash + sp(2)) + pick(["", NOTE])).join(pick(["\n", "\n\n", "\n  # Write\n"])),
  ])();
}

test("rule: trial shows the tools and permission mode a header gives, however it is written, and allowed-tools never passes", () => {
  for (let n = 0; n < 1000; n++) {
    const [tools, mode, wrong] = [int(5) ? some(1, 6, () => pick(TOOLS)) : null, pick(["plan", "bypassPermissions", "bypassPermissions", null]), !int(4)];
    const front = [tools && key("tools") + ":" + toolsValue(tools), mode && key("permissionMode") + ":" + yaml(mode, 0), wrong && key("allowed-tools") + ":" + toolsValue(["Read"])];
    const input = persona(front.filter(Boolean));
    const [shown, errors] = [inspectPersona(input), validateContent(input, "/project/.claude/agents/x.md")];
    const got = [shown.tools, shown.permissionMode, /asks for nothing/.test(shown.notes), /every tool/.test(shown.notes), errors.length, /ignores 'allowed-tools'/.test(errors)];
    assert.deepEqual(got, [tools, mode ?? "inherits the session's", mode === "bypassPermissions", !tools, wrong ? 1 : 0, wrong], JSON.stringify(input));
  }
});

test("rule: trial lists every command in hooks and mcpServers, whole and in order, and nothing else", () => {
  for (let n = 0; n < 1000; n++) {
    const want = []; // hooks first, then servers
    const entry = (from, col) => {
      want.push({ from, command: text() });
      return shuffle([key("command") + ":" + yaml(want.at(-1).command, col), ...pick([[], ["timeout: 5"], ['args: ["-y"]', "type: stdio"]])]).join("\n" + sp(col));
    };
    const [a, b, prompt] = [2 + 2 * int(4), pick([0, 2]), ["type: prompt", "prompt: |", "  Check:", "  command: echo no"]];
    const hooks = some(1, 3, () => sp(a + 2) + "- " + (int(4) ? entry("hooks", a + 4) : prompt.join("\n" + sp(a + 4)))).join("\n");
    const servers = some(1, 2, () => sp(b) + "- files:\n" + sp(b + 4) + entry("mcpServers", b + 4)).join("\n");
    const input = persona([key("hooks") + ":\n" + sp(a / 2) + "Stop:\n" + sp(a) + "- hooks:\n" + hooks, key("mcpServers") + ":\n" + servers]);
    assert.deepEqual(inspectPersona(input).commands.sort((x, y) => x.from.localeCompare(y.from)), want, JSON.stringify(input));
  }
});

test("rule: the MCP server gives each request one answer under its own id, a line that is no request -32600, and goes on", () => {
  const dir = mkdtempSync(join(tmpdir(), "agentcast-rules-")); // a copy, so that these calls stay out of the run log
  for (const part of ["mcp", "validator", "eval", "dispatch", "library", "observability/run-log.mjs"]) cpSync(new URL("../" + part, import.meta.url), join(dir, part), { recursive: true });
  const [own, tools] = [["ping", "initialize", "tools/list"], ["persona_dispatch", "persona_get", "persona_validate", "persona_score"]];
  const junk = () => pick([null, true, -1, 1.5, 1e308, "", "a\u{2028}b\u{2029}🚀", "x".repeat(5000), [], {}, { toString: 1 }, "---\ndescription: [", "---\nname: x\n---", text()]);
  const lines = some(1200, 1200, (n) => {
    const params = pick([undefined, junk(), ...Array(6).fill({ name: pick([...tools, "toString", "__proto__", junk()]), arguments: pick([junk(), { content: junk(), path: junk(), task: junk(), id: junk(), name: junk() }]) })]);
    const request = { jsonrpc: "2.0", id: pick([n, -n, n + 0.5, n * 1e12, "" + n, n + "\u{2028}🚀"]), method: pick([...own, "tools/call", "tools/call", "tools/call", "toString", text()]), params };
    const [line, tool] = [JSON.stringify(request), request.method === "tools/call" && tools.includes(params?.name)];
    const none = [null, 12, -0.5, true, "ping", [], [request], {}, { id: 7 }, { ...request, id: pick([null, true, [1], {}]) }, { ...request, method: pick([null, 5, ["ping"], { toString: 1 }]) }];
    return pick([
      ...Array(5).fill({ line, id: request.id, results: tool ? [true, false] : [own.includes(request.method)] }),
      { line: JSON.stringify({ ...request, id: undefined }) + pick(["", "\n", "\n \r"]) }, // a notification: no answer
      { line: line.slice(0, -1 - int(9)), id: null, code: -32700 },
      { line: JSON.stringify(pick(none)), id: null, code: -32600 },
    ]);
  });
  const r = spawnSync("node", [join(dir, "mcp/server.mjs")], { input: lines.map((l) => l.line).join("\n"), encoding: "utf8", maxBuffer: 1e9 });
  const [answers, asked] = [r.stdout.split("\n").slice(0, -1).map((a) => JSON.parse(a)), lines.filter((l) => "id" in l)];
  for (const [i, { line, id, code, results }] of asked.entries()) {
    const a = answers[i] ?? {}; // the first line without its answer is the one that broke the server
    assert.ok(a.id === id && (code ? a.error?.code === code : results.includes("result" in a) && "result" in a !== "error" in a), line + "\ngot " + JSON.stringify(a) + r.stderr);
  }
  assert.deepEqual([answers.length, r.status], [asked.length, 0], r.stderr);
});
