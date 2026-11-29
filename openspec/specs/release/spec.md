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
`npm pack` SHALL contain only `dist`, `package.json`, the README and the license file. `package.json` SHALL have version 0.1.0 and complete metadata.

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
