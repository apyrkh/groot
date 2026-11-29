## Why

C8 item 10: the second `LanguageProvider`, to prove the interface with another language. Done when the C7 Python criteria hold (the `lsp_*` tools and `outline` pass on a Python fixture with golden tests, no language names in tool or core code) and CI runs the Python fixture. C2 (locked): the server is not bundled; groot finds it in the project venv, then PATH, and the error says how to install it.

## What Changes

- New provider `py` (`.py`, `.pyi`) with two engines, `basedpyright` (default) and `pyright`. A short check (spike S6, C3) picked basedpyright: it is the only one with `textDocument/implementation`, and it starts as fast or faster.
- Server discovery, no bundled copy: `GROOT_PY_SERVER_PATH`, `.venv/bin`, `venv/bin`, `node_modules/.bin`, then PATH. Missing server gives a one-line error with an install hint. New env vars, for the Python engine only: `GROOT_PY_ENGINE`, `GROOT_PY_SERVER_PATH`.
- The engine sends `diagnosticMode: workspace` (without it rename, workspace symbol and cross-file references miss unopened files), `typeCheckingMode: standard` and the project venv's `python`.
- New optional engine hook `EngineSetup.ignoreProgress(title)`: the Python servers report each references or implementation request as a progress, which made the next call wait the quiet period (515 ms). Readiness now ignores such progress.
- Provider hooks: `outlineLabel` (constructor, field, constant; import bindings left out), `importLine`, `validateNewName` (identifier, keywords), one project per workspace (`projectKey` is constant).
- Workspace-wide search skips a language that has only stray files (no project marker) when another language has a project.
- `cli` registers both providers. A file goes to the provider of its extension; a workspace with TS and Python files works with no auto-detect (workspace-wide tools ask every provider that has files).
- Python fixture `test/fixtures/python`, golden tests for every tool, fake-server test for `ignoreProgress`, provider unit tests.
- `basedpyright` is a dev dependency only (tests, benchmark, CI). It is not in `dependencies` and not in the package.
- CI: a job that runs the Python fixture tests on Node 22 and 24 as well.
- Benchmark: tasks 18-26 (click, Python fixture), latency rows for click.
- README: Python install steps. `SKILL.md` description names Python. The guide text is unchanged; no tool schema changes.

## Capabilities

### New Capabilities

- `py-provider`: files, engines, discovery, settings, outline hooks, routing with the TS provider.

### Modified Capabilities

- `lsp-lifecycle`: readiness ignores progress that an engine names as request progress.

## Impact

- Code: `src/providers/py/*` (new), `src/providers/types.ts`, `src/lsp/server-handle.ts`, `src/core/tool-core.ts` (stray files), `src/cli.ts`, `src/guide.ts` (skill description), `skills/groot/SKILL.md` (generated).
- Tests: `test/tools/python.test.ts` and goldens `py-*`, `test/providers/py.test.ts`, `test/lsp/server-handle.test.ts`, `test/fake-lsp/provider.ts`, `test/fixtures/python`.
- Bench and docs: `bench/*`, `docs/BENCHMARKS.md`, `docs/project-context.md` (S6), `spikes/s6-python.ts`, `spikes/README.md`, `README.md`.
- Dependencies: dev only (`basedpyright`). No change to a locked decision; tool schemas are unchanged (1236 tokens).
