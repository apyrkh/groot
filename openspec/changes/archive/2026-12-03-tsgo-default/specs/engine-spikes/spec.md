## ADDED Requirements

### Requirement: S9 result is recorded in D7
The outcome of S9 (tsgo as the default on TS 6 workspaces) SHALL be written into `docs/project-context.md` D7 as "Spike S9 result", with tool versions, platforms, the numbers per engine and repo, a pass or fail verdict for each question (Linux, binary source and install size, tool parity, diagnostics and their cost, TS 6 configs that TS 7 does not accept) and the gate verdict. S9 SHALL NOT change `src/`, the root dependencies, the packed file list, a locked decision or the default engine; the switch goes to the user.

#### Scenario: S9 recorded
- **WHEN** S9 finishes
- **THEN** D7 has the S9 block with one verdict per question and the gate verdict, and §1 is unchanged

#### Scenario: Pack contents unchanged by the spike
- **WHEN** `npm pack --dry-run` runs before and after the S9 commit
- **THEN** both runs list the same files

#### Scenario: Baseline in the same session
- **WHEN** S9 measures tsgo on hono or typescript-eslint
- **THEN** the same result file has ts-ls numbers for that repo from the same session and platform
