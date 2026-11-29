## 1. Plumbing

- [x] 1.1 `ServerCaps.workspaceSymbol`; `EngineSetup.workspaceSymbolPerProject` and `workspaceSymbols`; `ServerHandle` getter and `workspaceSymbols()`; verify with the caps unit test and the fake-server tests
- [x] 1.2 `scanTree` extracted from `openDependents`; verify existing dependents tests stay green
- [x] 1.3 `src/core/workspace.ts` (anchor, warm-up, cap) and `ctx.workspaces()`; verify with fake-server tests (one file per project, cap, repeat call, non-flagged engine)
- [x] 1.4 `src/providers/ts/navto.ts`, flags on ts-ls and vtsls; verify with the fixture tests (last used file does not narrow the search)

## 2. The tool

- [x] 2.1 `src/tools/format/workspace-symbol.ts`: pure formatter; verify with goldens `fmt-wsym-*`
- [x] 2.2 `src/tools/workspace-symbol.ts` and registration; verify with fake-server tests (no capability, no files, labels and containers, ignored dirs, dedupe, limit)
- [x] 2.3 New fixture files only; goldens on both fixtures with ts-ls and tsgo (`ts-ls-*-wsym-*`, `tsgo-*-wsym-*`), including a package with no open file
- [x] 2.4 `test/e2e.test.ts`, `bench/smoke-client.mjs`, `test/mcp/guide.test.ts`: tool count and names; schema budget still passes

## 3. Guide, docs, benchmark

- [x] 3.1 `src/guide.ts` line (guide at or under 250 tokens); `bun run gen:skill`; README row
- [x] 3.2 `bench/tokens.ts` tasks 16-17 on hono, run it, update `bench/results/tokens.json` and `docs/BENCHMARKS.md`

## 4. Wrap-up

- [x] 4.1 `bun run check` passes
- [x] 4.2 Done-when check: a symbol of a monorepo package with no open file is found (ts-ls and tsgo goldens)
