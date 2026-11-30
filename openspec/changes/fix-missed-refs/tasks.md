## 1. Tests that fail before the fix

- [ ] 1.1 Add a Python fixture `test/fixtures/py-layout/` (`src/pkg/`, `tests/typing/t_typing.py`, `tests/test_use.py`, `vendor/lib.py`, `pyproject.toml` with `include = ["src", "tests/typing"]` and `exclude = ["vendor"]`); verify `bun test` still passes with the fixture unused
- [ ] 1.2 Add a unit test that the Python configuration answer has `autoSearchPaths: true` under `python.analysis` and `basedpyright.analysis`; verify it fails now
- [ ] 1.3 Add real-engine tests on `py-layout`: references list `tests/typing/t_typing.py` (cause a) and `tests/test_use.py` (cause b), and name `vendor/lib.py` as excluded; verify they fail now
- [ ] 1.4 Add a TS test that copies the monorepo fixture with a root `e2e/` (own `tsconfig.json`) and `scripts/check.mjs`, as in `bench/tokens.ts` `testLayouts`; references must list `scripts/check.mjs`; verify it fails now
- [ ] 1.5 Add unit tests for TS `projectKey` (a `tsconfig.json`-only folder is its own group); verify they fail now

## 2. Shared helpers and the hook

- [ ] 2.1 Move `parseJsonc` to a shared provider helper and add a small glob matcher (`*`, `**`, `?`, plain path = file or folder); verify unit tests for both, and the old `parseJsonc` tests pass from the new place
- [ ] 2.2 Replace `isolatedDirs` and the `isIsolated` argument of `projectKey` with one per-file hook (`isolated` / `excluded` / none), built once per step from the tree scan; verify `bun run check` (typecheck) passes
- [ ] 2.3 In `openDependents`, key isolated files as `solo:<path>`, skip excluded files from picks, and return excluded files that use the name in a new `excluded` list; verify a dependents unit test with a fake one-group provider (isolated and excluded files) and that all existing dependents tests pass unchanged
- [ ] 2.4 Add the excluded-line formatter in `src/core/notes.ts` (at most 5 lines, then `(+K more excluded by config)`, no hint) and wire it into references, rename (real and dry run) and any other tool that prints `not searched` notes; `unsearchedRefusal` ignores excluded files; verify new formatter goldens

## 3. TS provider

- [ ] 3.1 Add `tsconfig.json` and `jsconfig.json` to `projectMarkers`; verify task 1.5 tests pass
- [ ] 3.2 Move the v0.2.1 rule (unlinked test config) into the new hook unchanged; verify `ts-test-configs` and `test-coverage` tests and their goldens pass unchanged
- [ ] 3.3 Add rule 2 (no config owns the file: nearest, referenced and ancestor configs; clear cases only; no rule when the root has no TS/JS config); verify unit tests for `files: []`, own `include`, `exclude`, JS without `allowJs`, `extends` without `include`, ancestor and referenced configs, and a root with no config; verify task 1.4 passes

## 4. Python provider and engine

- [ ] 4.1 Send `autoSearchPaths: true` in the `analysis` settings; verify task 1.2 passes and the `tests/typing` part of task 1.3 passes
- [ ] 4.2 Add the root config reader (`pyrightconfig.json`, else `[tool.basedpyright]`, else `[tool.pyright]` in `pyproject.toml`; only `include` and `exclude`); verify unit tests for multi-line arrays, comments, both quote kinds, missing table and a broken file (no file marked)
- [ ] 4.3 Implement the per-file hook (outside `include` = isolated; `exclude` or dot folder = excluded); add `build`, `dist`, `.eggs` to the Python ignored folders; verify unit tests and the rest of task 1.3
- [ ] 4.4 Add Python goldens: references and rename dry run on `py-layout`, and an applied rename that edits the test files, leaves `vendor/lib.py` unchanged and names it; verify `bun test`

## 5. Benchmark and docs

- [ ] 5.1 Parse `not searched (excluded by config):` lines in `bench/completeness.ts` as `named`, with no follow-up call; verify unit tests in `test/bench/`
- [ ] 5.2 Remove every `known-miss` entry from `bench/completeness-notes.json`; run `bun bench/tokens.ts` on the pinned clones and verify it exits 0 (each file `found` or `named`, no stale notes)
- [ ] 5.3 Compare tasks 1-26 tokens with the last committed `bench/results/tokens.json`; verify each change is one of those in design.md "Expected bench changes", or explain it
- [ ] 5.4 Update `docs/BENCHMARKS.md` (table, totals, Python slice, completeness result, remove the known-miss section, one line per token change); update the README "6x" claim only if the rounded ratio changes; verify the numbers match `bench/results/tokens.json`
- [ ] 5.5 Run `bun run check`; verify typecheck, lint and tests pass, and the schema test still reports 1116 tokens
