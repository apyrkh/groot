## 1. References: auto snippets

- [x] 1.1 `src/tools/references.ts`: remove the `snippets` default, set the new description, add `AUTO_SNIPPETS_MAX = 10`, decide `on` and `snippetsHint` from the total count (not the page); verify with `bun test test/tools/read-tools.test.ts` (goldens updated in 1.3)
- [x] 1.2 `src/tools/format/references.ts`: compact form (`<path>  <pos> <pos>`) when snippets are off, and the hint joined to the paging line or on its own line; verify with new formatter goldens `fmt-refs-auto-page`, `fmt-refs-auto-all` (plus a short last page of a large result: compact) and the new `fmt-refs-nosnip` in `test/tools/format.test.ts`
- [x] 1.3 Update the real-engine reference goldens (`single-references*`, `mono-references*`) only where the shape changed; verify each diff by hand, then `bun test test/tools/read-tools.test.ts` passes
- [x] 1.4 `test/e2e.test.ts`: assert that `snippets` has type boolean and no `default`; verify `bun test test/e2e.test.ts` passes

## 2. Diagnostics: order and caps

- [x] 2.1 `src/tools/format/diagnostics.ts`: report sections first (with diagnostics, failed, stale clean), then the `clean:` line (names up to 5, else `N files`), then notes; verify with the new `fmt-diag-default` and a new `fmt-diag-clean-many` (7 clean files) golden
- [x] 2.2 Same file: errors first up to 50, at most 10 warnings, info and hints after, 50 in total; `+N more warning(s)` with no hint, and the cap line for the rest; verify with new goldens `fmt-diag-warnings` (2 errors, 148 warnings → `+138 more warnings`) and a `severity: all` case, and that `fmt-diag-truncated` still passes
- [x] 2.3 Formatter unit tests: one clean file gives `clean: a.ts`; a stale clean file keeps its own section; `severity: error` with warnings gives no warnings line; verify `bun test test/tools/format.test.ts`
- [x] 2.4 `test/tools/diagnostics.test.ts`: update `diag-single-several` and the clean-only goldens; add `diag-single-clean-many` (6 extra clean files written into the fixture copy, 8 files asked); verify `bun test test/tools/diagnostics.test.ts` passes and the diffs match the spec

## 3. Descriptions and schema budget

- [x] 3.1 Shorter tool and arg descriptions in `src/tools/*.ts` and `positionArgs` in `src/core/args.ts` (draft texts in design.md; the `snippets` text says "in total"); verify `bun test` passes
- [x] 3.2 Move the `tools/list` mapping into an exported `toolList(tools)` in `src/mcp/server.ts` and use it in the handler; verify `bun test test/mcp` passes
- [x] 3.3 Add `test/mcp/schema-budget.test.ts`: count `JSON.stringify(toolList(allTools))` with `gpt-tokenizer` and fail above 1,800; verify it passes and prints nothing to stdout, and that the five tools are at most 850 tokens

## 4. Benchmark

- [x] 4.1 `bench/tokens.ts`: write `schemaBudget: 1800` to the JSON, print `tool schema: N / 1800 tokens`, exit 1 when over; verify with `bun run build && bun bench/tokens.ts`
- [x] 4.2 Add a new noisier small-fixture diagnostics task to `bench/tokens.ts` (many old warnings or hints, more than 5 clean files; baseline counted as for task 4); verify it reaches at least 1.0x
- [x] 4.3 Run the benchmark with the pinned hono clone; commit `bench/results/tokens.json`; verify task 8 (hono `HTTPException`) is below 1547 tokens and the run is the same twice

## 5. Docs and wrap-up

- [x] 5.1 `docs/BENCHMARKS.md`: new table, totals and schema size; caveats for auto snippets (compact refs give positions, `rg` gives lines; auto uses the total count) and why task 4 stays below 1.0x; verify the numbers match `bench/results/tokens.json`
- [x] 5.2 `README.md`: update the overall ratio if it changed and the snippets tip (auto, and `snippets: true` for source lines); verify by reading the README
- [x] 5.3 `bun run check` passes (typecheck, lint, tests)
- [x] 5.4 Done-when check: goldens lock the new shapes (more than 5 clean files, more than 10 warnings), hono task 8 below v0.1, and task 4 no worse than v0.1 (0.54x) with the reason in BENCHMARKS.md, and the new noisy diagnostics task at least 1.0x; record the evidence in design.md
