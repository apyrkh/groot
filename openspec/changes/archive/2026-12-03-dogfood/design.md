## Context

`dist/` is git-ignored. `bun run verify` builds it, so `dist/cli.js` exists after the first verify. `skills/groot/agent-instructions.md` is generated (`bun run gen:skill`) and already has a sync test (`test/mcp/guide.test.ts`). Claude Code picks servers by scope: local, then project, then user. A project server with the same name as a user server wins. Project servers ask for approval on first use.

## Goals / Non-Goals

- Goal: the repo uses its own latest build in Claude Code.
- Non-goal: auto-build, a wrapper script, or any change to the server.

## Decisions without the user

- **Server name: `groot`, same as the user-scope server.** The project scope overrides the user one, so only one groot runs here and the tool names (`mcp__groot__*`) match the instructions block. A second name (`groot-dev`) would start two servers with the same tools and confuse the agent. The user-scope one stays for all other repos.
- **No env in `.mcp.json`.** The user's `GROOT_JAVA_HOME` is a local path, so it must not be committed. The server finds Java by its normal rules. If a Java run needs it, the user exports `GROOT_JAVA_HOME` in the shell (the child process inherits it). Document this in one line.
- **Missing `dist/cli.js` (fresh clone):** the server fails to start and Claude Code shows it as failed. No machinery. `CLAUDE.md` says: run `bun install && bun run verify` once, then restart Claude Code (or `/mcp` reconnect). After code changes, run `bun run verify` and reconnect to use the new build.
- **Command:** `node dist/cli.js` with a relative path (Claude Code starts project servers in the project root). No `bunx`, so the build under test is what runs.
- **Sync of the block:** copy the file text into `CLAUDE.md` under its own heading, and add a small test that reads `CLAUDE.md` and checks it contains the file text. No generator for `CLAUDE.md`. On failure the message says to copy the file again.
- **No private info:** only relative paths. Tests scan nothing extra; review checks `.mcp.json` by eye.

## Risks / Trade-offs

- Stale `dist/` runs old code → CLAUDE.md note: verify, then reconnect.
- Other contributors' clients ask to approve the project server → expected, one click.
