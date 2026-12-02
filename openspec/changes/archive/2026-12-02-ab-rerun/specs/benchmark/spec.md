## ADDED Requirements

### Requirement: Rerun campaign against stored baselines
The A/B harness SHALL have a `rerun` campaign: the `noisy` tasks plus `hono-rename`, `click-rename` and `hono-callers`, 5 repeats, one default arm `plain+groot+instr`, a campaign cap of $3. Without `--arms` it SHALL plan 40 runs. Its report SHALL take the plain baselines from the stored results files instead of re-running them, and SHALL show the groot use rate per task (runs with at least one groot call, and the tools called) before turns, tool calls, tokens, cost and wall time.

#### Scenario: Plan
- **WHEN** the dry run of the `rerun` campaign runs with no `--arms`
- **THEN** it lists 40 runs, all in the arm `plain+groot+instr`, with an estimate within the cap

#### Scenario: Report order
- **WHEN** the `rerun` report is built
- **THEN** the use-rate table comes first, and the comparison table shows `plain` and `plain+groot+instr` rows for each task
