## Why

D5 items 1-5 are merged: always-load tools, guide triggers, the instructions block, rename leftovers and the noisy tasks. The open question is whether agents now call groot, and whether it saves anything. D5 item 6 measures this once, cheaply, on one arm.

## What Changes

- A `rerun` preset in `bench/ab/run.ts`: 8 tasks (the 5 `noisy` tasks, `hono-rename`, `click-rename`, `hono-callers`), 5 repeats, `sonnet`, effort medium, Claude Code only, one arm `plain+groot+instr`. 40 runs, cap $3, per-run cap $0.50.
- Plain baselines are not re-run. They come from `bench/results/ab-noisy-pilot.json` and `bench/results/ab-full.json`.
- The report for `rerun` shows the groot use rate per task first (runs with at least one groot call, and which tools), then turns, tool calls, tokens, $ and wall time next to the plain baseline. Pass rate is a guard only.
- Out of scope: the paid run, `docs/BENCHMARKS.md`, `docs/project-context.md` results. They need the numbers and the user's OK.

## Capabilities

### New Capabilities

### Modified Capabilities

## Impact

- `bench/ab/run.ts` (preset with default arms, report branch), `bench/ab/report.ts` (`useRateTable`).
- No change in `src/`. One added requirement in the `benchmark` spec.
