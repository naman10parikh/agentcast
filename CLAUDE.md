@AGENTS.md

# agentcast — Claude Code operating rules

## Modifying the Validator or Eval

- Eval threshold is 7/10. Do not lower it.

## In this repository

- **Hooks:** `.claude/settings.json` runs `hooks/persona-guard.mjs` after every Write or Edit, so a persona written
  with a problem is reported back at once; two more hooks append to `observability/runs.jsonl`. That log keeps the first 200
  characters of every Bash command in plain text, so never type a key into a command.
- **MCP:** the root `.mcp.json` starts the published server through `npx` (safe for anyone who installs the
  plugin). To use this checkout's own server instead, run `claude --mcp-config .mcp.dev.json --strict-mcp-config`
  (without the last flag both servers run).
- **E2B:** `npm test` skips the live trial unless both `E2B_API_KEY` and `AGENTCAST_LIVE_E2B=1` are set, since each run boots a paid sandbox.

## No External Dependencies

The validator, eval, dispatcher, CLI and MCP server are plain Node.js (ESM, no npm packages). They run with
`node` only. The one optional package is `e2b`, loaded only by `agentcast trial --sandbox=e2b`.
Do NOT add package.json dependencies unless absolutely necessary.

## Commits

Push to a branch and open a pull request. A person reviews every change before it is merged.

- `feat(library): add <name> persona`
- `feat(validator): <description>`
- `feat(eval): <description>`
- `fix(library): <name> — <what was wrong>`
- `docs: <description>`
