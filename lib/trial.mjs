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
import { parseFrontmatter } from "../validator/validate.mjs";

/** A one-line YAML value as the text it stands for: only quotes around the whole value come off, with their escapes (and, in JSON, the comma after them). */
function scalar(v) {
  const double = v.match(/^"((?:[^"\\]|\\.)*)",?\s*(?:#.*)?$/);
  if (double) {
    return double[1].replace(/\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|(.))/g, (_, x, u, c) =>
      c ? ({ n: "\n", t: "\t" }[c] ?? c) : String.fromCharCode(parseInt(x ?? u, 16)),
    );
  }
  const single = v.match(/^'((?:[^']|'')*)'\s*(?:#.*)?$/);
  return single ? single[1].replace(/''/g, "'") : v;
}

/** Read a persona's powers from its text: tools, permission mode, model and the commands it carries. */
export function inspectPersona(content) {
  const fm = parseFrontmatter(content);
  if (fm.error) return { error: fm.error, commands: [], notes: [] };
  const lines = content.split(/\r?\n/);
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---"); // the closing line parseFrontmatter finds
  const front = lines.slice(1, end);
  const commands = [];
  let section = "";
  let after = 0; // the lines before this one are already read as part of a command
  for (const [i, line] of front.entries()) {
    if (i < after) continue;
    const top = line.match(/^["']?([A-Za-z]+)["']?\s*:/);
    if (top) section = top[1];
    const cmd = line.match(/^\s+(?:-\s+)?["']?command["']?\s*:\s*(.*)$/);
    if (cmd && (section === "hooks" || section === "mcpServers")) {
      const below = linesBelow(front, i);
      const start = below.findIndex((l) => /^\s*[^\s#]/.test(l));
      const inline = /^[^#]/.test(cmd[1]);
      // Nothing to run here: no value at all, or an MCP server that is itself named "command"
      if (!inline && (start < 0 || /^\s*["']?[\w-]+["']?\s*:(\s|$)/.test(below[start]))) continue;
      after = i + 1 + below.length;
      if (/^[|>]/.test(cmd[1])) {
        commands.push({ from: section, command: blockScalar(cmd[1][0], below) });
        continue;
      }
      // A plain or quoted value can start on the next line, or run on over more indented lines
      cmd[1] = fold((inline ? [cmd[1], ...below] : below.slice(start)).map((l) => l.trim()).join("\n").trim());
      commands.push({ from: section, command: scalar(cmd[1].trim()) });
    }
  }
  const toList = (v) => (v === undefined ? null : (Array.isArray(v) ? v : String(v).split(",")).map((t) => t.trim()).filter(Boolean));
  const tools = toList(fm.tools);
  const notes = [];
  if (!tools) notes.push("no 'tools' allowlist: the persona inherits every tool the session has");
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

/** The lines under a `command:` key that belong to its value: blank, or indented deeper than the key. */
function linesBelow(lines, i) {
  const indent = lines[i].search(/["']?command/);
  const end = lines.findIndex((l, n) => n > i && l.trim() && l.search(/\S/) <= indent);
  return lines.slice(i + 1, end < 0 ? lines.length : end);
}

/** YAML folding: a line break becomes a space, a blank line becomes a line break, more indented lines stay as they are. */
function fold(text) {
  return text.replace(/(?<=^\S.*)\n(\n*)(?=\S)/gm, (_, more) => more || " ");
}

/** The text of a YAML block: `|` keeps its line breaks, `>` folds them. */
function blockScalar(style, lines) {
  const indent = (lines.find((l) => l.trim()) ?? "").search(/\S|$/);
  const text = lines.map((l) => l.slice(indent)).join("\n").trimEnd();
  return style === ">" ? fold(text) : text;
}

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
      const quoted = c.command.replace(/'/g, `'\\''`);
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
