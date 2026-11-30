## 1. Tests that fail before the fix

- [x] 1.1 Add a Python fixture `test/fixtures/py-layout/` (`src/pkg/`, `tests/typing/t_typing.py`, `tests/test_use.py`, `legacy/old.py`, `.ci/check.py`, `pyproject.toml` with `include = ["src", "tests/typing"]` and `exclude = ["legacy"]`); verify `bun test` still passes with the fixture unused
- [x] 1.2 Add a unit test that the Python configuration answer has `autoSearchPaths: true` under `python.analysis` and `basedpyright.analysis`; verify it fails now
- [x] 1.3 Add real-engine tests on `py-layout`: references list `tests/typing/t_typing.py` (cause a), and `tests/test_use.py`, `legacy/old.py` and `.ci/check.py` (cause b); verify they fail now
- [x] 1.4 Add a TS test that copies the monorepo fixture with a root `e2e/` (own `tsconfig.json`), `scripts/check.mjs` and a second root file `tools/report.ts`, as in `bench/tokens.ts` `testLayouts`; references must list all three; verify it fails now
- [x] 1.5 Add unit tests for TS `projectKey` (a `tsconfig.json`-only folder is its own group); verify they fail now

## 2. Shared helpers and the hook

- [x] 2.1 Move `parseJsonc` to a shared provider helper and add a small glob matcher (`*`, `**`, `?`, an entry matches the file or a folder above it); verify unit tests for both, and the old `parseJsonc` tests pass from the new place
- [x] 2.2 Replace `isolatedDirs` and the `isIsolated` argument of `projectKey` with one per-file hook (`fileScope`: isolated or not), built once per step from the tree scan; verify `bun run check` (typecheck) passes
- [x] 2.3 In `openDependents`, key isolated files as `solo:<path>`; verify a dependents unit test with a fake one-group provider (isolated files) and that all existing dependents tests pass
- [x] 2.4 Remove the named-only "excluded" category drafted before the user's decision (hook value, `excluded` list, `excludedNotes`, its wiring and its 3 formatter goldens); verify no tool output text changes and `bun run check` passes

## 3. TS provider

- [x] 3.1 Add `tsconfig.json` and `jsconfig.json` to `projectMarkers`; verify task 1.5 tests pass
- [x] 3.2 Move the v0.2.1 rule (unlinked test config) into the new hook unchanged; verify `ts-test-configs` and `test-coverage` tests and their goldens pass unchanged
- [x] 3.3 Add rule 2 (no config owns the file: nearest, referenced and ancestor configs; clear cases only; no rule when the root has no TS/JS config); verify unit tests for `files: []`, own `include`, `exclude`, JS without `allowJs`, `extends` without `include`, ancestor and referenced configs, and a root with no config; verify task 1.4 passes

## 4. Python provider and engine

- [x] 4.1 Send `autoSearchPaths: true` in the `analysis` settings; verify task 1.2 passes and the `tests/typing` part of task 1.3 passes
- [x] 4.2 Add the root config reader (`pyrightconfig.json`, else `[tool.basedpyright]`, else `[tool.pyright]` in `pyproject.toml`; only `include` and `exclude`); verify unit tests for multi-line arrays, comments, both quote kinds, missing table and a broken file (no file marked)
- [x] 4.3 Implement the per-file hook (outside `include`, matched by `exclude`, or under a dot folder = isolated); no change to the ignored folders; verify unit tests and the rest of task 1.3
- [x] 4.4 Add Python goldens: references and rename dry run on `py-layout`, and an applied rename that edits the test, `legacy` and `.ci` files; verify `bun test`

## 5. Benchmark and docs

- [x] 5.1 Remove every `known-miss` entry from `bench/completeness-notes.json`; run `bun bench/tokens.ts` (after `bun run build`) on the pinned clones and verify it exits 0 (each file `found` or `named`, no stale notes)
- [x] 5.2 Compare tasks 1-26 tokens with the last committed `bench/results/tokens.json`; verify each change is one of those in design.md "Expected bench changes", or find and explain the cause
- [x] 5.3 Update `docs/BENCHMARKS.md` (table, totals, Python slice, completeness result, remove the known-miss section, one line per token change, the two known limits from design.md); update the README "6x" claim only if the rounded ratio changes; verify the numbers match `bench/results/tokens.json`
- [x] 5.4 Mark D3 item 2 `fix-missed-refs` as done in `docs/project-context.md`, in the style of the other done items
- [x] 5.5 Run `bun run check`; verify typecheck, lint and tests pass, and the schema test still reports 1116 tokens
