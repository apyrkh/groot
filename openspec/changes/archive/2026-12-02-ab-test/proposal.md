## Why

`bench-v2` and `one-call-answers` measure scripted flows: the bench decides the calls, not an agent. They cannot show whether a real agent picks groot, whether it finishes the task correctly, or what the whole session costs (system prompt, tool schemas, thinking, retries). The D4 decision on the §1 positioning and KPI ("complete answers and safe refactors in few requests; tokens second") waits for real data from this item (D3 item 7). The outside analysis in D1 is not evidence.

D3 item 7 asks for a real A/B test on 5-10 tasks, including a real JS/TS project, with two baselines: **rich** (`rg`, `fd`, tool guidance: groot's hardest case) and **plain** (default tools, no guidance: what most users have). Both are reported, never mixed.

## What Changes

- A new A/B harness under `bench/ab/` that runs Claude Code headless (`claude -p`, JSON stream with usage and cost) on fresh copies of the pinned bench clones, in four arms: `plain`, `plain+groot`, `rich`, `rich+groot`.
- Each run is isolated from the user's own Claude Code setup (no user CLAUDE.md, auto memory, hooks, plugins, skills, user MCP servers or claude.ai connectors) by CLI flags and env only. The user's login and account setup are not touched. The isolation was checked on 2026-12-02 against a local fake API, with no model call (design Decision 3).
- The `rich` guidance is a short generic text in the repo (how to use `rg` and `fd`). It is not a copy of anyone's private instructions.
- 8 tasks on hono (TS), typescript-eslint (TS monorepo) and click (Python): find, explain, refactor and fix. Each task has an automatic check (an expected answer, a script, or the repo's own tests) and a reference solution. A self-test proves, with no model, that each check fails on the start state and passes on the reference.
- Metrics per run: correctness (primary), turns, tool calls by tool, input / output / cache tokens, cost in $ from the JSON, wall time. Several repeats per arm; the report gives the median and the spread, per baseline.
- Cost control: a hard budget cap per campaign (the harness stops when the spent $ reaches the cap), a per-run cap, and a dry-run mode that starts no model session.
- This change builds the harness, the tasks, the checks and a **pilot** (2 tasks × 4 arms × 1 repeat, `sonnet`, cap $5). The **full run** is a separate step that waits for the user's OK on spend (estimate in design.md).
- Results: a new section in `docs/BENCHMARKS.md` and an aggregated JSON in `bench/results/`, with no local paths and no private data. Raw transcripts stay out of git.
- No change to `src/`, to the tool contract, or to §1. The D4 KPI decision stays with the user after the full run.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `benchmark`: adds the agent A/B test (arms and isolation, tasks with checks, metrics, budget cap and dry run, reporting by baseline).

## Impact

- New: `bench/ab/` (harness, tasks, checks, reference solutions, rich guidance text), `test/bench/ab*.test.ts` (pure parts: stream parser, checks, budget ledger, aggregation), `bench/results/ab-pilot.json`.
- Changed: `.gitignore` (raw run folder), `docs/BENCHMARKS.md` (new section), `spikes/README.md` (one-time Python venv for the click checks), `docs/project-context.md` (D3 item 7 status line only).
- Reuses `bench/client.ts` (repo root, build path) and the pinned clones in `spikes/.cache/` (hono, tse, click). Java is optional and not in this change.
- Spend: about $3 for the pilot (cap $5). The full run is about $65 on `sonnet` or $130 on `opus` (design.md), only after the user says yes.
- Needs the Claude Code CLI (checked with 2.1.334) and the user's normal login. No new npm dependency.
