## 1. Runtime adapter

- [x] 1.1 `src/runtime/ps.ts`: pure `parsePs(text)` (rows of `pid`, `ppid`, `rssKiB`, optional `command`; bad lines skipped) and `treeRss(rows, pid)` (bytes of the pid and all descendants); verify with a new `test/runtime-ps.test.ts` on fixed `ps` text (a tree of 3, a bad line, a missing pid)
- [x] 1.2 `Runtime.version` and `Runtime.processTreeRss(pids)` in `src/runtime/types.ts`, `node.ts` (`execFile` of `ps -A -o pid=,ppid=,rss=`, 2 s timeout, empty map on `win32` or error) and `bun.ts` (`Bun.version`); verify in `test/runtime-adapter.test.ts`: the version matches the runtime, and the tree RSS of a spawned `sleep` child's parent is at least the child's RSS and above 0
- [x] 1.3 Verify the lint rules still pass: no `node:*` or `process` outside `src/runtime/` (`bun run lint`, `bun test test/architecture.test.ts`)

## 2. Engine and lifecycle data

- [x] 2.1 `src/providers/types.ts`: optional `Engine.name` and `EngineSetup.statusDetail`; `src/providers/ts/engines.ts`: names `typescript-language-server` and `vtsls`, detail `TS <version> (<source>)` from `pickTypeScript()`; verify in `test/providers/ts.test.ts` that `prepare()` gives `TS 6.0.3 (bundled)` (or the bundled version) on a fixture copy without `typescript`
- [x] 2.2 `src/lsp/readiness.ts`: `busySince()` per design (set at creation, `reset()`, a `begin` with no active token, `noteOpen()` when ready); verify with fake-clock cases in `test/lsp/readiness.test.ts`
- [x] 2.3 `src/lsp/server-handle.ts`: `statusInfo()` (state, ready, busySince, open docs, pid, detail); verify in `test/lsp/server-handle.test.ts` with the fake server: running and ready, then a progress begin makes it not ready
- [x] 2.4 `src/core/registry.ts`: keep the resolved handle and `lastUsedAt` (create and `release()`) on each entry; `snapshot()` with no side effects; verify in `test/core/registry.test.ts`: a starting entry, a busy entry, an idle entry with its last-use time, and that `snapshot()` does not change when the idle shutdown fires (fake clock)

## 3. The groot_status tool

- [x] 3.1 `StatusSnapshot` type and `ctx.status()` in `src/core/tool-core.ts` (registry snapshot + one `processTreeRss` call + `home` + injected `version`, default `?`); `src/cli.ts` passes `pkg.version`; verify with a fake-provider test in `test/core/tool-core.test.ts`: `status()` on a fresh core starts nothing (registry size 0), and a status call does not delay the idle shutdown
- [x] 3.2 `src/tools/format/status.ts`: pure `formatStatus(snapshot)` per design; verify with new goldens in `test/tools/format.test.ts`: `fmt-status-none`, `fmt-status-ready` (the C5 line with `~`), `fmt-status-warming`, `fmt-status-starting`, `fmt-status-busy`, `fmt-status-rss-unknown`, `fmt-status-two-roots` (sorted, 1.2 GB and 640 MB units)
- [x] 3.3 `src/tools/status.ts` (`groot_status`, no args, short description) and add it last in `allTools` in `src/tools/index.ts`; verify `bun test test/mcp/schema-budget.test.ts` passes (at most 1,800; expect about 890) and no language name is in the tool or core code
- [x] 3.4 Real-engine test (`test/tools/status.test.ts`): ToolCore with the TS provider on a single-fixture copy, `lsp_definition` once, then `groot_status`; verify one `ts` line matching `typescript-language-server · TS \d+\.\d+\.\d+ \((workspace|bundled)\) · ready · \d+(\.\d)? (MB|GB) · 1 open · idle \d+s`, and the header has the runtime name and pid
- [x] 3.5 `test/e2e.test.ts`: six tools in `tools/list`, `groot_status` last with no properties, and one `groot_status` call over stdio returns the header and the no-server line on Bun and Node; verify `bun test test/e2e.test.ts` passes

## 4. Diagnostics cap line

- [x] 4.1 `src/tools/format/diagnostics.ts`: the 50-cap lines have no hint: `+N more errors` and `+N more info and hints`; update the goldens `fmt-diag-truncated` and `diag-single-truncated` (that line only); verify `bun test test/tools` passes and the golden diffs show only that line

## 5. S5 script and docs

- [x] 5.1 `bench/procs.ts` per design (groot match with deepest-of-chain, client, cwd via `/proc` or `lsof`, server children with roots, tree RSS through `parsePs`/`treeRss`, per-root groups with `DUPLICATE`, clients with 2+ groot processes, totals, `--json` one line); verify by hand: start two groot processes on the same fixture (for example two `bun src/cli.ts` with a definition call through `bench/client.ts`), run the script, and see one root marked `DUPLICATE` and no wrapper process listed
- [x] 5.2 `docs/BENCHMARKS.md`: short "Duplicate servers (S5)" section with the run command and the `--json >> ~/groot-procs.jsonl` form; verify by reading
- [x] 5.3 `docs/project-context.md` C7: add the like-for-like sentence after "Overall ratio at least 1.8x." (text in design.md); verify the rest of C7 is unchanged (`git diff docs/project-context.md`)
- [x] 5.4 `README.md` tools table: one row for `groot_status` ("Running language servers: root, readiness, memory, open files"); verify by reading

## 6. Wrap-up

- [x] 6.1 `bun run check` passes (build, typecheck, lint, tests)
- [x] 6.2 Done-when check: status shows root, engine, TS version and source, readiness, RSS, open documents and idle time (goldens + real-engine test), and the script lists groot processes per root with RSS (5.1 output pasted into design.md "Evidence"); note that the S5 week of normal use is the user's next step, and its results go to C3
