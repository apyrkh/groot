# Spec Delta

## ADDED Requirements

### Requirement: Pinned clones
The clones that the benchmark reads SHALL be in `bench/.cache/`, which git ignores. `bench/README.md` SHALL give the repository, the commit and the setup commands of each clone. A script that finds no clone SHALL name that file.

#### Scenario: Clone missing
- **WHEN** `bun bench/tokens.ts` runs with no hono clone
- **THEN** its tasks are skipped with one line that points to `bench/README.md`

## MODIFIED Requirements

### Requirement: groot flow follows the answer
The `groot` flow SHALL do what the answer tells the agent to do to reach a full answer. It SHALL page until all results are shown. When the answer says to search files as text, the flow SHALL add one `rg -w` step over them. These steps SHALL count in tokens, requests and turns.

#### Scenario: Not-searched note
- **WHEN** a references answer ends with `not searched:` lines
- **THEN** the groot flow adds one `rg -w` step over these files, and the task shows one more request and one more turn
