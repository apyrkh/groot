## ADDED Requirements

### Requirement: v0.2.0 release evidence
The repo SHALL record, per C7 bullet, whether it is met, not met or pending the user, with evidence, and SHALL keep the raw benchmark JSON committed.

#### Scenario: Benchmark rerun
- **WHEN** `bun bench/tokens.ts` runs
- **THEN** the overall ratio with schemas is 1.8x or more and the tool schemas total 1800 tokens or less

### Requirement: Version 0.2.0
`package.json` and every place that reports the server version SHALL say 0.2.0.

#### Scenario: Server info
- **WHEN** a client calls `initialize`
- **THEN** `serverInfo.version` is 0.2.0

### Requirement: README for v0.2
The README SHALL document all nine tools, Python setup, the tsgo engine, the benchmark table with caveats, and the guide and SKILL.md.

#### Scenario: Tool list
- **WHEN** a user reads the README
- **THEN** each of the nine tools is listed
