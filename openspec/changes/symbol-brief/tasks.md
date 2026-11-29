## 1. LSP plumbing and shared search

- [x] 1.1 `ServerCaps.callHierarchy`, client capability, fake-server scenario; verify with the caps unit test
- [x] 1.2 `src/tools/ref-search.ts`: move the references search out of `references.ts`; verify existing references tests and goldens stay green

## 2. The tool

- [x] 2.1 `src/tools/format/brief.ts`: pure formatter; verify with goldens `fmt-brief-*` (callers, fewer than 5, plus-more, uses fallback, no refs, no kind, more definitions, none)
- [x] 2.2 `src/tools/symbol-brief.ts` and registration; export outline's mapper; verify with fake-server tests (with and without call hierarchy, hover failure)
- [x] 2.3 Goldens on the fixtures with ts-ls and tsgo (`single-brief-*`, `mono-brief-*`, `tsgo-*-brief-*`), including cross-package callers, an interface (uses fallback) and a call from an import line
- [x] 2.4 `test/e2e.test.ts`, `bench/smoke-client.mjs`, `test/mcp/guide.test.ts`: tool count and names; schema budget still passes

## 3. Guide, docs, benchmark

- [x] 3.1 `src/guide.ts` line (guide at or under 250 tokens); `bun run gen:skill`; README row
- [x] 3.2 `bench/tokens.ts` tasks on hono, run it, update `bench/results/tokens.json` and `docs/BENCHMARKS.md`

## 4. Wrap-up

- [x] 4.1 `bun run check` passes
- [x] 4.2 Done-when check: goldens pass and the benchmark task beats definition + hover + references

## 5. Review fixes

- [x] 5.1 Declaration opened in the call's server without a second readiness wait; call-site hover for a declaration outside the root; kind only for the symbol's own name; `(top level)` only for file-named modules; a non-file caller URI does not drop the list; `uses` skip import lines (`importLine` provider hook) and resync stale files; shorter descriptions (schema 1200 to 1160 tokens)
