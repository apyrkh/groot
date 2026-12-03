## ADDED Requirements

### Requirement: A move-symbol spike result is recorded with a recommendation
The outcome of S11 SHALL be written into `docs/project-context.md` A7 with the date, a pass or fail per case and engine, the request shapes that worked, and a recommendation for the next build order. The spike SHALL NOT add a tool, change `src/`, a locked decision or the current scope.

#### Scenario: S11 recorded
- **WHEN** S11 finishes
- **THEN** A7 has a "Spike S11 result" block with a pass or fail per case and engine, and a recommendation for the user, and no tool is added in `src/`

#### Scenario: Move shown reliable
- **WHEN** every case passes on an engine
- **THEN** the block recommends a tool item for the next build order for that engine, as a recommendation for the user only

### Requirement: A spike that edits files works in a throw-away copy
A spike that applies edits to files SHALL do it in a copy of the pinned repo made for the run, and SHALL leave the pinned clone unchanged.

#### Scenario: S11 run
- **WHEN** S11 applies a move
- **THEN** the edit is written to a fresh copy, `git -C <clone> status` is clean afterwards, and the copy is removed
