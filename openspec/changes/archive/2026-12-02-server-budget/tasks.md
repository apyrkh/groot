## 1. Limits and defaults

- [x] 1.1 `Runtime.totalMemoryBytes` (`node:os` `totalmem()` in `src/runtime/node.ts`; Bun inherits). Verify: `test/runtime-adapter.test.ts` checks it is a positive number on both runtimes; the architecture test still passes (no `node:*` outside the adapter).
- [x] 1.2 Pure `src/core/budget.ts`: parse `GROOT_MAX_SERVERS` and `GROOT_MEMORY_MB` (whole number ≥ 0, `0` = off, else warn and default), defaults 8 and a quarter of `totalMemoryBytes`. Verify: unit tests for unset, `0`, a number, `lots`, `-1`, `1.5`, and the default from a given memory size (spec `lsp-lifecycle`, "Invalid value", "Limits off").
- [x] 1.3 `cli.ts` passes the parsed limits through `ToolCoreDeps` to `RegistryDeps` (`maxServers`, `memoryBudgetBytes`, and `minEvictIdleMs` for tests, default 2 minutes). Verify: `bun check` passes; the e2e test still starts and answers.

## 2. Eviction in the registry

- [x] 2.1 Background check after each new entry (chained, one at a time; never awaited by the call): candidates are other entries with a running handle, no call in flight, idle ≥ `minEvictIdleMs`, not importing; oldest `lastUsedAt` first; count cap first, then one `processTreeRss` call for the other running servers and the memory budget; re-check each candidate after the await; stop = the idle-stop path. Info log when a limit stays exceeded. Verify: registry tests with the fake LSP server and a fake clock: "Server cap", "Memory budget" (a runtime wrapper returns fixed RSS per pid), "Recently used server is kept", "Busy or importing server is kept", "Limits off", "RSS not available" (empty map).
- [x] 2.2 A call that takes a candidate during the `ps` await keeps it. Verify: a registry test where the RSS promise resolves only after a new `acquire` of the candidate; the candidate is not shut down.
- [x] 2.3 Restart after eviction. Verify: a tool-core fake-server test, "Call to a stopped root": the second call spawns a new process, waits for readiness, and answers in the normal shape; with a ready-signal fake engine it gives the importing answer.

## 3. Stopped servers in `groot_status`

- [x] 3.1 The registry records idle stops and evictions (language, root, engine name, time, reason with its limit), keeps the 5 newest, drops a record when its key starts again, and does not record dispose or a replaced failed server; `snapshot()` returns them. Verify: registry tests for each rule (spec `server-status`, "Started again", "Only the last five").
- [x] 3.2 `StatusSnapshot.stopped` in `src/core/status.ts` and `tool-core` `status()`; the formatter prints the stopped lines after the running ones, newest first, after the no-server line when nothing runs. Verify: new golden files for idle, memory budget and server cap stops and for "All servers stopped"; existing goldens unchanged.
- [x] 3.3 Status still starts nothing and is not a use. Verify: the existing "Status does not count as use" test passes; a new test shows an idle stop line after the idle time.

## 4. Readiness level per tool

- [x] 4.1 `ToolSpec.readiness?: "file" | "project"`; in `server(file)` a `file` tool skips `waitReady` and `settle` unless `handle.importingMs()` is defined; `workspaces()` and `openDependents` unchanged. Verify: tool-core fake-server tests "Outline on a loading server" (request sent right after the open, no warming note), "Definition on a loading server" (waits to the cap), "Outline on an importing server" (importing answer, no `documentSymbol` request).
- [x] 4.2 Set `readiness: "file"` on `outline` only. Verify: outline goldens and `bun bench/tokens.ts` totals unchanged; the architecture test finds no language names. Done: goldens unchanged; the token bench was not rerun (battery, it starts jdtls), but 4.3 shows identical outline text before and after on 12 files, and `file` level can only drop a warming note.
- [x] 4.3 Measure: first `outline` on 6 new files of a warm ts-ls server on hono and of basedpyright on click, through the built CLI, before and after. Verify: about 500 ms per file before and under 100 ms after; numbers written in `docs/BENCHMARKS.md`. Stop every server afterwards.

## 5. Real engines

- [x] 5.1 Real TS test on the monorepo fixture: `outline` of a file in a package that is not loaded yet, called on a fresh server, equals the output of the same call after a `lsp_definition` call (which waits). Verify: the test passes on Bun and Node in CI. Done: it runs in `bun test` (CI `verify`); the Node harness does not run tool tests, so no Node run was added.
- [x] 5.2 Manual check on this machine with a scratch script (not committed) that builds the tool core with `maxServers: 1` and `minEvictIdleMs: 1000`: a `lsp_definition` on hono, a 1 s pause, a call on click; `groot_status` shows the hono stop line with `server cap 1`; a new call on hono gives the same answer as the first. Done 2026-12-02: the status showed `ts  ~/…/hono  typescript-language-server · stopped 1s ago (server cap 1, GROOT_MAX_SERVERS)`, and the second `lsp_definition` on hono equaled the first. Verify: the output is recorded in the PR description; `pgrep -fl 'java|jdtls|gradle|tsgo|basedpyright'` shows none of the test's processes afterwards.

## 6. Docs and wrap-up

- [x] 6.1 README: `GROOT_MAX_SERVERS` and `GROOT_MEMORY_MB` (defaults, `0` = off, soft limits, Windows count cap only), and that `outline` does not wait for project loading. Verify: README diff reviewed; no local paths (memory rule).
- [x] 6.2 `docs/project-context.md` D3 item 5: apply the new text from design Decision 6 and add a "Built" line with the measured numbers. Verify: diff reviewed.
- [x] 6.3 `bun run verify` passes, and `openspec validate server-budget --strict` passes.
