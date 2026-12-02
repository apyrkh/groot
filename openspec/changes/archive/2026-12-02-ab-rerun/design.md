## Context

The harness already has campaigns, a ledger with a cap, and a report. The user decided the shape on 2026-12-02 (D5 item 6). Keep the change small.

## Decisions

1. **One preset, one default arm.** `Preset` gets an optional `arms`. Without `--arms`, `rerun` plans 8 x 5 x 1 = 40 runs.
2. **Caps.** Campaign cap $3. Per-run cap $0.50: the noisy pilot cost about $0.07 per run, so $0.50 stops a runaway run and stays far from the budget.
3. **Baselines are read, not copied.** `rerunTables` in `run.ts` loads the `plain` runs of the 8 tasks from the two stored results files and aggregates them with the new runs. The `rerun` results file holds only the new runs.
4. **Report order.** `useRateTable` (pure, in `report.ts`) first: per task, runs with at least one groot call (main agent or subagent) and the tools called. Then the existing `baselineTable` with `plain` next to `plain+groot+instr`. Pass rate stays one column.
5. **Reading of the result** is fixed in D5 item 6 (use rate below about 50%: adoption is the problem; high use but under 2 turns or 15% saved: no efficiency claim). Not coded.

## Decisions without the user

- Java warm-up is skipped. The harness starts the groot server inside each run, and a warm-up would need a separate jdtls start per fresh workspace copy, which is not cheap. So the wall time of the `mockito-mock-answer` runs includes a cold jdtls import. Read that task's wall time with this in mind.
- The paid run needs `GROOT_JAVA_HOME=/opt/homebrew/opt/openjdk@25` (no system java).

## Risks

- Mixed Claude Code versions between the baselines and the rerun. The report shows the versions in the results file; the old baselines are not re-run by decision.
