## Why

Today nobody can see what groot runs: which language servers, for which roots, how warm they are, and how much memory they use. C8 item 2 asks for a `groot_status` tool (C5 shape) and the S5 script (C3). S5 gives the data for the C2 "measure first" daemon decision: the daemon reopens only if S5 shows 2 or more groot servers on the same root in normal use (and S4 shows TS 7 does not halve RSS).

## What Changes

- New tool `groot_status`, no input, plain text (C5 shape):
  - a header: `groot-mcp <version> · pid <pid> · <runtime> <version>`;
  - one line per running server: language, root, engine, engine detail (for TS: version and source), readiness, process-tree RSS, open documents, idle time;
  - one line when no server runs.
  It never starts a server and does not reset the idle timer.
- The engine owns the language bits: an optional display `name` on `Engine` and an optional `statusDetail` on `EngineSetup` (`TS 6.0.3 (workspace)`). Tool and core code stay language-free.
- Runtime adapter: the runtime version, and the RSS of a process tree (one `ps` call on macOS and Linux; no value elsewhere).
- New script `bench/procs.ts` (S5): lists running groot processes with their client, cwd, servers and roots, and process-tree RSS; groups servers per root and flags roots with 2 or more servers; flags clients with 2 or more groot processes (the subagent check). `--json` prints one line, to collect samples over a week. A script only: no state shared between sessions.
- Small fix: the `lsp_diagnostics` 50-per-file cap line drops the misleading `use severity=error to narrow` hint, and carries no hint at all. It shows only the remaining count, like the warnings line (`+12 more errors`).
- Docs: one line in `docs/BENCHMARKS.md` on how to run S5 during normal work; one sentence in `docs/project-context.md` C7: the 1.8x ratio is re-checked at `release-v0-2` like for like (reference tasks also counted in the v0.1 form with snippets).

## Capabilities

### New Capabilities

- `server-status`: the `groot_status` tool, its output shape, and what it reads from the registry, the servers and the engines.
- `server-survey`: the S5 script `bench/procs.ts` and how its results are recorded.

### Modified Capabilities

- `mcp-server`: the tool list has six tools (adds `groot_status`); the runtime adapter also gives the runtime version and process-tree RSS.
- `ts-provider`: the TS engines give a display name and a status detail with the TypeScript version and source.
- `diagnostics`: the 50-cap lines (`+N more errors`, `+N more info and hints`) have no hint, like the warnings line.

## Impact

- Code: `src/tools/status.ts` and `src/tools/format/status.ts` (new), `src/tools/index.ts`, `src/core/tool-core.ts` (status access in `ToolContext`, injected version), `src/core/registry.ts` (snapshot, last-use time), `src/lsp/server-handle.ts` and `src/lsp/readiness.ts` (status info, busy-since time), `src/providers/types.ts`, `src/providers/ts/engines.ts`, `src/runtime/*` (version, tree RSS, a pure `ps` parser), `src/cli.ts`, `src/tools/format/diagnostics.ts`.
- Tests: formatter goldens for status, a registry snapshot test with the fake server, a real-engine status test, a `ps` parser test, updated diagnostics goldens (`fmt-diag-truncated`, `diag-single-truncated`), e2e tool count. The schema budget test must still pass (now 844 tokens, about 890 after).
- New file `bench/procs.ts`. Docs: `docs/BENCHMARKS.md`, `docs/project-context.md` C7.
- No new dependencies, no new env vars, no change to a locked decision.
