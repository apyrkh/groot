## Handover

- **Status:** review in progress (dev-ship). Review fixes done: stray-files rule in `tool-core.workspaces()`, override engine id from its package, pnpm shim resolved to the package script, `build`/`dist` no longer ignored, `)` in a comment of an import list, click SHA check in the latency bench, §1 and Part A edits of `docs/project-context.md` reverted (env var names recorded in C6).
- **Next:** full `bun run check`, archive, push, PR, watch the first CI run (setup-python and the Python step in `e2e-node` never ran before).

## 1. Provider

- [x] 1.1 `src/providers/py` (index, engines, outline); `cli` registers both providers
- [x] 1.2 `EngineSetup.ignoreProgress` and the readiness change; fake-server tests
- [x] 1.3 Provider unit tests: discovery order, missing server, versions, settings, hooks, routing

## 2. Fixture and goldens

- [x] 2.1 `test/fixtures/python` and the `basedpyright` dev dependency
- [x] 2.2 Goldens for definition (all kinds), references, hover, rename, diagnostics, outline, symbol_brief, workspace symbol; status test; missing-server test

## 3. Spike, docs, benchmark

- [x] 3.1 S6 (`spikes/s6-python.ts`) and the note in C3; `design.md` decisions
- [x] 3.2 Tasks 18-26 in `bench/tokens.ts`, click rows in `bench/latency.ts`, `docs/BENCHMARKS.md`, `bench/results`
- [x] 3.3 README (Python install), `SKILL.md` description

## 4. CI and wrap-up

- [x] 4.1 CI runs the Python fixture on Node 22 and 24 (e2e jobs stay green)
- [x] 4.2 `bun run check` passes; `npm pack` has no `basedpyright`; `dependencies` unchanged

## 5. Review fixes

- [x] 5.1 Stray files of a language start no server in a workspace-wide search; override and shim resolution through the npm package; `build`/`dist` not ignored; comments in import lists; click SHA check in `bench/latency.ts`
