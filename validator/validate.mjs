#!/usr/bin/env node
/**
 * agentcast validator
 *
 * Checks every Claude Code sub-agent persona file against what Claude Code reads today
 * (code.claude.com/docs/en/sub-agents, frontmatter table, read 2026-10-19):
 *
 *   1. PATH        — personas live at `.claude/agents/<name>.md` (one flat level; no `agents/agents/`)
 *   2. FRONTMATTER — `name` and `description` are required; `name` has no `:`, does not start with `-`,
 *                    and is at most 256 characters
 *   3. TOOLS       — the allowlist key is `tools`. Claude Code ignores `allowed-tools` in a sub-agent
 *                    (that key belongs to skills), so such a persona silently gets every tool. It ignores
 *                    any other spelling of a key too, and a tool counts only by its exact name (`Bash`)
 *   4. VALUES      — `model`, `permissionMode`, `memory`, `effort`, `isolation`, `color` and `background`
 *                    hold values Claude Code accepts. `model` is optional: leave it out and the persona
 *                    runs on the session's model
 *
 * Usage:
 *   node validator/validate.mjs [--dir <path>]        # validate a project's agents dir
 *   node validator/validate.mjs --library             # validate the agentcast library itself
 *   node validator/validate.mjs --file <path>         # validate a single file
 *
 * Exit codes:
 *   0  all checks pass
 *   1  one or more validation errors
 */

import { readFileSync, readdirSync, realpathSync, statSync } from "fs";
import { resolve, basename, dirname } from "path";
import { fileURLToPath } from "url";

// ─── ANSI colours ────────────────────────────────────────────────────────────
const RED = "\x1b[31m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";

export const LIBRARY_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../library");

// ─── What Claude Code reads ───────────────────────────────────────────────────
const REQUIRED_KEYS = ["name", "description"];

/** Every frontmatter field Claude Code documents for a sub-agent. Kept current by scripts/field-drift.mjs. */
export const KNOWN_FIELDS = [
  "name", "description", "tools", "disallowedTools", "model", "permissionMode", "maxTurns",
  "autoCompactWindow", "skills", "mcpServers", "hooks", "memory", "background", "omitClaudeMd",
  "effort", "isolation", "color", "initialPrompt", "experimental",
];

const ENUMS = {
  permissionMode: ["default", "acceptEdits", "auto", "dontAsk", "bypassPermissions", "plan", "manual"],
  memory: ["user", "project", "local"],
  effort: ["low", "medium", "high", "xhigh", "max"],
  isolation: ["worktree"],
  color: ["red", "blue", "green", "yellow", "purple", "orange", "pink", "cyan"],
  background: ["true", "false"],
};

const MODEL_ALIASES = ["inherit", "sonnet", "opus", "haiku", "fable"];

/**
 * The built-in tools (code.claude.com/docs/en/tools-reference, read 2026-12-28) and `Task`, the old name of `Agent`.
 * They serve to find a name in another spelling: a tool that is missing here passes.
 */
const KNOWN_TOOLS = [
  "Agent", "Artifact", "AskUserQuestion", "Bash", "CodeHost", "CronCreate", "CronDelete", "CronList", "Edit", "EndConversation",
  "EnterPlanMode", "EnterWorktree", "ExitPlanMode", "ExitWorktree", "Glob", "Grep", "ListAgents", "ListConnectors",
  "ListMcpResourcesTool", "ListPlugins", "ListSkills", "LSP", "McpEvents", "Monitor", "NotebookEdit", "PowerShell",
  "propose_skills", "PushNotification", "Read", "ReadMcpResourceTool", "ReadNotifications", "RemoteTrigger", "REPL",
  "ReportFindings", "ScheduleWakeup", "SearchMcpRegistry", "SearchPlugins", "SearchSkills", "SendFeedback", "SendMessage",
  "SendUserFile", "ShareOnboardingGuide", "Skill", "SubagentHandback", "SuggestConnectors", "SuggestPluginInstall",
  "SuggestSkills", "Task", "TaskCreate", "TaskGet", "TaskList", "TaskOutput", "TaskStop", "TaskUpdate", "TodoWrite", "ToolSearch",
  "WaitForMcpServers", "WebFetch", "WebSearch", "Workflow", "Write",
];

/** Keys of other tools that would limit a persona, such as Cursor's `readonly` and OpenCode's `permission`. */
const LIMITS = /^(?:readonly|permissions?|(?:dis)?allow(?:ed|list)?|den(?:y|ied|ylist)|block(?:ed|list)?)$/;

/** A word in small letters, without the dashes, spaces and unseen characters in it. */
const plain = (word) => word.normalize("NFKC").replace(/[-_.\s\p{Cf}\p{DI}]/gu, "").toLowerCase();

/** Whether two words are the same but for one letter that is wrong, missing, added or swapped with the next. A letter of another alphabet can look like any. */
function alike(a, b, slips = 1) {
  if (!a || !b) return a.length + b.length <= slips;
  if ((a[0] === b[0] || a[0] > "~") && alike(a.slice(1), b.slice(1), slips)) return true;
  if (!slips) return false;
  const swapped = a[0] === b[1] && a[1] === b[0] && alike(a.slice(2), b.slice(2), 0);
  return swapped || alike(a.slice(1), b.slice(1), 0) || alike(a.slice(1), b, 0) || alike(a, b.slice(1), 0);
}

/** A word for a message: a letter that only looks like the right one shows as its code. */
const shown = (word) => word.replace(/[^ -~]/gu, (c) => `\\u{${c.codePointAt(0).toString(16)}}`);

/** The name in the list that this word is another spelling of, if there is one. */
const meant = (word, list) => list.find((name) => plain(name) === plain(word)) ?? list.find((name) => name.length > 3 && alike(plain(word), plain(name)));

/** The text with what stands in quotes blanked out, to find a bracket outside them. */
const unquoted = (text) => text.replace(/"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'/gs, (q) => "_".repeat(q.length));

/** Drop a YAML comment (` # ...`) after a value or a list item; a `#` inside quotes or brackets stays. */
function stripComment(text) {
  if (/^\s*(?:-\s+)?\[/.test(text)) {
    const end = unquoted(text).search(/\]\s+#/);
    return end < 0 ? text : text.slice(0, end + 1);
  }
  const closed = text.match(/^(\s*(?:-\s+)?(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'))\s+#/);
  if (closed) return closed[1];
  return /^\s*(?:-\s+)?["']/.test(text) ? text : text.replace(/(^|[ \t])#.*$/s, "");
}

/** YAML's escapes in double quotes, beside \x, \u, \U and those that stand for the character itself, such as \". */
const ESCAPES = { 0: "\0", a: "\x07", b: "\b", t: "\t", n: "\n", v: "\v", f: "\f", r: "\r", e: "\x1b", N: "\x85", _: "\xa0", L: "\u{2028}", P: "\u{2029}" };

/** A one-line YAML value as the text it stands for: a comment and only quotes around the whole value come off, with their escapes (and, in JSON, the comma after them). */
export function scalar(v) {
  const double = v.match(/^"((?:[^"\\]|\\.)*)",?\s*(?:#.*)?$/s);
  if (double) {
    return double[1].replace(/\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|U(000[0-9a-fA-F]{5}|0010[0-9a-fA-F]{4})|(.))/gs, (_, x, u, U, c) =>
      c ? (ESCAPES[c] ?? c) : String.fromCodePoint(parseInt(x ?? u ?? U, 16)),
    );
  }
  const single = v.match(/^'((?:[^']|'')*)'\s*(?:#.*)?$/s);
  return single ? single[1].replace(/''/g, "'") : v.replace(/[ \t\n]#.*$/s, "").trimEnd();
}

/** A value and the line below it as one line; in double quotes, a \ at the end of a line joins them with no space between. */
const joinLine = (text, next) => (/^"(?:[^"\\]|\\.)*\\$/s.test(text) ? text.slice(0, -1) + next : `${text} ${next}`);

/** A persona's text, safe to print: a control character, which could wipe or repaint a line on the screen, shows as its code. */
export const printable = (text) => text.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`);

/** The tools in a `tools` value, which commas or spaces part; inside parentheses both belong to the tool, as in `Agent(worker, researcher)`. */
export function splitTools(value) {
  return [value].flat().flatMap((text) => String(text).match(/(?:\([^()]*\)|[^,\s])+/g) ?? []);
}

/**
 * Parse YAML-ish frontmatter from a markdown file.
 * Handles the `---` delimited block at the top; top-level keys only.
 * Returns a plain object of key → value (strings / arrays).
 */
export function parseFrontmatter(content) {
  const lines = content.split(/\r\n?|\n/); // YAML's line ends; U+2028 and U+2029 are text to YAML, so `.` needs the s flag below
  if (lines[0].trim() !== "---") {
    return { error: "No opening '---' frontmatter delimiter" };
  }
  const closeIdx = lines.slice(1).findIndex((l) => l.trim() === "---");
  if (closeIdx === -1) {
    return { error: "No closing '---' frontmatter delimiter" };
  }
  const fmLines = lines.slice(1, closeIdx + 1);
  const result = {};
  for (let i = 0; i < fmLines.length; i++) {
    const match = fmLines[i].match(/^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|(?!-\s)[^ \t"'#:](?:[^:]*[^: \t])?)[ \t]*:\s*(.*)$/s);
    const key = /^["']/.test(match?.[1]) ? scalar(match[1]) : match?.[1];
    if (!match || key === "error") continue; // Claude Code ignores a key named error; here it means an unreadable header
    const rawVal = stripComment(match[2]);
    // Block scalars (`>` folds lines, `|` keeps them): gather the indented and blank lines that follow
    if (/^[>|][-+\d]*$/.test(rawVal.trim())) {
      const body = [];
      while (i + 1 < fmLines.length && /^(\s|$)/.test(fmLines[i + 1])) body.push(fmLines[++i].trim());
      result[key] = body.join(rawVal.trim().startsWith(">") ? " " : "\n").trim();
      continue;
    }
    // Block lists (`tools:` then `- Read` lines, indented or not, with blank and comment lines allowed between them)
    const nextItem = () => {
      let at = i + 1;
      while (at < fmLines.length && /^\s*(#.*)?$/.test(fmLines[at])) at++;
      return /^\s*-\s+\S/.test(fmLines[at] ?? "") ? at : 0;
    };
    if (rawVal.trim() === "" && nextItem()) {
      const items = [];
      while (nextItem()) {
        i = nextItem();
        let item = stripComment(fmLines[i]).replace(/^\s*-\s+/, "").trim();
        if (/^[>|][-+\d]*$/.test(item)) {
          const [mark, body] = [item[0], []]; // a block of text as an item
          const deeper = fmLines[i].search(/\S/);
          while (i + 1 < fmLines.length && (!fmLines[i + 1].trim() || fmLines[i + 1].search(/\S/) > deeper)) body.push(fmLines[++i].trim());
          items.push(body.join(mark === ">" ? " " : "\n").trim());
          continue;
        }
        while (/^\s+[^\s#-]/.test(fmLines[i + 1] ?? "")) item = stripComment(joinLine(item, fmLines[++i].trim())).trim(); // a long item runs on
        items.push(scalar(item));
      }
      result[key] = items;
      continue;
    }
    // A value can start on the line under its key and run on over the indented lines below; a nested map is not read
    let flow = rawVal.trim();
    const next = fmLines.slice(i + 1).find((l) => l.trim() && !/^\s*#/.test(l)) ?? "";
    const nested = flow === "" && /^\s+["']?[\w-]+["']?\s*:(\s|$)/.test(next);
    while (!nested && !flow.startsWith("[") && i + 1 < fmLines.length && /^(\s|#|$)/.test(fmLines[i + 1])) {
      flow = stripComment(joinLine(flow, fmLines[++i].trim())).trim();
    }
    // Handle inline array: ["a", "b"] or ['a', 'b']
    // The array may run over several lines, with comments; a line that starts a new key ends an unclosed one
    while (flow.startsWith("[") && !unquoted(flow).includes("]") && i + 1 < fmLines.length && !/^["']?[a-zA-Z0-9_-]+["']?\s*:/.test(fmLines[i + 1])) {
      flow = `${flow.replace(/\s#.*$/s, "")} ${fmLines[++i].replace(/(^|\s)#.*$/s, "").trim()}`.trim();
    }
    const arrMatch = flow.match(/^\[(.*)\]$/s);
    if (arrMatch) {
      // A comma inside quotes is part of its item
      result[key] = (arrMatch[1].match(/\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,]+)/gs) ?? [])
        .map((s) => scalar(s.trim()))
        .filter(Boolean);
    } else {
      // Nested maps count as present; only presence matters there. A blank value stays ""
      result[key] = scalar(flow) || (/^(\s|-\s)/.test(next) ? "(block)" : "");
    }
  }
  return result;
}

/**
 * Validate persona text. `filePath` is used for the path rules only.
 * Returns array of error strings (empty = pass).
 */
export function validateContent(content, filePath) {
  const errors = [];
  const normalised = resolve(filePath).replace(/\\/g, "/");

  // ── 1. Path ─────────────────────────────────────────────────────────────
  if (normalised.includes("/agents/agents/")) {
    errors.push(
      `PATH: nested '…/agents/agents/…'. The standard keeps one flat level: ` +
        `'.claude/agents/<name>.md' in a project, 'agents/<name>.md' in a plugin.`
    );
  }
  // Library files are exempt: they live in agentcast/library/ until someone installs them
  const isLibraryFile = normalised.startsWith(LIBRARY_DIR.replace(/\\/g, "/") + "/") || normalised.includes("/agentcast/library/");
  const isAgentsDir = normalised.includes("/.claude/agents/");
  if (!isLibraryFile && !isAgentsDir) {
    errors.push(
      `PATH: file is not under '.claude/agents/', where Claude Code looks for project sub-agents.`
    );
  }

  // ── 2. Frontmatter ──────────────────────────────────────────────────────
  const fm = parseFrontmatter(content);
  if (fm.error) {
    errors.push(`FRONTMATTER: ${fm.error}`);
    return errors;
  }
  for (const key of REQUIRED_KEYS) {
    if (!(key in fm) || !fm[key] || fm[key].length === 0) {
      errors.push(`FRONTMATTER: missing required key '${key}'`);
    }
  }
  if (typeof fm.name === "string" && fm.name) {
    if (fm.name.startsWith("-") || fm.name.includes(":") || fm.name.length > 256) {
      errors.push(`FRONTMATTER: invalid name '${fm.name}' (no ':', no leading '-', at most 256 characters)`);
    }
  }

  // ── 3. Keys and tools ───────────────────────────────────────────────────
  // Claude Code ignores a key in any other spelling and says nothing, so a persona keeps what its author thinks it lost
  const open = "tools" in fm || "disallowedTools" in fm ? "" : ", so this persona gets every tool";
  for (const key of Object.keys(fm).filter((k) => !KNOWN_FIELDS.includes(k))) {
    const [word, field] = [plain(key), meant(key, KNOWN_FIELDS)];
    const wrong = shown(key);
    if (/^allowedtools?$/.test(word)) {
      errors.push(
        "tools" in fm
          ? `TOOLS: Claude Code ignores '${wrong}' in a sub-agent; only 'tools' counts. Remove '${wrong}'.`
          : `TOOLS: Claude Code ignores '${wrong}' in a sub-agent${open}. Rename the key to 'tools'.`
      );
    } else if (/tool(?!chain|ing|tip)/.test(word) || field === "tools" || field === "disallowedTools" || (open && LIMITS.test(word))) {
      errors.push(`TOOLS: Claude Code ignores '${wrong}'${open}. It reads 'tools' (what the persona may use) and 'disallowedTools' (what it may not).`);
    } else if (field && !(field in fm) && key !== "mode") { // a key of OpenCode, no slip of `model`
      errors.push(`FRONTMATTER: Claude Code ignores '${wrong}'. The key is '${field}'.`);
    }
  }
  // The name of a tool counts only as Claude Code writes it: `bash` in `disallowedTools` takes nothing away
  for (const key of ["tools", "disallowedTools"]) {
    if (fm[key] === "(block)") errors.push(`TOOLS: '${key}' holds a map. Claude Code reads names with commas between them, or a list.`);
    for (const name of splitTools(fm[key] ?? []).map((tool) => tool.replace(/\(.*/s, ""))) {
      if (!name || name.includes("*") || name.startsWith("mcp__") || KNOWN_TOOLS.includes(name)) continue;
      const tool = /^mcp/i.test(name) ? "mcp__<server>" : meant(name, KNOWN_TOOLS);
      if (tool || /[^\w-]/.test(name)) {
        errors.push(`TOOLS: '${shown(name)}' in '${key}' is the name of no tool, so it ${key === "tools" ? "gives nothing" : "takes nothing away"}. ${tool ? `The name is '${tool}'` : "Put a comma between two names"}.`);
      }
    }
  }

  // ── 4. Values ───────────────────────────────────────────────────────────
  if ("model" in fm) {
    const m = String(fm.model);
    if (!MODEL_ALIASES.includes(m) && !/^claude-[a-z0-9.-]+(\[1m\])?$/.test(m)) {
      errors.push(
        `FRONTMATTER: unrecognised model '${m}'. Use ${MODEL_ALIASES.join(", ")}, a full model ID, ` +
          `or leave 'model' out to use the session's model.`
      );
    }
  }
  for (const [key, allowed] of Object.entries(ENUMS)) {
    if (key in fm && !allowed.includes(String(fm[key]))) {
      errors.push(`FRONTMATTER: '${key}: ${fm[key]}' is not one of ${allowed.join(", ")}`);
    }
  }

  return errors;
}

/**
 * Validate a single `.md` file.
 * Returns array of error strings (empty = pass).
 */
export function validateFile(filePath) {
  let content;
  try {
    content = readFileSync(resolve(filePath), "utf8");
  } catch (e) {
    return [`FILE: cannot read — ${e.message}`];
  }
  return validateContent(content, filePath);
}

/**
 * Collect all .md files recursively under a directory.
 */
export function collectMarkdownFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      files.push(...collectMarkdownFiles(full));
    } else if (entry.endsWith(".md")) {
      files.push(full);
    }
  }
  return files;
}

// ─── CLI ──────────────────────────────────────────────────────────────────────
/** Run the validator CLI with `args`; returns the exit code. */
export function main(args = process.argv.slice(2)) {
  // `--file=x` means the same as `--file x`; otherwise the default folder would be checked instead
  args = args.flatMap((a) => (/^--(dir|file)=/.test(a) ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a]));
  // One target per run: an argument left over names something that would not be checked, so never report a pass for it
  const expected = args[0] === "--library" ? 1 : ["--dir", "--file"].includes(args[0]) ? 2 : 0;
  if (args.length > expected) {
    console.error(`Unexpected argument: ${args[expected]}`);
    console.error(`Usage: agentcast validate [--dir <path> | --file <path> | --library]`);
    return 1;
  }
  let filesToCheck = [];

  if (args.includes("--library")) {
    filesToCheck = collectMarkdownFiles(LIBRARY_DIR);
  } else if (args.includes("--file")) {
    const idx = args.indexOf("--file");
    filesToCheck = [args[idx + 1]];
  } else if (args.includes("--dir")) {
    const idx = args.indexOf("--dir");
    filesToCheck = collectMarkdownFiles(resolve(args[idx + 1]));
  } else {
    // Default: look for .claude/agents/ relative to cwd
    const defaultDir = resolve(process.cwd(), ".claude/agents");
    try {
      statSync(defaultDir);
      filesToCheck = collectMarkdownFiles(defaultDir);
    } catch {
      console.error(`${YELLOW}No .claude/agents/ dir found in ${process.cwd()}${RESET}`);
      console.error(`Usage: agentcast validate [--dir <path>] [--library] [--file <path>]`);
      return 1;
    }
  }

  if (filesToCheck.length === 0) {
    console.log(`${YELLOW}No .md files found to validate.${RESET}`);
    return 0;
  }

  let totalErrors = 0;
  let passed = 0;

  console.log(`\n${BOLD}agentcast validator${RESET} — checking ${filesToCheck.length} file(s)\n`);

  for (const f of filesToCheck) {
    const errors = validateFile(f);
    const label = basename(f);
    if (errors.length === 0) {
      console.log(`  ${GREEN}✓${RESET} ${label}`);
      passed++;
    } else {
      console.log(`  ${RED}✗${RESET} ${label}`);
      for (const err of errors) {
        console.log(`      ${RED}→ ${printable(err)}${RESET}`);
      }
      totalErrors += errors.length;
    }
  }

  console.log();
  if (totalErrors === 0) {
    console.log(`${GREEN}${BOLD}All ${passed} file(s) passed.${RESET}\n`);
    return 0;
  }
  console.log(
    `${RED}${BOLD}${totalErrors} error(s) across ${filesToCheck.length - passed} file(s).${RESET}\n`
  );
  return 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exit(main());
}
