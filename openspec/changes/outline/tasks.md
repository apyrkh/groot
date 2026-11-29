## 1. LSP plumbing

- [x] 1.1 `src/lsp/caps.ts`: `documentSymbol`; `src/lsp/server-handle.ts`: client capability `hierarchicalDocumentSymbolSupport`; verify with the real-engine goldens (ts-ls returns a tree, in source order after sorting)
- [x] 1.2 `src/providers/types.ts`: optional `outlineLabel`; `src/providers/ts/outline.ts` and `index.ts`: the TS labels; verify with unit tests in `test/tools/outline.test.ts` (type alias, enum, class, generator, namespace, const/let, function-valued constants, enum member on the enum line, import binding)

## 2. The outline tool

- [x] 2.1 `src/tools/format/outline.ts`: pure `formatOutline` (header, indent, `+N nested`, 300-line cap, notes); verify with goldens `fmt-outline-shape`, `fmt-outline-depth`, `fmt-outline-cap`
- [x] 2.2 `src/tools/outline.ts` (`outline`, args `file` and `depth`): tree from `documentSymbol`, labels, locals left out, sort by line, flat answer, missing capability; add it before `groot_status` in `src/tools/index.ts`; verify with the fake-server tests (tree, flat, empty, no capability)
- [x] 2.3 Goldens on both fixtures with ts-ls (`single-outline-*`, `mono-outline-*`), a richer file at depth 1, 2 and 3 (`single-outline-shapes*`), and one-line errors; verify `bun test test/tools/outline.test.ts`
- [x] 2.4 TS 7 fixture with tsgo: `tsgo-single-outline-shapes` golden, same top-level labels as ts-ls, no import bindings; verify `bun test test/tools/tsgo.test.ts`
- [x] 2.5 `test/e2e.test.ts`: seven tools, `outline` before `groot_status`; the schema budget test still passes (980 tokens of 1,800)

## 3. Guide and docs

- [x] 3.1 `src/guide.ts`: the `outline` line (guide at or under 250 tokens); `bun run gen:skill` updates `skills/groot/SKILL.md`; verify the guide budget test and the generated-file check
- [x] 3.2 `README.md`: a row for `outline` in the tools table

## 4. Benchmark

- [x] 4.1 `bench/tokens.ts`: tasks 12 and 13 (`outline` vs a numbered Read of the whole file, on `hono-base.ts` and `context.ts`); run `bun run build && bun bench/tokens.ts`; both beat the baseline (19.43x and 11.77x)
- [x] 4.2 `docs/BENCHMARKS.md` and `bench/results/tokens.json`: rows, totals (with and without the new tasks), schema size 980, method line and caveat

## 5. Wrap-up

- [x] 5.1 `bun run check` passes
- [x] 5.2 Done-when check: golden tests pass on both fixtures; the benchmark task beats a Read of the whole file
