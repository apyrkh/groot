## Why

The first `bench-v2` run found 20 files with real uses that `lsp_references` and `lsp_rename` miss, with no `not searched` note (the `known-miss` entries in `bench/completeness-notes.json`). A silent miss is the worst failure for references and rename: the agent trusts an incomplete answer, and a rename leaves broken code. D3 item 2 (`fix-missed-refs`) is to remove them.

## What Changes

- **Python engine settings.** The `analysis` settings that groot sends get `autoSearchPaths: true`. Today basedpyright reads the missing key as `false`, so `src/` is not an import root and `import click` in `tests/` does not resolve.
- **Python files the server does not load.** The root's pyright config (`pyrightconfig.json`, else `[tool.basedpyright]` or `[tool.pyright]` in `pyproject.toml`) decides which files basedpyright loads. A file outside `include`, matched by `exclude`, or under a dot folder (basedpyright always adds `**/.*`) is "isolated": basedpyright searches it only while it is open. The dependents step opens each isolated file that uses the name, within the same 12-file cap and open-file limit as the TS isolated files. Files past the cap are named as `not searched`, and a real rename refuses, as in v0.2.1. `include` and `exclude` are the type-check scope, not the usage scope. Diagnostics do not change.
- **TS project groups.** The group key becomes the nearest folder with `package.json`, `tsconfig.json` or `jsconfig.json`. A root `e2e/` folder with its own `tsconfig.json` is then a group of its own.
- **TS files that no config owns.** A file whose nearest config (and the configs it references, and the ancestor configs) does not own it is isolated, like the v0.2.1 test files: it is opened (bounded) or named. Example: `scripts/check.mjs` under a root `tsconfig.json` with `files: []`.
- **One isolation hook.** The provider hook `isolatedDirs` becomes a per-file test (isolated or not), so the TS and Python rules share the existing dependents code, the `not searched` note and the rename refusal. No new output text.
- **Benchmark.** Every `known-miss` entry is removed from `bench/completeness-notes.json`. `bench/results/tokens.json` and `docs/BENCHMARKS.md` are updated, and each token change of tasks 1-26 is explained.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `py-provider`: the engine settings get `autoSearchPaths: true`; new rule: files the server does not load (outside `include`, matched by `exclude`, under a dot folder) are isolated.
- `ts-provider`: project groups also split at `tsconfig.json` and `jsconfig.json`; files that no config owns are isolated.
- `lsp-lifecycle`: the "open dependent projects" step treats each isolated file as a group of its own, for any provider.
- `read-tools`: "Dependents before references" points to both providers.

## Impact

- Code: `src/providers/py/` (engines settings, a new config reader for `include`/`exclude`), `src/providers/ts/` (`projectKey`, project markers, a new ownership rule), `src/providers/types.ts` (the hook), `src/core/dependents.ts` (uses the per-file test). A small shared helper for config globs and JSON with comments, outside core. The walk and the providers' ignored folders do not change.
- Tests: new unit tests and fixtures (a Python `src/` layout with a pyright `include`, and the TS root `e2e/` + `scripts/` layout), each failing before the fix.
- Tool output: no new line form. Answers list more files where files were missed, and the existing `not searched` note and rename refusal cover files past the cap. No golden of the existing fixtures is expected to change.
- Tool schemas: no change (1116 tokens, budget 1800). The agent guide does not change.
- Bench: tasks 20, 21 and 24 (click) grow because they list the test files; task 16 may show a different project count on hono; tasks 27 and 28 list `scripts/check.mjs`.
- Locked decisions: none changed.
