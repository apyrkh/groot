# groot-mcp

A low-token LSP-over-MCP server for CLI coding agents. TypeScript strict, Bun-first, runs via `bunx` and `npx`.

## Where things live

- **`docs/project-context.md` (BMAD): what and why.**
  - §1 has the locked decisions.
  - The top names the current build order (C8 for v0.2).
  - Part A has the v0.1 scope (done), with its build order in A8.
  - Part C has the locked v0.2 scope.
  - Part B has the future vision, which is not committed.
- **`openspec/` (OpenSpec): how, and the state.**
  - Each build-order item is one change, on a branch with the same name.
  - An archived change is a done item.
  - `openspec/specs/` describes what shipped.

## Skills

- `/dev`: status, what's next, and the loop over the build order.
- `/dev-build`: propose, build or continue one item, or make a small fix.
- `/dev-ship`: review the work, archive the change, open the pull request, and merge when CI is green.

BMAD is only for the project context and brainstorming (`docs/project-context.md`). Implementation, review and ship go through OpenSpec and the dev-* skills.

## Commands

These exist after the `scaffold` item:

- `bun install`
- `bun run verify`: build, typecheck (`bun check`), lint and tests. Run it before every commit.
- `bun check`: typecheck only (Bun's built-in checker). Do not name a script `check`: it would shadow this.
- `bun run test`: tests in parallel, without the frozen ones. Plain `bun test` runs everything, one file at a time.
- `bun run test:frozen`: the frozen Python and Java real-server tests. They are not in `test` or `verify`; CI runs them only by hand.

## Rules

- **stdout:** only for MCP JSON-RPC. Log to stderr through the logger. Never use `console.log`.
- **Runtime APIs:** `Bun.*` and `node:*` only inside the runtime adapter.
- **Tool output:** plain text from pure formatters, locked by golden tests. Never return raw LSP JSON.
- **Target:** tune for medium and large repos, not tiny ones. Do not add heuristics just to save a few tokens on small outputs (see §1 "Target" in `docs/project-context.md`).
- **Language details:** only in a `LanguageProvider` or an `Engine`. Never in tool or core code.
- **Decisions and scope:** do not change a locked decision or the v0.1 scope without the user.
- **Branches:** never commit to `main`. All work goes through a pull request.

## Dogfood

groot runs on this repo through the project `.mcp.json` (server `groot`, it overrides a user-scope `groot`). It starts `node dist/cli.js`, so build first:

- Fresh clone: run `bun install && bun run verify` once, then restart Claude Code or reconnect with `/mcp`. Without `dist/cli.js` the server fails to start.
- After code changes: run `bun run verify` and reconnect to use the new build.
- For Java runs, export `GROOT_JAVA_HOME` in the shell. Do not commit it.

## Code navigation (groot MCP)

When groot tools are present, use them on code instead of text search:
- `lsp_references`: who calls X, where X is used. Every use and its enclosing function in one call.
- `lsp_rename`: rename a symbol. Edits only the real symbol, lists text mentions left.
- `lsp_move_file`: move or rename a file. Updates every import, lists text mentions left.
- `lsp_definition` with `body: true`: read one function or class.
- `outline`: what a large file holds.
- `lsp_diagnostics`: after edits, on changed files.
