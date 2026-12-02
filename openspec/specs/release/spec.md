# release Specification

## Purpose
Release evidence and packaging for v0.1: benchmark scripts with committed results, a clean npm package, and a user README.

## Requirements

### Requirement: Release evidence
The repo SHALL hold repeatable scripts for warm latency and for the token benchmark, outside the published package, and SHALL commit the raw benchmark results as JSON. The token benchmark SHALL also report the size of the tool schema (`tools/list`) and the 1,800-token budget, and SHALL exit with an error when the schema is over the budget.

#### Scenario: Benchmark rerun
- **WHEN** `bun bench/tokens.ts` runs on a checkout with the fixtures
- **THEN** it prints a per-task table and writes the results JSON, and the same input gives the same token counts

#### Scenario: Schema size reported
- **WHEN** `bun bench/tokens.ts` runs
- **THEN** it prints the schema tokens next to the 1,800 budget, writes both to the results JSON, and exits with an error when the schema is over the budget

### Requirement: Clean package
`npm pack` SHALL contain only `dist`, `package.json`, the README, the license file and `skills/groot/SKILL.md`. `package.json` SHALL have complete metadata and the version of the current release (see "Version 0.2.1").

#### Scenario: Pack contents
- **WHEN** `npm pack --dry-run --json` runs after the build
- **THEN** no `bench`, `test`, `spikes`, `openspec` or `docs` path is listed

### Requirement: README for users
The README SHALL show install lines for Claude Code, a generic MCP config and bunx, the env vars, the tool list with example output, a short benchmark table with the method, a link to the raw data and the main caveat, and the main known limits. Full method, caveats and limits live in `docs/BENCHMARKS.md`.

#### Scenario: Install lines
- **WHEN** a user reads the README
- **THEN** it has `claude mcp add groot -- npx -y groot-mcp` and a JSON config

### Requirement: SKILL.md in the package
The package SHALL include `skills/groot/SKILL.md`, equal to the rendered guide with skill front matter. The README SHALL say in one short block how to copy it to `.claude/skills/groot/SKILL.md` for Claude Code, and in one line that other clients can use the `groot_guide` prompt or the `groot://guide` resource.

#### Scenario: Pack includes the skill
- **WHEN** `npm pack` runs
- **THEN** the tarball lists `skills/groot/SKILL.md`

### Requirement: v0.2.0 release evidence
The repo SHALL record, per C7 bullet, whether it is met, not met or pending the user, with evidence, and SHALL keep the raw benchmark JSON committed.

#### Scenario: Benchmark rerun
- **WHEN** `bun bench/tokens.ts` runs
- **THEN** the overall ratio with schemas is 1.8x or more and the tool schemas total 1800 tokens or less

### Requirement: Version 0.2.1
`package.json` and every place that reports the server version SHALL say 0.2.1. It is v0.2.0 plus the D2 trust fixes, and it is the first npm publish.

#### Scenario: Server info
- **WHEN** a client calls `initialize`
- **THEN** `serverInfo.version` is 0.2.1

### Requirement: README for v0.2
The README SHALL document all nine tools, Python setup, the tsgo engine, the tool-output benchmark table labeled as tool output (not whole agent tasks), and the guide and SKILL.md. It SHALL lead with the refactor results measured in the A/B rerun, SHALL NOT claim savings on small lookups, and SHALL link to `docs/BENCHMARKS.md` for numbers and caveats.

#### Scenario: Tool list
- **WHEN** a user reads the README
- **THEN** each of the nine tools is listed

#### Scenario: Claims
- **WHEN** a user reads the README lead
- **THEN** every number in it appears in `docs/BENCHMARKS.md`, and token savings of tool output are not presented as savings on whole tasks
