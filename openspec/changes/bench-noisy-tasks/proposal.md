## Why

The `ab-test` baselines passed 37-39 of 40, and one `grep` found every use of each name: the tasks could not show groot's target case (§1 "Target": overloaded names, re-exports, multi-package code). The only fails the plain baseline had were on `hono-callers` (3/5), where text search had to be filtered. groot needs tasks where text search gives many false hits, so that `ab-rerun` (D5 item 6) can measure what groot is for. D5 item 5.

## What Changes

- Five candidate A/B tasks on the pinned clones, each with a fixed prompt, an automatic check and a reference, all checked by the self-test:
  - `hono-get-callers` (TS, common name): who calls `Context.get`; 277 `.get(` lines in `src` outside tests, receivers named `c` and `ctx`.
  - `click-invoke-callers` (Python, overloads + same name): who calls `Context.invoke`; four `invoke` methods in three classes, plus a docstring example.
  - `mockito-mock-answer` (Java, overloads): which test classes call the `Mockito.mock(Class, Answer)` overload; 736 `mock(` calls in 175 test files of `mockito-core`.
  - `tse-typename-rename` (TS, cross-package rename): rename `getTypeName` of `type-utils` across packages; `website` has its own, unrelated `getTypeName`.
  - `hono-static-callers` (TS, aliased imports): which files call the base `serveStatic` of `src/middleware/serve-static`; it is imported as `baseServeStatic`, and the adapters define several other functions named `serveStatic`.
- The harness supports mockito (pinned at `v5.25.0`, the commit `bench/tokens.ts` uses) and passes groot its Java settings in groot arms.
- A pilot on the plain arm decides which candidates stay: a task counts only if `plain` passes at most 3 of 5 runs (below about 70%). 3-4 tasks are kept, at least one in Java if the Java task qualifies. The pilot spends money and needs the user's OK; the main session runs it.
- A `noisy` preset with the kept tasks, for `ab-rerun`.

## Capabilities

### New Capabilities

### Modified Capabilities
- `benchmark`: "A/B tasks with automatic checks" (task count and repos) and a new requirement "Noisy A/B tasks" (the pilot rule).

## Impact

- `bench/ab/tasks.ts`, `bench/ab/checks/` (one new rename check), `bench/ab/ref/` (answers and a patch), `bench/ab/workspace.ts` (mockito), `bench/ab/arms.ts` and `run.ts` (Java settings for groot, presets).
- `docs/BENCHMARKS.md` (the pilot result, the kept tasks), `spikes/README.md` (no change: the mockito clone is already documented).
- No groot source change.
