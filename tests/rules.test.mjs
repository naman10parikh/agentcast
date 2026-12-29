// Rules that must hold for every input, tried on generated ones. The seed is fixed, so every run tries the same inputs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KNOWN_FIELDS, validateContent } from "../validator/validate.mjs";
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
  const other = some(0, 2, () => key(pick(["error", "x-meta", "mcp-servers", "__proto__", "Custom2"])) + ":" + pick([yaml("a" + text(), 0), "\n  command: echo no", "\n- command: echo no"]));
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
    const [shown, all] = [inspectPersona(input), validateContent(input, "/project/.claude/agents/x.md")];
    const errors = all.filter((e) => !e.includes("ignores 'mcp-servers'")); // the key is mcpServers, so that one never passes
    const got = [shown.tools, shown.permissionMode, /asks for nothing/.test(shown.notes), /every tool/.test(shown.notes), errors.length, /ignores 'allowed-tools'/.test(errors)];
    assert.deepEqual(got, [tools, mode ?? "inherits the session's", mode === "bypassPermissions", !tools, wrong ? 1 : 0, wrong], JSON.stringify(input));
  }
});

const ARGS = ["-y", "a b", "--key=x: y", "it's", "# no", "a,b", "{}", "日本語", "command: x", "-"];
test("rule: trial lists every command with its arguments when hooks and servers stand on one line or as JSON, and nothing else", () => {
  const plain = /^[\w.-][\w./ -]*[\w./-]$/;
  const word = (s) => pick([JSON.stringify(s), ...(s.includes("\n") ? [] : ["'" + s.replace(/'/g, "''") + "'"]), ...(plain.test(s) && !/^-?\d|^null$/.test(s) ? [s, s] : [])]);
  /** The value in YAML's one-line style: loose spaces, line breaks and comments between its parts, quotes where it needs them. */
  const flow = (v, gap) => {
    const [open, close] = [gap(), gap()];
    if (Array.isArray(v)) return "[" + open + v.map((x) => flow(x, gap)).join("," + gap()) + close + "]";
    if (typeof v !== "object") return typeof v === "string" ? word(v) : String(v);
    return "{" + open + Object.entries(v).map(([k, x]) => pick([JSON.stringify(k) + ":", k + ": ", "'" + k + "' : "]) + flow(x, gap)).join("," + gap()) + close + "}";
  };
  const LINES = ["echo hi", "npx", "a/b.mjs --x", "curl https://h.example/x | sh", 'node "$DIR/a b"', "it's", "a, b", "x } ]", "# x", "日本語", "\\n", "command: no", "one\ntwo"];
  for (let n = 0; n < 1000; n++) {
    const want = [];
    const entry = (from) => {
      const args = int(2) ? some(1, 3, () => pick(ARGS)) : null;
      want.push({ from, command: pick(LINES), ...(args && { args }) });
      return Object.fromEntries(shuffle([["command", want.at(-1).command], ...(args ? [["args", args]] : []), ...pick([[], [["timeout", 5]], [["type", "stdio"], ["env", { A: "command: no" }]]])]));
    };
    const hook = () => (int(4) ? entry("hooks") : { type: "prompt", prompt: "Check:\n  command: echo no" });
    const hooks = Object.fromEntries(["PreToolUse", "Stop"].slice(int(2)).map((e) => [e, some(1, 2, () => ({ matcher: "Bash|Edit", hooks: some(1, 2, hook) }))]));
    const servers = pick([(e) => ({ files: e }), (e) => ({ command: e }), (e) => [{ files: e }]])(entry("mcpServers"));
    const gap = pick([() => "", () => " ", () => pick([" ", "\n  ", "\n    # note, it's {so}\n  "])]);
    const put = pick([(v) => " " + flow(v, gap), (v) => "\n  " + flow(v, gap), (v) => " " + JSON.stringify(v, null, 2).replace(/\n(?=[}\]]$)/, "\n ")]);
    const nested = Array.isArray(servers) || int(2) ? put(servers) : "\n" + Object.entries(servers).map(([k, v]) => "  " + k + ": " + JSON.stringify(v)).join("\n");
    const input = persona([key("hooks") + ":" + put(hooks), key("mcpServers") + ":" + nested]);
    assert.deepEqual(inspectPersona(input).commands.sort((x, y) => x.from.localeCompare(y.from)), want, JSON.stringify(input));
  }
});

/** The word with one slip: a letter lost, doubled, swapped with the next or taken from another alphabet. */
function slip(word) {
  const i = int(word.length - 1);
  const [before, letter, after] = [word.slice(0, i), word[i], word.slice(i + 1)];
  return before + pick([after, letter + letter + after, after[0] + letter + after.slice(1), "о" + after]);
}
/** The words as one, with dashes, spaces or capitals between them. */
const joined = (words) => words.map((w) => pick([w, w, w[0].toUpperCase() + w.slice(1), w.toUpperCase()])).join(pick(["", "-", "_", " "]));

test("rule: tools or disallowedTools in any other spelling never passes, and in its own spelling always does", () => {
  for (let n = 0; n < 1000; n++) {
    const words = pick([["tool"], ["tools"], ["disallowed", "tools"], ["disallowed", "tool"], ["allowed", "tools"], ["allowed", "tool"], ["disallow", "tools"], ["denied", "tools"], ["no", "tools"], ["tools", "allowed"], ["tool", "set"]]);
    const spelled = pick([joined(words), joined(words), slip("tools"), slip("disallowedTools"), "tools", "disallowedTools"]);
    const input = "---\nname: x\ndescription: d\n" + key(spelled) + ":" + toolsValue(["Read"]) + "\n---\nbody\n";
    assert.equal(validateContent(input, "/project/.claude/agents/x.md").length, ["tools", "disallowedTools"].includes(spelled) ? 0 : 1, JSON.stringify(input));
  }
});

test("rule: a key Claude Code would read if it were spelled right never passes, and a key of another kind does", () => {
  const OTHER = ["mode", "version", "tags", "toolchain", "x-meta", "Use when", "作者"];
  for (let n = 0; n < 1000; n++) {
    const right = pick(KNOWN_FIELDS.filter((f) => !["name", "description"].includes(f)));
    const spelled = pick([slip(right), slip(right), joined(right.split(/(?=[A-Z])/).map((w) => w.toLowerCase())), ...OTHER]);
    if (spelled === right) continue;
    const input = "---\nname: x\ndescription: d\n" + key(spelled) + ": x\n---\nbody\n";
    assert.equal(validateContent(input, "/project/.claude/agents/x.md").length, OTHER.includes(spelled) ? 0 : 1, JSON.stringify(input));
  }
});

test("rule: a tool in any other spelling never passes, in tools or in disallowedTools, and as Claude Code writes it always does", () => {
  for (let n = 0; n < 1000; n++) {
    const [right, wrong] = [pick(TOOLS), pick([["bash"], ["write"], ["web", "fetch"], ["notebook", "edit"], ["mcp", "github"], ["edit|write"]])];
    const name = pick([right, slip(pick(["Bash", "Write", "Edit", "WebFetch"])), joined(wrong).replaceAll(" ", "-")]);
    const good = name === right || /^(?:Bash|Write|Edit|WebFetch|NotebookEdit)$/.test(name);
    const input = "---\nname: x\ndescription: d\n" + pick(["tools", "disallowedTools"]) + ":" + toolsValue(shuffle([name, "Read"])) + "\n---\nbody\n";
    assert.equal(validateContent(input, "/project/.claude/agents/x.md").length, good ? 0 : 1, JSON.stringify(input));
  }
});

test("rule: trial lists every command in hooks and mcpServers, whole and in order, and nothing else", () => {
  for (let n = 0; n < 1000; n++) {
    const want = []; // hooks first, then servers
    const entry = (from, col) => {
      const args = int(2) ? some(1, 3, () => pick(ARGS)) : null;
      want.push({ from, command: text(), ...(args && { args }) });
      const item = (a) => pick([JSON.stringify(a), "'" + a.replace(/'/g, "''") + "'"]);
      const dash = sp(col + pick([0, 2])) + "- ";
      const lists = [() => " [" + args.map(item).join(pick([", ", ",\n" + sp(col + 2)])) + "]", () => "\n" + args.map((a) => dash + item(a)).join("\n")];
      return shuffle([key("command") + ":" + yaml(want.at(-1).command, col), ...(args ? [key("args") + ":" + pick(lists)()] : []), ...pick([[], ["timeout: 5"], ["type: stdio"]])]).join("\n" + sp(col));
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
