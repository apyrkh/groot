## Why

Five days of real use (2026-12-05 to 2026-12-10, one usage project) gave 860 `groot` shell commands and 3 MCP calls. Agents use the shell command; the MCP server is code, tests, docs and a dependency that nobody calls. The name `groot-mcp` now names the part that goes away.

The owner's decision (2026-12-10): remove the MCP server, rename the package to `@apyrkh/groot` (GitHub repo `apyrkh/groot`), keep the command name `groot`, and release it as 0.9.0. The project is alpha: breaking contracts is fine. This change is items 3, 4 and 5 of the D11 plan, in one change and one pull request.

## What Changes

- **BREAKING** The MCP server goes away: the `groot-mcp` bin, `src/cli.ts`, `src/mcp/`, the command line splitter of the MCP tool (`src/shell/split.ts`), `src/core/present.ts`, the MCP form of the instructions block (`groot instructions --mcp`, `skills/groot/mcp-instructions.md`, the server `instructions`), the `groot_status` MCP tool, the project `.mcp.json`, and the `@modelcontextprotocol/sdk` dependency. The `groot` shell command is the only way to use groot.
- **BREAKING** The package is renamed from `groot-mcp` to `@apyrkh/groot`. The command stays `groot`. Install: `npm i -g @apyrkh/groot` or `bun add -g @apyrkh/groot`; no install: `npx -y @apyrkh/groot <command>` or `bunx @apyrkh/groot <command>`. Every `groot-mcp` text that groot prints becomes `groot` (log prefix, LSP `clientInfo`, tsserver `hostInfo`, "reinstall" hints).
- `groot status` stays as it is: the one-shot header and the language servers groot finds. It replaces the `groot_status` MCP tool.
- Tests of the MCP front end go away (`test/mcp/`, `test/e2e.test.ts`, the SDK cases of the lint and architecture tests). The guide test compares CLAUDE.md with the shell form.
- Bench: the MCP client `bench/client.ts` is replaced by a small runner of the built `groot` command. `bench/tokens.ts` and `bench/ab/truth.ts` use it. The A/B harness gives its groot arms `groot` on PATH instead of an MCP server. `bench/latency.ts` (warm calls to a live server), `bench/smoke-client.mjs` and `bench/procs.ts` (a survey of running groot servers) are deleted. `bench/smoke-install.sh` runs the packed `groot` command.
- Docs: README (new one-line story, install lines), CLAUDE.md (shell dogfood block; the stdout rule), `docs/project-context.md` (the §1 rows that name MCP become final; release notes 0.9.0), `docs/BENCHMARKS.md` (the MCP-only sections are marked as history).
- Languages: the owner decided on 2026-12-10 that groot is for TypeScript and JavaScript only for now (CSS, HTML and JSON structure stays). A shell command starts a fresh server per call, so a language fits only if its server answers a cold call in about 1-2 s; slower needs a daemon decision first. A locked row in §1 of `docs/project-context.md` and a phrase in the README.
- Version 0.9.0 and its release notes, in this change.

Not in this change:
- The long-lived code that no front end uses any more (the `oneShot` flag and its other branch, idle stop, server budget and eviction, `GROOT_MAX_SERVERS`, `GROOT_MEMORY_MB`, `SERVER_LOAD`). It stays, tested, for a later cleanup item (design decision 1).
- The GitHub repo rename, `npm publish`, `npm deprecate groot-mcp`, the local reinstall and the folder rename: steps outside the repo (design decision 5).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-server`: every requirement removed. The logger, the runtime adapter and the console guard move to `shell-command` and `project-tooling`.
- `server-survey`: every requirement removed (it surveyed running groot servers).
- `shell-command`: a Languages requirement (JS/TS only for now); no MCP transport; no `--mcp`; install of `@apyrkh/groot`; logs, console guard and exit after the answer; one-shot budget and wording without the MCP comparison.
- `agent-guide`: one form of the instructions block (the shell form).
- `server-status`: the status operation is reached through `groot status`; header of a long-lived core says `groot`.
- `tool-core`: no MCP SDK rule; the warming note without the MCP server.
- `project-tooling`: lint without the SDK rule; the runtime adapter; the repo runs the `groot` command on itself; CLAUDE.md holds the shell form.
- `release`: package `@apyrkh/groot`, its contents and README.
- `extra-servers`, `workspace-symbol`, `lsp-lifecycle`: wording that named the MCP server.
- `ts-provider`: `hostInfo: "groot"`.
- `benchmark`: flows run the `groot` command; A/B groot arms put `groot` on PATH.

## Impact

- Code: `src/cli.ts`, `src/mcp/`, `src/shell/split.ts`, `src/core/present.ts` deleted; `src/guide.ts`, `src/shell/shell.ts`, `src/shell/format.ts`, `src/shell/deps.ts`, `src/boot.ts`, `src/stdio-guard.ts`, `src/logger.ts`, `src/lsp/server-supervisor.ts`, `src/providers/ts/engines.ts`, `src/providers/ts/typescript.ts`, `src/tools/format/status.ts` edited.
- Package: name, bin, build entry, dependencies, metadata; `biome.json`; `.mcp.json` deleted.
- Users: a user of the MCP server must switch to the shell command. A user of `groot-mcp` installs `@apyrkh/groot`; the command name does not change.
- Outside the repo: npm package and GitHub repo names (owner and orchestrator steps).
