# groot-mcp

A low-token LSP-over-MCP server for CLI coding agents. TypeScript strict, Bun-first, runs via `bunx` and `npx`.

## Where things live

- **`docs/project-context.md` (BMAD): what and why.**
  - §1 has the locked decisions.
  - Part A has the v0.1 scope, and A8 the build order.
  - Part B has the future vision, which is not committed.
- **`openspec/` (OpenSpec): how, and the state.**
  - Each build-order item is one change, on a branch with the same name.
  - An archived change is a done item.
  - `openspec/specs/` describes what shipped.
- **`./scripts/dev-status.sh`: the status.** It prints the state of each item and the next one. It is read-only.

## Skills

- `/dev-orchestrate`: runs the loop over the build order and raises blockers.
- `/dev-help`: status, next step, "how do I …". It is read-only.
- `/dev-start`: propose or continue one item, or make a small fix.
- `/dev-review`: review and small fixes. It gives a verdict.
- `/dev-ship`: archive the change, open the pull request, and merge when CI is green.

BMAD skills are for thinking work (brainstorm, architecture, review). Do not use `bmad-build`, `bmad-build-auto` or `bmad-sprint-planning`.

## Commands

These exist after the `scaffold` item:

- `bun install`
- `bun run check`: typecheck, lint and tests. Run it before every commit.
- `bun test`

## Rules

- **stdout:** only for MCP JSON-RPC. Log to stderr through the logger. Never use `console.log`.
- **Runtime APIs:** `Bun.*` and `node:*` only inside the runtime adapter.
- **Tool output:** plain text from pure formatters, locked by golden tests. Never return raw LSP JSON.
- **Language details:** only in a `LanguageProvider` or an `Engine`. Never in tool or core code.
- **Decisions and scope:** do not change a locked decision or the v0.1 scope without the user.
- **Branches:** never commit to `main`. All work goes through a pull request.
