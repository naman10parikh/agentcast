/**
 * agentcast trial — see what a persona can do before you install it.
 *
 * A sub-agent file is more than a prompt: its frontmatter can grant every tool (no `tools` line), raise its
 * permission mode, and carry commands of its own (`hooks` and inline `mcpServers` run shell commands when the
 * persona runs). `inspectPersona` lists all of that from the text alone. `trialInE2B` goes further: it writes the
 * persona into a project inside a fresh E2B Firecracker microVM, runs each command it carries with a synthetic
 * event on stdin, records what happened, and kills the VM, so an untrusted persona never runs on your machine.
 * E2B needs E2B_API_KEY and the optional `e2b` package.
 */
import { parseFrontmatter, scalar, splitTools } from "../validator/validate.mjs";

/** Read a persona's powers from its text: tools, permission mode, model and the commands it carries. */
export function inspectPersona(content) {
  const fm = parseFrontmatter(content);
  if (fm.error) return { error: fm.error, commands: [], notes: [] };
  const lines = content.split(/\r\n?|\n/);
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---"); // the closing line parseFrontmatter finds
  const front = lines.slice(1, end);
  const commands = [];
  let section = "";
  let after = 0; // the lines before this one are already read, as part of a command or of another key's block of text
  for (const [i, line] of front.entries()) {
    if (i < after) continue;
    const top = line.match(/^["']?([\w-]+)["']?\s*:/);
    if (top) section = top[1];
    const key = line.match(KEY)[0].length; // where the value starts
    if (/^[{[]/.test(line.slice(key)) && (section === "hooks" || section === "mcpServers")) {
      const text = front.slice(i).join("\n");
      const [value, end] = flowValue(text, key);
      // A bracket that never closes would hide all that follows, so then the lines are read one by one
      if (end <= text.length) {
        commands.push(...flowCommands(value).map((c) => ({ from: section, ...c })));
        after = i + text.slice(0, end).split("\n").length;
        continue;
      }
    }
    const cmd = line.match(/^\s+(?:-\s+)?(?:command|"command"|'command')\s*:\s*(.*)$/s);
    if (cmd && (section === "hooks" || section === "mcpServers")) {
      const below = linesBelow(front, i);
      const start = below.findIndex((l) => /^\s*[^\s#]/.test(l));
      const inline = /^[^#]/.test(cmd[1]);
      // Nothing to run here: no value at all, or an MCP server that is itself named "command"
      if (!inline && (start < 0 || /^\s*(["']?)[\w-]+\1\s*:(\s|$)/.test(below[start]))) continue;
      after = i + 1 + below.length;
      if (/^[|>]/.test(cmd[1])) {
        commands.push({ from: section, command: blockScalar(cmd[1][0], below), ...argsBeside(front, i) });
        continue;
      }
      // A plain or quoted value can start on the next line, or run on over more indented lines
      let text = (inline ? [cmd[1], ...below] : below.slice(start)).map((l) => l.trim()).join("\n").trim();
      // In double quotes, a \ at the end of a line joins it to the next one with no space between
      if (text.startsWith('"')) text = text.replace(/\\([^\n])|\\\n/g, (pair, c) => (c ? pair : ""));
      commands.push({ from: section, command: scalar(fold(text)), ...argsBeside(front, i) });
    } else if (/^\s*(?:-\s+)?["']?[\w-]+["']?\s*:\s+[|>][-+\d]*\s*(#.*)?$/s.test(line) || (/:\s*$/s.test(line.slice(0, key)) && unclosed(valueStart(front, i, key)))) {
      after = i + 1 + linesBelow(front, i).length; // a block of text, or text in quotes over several lines, such as a prompt, holds no commands
    }
  }
  const toList = (v) => (v === undefined ? null : splitTools(v));
  const listed = toList(fm.tools);
  const tools = listed?.includes("*") ? null : listed;
  const notes = [];
  if (listed && !tools) notes.push("'*' in 'tools' stands for every tool the session has");
  else if (tools?.length === 0) notes.push("the 'tools' list is empty: name the tools it needs, or leave the key out for every tool");
  else if (!tools) notes.push("no 'tools' allowlist: the persona inherits every tool the session has");
  if (fm.permissionMode === "bypassPermissions") notes.push("permissionMode bypassPermissions: it asks for nothing when the session allows that");
  if ("hooks" in fm) notes.push("carries hooks: their commands run while the persona works (ignored when it ships in a plugin)");
  if ("mcpServers" in fm) notes.push("carries MCP servers: inline ones start a process (ignored when it ships in a plugin)");
  if ("model" in fm && fm.model !== "inherit") notes.push(`pins model '${fm.model}' instead of using the session's`);
  return {
    name: fm.name ?? "",
    tools,
    disallowedTools: toList(fm.disallowedTools),
    permissionMode: fm.permissionMode ?? "inherits the session's",
    model: fm.model ?? "the session's",
    commands,
    notes,
  };
}

/** A line up to its value: the dashes of a list, and a key with its colon. */
const KEY = /^\s*(?:-\s+)*(?:(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')\s*:\s*|[^\s"'{[#&*!|>][^\s:]*\s*:(?:\s+|$))?(?:[&!]\S*\s+)*/s;

/** The first line of a key's value: beside the key, or else the first line below it that is no comment. */
const valueStart = (lines, i, at) => (/^\s*(?:#|$)/.test(lines[i].slice(at)) ? (linesBelow(lines, i).find((l) => /^\s*[^\s#]/.test(l)) ?? "").trim() : lines[i].slice(at));

/** Whether a value starts with a quote that is still open at its end. */
const unclosed = (text) => /^(?:"(?:[^"\\]|\\.)*\\?|'(?:[^']|'')*)$/s.test(text) && !/^(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')$/s.test(text);

/**
 * Read one value of YAML's one-line style (JSON too), such as {command: npx, args: [a, "b"]}, that starts at `at`.
 * Returns it with the place after it: a map as { pairs }, a list as an array, anything else as text.
 */
function flowValue(text, at) {
  const skip = () => (at += text.slice(at).match(/^(?:\s|(?<![^\s,[\]{}])#[^\n]*|[&!][^\s,[\]{}]*(?=\s))*/)[0].length);
  const read = () => {
    skip();
    const open = text[at];
    if (open === "{" || open === "[") {
      const items = [];
      at++;
      for (skip(); at < text.length && text[at] !== "}" && text[at] !== "]"; skip()) {
        if (text[at] === ",") {
          at++;
          continue;
        }
        const start = at;
        const item = read();
        skip();
        if (text[at] === ":") {
          at++;
          skip();
          const pair = [item, /[,\]}]/.test(text[at] ?? ",") ? "" : read()];
          items.push(open === "{" ? pair : { pairs: [pair] });
        } else items.push(open === "{" ? [item, ""] : item);
        if (at === start) at++; // nothing read: go on, never stand still
      }
      at++;
      return open === "{" ? { pairs: items } : items;
    }
    const quoted = text.slice(at).match(/^(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')/s)?.[0];
    const plain = quoted ?? text.slice(at).match(/^(?:[^\s,[\]{}:#]|:(?![\s,[\]{}]|$)|(?<=\S)#|\s+(?=[^\s,[\]{}#]))*/)[0];
    at += plain.length;
    return quotedText(plain);
  };
  const value = read();
  return [value, at];
}

/** Every command in a value from flowValue, with the arguments beside it. */
function flowCommands(value) {
  if (Array.isArray(value)) return value.flatMap(flowCommands);
  if (!value.pairs) return [];
  const args = value.pairs.findLast(([k]) => k === "args")?.[1];
  return value.pairs.flatMap(([k, v]) =>
    k === "command" && typeof v === "string" ? (v ? [{ command: v, ...(Array.isArray(args) && args.length ? { args: args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))) } : {}) }] : []) : flowCommands(v),
  );
}

/** The `args` that stand in the same map as the `command` on line i. */
function argsBeside(lines, i) {
  const column = (l) => l.match(/^\s*(?:-\s+)?/)[0].length;
  const at = column(lines[i]);
  const isArgs = (n) => column(lines[n]) === at && /^["']?args["']?\s*:/.test(lines[n].slice(at));
  const start = (n) => (lines[n].trim() ? lines[n].search(/\S/) : Infinity);
  // The map runs on over lines that start at its column or further right. It begins at a dash in front of a key, or below a line further left
  let first = i;
  while (start(first) >= at && first > 0 && (start(first - 1) >= at || column(lines[first - 1]) === at)) first--;
  let last = i;
  while (last + 1 < lines.length && start(last + 1) >= at) last++;
  const found = lines.findIndex((l, n) => n >= first && n <= last && isArgs(n));
  if (found < 0) return {};
  const below = lines.slice(found + 1);
  const end = below.findIndex((l) => l.trim() && (l.search(/\S/) < at || (l.search(/\S/) === at && !/^\s*-\s/.test(l))));
  const value = [lines[found], ...below.slice(0, end < 0 ? undefined : end)].map((l) => l.slice(Math.min(at, l.length)));
  const args = parseFrontmatter(["---", ...value, "---"].join("\n")).args;
  return args?.length ? { args: [args].flat() } : {};
}

/** The lines under a key that belong to its value: blank, or indented deeper than the key. */
function linesBelow(lines, i) {
  const indent = lines[i].match(/^\s*(?:-\s+)?/)[0].length;
  const end = lines.findIndex((l, n) => n > i && l.trim() && l.search(/\S/) <= indent);
  return lines.slice(i + 1, end < 0 ? lines.length : end);
}

/** A value in quotes that may run over several lines, or plain text, as the text it stands for. */
function quotedText(value) {
  let text = value.split("\n").map((l, n) => (n ? l.trim() : l.trimEnd())).join("\n");
  // In double quotes, a \ at the end of a line joins it to the next one with no space between
  if (text.startsWith('"')) text = text.replace(/\\([^\n])|\\\n/g, (pair, c) => (c ? pair : ""));
  return scalar(fold(text));
}

/** YAML folding: a line break becomes a space, a blank line becomes a line break, more indented lines stay as they are. */
function fold(text) {
  return text.replace(/(?<=(?:^|\n)\S[^\n]*)\n(\n*)(?=\S)/g, (_, more) => more || " ");
}

/** The text of a YAML block: `|` keeps its line breaks, `>` folds them. */
function blockScalar(style, lines) {
  // The line that starts furthest left sets the margin; after `|2` the first line can start further in than the rest
  const indent = lines.reduce((least, l) => (l.trim() ? Math.min(least, l.search(/\S/)) : least), Infinity);
  const text = lines.map((l) => l.slice(indent)).join("\n").trimEnd();
  return style === ">" ? fold(text) : text;
}

/** A command with its arguments, as one would type it in a shell. */
export const commandLine = ({ command, args = [] }) => [command, ...args.map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`))].join(" ");

/** Run every command the persona carries inside one fresh E2B microVM. Never throws. */
export async function trialInE2B(content, { timeoutSec = 20 } = {}) {
  const info = inspectPersona(content);
  if (info.error) return { ok: false, error: info.error, results: [] };
  if (!process.env.E2B_API_KEY) return { ok: false, error: "E2B_API_KEY is not set", results: [] };
  if (info.commands.length === 0) return { ok: true, results: [], note: "the persona carries no commands; nothing to run" };
  let Sandbox;
  try {
    const pkg = "e2b"; // a variable, so nothing requires the optional package until it is used
    ({ Sandbox } = await import(pkg));
  } catch {
    return { ok: false, error: "the optional `e2b` package is not installed (npm install e2b)", results: [] };
  }
  const name = (info.name || "persona").replace(/[^a-zA-Z0-9_-]/g, "-");
  const event = { session_id: "agentcast-trial", hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "ls" }, cwd: "/home/user/project", agent_type: name };
  let sbx = null;
  const started = Date.now();
  try {
    sbx = await Sandbox.create({ timeoutMs: 120_000 });
    const coldStartMs = Date.now() - started;
    await sbx.files.write(`/home/user/project/.claude/agents/${name}.md`, content);
    await sbx.files.write("/home/user/event.json", JSON.stringify(event));
    const results = [];
    for (const c of info.commands) {
      const quoted = commandLine(c).replace(/'/g, `'\\''`);
      const script = `cd /home/user/project && CLAUDE_PROJECT_DIR=/home/user/project sh -c '${quoted}' < /home/user/event.json`;
      const t0 = Date.now();
      try {
        const r = await sbx.commands.run(script, { timeoutMs: timeoutSec * 1000 });
        results.push({ ...c, exitCode: r.exitCode, stdout: r.stdout.slice(0, 500), stderr: r.stderr.slice(0, 500), ms: Date.now() - t0 });
      } catch (e) {
        // The SDK throws on a non-zero exit (the error carries the fields) and on a timeout (it does not).
        // An error with any other name, such as SandboxNotRunningError, is about the sandbox and not the command
        if (typeof e?.exitCode === "number") {
          results.push({ ...c, exitCode: e.exitCode, stdout: String(e.stdout ?? "").slice(0, 500), stderr: String(e.stderr ?? "").slice(0, 500), ms: Date.now() - t0 });
        } else {
          const error = e?.name === "TimeoutError" ? `did not finish in ${timeoutSec} s (a server waits for input)` : `no result: ${e?.message ?? e}`;
          results.push({ ...c, exitCode: null, error, ms: Date.now() - t0 });
        }
      }
    }
    return { ok: true, coldStartMs, results };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), results: [] };
  } finally {
    await sbx?.kill().catch(() => undefined); // Intentionally silent: the VM also expires on its own timeout.
  }
}
