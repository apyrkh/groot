## Handover

- **Status:** all tasks done on branch `python-provider`; `bun run check` green (526+ tests); not archived, not pushed (a review agent ships it). CI: Python setup plus an explicit Python test step in `e2e-node`; the Python e2e case is in `test/e2e.test.ts` (runs on Node 22 and 24).
- **Results:** S6: basedpyright default (implementation support, cold start 262 vs 282 ms on the fixture, 330 vs 740 ms on click, RSS equal). Bench tasks 18-26 total groot 3405 vs baseline 27548 tokens; tasks 1-17 unchanged (1.74x for 1-11); schema 1236 tokens. Latency p50 1-5 ms on click after `ignoreProgress`.
- **Resume:** `bun install && bun run check`; `bun test test/tools/python.test.ts test/providers/py.test.ts`; `UPDATE_GOLDEN=1` rewrites goldens. Click clone: see `spikes/README.md`.
- **Open questions:** none blocking.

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
