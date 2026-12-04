## 1. Reproduce

- [x] 1.1 Generated monorepos (no root config): shape (a) two declarations, shape (b) one declaration with an importer through a relative path, a workspace link and a `paths` alias; also with a root config with references and one without; 0.6.0 compared through `groot-mcp@0.6.0`
- [x] 1.2 Bench task 29: run on ts-ls and tsgo, with and without the declaration

## 2. Fix

- [x] 2.1 Engine flag `workspaceSymbolQueryProjects`, set by tsgo
- [x] 2.2 Warm-up: open the first file that holds the query in each unloaded project, bounded as the per-project warm-up; fake-server tests (they fail on the old code)
- [x] 2.3 Real tsgo shell test on a generated monorepo with no root config (fails on the old code: it renamed and wrote)

## 3. Verify and record

- [x] 3.1 `bun run verify` green, no golden changed
- [x] 3.2 Completeness note for task 29; full `bun bench/tokens.ts` run; README and BENCHMARKS numbers from its output

## 4. Review fixes

- [x] 4.1 Warm-up: an isolated file is never the project's pick and does not count as its open file; fake-server test and the real tsgo shell test (composite package with `scripts/`) fail on the old code
- [x] 4.2 Shell: honest refusal for a rename with more importing packages than one run loads (tool data `RenameUnsearched`); real tsgo shell test, nothing written
- [x] 4.3 From the code review: a file too large to read counts as a holder (fake-server test fails on the old code); the fallback file of a query engine cuts nothing when it fails; the BENCHMARKS like-for-like numbers from the fresh run
