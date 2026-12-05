# groot-mcp

Low-token code navigation for CLI coding agents, by a real language server. One command line is the API: the `groot` shell command, and the same command line through the one `groot` tool of the MCP server. TypeScript strict, Bun-first, runs via `bunx` and `npx`.

## Where things live

- **`docs/project-context.md` (BMAD): what and why.**
  - §1 has the locked decisions.
  - The top names the current build order (D10 after v0.7).
  - Part A has the v0.1 scope (done), with its build order in A8.
  - Part C has the locked v0.2 scope.
  - Part B has the roadmap after v0.7: a proposed order, not locked.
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

groot runs on this repo in two ways: the `groot` shell command (`node dist/groot.js …`, or `groot` when it is on PATH) and the project `.mcp.json` (server `groot`, it overrides a user-scope `groot`). The MCP server starts `node dist/cli.js` and has two tools, `groot` (one command line) and `groot_status`. Both ways take the same commands and print the same text. Build first:

- Fresh clone: run `bun install && bun run verify` once, then restart Claude Code or reconnect with `/mcp`. Without `dist/cli.js` the server fails to start.
- After code changes: run `bun run verify` and reconnect to use the new build.
- The block below is `skills/groot/mcp-instructions.md`. After a change of `src/guide.ts`, write both files again (`node dist/groot.js instructions > skills/groot/shell-instructions.md`, and `--mcp` for `mcp-instructions.md`) and paste the MCP form here; a test compares them.
- For Java runs, export `GROOT_JAVA_HOME` in the shell. Do not commit it.

## Code navigation: the `groot` MCP tool
The `groot` tool: TypeScript and JavaScript code navigation by a real language server (CSS, HTML, JSON: outline, at, grep). Use it when you know a symbol name, in subagents too. Put one of these command lines into `command`. It is not a shell: no pipes. `rename` and `mv` write files unless `--dry-run` is given.
- `groot def <name>` - the source of a function, class or type, not the whole file (instead of `cat`)
- `groot def <name> --no-body` - only where it is defined
- `groot def <name> <name> …` - several definitions in one call
- `groot def <name> --type` - the definition of the type of a value
- `groot impl <name>` - the implementations of an interface or a method
- `groot at <file>:<line>` - the function or class member around a line, after an `rg` hit or a stack trace (instead of `sed -n`)
- `groot grep <pattern> [path]` - text search; every hit shown under its enclosing function with the line range (instead of `rg -n` + `sed -n`)
- `groot refs <name>` - every use, with its enclosing function (instead of `rg <name>`)
- `groot refs <name> <file>` or `<file>:<line>` - the same, when the name exists in several places
- `groot brief <name>` - signature, doc line, ref count and callers in one call; `--body` adds the source
- `groot hover <name> <file>:<line>` - the type and the docs of a name, also a local or a parameter
- `groot outline <file>` - what a file holds, with line numbers; add `--depth 1` for the top level only
- `groot symbols <query>` - find symbols by a part of the name
- `groot check <file> …` - the errors and warnings of files, after an edit (instead of `tsc`)
- `groot rename <old> <new> --dry-run` - preview a rename in every file
- `groot rename <old> <new>` - rename the real symbol in every file, not text matches (instead of `sed -i`)
- `groot mv <from> <to> --dry-run` - preview a file move
- `groot mv <from> <to>` - move a file and update every import (instead of `git mv`)
- Several matches: groot prints one ready command per match (exit code 2 in a shell); run the right one.
- `groot --help` - all options
