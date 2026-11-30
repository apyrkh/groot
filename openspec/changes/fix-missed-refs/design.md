## Context

See proposal.md (Why). Current state:

- `openDependents` (`src/core/dependents.ts`) walks the root once (`scanTree`), groups candidate files by `provider.projectKey`, opens one file per group with no open document (cap 12, open-file limit 50 minus 2), and returns `unsearched` files. `src/core/notes.ts` turns them into `not searched:` lines and the rename refusal. This is the v0.2.1 `test-project-coverage` design (#20).
- Isolation today is TS only: `isolatedDirs` returns package folders with an unlinked test config, and `projectKey(rel, isProjectDir, isIsolated)` gives each spec file there its own key. The core finds such "solo" files by comparing keys with and without `isIsolated`.
- TS `projectMarkers` is `["package.json"]`. The monorepo fixture root has `tsconfig.json` with `files: []` and `references` to the packages.
- Python `projectKey` returns `""` for every file: one group. The target file is open, so the step never opens anything on Python today.
- Python engine settings: `analysis = { diagnosticMode, typeCheckingMode }`, sent as `python.analysis` and `<id>.analysis`. Checked in basedpyright 1.40.2 (`node_modules/basedpyright/dist/pyright-langserver.js`): when the `python.analysis` section exists, it sets `autoSearchPaths = !!section.autoSearchPaths`; with no section it uses `true`. The same code reads `useLibraryCodeForTypes` only when it is defined, so only `autoSearchPaths` is hit.
- Also checked there: references and call hierarchy search a file when `isUserCode(file) || file.isOpenByClient`. So a file outside `include` is searched while it is open. This is the same model as a TS inferred project, and it is why opening works.
- Direction from the main session (after a talk with the user, 2026-11-30): search outside `include` (bounded like #20), never open `exclude` files but name them, keep diagnostics as they are, fix `autoSearchPaths`, keep all language logic in the Python provider and engine. The user approved building this item once the proposal is ready.
- Evidence counts on the pinned click clone: `Context` is used in 14 files under `tests/` (12 outside `include`, 2 in `tests/typing`); `ClickException` in 4 test files, all outside `include`. 12 is exactly the cap.

## Goals / Non-Goals

**Goals:**
- Remove all 20 `known-miss` entries: each file `found` or `named`.
- One isolation design for both providers: the same cap, open-file limit, notes and refusal.
- A test per cause that fails before the fix.

**Non-Goals:**
- No new tool or argument, and no schema change. The only new text is the excluded-by-config line (Decision 1).
- No general "mentions but no result" net (rejected in v0.2.1: all false alarms on hono).
- No scan cache. The `server-budget` item (D3 item 5) adds a scan cache per server.
- No change to how the workspace warm-up or `symbol_brief` pick files beyond the new TS group key.
- No full tsconfig or pyright config semantics (no inherited `include` through `extends`, no `executionEnvironments`).

## Decisions

### 1. Python: open files outside `include` (bounded); name `exclude` files, never open them

This follows the direction from the main session after a talk with the user.

- **Outside `include` (isolated).** The dependents step opens each one that uses the name, up to the cap and the open-file limit; the rest are named as `not searched` with the repeat-call hint, and a real rename refuses (the #20 rule).
- **Matched by `exclude`, or under a dot folder (pyright default exclude): excluded.** Never opened. When one uses the name, the answer ends with `not searched (excluded by config): <file> — N mentions` (at most 5, then `(+K more excluded by config)`), with no repeat hint. A real rename does not refuse because of them and does not edit them.
- **Diagnostics:** no change. `lsp_diagnostics` reports only the files it is asked for; files opened by this step never show up in other answers.

Why:
- `include` is the type-check scope, not the usage scope. Tests are the common case. If groot only named them, the #20 rule would make every real rename of a symbol used in tests refuse forever; a rename that skips them breaks the test suite.
- `exclude` usually holds vendored or generated code that must not be renamed. Naming it keeps the answer honest without editing it.
- Opening a file does not change the user's config. The server checks only that file while it is open.
- The cost is bounded by the same rules as TS: only files that use the name as a word are opened, at most 12 per call.

Alternatives:
- **Only name files outside `include`.** Click's `Context` would always print a note and a real rename would always refuse, although one call loads all 12 files. Rejected.
- **Treat `exclude` like `include` (open it).** Would rename vendored code. Rejected (user direction).
- **Send `include` overrides to the server.** It would type-check every test file on start, and it changes the user's settings. Rejected.

Not done: reading `.gitignore`. The scan (`scanTree`, core) has no gitignore support for any provider; adding it changes the walk for TS too. The Python scan instead skips `build`, `dist` and `.eggs` (added to the provider's ignored folders, next to the venvs, `site-packages`, `node_modules` and caches it already skips), which covers the usual ignored Python folders. Full gitignore support fits the scan cache of `server-budget`.

### 2. How the Python provider finds candidates: the same dependents step

There is no new scan. The existing `scanTree` walk already lists every `.py`/`.pyi` file. The provider adds one read of the root config per step (`pyrightconfig.json` or `pyproject.toml`) and a path test per file. Isolated and excluded files are read with the existing whole-word prefilter (64 in parallel, files over 1 MB skipped); isolated ones that use the name are opened, excluded ones are only counted. Files inside the program stay in group `""` as today.

Cost: one read per isolated file per references or rename call. On click that is about 50 files. On a large repo with a narrow `include` it can be thousands of small reads (the TS isolated files cost the same today); the scan cache of `server-budget` will remove the repeat cost.

Config reading: `pyrightconfig.json` is JSON with comments, read with the existing `parseJsonc` (moved out of the TS provider to a shared provider helper). For `pyproject.toml`, a small reader that finds the `[tool.basedpyright]` or `[tool.pyright]` table and reads the `include` and `exclude` string arrays (multi-line arrays, comments, both quote kinds). No TOML dependency: `Bun.TOML` is a runtime API and Node has none. Anything it cannot read counts as "no config", which is today's behavior.

### 3. TS group key and config-less files

- **Key:** the nearest folder with `package.json`, `tsconfig.json` or `jsconfig.json` (all three in `projectMarkers`), plus the spec/build split as today. tsserver picks a project by the nearest config, so this matches it. `package.json` stays: removing it would merge packages that have no config into a parent group, and splitting too much costs at most one extra open.
- **Config-less files:** a second isolation rule. A file is isolated when no config owns it (rule 2 in the ts-provider spec): not its nearest config, not a referenced config whose folder holds the file, not an ancestor config (TypeScript 5.6 and later search ancestors). Ownership is decided only in clear cases: `files` without `include`/`extends`, an own `include` that misses the file, an `exclude` that matches it, JS without `allowJs`/`checkJs` in a config with no `extends`. Every unclear case counts as owned, so a wrong guess never turns a whole package into hundreds of isolated files.
- **No config in the whole root:** nothing is isolated (today's behavior). A plain JS repo with no `jsconfig.json` would otherwise isolate every file. That is outside the target (§1: medium and large TS repos).
- The v0.2.1 rule (unlinked test config) stays as rule 1, unchanged, so its goldens and tests stay.

For the bench layout: `e2e/` becomes its own group (its `tsconfig.json` includes `.`). `scripts/check.mjs` is owned by no config (the root `tsconfig.json` has `files: []`, its references hold only `packages/*`), so it is isolated and opened.

### 4. One hook: a per-file isolation test

`isolatedDirs` (a set of folders) and the `isIsolated` argument of `projectKey` are replaced by one optional provider hook that returns a per-file test, built once per step from the tree scan (folder listings and project dirs). The test answers `isolated`, `excluded` or nothing. The core gives an isolated file the key `solo:<path>`, leaves excluded files out of the picks and returns those that use the name as a new `excluded` list in `DependentsResult`, and asks `projectKey(rel, isProjectDir)` for all other files. The "groups first, then isolated files" order, the open-file limit, `keep`, `unsearched` and `tooMany` stay as they are. `notes.ts` gets one formatter for the excluded lines; `unsearchedRefusal` ignores them. The core does not know why a file is isolated or excluded, so no language detail moves into core. Only the Python provider returns `excluded` in this item.

Why: Python isolation is per file (an `include` glob), not per folder plus spec name. A folder set cannot express `tests/*.py` out but `tests/typing/` in. A per-file test covers both providers with less code than today's key comparison.

Glob matching (`*`, `**`, `?`, a plain path matches the file or every file under the folder) is one small shared helper used by both providers. It is path logic, not a language detail.

### 5. Output, goldens and schemas

- One new line form: `not searched (excluded by config): <file> — N mentions` and `(+K more excluded by config)`. It keeps the `not searched` start so agents read it like the v0.2.1 note. New formatter goldens lock it (references, rename dry run, applied rename). `bench/completeness.ts` parses it as `named` and does not follow it.
- Otherwise the answers list more places, and the existing `not searched` note and rename refusal cover the cut files.
- No tool schema change: the schema stays 1116 tokens. The agent guide does not mention the note today and does not change.
- Goldens of the existing fixtures should not change: the Python fixture's `include` covers every file and it has no `src/`; the monorepo packages have `package.json` and `tsconfig.json` in the same folder; `sep-tests` keeps rule 1. If a golden changes, the PR explains it.
- New goldens: references and a rename dry run on the two new fixtures.

### 6. Tests that fail before the fix

- Python (a): a unit test that the configuration answer has `autoSearchPaths: true` under `python.analysis` and `basedpyright.analysis`; a real-engine test on a new fixture (`src/` layout, `include = ["src", "tests/typing"]`) where references list the `tests/typing` file.
- Python (b): unit tests for the config reader and the per-file test (include, exclude, dot folders, globs, `pyrightconfig.json` over `pyproject.toml`, broken config); a real-engine test where references and a rename list a `tests/test_*.py` file outside `include`, and name an excluded `vendor/` file without opening or editing it.
- TS: unit tests for `projectKey` (a `tsconfig.json`-only folder is its own group) and for rule 2 (`files: []`, own `include`, `exclude`, `allowJs`, ancestor and referenced configs, no config in the root); a fixture test that copies the monorepo fixture with `e2e/` and `scripts/check.mjs` and checks that references list `scripts/check.mjs`.
- Core: a dependents unit test with a fake one-group provider that isolates some files and excludes others.

## Decisions without the user

- Python files outside `include` are opened (bounded) and named past the cap; `exclude` files are only named and never block a rename (Decision 1, from the user's direction).
- Dot folders count as excluded (pyright's default `**/.*`); venvs, `node_modules`, `__pycache__` and `site-packages` stay skipped by the scan and are not named, as today.
- No `.gitignore` reading; `build`, `dist`, `.eggs` join the Python ignored folders instead (Decision 1, "Not done").
- The excluded line keeps the `not searched` start and adds `(excluded by config)`; at most 5 lines, then a count.
- TS `exclude` stays "isolated" (opened), unlike Python: in a `tsconfig.json`, `exclude` mostly removes tests from the build config (the v0.2.1 `__tests__` layout of tasks 27-28 depends on it), not vendored code.
- Only the server root's pyright config is read. `[tool.basedpyright]` wins over `[tool.pyright]`, as in basedpyright. With the `pyright` engine this can read the wrong table when both exist; the result is only extra opens or a missed isolation, as today.
- No TOML dependency: a small reader for two string arrays.
- TS key adds `tsconfig.json` and `jsconfig.json` and keeps `package.json`.
- TS config-less rule decides only clear cases; unclear means owned. A root with no TS/JS config at all keeps today's behavior.
- `isolatedDirs` becomes a per-file hook; the v0.2.1 TS rule is kept as is inside it.
- `parseJsonc` moves from `src/providers/ts/` to a shared provider helper, used by both providers.

## Expected bench changes

Measured after the fix on the pinned clones; these are estimates to check against.

- Task 20 (click, `ClickException`): +4 files, about +6 refs. Tokens go up from 181 (about +60-90).
- Task 21 (click, `Context`): +14 files, about +55 refs, so about 2 more pages. Tokens up from 995 (about +300-450), requests 5 to about 7.
- Task 24 (`symbol_brief` of `ClickException`): the count line changes, and maybe the `uses:` list. A few tokens.
- Task 16 (hono, `lsp_workspace_symbol`): hono has 6 scanned folders with a `tsconfig.json` and no `package.json` (`runtime-tests/*`, `perf-measures/type-check/scripts`, `benchmarks/jsx/src/react-jsx`; `build/` is skipped), so the project count in `(searched X of Y projects ...)` goes from 23 to about 29. Same tokens or ±1.
- Tasks 27 and 28: + `scripts/check.mjs` (2 refs, 2 edits). About +10 tokens each.
- All other tasks of 1-26: no change expected (hono and the TS fixtures have no file outside a config that uses a task's name; the Python fixture is fully included). Tasks 29-30 (tse): fixture folders with their own `tsconfig.json` become groups; none uses the task names, so no change is expected.
- No excluded-by-config line on any task: click has no `exclude` and no `.py` file in a dot folder.
- Baselines: no change. Schema: no change.

The C7 headline numbers in `docs/BENCHMARKS.md` (tasks 1-26, Python slice) change with tasks 20, 21 and 24. Each change gets one line of reason there.

## Risks / Trade-offs

- [Large Python repo with a narrow `include` and a common name] → many `not searched` lines and real rename refusals. Mitigation: the same text-search hint and refusal as TS; the user can widen `include`. A complete answer or a clear "not complete" is the contract.
- [An `exclude` folder holds real user code that uses the symbol] → a real rename goes on without it. Mitigation: the answer names those files, so the agent can edit them by hand. This is the user's choice: `exclude` means "do not touch".
- [A gitignored Python folder that is not `build`, `dist` or `.eggs`] → its files can be opened or named. Mitigation: only files that use the name; bounded by the cap.
- [Read cost of isolated files on every call] → bounded by the 50 000-file walk and the 1 MB file limit, as today; `server-budget` adds the scan cache.
- [Over-splitting TS groups (for example tse test fixture folders with their own `tsconfig.json`)] → only folders whose files use the name are opened by the dependents step; the workspace warm-up may load a few more small projects (cap 16 per call).
- [Wrong ownership guess in TS rule 2] → unclear cases count as owned, so the worst case is today's behavior; a false "isolated" costs one open.
- [Older TypeScript without ancestor config search] → a file owned only by an ancestor config counts as owned, so it can still be missed on TS below 5.6. groot bundles TS 6, so this hits only a workspace TS below 5.6.
- [Opened Python test files show their own diagnostics] → only when `lsp_diagnostics` asks for them; no change to other answers.

## Open Questions

- Plain JS workspaces with no `tsconfig.json` or `jsconfig.json` keep today's behavior (references may miss files with no note). Recommendation: keep it for v0.3 and look again with the `ab-test` data. Answering "change it" would only add a rule to the TS provider, not change this design.
- TS `exclude` is opened (isolated) while Python `exclude` is only named. Recommendation: keep it so for v0.3 (see "Decisions without the user"). Switching TS to "named only" later is one line in the TS rule.
- No locked decision (§1) changes in this item.
