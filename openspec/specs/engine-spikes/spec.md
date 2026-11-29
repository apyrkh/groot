# engine-spikes Specification

## Purpose
Spike scripts answer open engine questions before `lsp-core` is built. They must not change what ships, and their results must be written down.

## Requirements

### Requirement: Spikes are isolated from the shipped package
Spike scripts and their dependencies SHALL live under `spikes/` with their own `package.json`. They SHALL NOT be added to `src/` or to the root dependencies, and the published file list of `npm pack` SHALL be the same as before this change.

#### Scenario: Pack contents
- **WHEN** `npm pack --dry-run` runs before and after this change
- **THEN** both runs list the same files

#### Scenario: Repo check
- **WHEN** `bun run check` runs after this change
- **THEN** it passes and does not run or lint the spikes

### Requirement: Spikes are reproducible
Each spike SHALL be runnable with one documented command. Real repos SHALL be pinned by commit SHA and tool versions SHALL be pinned in the spike lockfile. Raw results SHALL be written as JSON to `spikes/results/`.

#### Scenario: Rerun
- **WHEN** a spike is run again from a clean cache using the documented command
- **THEN** it uses the same repo commits and tool versions and writes a new result file

### Requirement: Results are recorded in the project context
The outcome of S1, S2 and S3 SHALL be written into `docs/project-context.md` A4 (engine) and A7 (all spikes), each with its measured numbers, its decision, and the date.

#### Scenario: Engine confirmed
- **WHEN** S1 meets the criteria for `typescript-language-server`
- **THEN** A4 and A7 record the numbers and say the default is confirmed

#### Scenario: Different default suggested
- **WHEN** S1 suggests a different default engine
- **THEN** work stops and the user is asked, and A4 and §1 are not changed without their answer
