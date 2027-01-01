# AGENTS.md — agentcast

> How any coding agent uses and works on agentcast. This is the one source; `CLAUDE.md` and `GEMINI.md` point here.

## What it does

agentcast owns the **sub-agents** part of an agent's harness. It keeps a library of six reusable personas
(researcher, code-reviewer, test-writer, security-reviewer, architect, qa-tester), installs them into a project's
`.claude/agents/`, and checks any persona against what Claude Code reads today: `name` and `description` required,
`tools` as the allowlist (never `allowed-tools`), valid model and permission values, and a path under `.claude/agents/`. It scores
personas on a 10-point rubric, routes a task to the right persona, and shows what an outside persona can do
before you install it, running any commands it carries inside an E2B microVM.

## Tools and how to call them

| Surface | Call | What it returns |
| ------- | ---- | --------------- |
| CLI | `npx -y -p github:naman10parikh/agentcast agentcast list` | The library: id, job and tools |
| CLI | `agentcast add <id> [--dir=.claude/agents] [--force]` | Copies a persona into the project and validates it |
| CLI | `agentcast validate [--dir <path> \| --file <path> \| --library]` | Problems with the path, required keys, name, a key or a tool in another spelling (`allowed-tools`, `permission-mode`, `bash`), and fixed values such as `model`; a key or a tool that resembles none that Claude Code knows passes; exit 1 on errors |
| CLI | `agentcast score (--dir <path> \| --file <path> \| --library)`, one is required | The rubric score (0 to 10, pass at 7) with notes |
| CLI | `agentcast dispatch [--json] "<task>"` | The best persona for a task and the command that installs it |
| CLI | `agentcast trial <file\|id> [--sandbox=e2b]` | Tools, permission mode and the commands a persona carries; with E2B, what each command did |
| CLI | `agentcast recall "<query>"` | The best matching sections of agentcast's memory and library |
| MCP | `agentcast-mcp` tools `persona_dispatch`, `persona_get`, `persona_validate`, `persona_score` | The same over JSON-RPC on stdio |
| Skills | `skills/persona-validate`, `skills/persona-scaffold`, `skills/persona-cast` | Playbooks: check, write, cast |
| Sub-agents | `.claude/agents/persona-auditor.md`, `.claude/agents/persona-caster.md` | An auditor that reports; a caster that installs |
| Hook | `hooks/persona-guard.mjs` (PostToolUse on Write, Edit, MultiEdit) | Tells the agent when a persona it wrote has problems |

Inside this checkout, run `node bin/agentcast.mjs <command>`. The `npx ... github:` form runs the version on GitHub, not your edits.

`--sandbox=e2b` needs `E2B_API_KEY` in the environment and the optional `e2b` package (in a clone, run `npm install` once).

## Layout

```
library/         the six reusable personas (plain Markdown, ready for .claude/agents/)
bin/agentcast.mjs   the CLI          mcp/server.mjs   agentcast-mcp
validator/       validate.mjs: what Claude Code reads, checked
eval/            eval.mjs (the rubric), golden.mjs + golden.json (validator and routing cases)
dispatch/        dispatch.mjs: task → persona
lib/             trial.mjs (inspect, run in E2B), recall.mjs (memory search)
hooks/           persona-guard.mjs and hooks.json (the plugin's hooks)
observability/   run-log.mjs → runs.jsonl, one line per command (except `show`), hook and MCP call
identity/        SOUL, BRAND, HEARTBEAT, MEMORY, LEARNINGS
skills/          the three skills       .claude/agents/   the two personas
scripts/         field-drift.mjs: the nightly check against Claude Code's docs
tests/           node:test suites
dsip.json        the self-improvement contract
```

## Adding a persona to the library

1. Write `library/<name>.md` (the `persona-scaffold` skill has the template): `name`, `description`, a minimal
   `tools` list, no `model` line, an `## Output Format` section, and "DO NOT MODIFY FILES" if it is read-only.
2. `node validator/validate.mjs --library` must pass and `node eval/eval.mjs --library` must score it 7 or more.
3. Add a routing entry to `dispatch/dispatch.mjs` and a golden task to `eval/golden.json`. Keywords match anywhere in the
   text, so `auth` also matches `author`. On a tie, the earlier entry wins.
4. Add it to the README table, `agents` in `.claude-plugin/plugin.json`, `personas` in `.claude-plugin/manifest.json`,
   the table in `identity/MEMORY.md`, and the library list in `llms.txt`. Update the lists that name all six personas at
   the top of this file, in the README introduction and in `docs/README.md`.
5. Commit with `feat(library): add <name> persona`.

## Working on agentcast

- Done means this exits 0: `npm test && npm run validate && npm run eval && node bin/agentcast.mjs validate --dir .claude/agents`.
  Run it after every change and before you commit. It needs no install. CI runs the same four checks on every push and
  pull request.
- These checks look at structure and routing only. They do not show that a persona helps. After you change what a persona
  tells the model, run it on a small task with a known answer, with and without the persona, and report both results.
  If you could not run it, say so.
- New sub-agent fields in Claude Code: update `KNOWN_FIELDS` and the value checks in `validator/validate.mjs`,
  add golden cases, change the field count in `tests/core.test.mjs`, and update `identity/MEMORY.md` and the README. The nightly loop opens an issue when the docs change.

## What not to do

- Do not delete a folder you did not make. Put scratch files in a new folder from `mktemp -d`, because other sessions share `$TMPDIR`.
- Do not add `model` to library personas; they run on the session's model and upgrade with it.
- Do not use `allowed-tools` in a sub-agent; Claude Code ignores it there and the persona gets every tool.
- Do not nest personas (`agents/agents/`); keep one flat level.
- Do not run an outside persona's commands on this machine; trial them with `--sandbox=e2b`.
- Do not take `commands it carries: 0` from `trial` as proof that a persona is safe. It lists commands and their `args`, and leaves out
  the rest: the address of an `http` hook or a remote MCP server, `env`, and what the prompt itself tells the model to do.
  `--sandbox=e2b` runs only the commands on that list. Read the front matter yourself.
- Do not print or commit keys; E2B reads `E2B_API_KEY` from the environment only.
- Do not merge from the improvement loop; it opens issues, a person merges.

## Where the harness is

- `.claude/settings.json` wires the hooks for Claude Code sessions in this checkout. It allows every `node` command without asking (`Bash(node *)`), not only agentcast's own, so never use `node` to run code from an outside persona or to read a key file. The guards match known command patterns and do not catch that.
- `.claude/hooks/` holds two guards. `block-dangerous-commands.cjs` refuses commands such as `git push --force`,
  `git reset --hard` and `git clean -f`. `protect-secrets.cjs` refuses to open key files such as `.env`. If you change a
  guard, run `check-guards.mjs` beside them; its second line gives the command.
- `.claude/agents/` holds this repository's two sub-agents. `skills/` and `hooks/` in the root are part of the plugin.
