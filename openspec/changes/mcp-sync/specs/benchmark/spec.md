## ADDED Requirements

### Requirement: Flows of the command API
A `groot` flow of the token benchmark and of the latency benchmark SHALL call the MCP tools that exist: `groot` or `groot_write` with a command line, starting from the name of the symbol as the baseline flow does (not from a known file and line, unless the task gives them). When a name has several matches, the flow SHALL count the list and the second call that picks one. The benchmark SHALL report the size of the `tools/list` result and of the server `instructions`, and SHALL count both once in the totals with schemas.

Results that were measured with the typed tools SHALL be kept as dated history and SHALL be marked as "measured on the 10 typed tools" in `docs/BENCHMARKS.md` and in the results files. They SHALL NOT be mixed into a total with new results. The agent A/B harness SHALL name the new tools and the new instructions block so that it runs; this change does not rerun the campaigns.

#### Scenario: A flow step
- **WHEN** `bun bench/tokens.ts` runs
- **THEN** every step of a `groot` flow records the tool (`groot` or `groot_write`), the command line and the answer text

#### Scenario: A name with two matches
- **WHEN** a task's symbol name has two matches
- **THEN** its `groot` flow has two requests in two turns: the list, then the ready command

#### Scenario: Old numbers stay apart
- **WHEN** the benchmark docs are read
- **THEN** every table measured before this change says so in its heading, and no total adds old and new rows

## MODIFIED Requirements

### Requirement: Comparable token numbers
The token numbers of the tasks SHALL be measured again on the command API and committed as a new results file; the last results of the typed tools SHALL stay committed under their own name. Summary keys SHALL be computed over the same task sets as before (tasks 1-26, and the new-task keys), so the task sets stay comparable while the numbers are new. The oracle `rg` calls SHALL NOT count in any flow.

#### Scenario: C7 numbers unchanged
- **WHEN** the benchmark runs on the pinned clones with no change to `src/`
- **THEN** the tokens of tasks 1-26 and the summary values equal those in the last committed results of the command API
