## Context

groot has two front ends over one core: the `groot` shell command (`src/groot.ts`, one call per process, `bootCore(…, true)`) and the MCP server (`src/cli.ts`, `src/mcp/`, a long-lived process). Since `mcp-sync` both take the same command line and print the same text, so the shell loses nothing when MCP goes.

What the code shows (checked on `main` at 0.8.1):

- Only `src/cli.ts`, `src/mcp/server.ts` and `src/mcp/roots.ts` import `@modelcontextprotocol/sdk`.
- MCP-only code: `src/shell/split.ts`; `src/core/present.ts` (+ `test/core/present.test.ts`); in `src/guide.ts` the MCP form (`InstructionsForm` `"mcp"`, `renderEngines`, `renderServerInstructions`, `SERVER_INSTRUCTIONS_MAX_CHARS`); the `mcp` flag and `instructions [--mcp]` in `src/shell/shell.ts` and `src/shell/format.ts`; `ShellDeps.signal` (only the MCP server sets it; `RunOptions.signal` of the core stays).
- `src/stdio-guard.ts` is used by the shell too (`src/groot.ts`): it keeps a stray `console.log` out of the answer. It stays; only its comment changes. `test/console.test.ts` stays.
- `src/core/registry.ts` is used by the shell path: it stays.
- The `oneShot` flag is in 17 `src/` files. With MCP gone, `bootCore` is called only with `oneShot = true`, so every other branch is dead: the `SERVER_LOAD` budget, the notes with `repeat the command`, the status of running and stopped servers, idle stop, the server budget and eviction (`GROOT_MAX_SERVERS`, `GROOT_MEMORY_MB`). Eviction only stops servers idle for 120 s, which never happens in one call. Many tests build a core without `oneShot` and lock that branch (15 status goldens, the notes goldens, `test/core/registry-budget.test.ts`, parts of `test/core/tool-core.test.ts` and `test/tools/*`).
- `groot-mcp` in `src/`: the log prefix (`src/logger.ts`), `clientInfo` (`src/lsp/server-supervisor.ts`), `hostInfo` and a reinstall hint (`src/providers/ts/engines.ts`), a reinstall hint (`src/providers/ts/typescript.ts`), the long-lived status header (`src/tools/format/status.ts`), and the MCP `serverInfo` (deleted).
- Bench: `bench/client.ts` is an MCP client. `latency.ts`, `tokens.ts` and `ab/truth.ts` use `startClient`; `ab/run.ts` uses `cliPath` and `ab/arms.ts` `mcpConfig`; `grep-speed.ts`, `shell-speed.ts`, `shell-check.ts` and `ab/workspace.ts` use only `repoRoot`. `shell-speed.ts` already runs `node dist/groot.js` per call. `bench/procs.ts` finds running `groot-mcp` server processes. `bench/smoke-install.sh` (run by CI) packs `groot-mcp-*.tgz` and drives it through `smoke-client.mjs` over MCP.
- Release notes live in `docs/project-context.md` ("Release notes 0.8.1").
- The change `d11-baseline` (proposed, not merged) writes the D11 section and the §1 edits as planned text "from `shell-only`". This change starts after it is merged and makes those edits final.

## Goals / Non-Goals

**Goals:**
- One product: the `groot` shell command, package `@apyrkh/groot`, version 0.9.0.
- No MCP code, test, dependency, config or doc text left, except history.
- `bun run verify` green after every commit; CI's install smoke test runs the new package.

**Non-Goals:**
- Removing the long-lived core code (decision 1).
- Any change of what a shell command prints, apart from `groot-mcp` → `groot` and the removed `--mcp` flag.
- The trust fixes and habit fits of D11 (later changes).

## Decisions

### 1. Dead long-lived code stays for a later cleanup item

Recommendation: leave it. Reasons:
- Size and risk. The cleanup touches the registry (idle timer, eviction, stopped-server records), `tool-core`, the notes, the status formatter and about 25 test files with their goldens. Mixed with about 2,000 removed lines and a rename, the pull request would be hard to review, and a bug in the registry would hide among mechanical edits.
- The dead code is inert: the shell never takes those branches, and its tests still pass.
- The approved D11 plan puts it in a later cleanup item, planned from the rescan data.

What stays dead (no front end reaches it):
- `ToolCoreDeps.oneShot` and `ToolContext.oneShot`, and every branch for `oneShot` false: `SERVER_LOAD` in `src/core/budget.ts`, the `repeat the command` clauses in `src/core/notes.ts` and `src/tools/format/workspace-symbol.ts`, the running and stopped server lines in `src/tools/format/status.ts`, the default `oneShot = false` of `bootCore`.
- In `src/core/registry.ts`: the idle timer (`DEFAULT_IDLE_MS`), the server budget and eviction (`maxServers`, `memoryBudgetBytes`, `DEFAULT_MIN_EVICT_IDLE_MS`), the stopped-server records.
- `parseServerLimits`, `GROOT_MAX_SERVERS` and `GROOT_MEMORY_MB` (still read by `bootCore`; they change nothing in a one-shot call). The README stops naming them.
- The extra-server "not asked again" counter for a long-lived core.

The specs keep the requirements of the long-lived core, reworded from "the MCP server" to "a long-lived core (no front end runs one)". The cleanup item removes them with the code. The `groot-mcp` text in the dead status header still becomes `groot`, so no old name stays in `src/`.

### 2. Bench: one runner of the built command; port the useful scripts, delete the MCP-only ones

`bench/client.ts` is replaced by `bench/groot.ts`: `repoRoot`, `grootPath` (`dist/groot.js`), `copyFixture`, and `runGroot(cwd, command)`. `runGroot` runs `node dist/groot.js` through `sh -c` with the command line as an agent types it (the bench already quotes words the shell way), and returns stdout, stderr and the exit code. A leading `groot` word of a ready command is dropped. It spawns the built bin, like `shell-speed.ts` and `shell-check.ts`, so it measures what agents get. An in-process `runShell` runner was the other option: faster, but it would boot the core inside the bench and measure a path that agents do not use.

- `tokens.ts`: port. Each call is counted as the shell line `groot <command>` plus its output. No tool list; the instructions block (`skills/groot/shell-instructions.md`) is counted once per session in place of the schema and the server instructions. A call with exit 1 or a "still loading" note throws, as before. Rerun it and commit new results; the old results stay as history (benchmark "Flows of the command API").
- `ab/truth.ts`: port to `runGroot` (a few lines).
- A/B harness: port. A `+groot` arm gets a folder on PATH with a `groot` script that runs `node <repo>/dist/groot.js "$@"`. No arm has an MCP server (`--strict-mcp-config` with an empty config stays, so a stray server still makes the run invalid). `+instr` writes `shell-instructions.md` as `CLAUDE.md`. `stream.ts` counts a Bash call whose first word is `groot` as `groot:<cmd>`, and keeps reading `mcp__groot__*` names so the stored transcripts still report. `probe.ts` checks the shell header of the block. The `+map` arm and the `codemap` campaign go: the S13 proxy wraps the MCP server, and S13 is done.
- Delete: `latency.ts` (warm calls to a live server; `shell-speed.ts` measures the shell), `smoke-client.mjs`, `procs.ts` (it surveys running groot servers; a shell call lives for one command).
- `smoke-install.sh`: glob `apyrkh-groot-*.tgz`; check `shell-instructions.md` only; run `npx -y -p "$TGZ" groot …` and `bunx --package "$TGZ" groot …`: `--version`, then `def greet` on the single fixture (exit 0, answer non-empty).
- `docs/BENCHMARKS.md`: the latency table, the survey section and the schema lines get a heading note "measured over MCP (0.8.1 and earlier); the script was removed in 0.9.0". Numbers stay as history.

### 3. Status: `groot status` is the equivalent; nothing a shell user had is lost

`groot status` already runs the same core operation (`groot_status`, one-shot form): the header `groot <version> · <runtime> <version>` and the language servers groot finds, with their source and path. The MCP tool also showed running servers (pid, RSS, open documents, idle time) and stopped servers. That view only has meaning in a process that lives between calls. A shell call starts and stops its servers, so there is nothing running to show. The internal operation name `groot_status` stays (it is not printed); the cleanup item may rename it.

### 4. Specs

- REMOVED in full: `mcp-server` (13 requirements; the logger, the console guard and the exit move to `shell-command`, the runtime adapter to `project-tooling`) and `server-survey` (4 requirements, with `bench/procs.ts`). At archive, delete the two spec folders if they are left empty.
- MODIFIED: `shell-command` (one bin, no `--mcp`, install of `@apyrkh/groot`, budget and wording without the MCP comparison, status; "Every command over both transports" removed; logs, console guard and exit added), `agent-guide` (one form), `server-status` (`groot status`; the long-lived header says `groot`), `tool-core` (no SDK rule; warming note), `project-tooling` (lint without the SDK rule; no `.mcp.json`; CLAUDE.md holds the shell form; runtime adapter added), `release` (package, contents, README; three history requirements removed), `extra-servers` ("Ready after initialize", "Long-lived and one-shot use"), `workspace-symbol` ("Project warm-up"), `lsp-lifecycle` ("Lazy start") (wording), `ts-provider` (`hostInfo`), `benchmark` (flows and A/B arms).
- Left as they are: requirements that name `groot_status` only as the core operation (`ts-provider` status name, `server-status` lines of a long-lived core); `lsp-lifecycle` "Request timeout", whose reason names MCP clients (it is still true: a request has a time limit); `extra-servers` "Deadline and kill", whose text already says "long-lived process" and only a scenario name says "in the MCP server". The cleanup item rewrites them with the long-lived code.
- OpenSpec matches scenarios by name and refuses a MODIFIED block that drops one. Where a scenario only made sense over MCP, the delta keeps its name and gives it the new behavior (for example "MCP form": `groot instructions --mcp` is an unknown flag).
- A delta cannot change a Purpose. The Purpose lines of `shell-command`, `agent-guide`, `tool-core` and `server-status` name MCP; task 5.4 edits them in `openspec/specs/` directly.

### 5. Order of the work and steps outside the repo

Commits, each with `bun run verify` green:
1. Bench off the MCP client (tasks group 1). The MCP server still exists, so nothing else breaks.
2. Remove the MCP front end, its tests, config and docs (group 2). One commit: the build entry, the bin, the dependency and the tests depend on each other.
3. Rename the package (group 3): `package.json`, `groot-mcp` texts in `src/` and their goldens, `smoke-install.sh`, docs, specs, dev skills, `_bmad` configs.
4. Version 0.9.0, release notes, README, `docs/project-context.md` (group 4).
5. Archive prep: Purpose lines, leak scan, validate (group 5).

Outside the repo, in this order:
- Orchestrator, right before opening the pull request: `gh repo rename groot`, then `git remote set-url origin` to the new URL. GitHub redirects the old links. The `repository`, `homepage` and `bugs` URLs in `package.json` point to `apyrkh/groot` from commit 3, so they are right once the PR merges.
- Owner, after the merge: `npm login`, `npm publish --access public` (the first publish of a scoped package must say `--access public`), then from an empty folder `npx -y @apyrkh/groot --version` and `bunx @apyrkh/groot --version`. If the publish is refused, the fallback name is `groot-nav` (plan), which needs an update of this change.
- Owner, after 0.9.0 works: `npm deprecate groot-mcp "Renamed to @apyrkh/groot"`.
- Owner: `bun remove -g groot-mcp && bun add -g @apyrkh/groot`.
- Owner: remove the local Claude Code MCP entry of this project if one exists (`claude mcp remove groot -s local`; the project `.mcp.json` is deleted by this change) and restart the session.
- Owner, last, with no Claude session open: rename the local folder to `groot` and move the matching `~/.claude/projects/…` folder, so memory and history stay.

### 6. README

- First line: "Code navigation for coding agents on JS/TS: a shell command backed by a real language server. One command line in, short plain text out. Smaller and more exact than `rg` + `cat`."
- Banner: `@apyrkh/groot`.
- Install: `npm i -g @apyrkh/groot` (or `bun add -g @apyrkh/groot`), `groot --version`. No install: `npx -y @apyrkh/groot def <name>` or `bunx @apyrkh/groot def <name>`, with the measured cost per call that the README has today.
- One line: "Up to 0.8.1 this package was `groot-mcp`, with an MCP server. 0.9.0 is the shell command only."
- Remove: the MCP install lines, the MCP config, "The server has two tools", the MCP form text in "Teach your agent", "over MCP" in "How it works" and "Configuration", the `GROOT_MAX_SERVERS`/`GROOT_MEMORY_MB` line.
- Keep it short and plain: no plan labels, no benchmark caveats.

### 7. Version 0.9.0 and release notes in this change

The version bump and the notes are one task group here, not a separate release commit: one change per step (owner). The notes go to `docs/project-context.md` as "Release notes 0.9.0", above "Release notes 0.8.1", in the same form: what changed for a user (**BREAKING**: no MCP server, new package name, `groot instructions --mcp` gone), how to move (uninstall `groot-mcp`, install `@apyrkh/groot`, put `groot instructions` into AGENTS.md or CLAUDE.md, remove the MCP entry), and what did not change (the command name and every answer).

### 8. Languages: JS/TS only for now (owner, 2026-12-10)

A shell command starts a fresh language server on every call, so a language only fits when its server answers a cold call in about 1-2 s. Anything slower needs a daemon decision first. TypeScript and JavaScript stay; CSS, HTML and JSON keep their structure commands. This becomes a locked row in §1 of `docs/project-context.md` (commit 2) and one plain phrase in the README's first lines. Task 1.0 measures the cold time of one call that also starts the CSS Modules server; the number goes in the report, not in the docs.

## Decisions without the user

- **Leave the long-lived code** (decision 1), as the approved plan says, with the list of what stays dead.
- **Bench runner spawns the built bin through `sh -c`** (decision 2), not an in-process `runShell`.
- **The A/B `+groot` arm without `+instr` means `groot` on PATH and no word about it.** Before, the MCP tool list told the agent about groot; now only the block does. The default four arms stay as the spec says; recent campaigns used `+instr` anyway.
- **Drop the `+map` arm and the `codemap` campaign** with the MCP server they wrapped.
- **Delete `bench/procs.ts`** and REMOVE the `server-survey` spec.
- **REMOVE three history requirements of `release`** ("README for users", "Version 0.2.1", "v0.2.0 release evidence"): each checks the MCP server.
- **Keep the internal operation name `groot_status`**: it is not printed and renaming it touches many tests.
- **`ShellDeps.signal` goes**: only the MCP server set it. The core's `RunOptions.signal` stays.
- **`_bmad` config `project_name` becomes `groot`**, and the dev skill descriptions say `groot`.
- **CLAUDE.md's title becomes `# groot`**; its dogfood block becomes the shell form (`node dist/groot.js …`), and the rule "stdout only for MCP JSON-RPC" becomes "stdout carries only the answer; logs go to stderr through the logger".
- **`openspec/config.yaml` context** drops "stdout only for MCP" in the same way.
- **Old token results stay as `bench/results/tokens-mcp.json`** and the new shell run is `tokens.json`. The completeness test reads recorded outputs (also of Python tasks that the script no longer runs), so it reads the old file.
- **`checkStart` loses its `arm` parameter** and `ARMS` plan helpers lose `hasMap`: no arm has an MCP server or tool, so the check is the same for every arm. The A/B `groot` script sets `GROOT_LOG=error` itself.
- **The `docs/project-context.md` §0 and §1 rows about MCP are made final in commit 2** (with the code that removes MCP); the rows about the package name follow in commit 3 and the D11 mark in commit 4.
- **Two shell tests that locked `ShellDeps.signal`** (abort of a running `refs`, a cancelled call stops between names) are removed with the field; the core keeps its own `RunOptions.signal` tests.
- **A new test for "Exit after the answer"** in `test/shell.test.ts`: a fake engine (`GROOT_TS_SERVER_PATH`) that ignores `shutdown`; `groot` exits 0 and the server process is gone.
- **Comment in `src/lsp/server-handle.ts`** no longer names MCP clients; the 40 s value and the spec requirement stay.

## Risks / Trade-offs

- [Dead code reads as live] → The list in decision 1 names it, and the specs say "no front end runs one". The cleanup item removes it.
- [CI smoke test breaks on the rename] → `smoke-install.sh` changes in the same commit as `package.json` (commit 3), and task 3.5 runs it locally.
- [A user's MCP setup stops working after an update] → `groot-mcp` stays on npm at 0.8.1 (deprecated, not unpublished); the release notes and the README say how to move.
- [npm refuses the scoped publish] → owner step; fallback name `groot-nav` (plan).
- [New token numbers differ from the committed ones] → expected: the call is now a shell line, not MCP JSON. Old results stay as history, new ones are committed with a dated note.
- [`d11-baseline` not merged yet] → task 0.1 waits for it and rebases; if its docs text differs from what group 4 expects, edit what is there.
