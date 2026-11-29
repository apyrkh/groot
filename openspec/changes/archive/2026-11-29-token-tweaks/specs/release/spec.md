## MODIFIED Requirements

### Requirement: Release evidence
The repo SHALL hold repeatable scripts for warm latency and for the token benchmark, outside the published package, and SHALL commit the raw benchmark results as JSON. The token benchmark SHALL also report the size of the tool schema (`tools/list`) and the 1,800-token budget, and SHALL exit with an error when the schema is over the budget.

#### Scenario: Benchmark rerun
- **WHEN** `bun bench/tokens.ts` runs on a checkout with the fixtures
- **THEN** it prints a per-task table and writes the results JSON, and the same input gives the same token counts

#### Scenario: Schema size reported
- **WHEN** `bun bench/tokens.ts` runs
- **THEN** it prints the schema tokens next to the 1,800 budget, writes both to the results JSON, and exits with an error when the schema is over the budget
