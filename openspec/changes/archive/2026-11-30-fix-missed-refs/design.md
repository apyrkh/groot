## Context

See proposal.md (Why). Current state:

- `openDependents` (`src/core/dependents.ts`) walks the root once (`scanTree`), groups candidate files by `provider.projectKey`, opens one file per group with no open document (cap 12, open-file limit 50 minus 2), and returns `unsearched` files. `src/core/notes.ts` turns them into `not searched:` lines and the rename refusal. This is the v0.2.1 `test-project-coverage` design (#20).
- Isolation today is TS only: `isolatedDirs` returns package folders with an unlinked test config, and `projectKey(rel, isProjectDir, isIsolated)` gives each spec file there its own key. The core finds such "solo" files by comparing keys with and without `isIsolated`.
- TS `projectMarkers` is `["package.json"]`. The monorepo fixture root has `tsconfig.json` with `files: []` and `references` to the packages.
- Python `projectKey` returns `""` for every file: one group. The target file is open, so the step never opens anything on Python today.
- Python engine settings: `analysis = { diagnosticMode, typeCheckingMode }`, sent as `python.analysis` and `<id>.analysis`. Checked in basedpyright 1.40.2 (`node_modules/basedpyright/dist/pyright-langserver.js`): when the `python.analysis` section exists, it sets `autoSearchPaths = !!section.autoSearchPaths`; with no section it uses `true`. The same code reads `useLibraryCodeForTypes` only when it is defined, so only `autoSearchPaths` is hit.
- Also checked there: references and call hierarchy search a file when `isUserCode(file) || file.isOpenByClient`. So a file outside `include` is searched while it is open. This is the same model as a TS inferred project, and it is why opening works.
- Also checked there: basedpyright always adds its default excludes (`**/node_modules`, `**/__pycache__`, `**/.*`, `**/__editable__.*`) to the user's `exclude` (`useDefaultExcludes` is on by default). So a file under a dot folder is not loaded either.
- User decisions (2026-11-30, through the main session): the minimal version. Files the server does not load are opened (bounded like #20), whether a config's `include` leaves them out or its `exclude` matches them, for TS and Python alike. No "named only" category, no hardcoded folder names beyond the providers' existing ignored folders, no git file listing or `.gitattributes` reading, and no change to the walk. Diagnostics keep following the config. Fix `autoSearchPaths`. All language logic stays in the providers and engines.
- Evidence counts on the pinned click clone: `Context` is used in 14 files under `tests/` (12 outside `include`, 2 in `tests/typing`); `ClickException` in 4 test files, all outside `include`. 12 is exactly the cap.

## Goals / Non-Goals

**Goals:**
- Remove all 20 `known-miss` entries: each file `found` or `named`.
- One isolation design for both providers: the same cap, open-file limit, notes and refusal.
- A test per cause that fails before the fix.

**Non-Goals:**
- No new tool or argument, no schema change, and no new output text.
- No general "mentions but no result" net (rejected in v0.2.1: all false alarms on hono).
- No scan cache. The `server-budget` item (D3 item 5) adds a scan cache per server.
- No change to how the workspace warm-up or `symbol_brief` pick files beyond the new TS group key.
- No full tsconfig or pyright config semantics (no inherited `include` through `extends`, no `executionEnvironments`).
- No change to the tree walk or to the providers' ignored folders; no `.gitignore` or `.gitattributes` reading.

## Decisions

### 1. Python: open the files the server does not load (bounded)

A Python file is **isolated** when the server root's pyright config leaves it out of the program: `include` is set and no entry matches the file, an `exclude` entry matches it, or it lies under a folder whose name starts with a dot. The dependents step opens each isolated file that uses the name, up to the cap and the open-file limit; the rest are named as `not searched` with the repeat-call hint, and a real rename refuses (the #20 rule). Diagnostics do not change: `lsp_diagnostics` reports only the files it is asked for.

Why:
- `include` and `exclude` are the type-check scope, not the usage scope (user decision). Tests are the common case: if groot only named them, the #20 rule would make every real rename of a symbol used in tests refuse forever, and a rename that skips them breaks the test suite.
- TS and Python treat `include` and `exclude` alike (user decision): a file the server does not load is opened, bounded.
- Opening a file does not change the user's config. The server checks only that file while it is open.
- The cost is bounded by the same rules as TS: only files that use the name as a word are opened, at most 12 per call.

Alternatives (rejected by the user):
- **Name `exclude` files only, never open them**, as vendored code. Rejected: a second category for a rare case; the rename answer lists every changed file, so an edit in vendored code is visible.
- **Decide "own code" by folder names** (`vendor`, `third_party`, `build`, ...) or by `git ls-files` and `linguist-vendored` attributes. Rejected as overengineered for this item.
- **Send `include` overrides to the server.** It would type-check every test file on start, and it changes the user's settings.

### 2. How the Python provider finds candidates: the same dependents step

There is no new scan. The existing `scanTree` walk already lists every `.py`/`.pyi` file, with the provider's ignored folders unchanged. The provider adds one read of the root config per step (`pyrightconfig.json` or `pyproject.toml`) and a path test per file. Isolated files are read with the existing whole-word prefilter (64 in parallel, files over 1 MB skipped) and opened when they use the name. Files in the program stay in group `""` as today.

Cost: one read per isolated file per references or rename call. On click that is about 50 files. On a large repo with a narrow `include` it can be thousands of small reads (the TS isolated files cost the same today); the scan cache of `server-budget` will remove the repeat cost.

Config reading: `pyrightconfig.json` is JSON with comments, read with the existing `parseJsonc` (moved out of the TS provider to a shared provider helper). For `pyproject.toml`, a small reader walks the TOML and keeps the `include` and `exclude` string arrays of `[tool.basedpyright]`, else `[tool.pyright]` (multi-line arrays, comments, both quote kinds, dotted keys). No TOML dependency: `Bun.TOML` is a runtime API and Node has none. Anything it cannot read counts as "no config", which is today's behavior.

### 3. TS group key and config-less files

- **Key:** the nearest folder with `package.json`, `tsconfig.json` or `jsconfig.json` (all three in `projectMarkers`), plus the spec/build split as today. tsserver picks a project by the nearest config, so this matches it. `package.json` stays: removing it would merge packages that have no config into a parent group, and splitting too much costs at most one extra open.
- **Config-less files:** a second isolation rule. A file is isolated when no config owns it (rule 2 in the ts-provider spec): not its nearest config, and not a referenced config whose folder holds the file. Ancestor configs do not count (changed after review): even when TypeScript 5.6 and later put the file in an ancestor's project, opening another file of the file's group loads only the nearest project, so the file is missed unless it is opened itself. Ownership is decided only in clear cases: `files` without `include`/`extends`, an own `include` that misses the file, an `exclude` that matches it, JS without `allowJs`/`checkJs` in a config with no `extends`. Every unclear case counts as owned, so a wrong guess never turns a whole package into hundreds of isolated files.
- **No config in the whole root:** nothing is isolated (today's behavior). A plain JS repo with no `jsconfig.json` would otherwise isolate every file. That is outside the target (§1: medium and large TS repos).
- The v0.2.1 rule (unlinked test config) stays as rule 1, unchanged, so its goldens and tests stay.

For the bench layout: `e2e/` becomes its own group (its `tsconfig.json` includes `.`). `scripts/check.mjs` is owned by no config (the root `tsconfig.json` has `files: []`, its references hold only `packages/*`), so it is isolated and opened.

### 4. One hook: a per-file isolation test

`isolatedDirs` (a set of folders) and the `isIsolated` argument of `projectKey` are replaced by one optional provider hook, `fileScope`, that returns a per-file test, built once per step from the tree scan (folder listings and project dirs). The test answers `isolated` or nothing. The core gives an isolated file the key `solo:<path>` and asks `projectKey(rel, isProjectDir)` for all other files. The "groups first, then isolated files" order, the open-file limit, `keep`, `unsearched` and `tooMany` stay as they are, and so do `notes.ts` and the tools. The core does not know why a file is isolated, so no language detail moves into core.

Why: Python isolation is per file (an `include` glob), not per folder plus spec name. A folder set cannot express `tests/*.py` out but `tests/typing/` in. A per-file test covers both providers with less code than today's key comparison.

Glob matching (`*`, `**`, `?`; an entry matches the file or a folder above it, so a plain path matches the file or every file under the folder) is one small shared helper used by both providers. It is path logic, not a language detail.

### 5. Output, goldens and schemas

- No new output text. The answers list more places, and the existing `not searched` note and rename refusal cover the files cut by the cap.
- No tool schema change: the schema stays 1116 tokens. The agent guide does not change.
- Goldens of the existing fixtures should not change: the Python fixture's `include` covers every file and it has no `src/`; the monorepo packages have `package.json` and `tsconfig.json` in the same folder; `sep-tests` keeps rule 1. If a golden changes, the PR explains it.
- New goldens: references and a rename dry run on the new Python fixture.

### 6. Tests that fail before the fix

- Python (a): a unit test that the configuration answer has `autoSearchPaths: true` under `python.analysis` and `basedpyright.analysis`; a real-engine test on a new fixture (`src/` layout, `include = ["src", "tests/typing"]`) where references list the `tests/typing` file.
- Python (b): unit tests for the c### 6. Tests that fail before the fix

- Python (a): a unit test that the configuration answer has `autoSearchPaths: true` under `python.analysis` and `basedpyright.analysis`; a real-engine test on a new fixture (`src/` layout, `include = ["src", "tests/typing"]`) where references list the `tests/typing` file.
- Python (b): unit tests for the config reader and the per-file test (include, exclude, dot folders, globs, `pyrightconfig.json` over `pyproject.toml`, broken config); a real-engine test where references and a rename list a `tests/test_*.py` file outside `include`, a file matched by `exclude` and a file under a dot folder.
- TS: unit tests for `projectKey` (a `tsconfig.json`-only folder is its own group) and for rule 2 (`files: []`, own `include`, `exclude`, `allowJs`, ancestor and referenced configs, no config in the root); a fixture test that copies the monorepo fixture with `e2e/`, `scripts/check.mjs` and a second root file, and checks that references list them all.
- Core: a dependents unit test with a fake one-group provider that isolates some files.

## Decisions of the user (2026-11-30)

- Minimal scope: `autoSearchPaths`, the TS group key, TS rule 2, and Python isolated files on the #20 mechanism. No named-only category, no git listing, no `.gitattributes`, no change to the walk.
- No hardcoded folder names beyond the providers' existing ignored folders.
- TS and Python treat `include` and `exclude` alike: a file the server does not load is opened, bounded.
- Plain JS repos with no `tsconfig.json` or `jsconfig.json` keep today's behavior (known limit, see below).

## Decisions without the user

- Dot folders count as not loaded, also with no config (basedpyright always adds `**/.*` to the excludes, checked in 1.40.2; pyright adds it when no `exclude` is set); the scan still skips the provider's ignored folders (venvs, `node_modules`, `site-packages`, caches), as today.
- Only the server root's pyright config is read. With basedpyright, `[tool.basedpyright]` wins over `[tool.pyright]`; with the `pyright` engine only `[tool.pyright]` is read. The core passes the engine id to the hook for this (after review). An empty `include` means the whole root, as in the servers.
- Config paths match without case on macOS and Windows, as the servers do there (after review).
- No TOML dependency: a small reader that keeps the values of the `tool.*` tables.
- TS key adds `tsconfig.json` and `jsconfig.json` and keeps `package.json`.
- TS config-less rule decides only clear cases; unclear means owned. A root with no TS/JS config at all keeps today's behavior.
- `isolatedDirs` becomes the per-file `fileScope` hook; the v0.2.1 TS rule is kept as is inside it.
- `parseJsonc` moves from `src/providers/ts/` to a shared provider helper, used by both providers.
- A config entry matches a path when it matches the path or a folder above it, also for globs (pyright's rule), except in a tsconfig `include`, where a last part with a wildcard names files only (`src/*`), as in TypeScript (after review).

## Known limits

- **Plain JS repos with no `tsconfig.json` or `jsconfig.json`:** nothing is isolated, so references may still miss a file there with no note (today's behavior). Outside the target (§1: medium and large TS repos); answering this later only adds a rule to the TS provider.
- **Committed vendored code that uses the same name:** it is not detected. If the server finds a use there, a rename edits it, and the rename answer lists every changed file, so the edit is visible.

## Expected bench changes

Measured after the fix on the pinned clones; these are estimates to check against.

- Task 20 (click, `ClickException`): +4 files, about +6 refs. Tokens go up from 181 (about +60-90).
- Task 21 (click, `Context`): +14 files, about +55 refs, so about 2 more pages. Tokens up from 995 (about +300-450), requests 5 to about 7.
- Task 24 (`symbol_brief` of `ClickException`): the count line changes, and maybe the `uses:` list. A few tokens.
- Task 16 (hono, `lsp_workspace_symbol`): hono has 6 scanned folders with a `tsconfig.json` and no `package.json` (`runtime-tests/*`, `perf-measures/type-check/scripts`, `benchmarks/jsx/src/react-jsx`; `build/` is skipped), so the project count in `(searched X of Y projects ...)` goes from 23 to about 29. Same tokens or ±1.
- Tasks 27 and 28: + `scripts/check.mjs` (2 refs, 2 edits). About +10 tokens each.
- All other tasks of 1-26: no change expected (hono and the TS fixtures have no file outside a config that uses a task's name; the Python fixture is fully included). Tasks 29-30 (tse): fixture folders with their own `tsconfig.json` become groups; none uses the task names, so no change is expected.
- No new isolated Python file beyond the tests: click has no `exclude` and no `.py` file in a dot folder.
- Baselines: no change. Schema: no change.

The C7 headline numbers in `docs/BENCHMARKS.md` (tasks 1-26, Python slice) change with tasks 20, 21 and 24. Each change gets one line of reason there.

## Risks / Trade-offs

- [Large Python repo with a narrow `include` and a common name] → many `not searched` lines and real rename refusals. Mitigation: the same text-search hint and refusal as TS; the user can widen `include`. A complete answer or a clear "not complete" is the contract.
- [An `exclude` folder holds vendored code that uses the symbol] → it is opened and a rename may edit it. Mitigation: the rename answer lists every changed file; see Known limits.
- [A gitignored Python folder that the provider does not skip (for example `build/`)] → its files can be opened when they use the name. Mitigation: only files that use the name; bounded by the cap; the scan cache of `server-budget` may add ignore rules.
- [Read cost of isolated files on every call] → bounded by the 50 000-file walk and the 1 MB file limit, as today; `server-budget` adds the scan cache.
- [Over-splitting TS groups (for example tse test fixture folders with their own `tsconfig.json`)] → only folders whose files use the name are opened by the dependents step; the workspace warm-up may load a few more small projects (cap 16 per call).
- [Wrong ownership guess in TS rule 2] → unclear cases count as owned, so the worst case is today's behavior; a false "isolated" costs one open.
- [A file owned only by an ancestor config] → it is isolated and opened itself (one extra open), on any TypeScript version.
- [Opened Python test files show their own diagnostics] → only when `lsp_diagnostics` asks for them; no change to other answers.

## Open Questions

None. The two questions of the proposal (plain JS repos, and TS against Python `exclude`) were decided by the user on 2026-11-30 (see "Decisions of the user"). No locked decision (§1) changes in this item.
