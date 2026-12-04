## Context

- `lsp_diagnostics` (`src/tools/diagnostics.ts`) gets the server with `ctx.server(file, { purpose: "diagnostics" })` and reads `handle.diagnostics(path)`. On a TS workspace below 7 the purpose gives a second server, ts-ls (`diagnosticsEngines` in `src/providers/ts/index.ts`); elsewhere it is the main server.
- `lsp_rename` and `lsp_move_file` plan the write (`writes` with `oldText`, `newText`, `moveTo`), search mentions, write in an uncancellable phase, then sync the main server. `lsp_fix_imports` already reads the diagnostics of each file after its last pass and prints `errors left: N`.
- Measured on the pinned hono clone (TS 6, tsgo main, ts-ls for diagnostics), 0.6.0 build: `lsp_diagnostics` on the 17 files a move of `src/utils/url.ts` touches takes about 11 s on a cold ts-ls, 34 ms warm with no edit, 0.86 s warm right after a rename. The cold time is mostly one file at a time: each `ctx.server` call syncs one file and waits for readiness again.
- A document store keeps at most 50 open files per server.

## Goals / Non-Goals

**Goals:** the new errors in the written files, in the same answer, from the trusted server, with a bounded extra time.

**Non-Goals:** a project-wide check; a check after the agent's own edits; a new argument.

## Decisions

1. **"New" = after minus before, per file, by code and message (multiset).** The before read happens after the plan and before the write, in parallel with the mention search. Line numbers are not compared, so shifted lines do not count. A moved file compares its new path with its old path. Errors and warnings only (the `lsp_diagnostics` default).
   - Alternative: report all errors in the written files after the edit. Cheaper (one read), but a messy file repeats old errors and the agent may try to fix them (hono's `benchmarks/query-param` files have 2 errors each before any edit). Rejected.
   - Alternative: compare by line. Rejected: lines shift with the edit.
2. **One shared helper, `src/tools/edit-check.ts`.** `beforeEdit(ctx, paths)` and `afterEdit(...)`. It takes the diagnostics server once (`ctx.server(first, { purpose: "diagnostics", signal })`), syncs every path on that handle (no readiness wait per file), then reads all diagnostics in parallel. On the main server the syncs are no-ops. A moved file: the old path is synced (the store closes it, it is gone), then the new path is opened.
3. **Warm the diagnostics server early.** A real rename or move starts `ctx.server(target, { purpose: "diagnostics" })` at its start, not awaited, so a cold ts-ls starts while the main server works.
4. **Time cap, shared.** `CHECK_CAP_MS` covers the wait for the before read (only the part after the plan is ready) plus the after read. The rest of the cap goes to the after read. On a timeout the helper aborts its own waits (a signal made from the call signal and a timer) and the block says not checked. A stale diagnostics answer (`fresh: false`), an importing server or a failure also give "not checked", with a short reason.
5. **`ctx.server` gets `signal`.** Used for the readiness wait. And a lease acquired after the call answered is released at once (`finished` flag in `tool-core`): a capped background start must not keep a server busy forever.
6. **Check limit 40 files.** Below the 50 open documents of a server, so the reads do not close each other's files. Above it the block says not checked (`N files changed, the check covers up to 40`).
7. **`lsp_fix_imports` uses the same block, with "errors left".** Its files are the agent's own files, and its job is to fix their errors, so all errors left matter, not only new ones. It reads them as today (no cap: it already waited on the same server for every pass), and the block replaces the per-file `errors left: N` line. The same formatter prints both, with a different header.
8. **Pure formatter `src/tools/format/edit-errors.ts`.** Uses `toDiagItem` from the diagnostics formatter. At most 5 lines, errors first, then path, line, column.

## Decisions without the user

- Decisions 1-8. No locked decision changes; the output of three tools gets one block at the end, as the item asks.
- The cap is 4 s (`CHECK_CAP_MS`). Measured on a copy of the pinned hono clone (TS 6: tsgo edits, ts-ls checks), macOS, Node, through the MCP client, one call after another in a fresh process; time of the call, 0.6.0 build then this change:
  - first `lsp_rename` of `mergePath` (28 edits, 3 files; ts-ls cold): 0.6 s / 2.8 s (+2.2 s, the cold ts-ls start and its first project load);
  - second rename (warm): 0.1-0.15 s / 0.55-0.58 s (+0.45 s);
  - next `lsp_move_file` of `src/utils/url.ts` (17 edits, 16 files, ts-ls loads the test and benchmark projects): 0.35-0.37 s / 1.9-2.0 s (+1.6 s);
  - the move back (15 files, warm): 0.19-0.21 s / 1.1 s (+0.9 s);
  - a move as the very first call of a process: 0.95 s / 4.1 s; the check still finished.
  So a warm check adds about 0.5-1 s, and a cold first check 2-3 s on hono. 4 s keeps the cold case on a medium repo inside the cap, and stays below the cost of a `tsc` turn. Before this change, `lsp_diagnostics` on the same 17 files took 11 s on a cold ts-ls (one readiness wait per file); the check opens all files first and reads them at once.
- Only files whose text changes (and the moved file) are checked: a server edit can list a file with no real change (basedpyright on a move), and that file is not "changed".
- The agent guidance (`src/guide.ts`) and the instructions block say that the answers of `lsp_rename`, `lsp_move_file` and `lsp_fix_imports` list new errors, so no type check is needed after them. Other lines were made shorter to stay inside the token budgets (270 and 150). Added after the first A/B run, where agents were not told and kept running `tsc`.
- An old error whose message names the renamed symbol shows as new after a rename (its message changed). Rare; accepted for a simple rule.
- Java: the helper is language-neutral. If the Java tests need no Java-specific code, Java gets the block too; otherwise it would be left out with a reason.

## Risks / Trade-offs

- [The first refactor of a session on a TS 6 workspace finds ts-ls cold] → early warm-up, all-files-at-once reads; if still over the cap the answer says so and names `lsp_diagnostics`.
- [A big rename makes the before read slow] → the cap; the write is never delayed past it.
- [Extra memory: ts-ls starts on the first edit, not only on the first `lsp_diagnostics`] → the same server the agent would start with its next `lsp_diagnostics` call; the idle timer stops it as before.
